import type {
    Boundary,
    Finding,
    InlineNodeType,
    InlinePart,
    MatchOptions,
    Pattern,
    Patterns,
    TokenPattern,
    WordingRule
} from "./types.js";
import { asciiCaseFold, CharMap, foldAsciiCase, hasContextualCase, transform, type Options } from "./char-map.js";
import { splitInlineNodes } from "./inline-nodes.js";
import { KeywordScanner, requiredLiterals } from "./keyword-scan.js";
import { validateMatchOptions, validateRule } from "./validation.js";
export type * from "./types.js";

type Match = {
    start: number;
    end: number;
    captures: (string | undefined)[];
    groups: Record<string, string | undefined>;
};
/** type and value are set only for a node, whose text includes the markup. */
type Token = { text: string; index: number; end: number; type?: InlineNodeType; value?: string };
type Matcher = (text: string, view: TextView) => Match[];
type PlacedPart = InlinePart & { index: number };
type InlineView = { parts: PlacedPart[]; views: TextView[]; tokens(): Token[] };
type CompiledPattern = ({ text: Matcher } | { inline: (view: InlineView) => Match[]; nodeTypes: InlineNodeType[] }) & {
    /** A text without any of these cannot match. undefined if the pattern has to be tested on every text. */
    keywords?: string[];
    /** True if the pattern reads the original text, not the normalized one. */
    original?: boolean;
};
/** The rules with or without type, and how to find the ones that a text can match. */
type RuleGroup = { scanner: KeywordScanner; always: number[] };
type CompiledRule = {
    raw: WordingRule;
    id: string;
    options: Options;
    patterns: CompiledPattern[];
    except: CompiledPattern[];
    nodeTypes: ReadonlySet<InlineNodeType>;
    map: CharMap;
};
const defaults: Options = { language: "ja", ignoreCase: false, normalize: "NFC" };
const matchOptions = (options: MatchOptions): MatchOptions =>
    Object.fromEntries(
        Object.entries(options).filter(([key, value]) => Object.hasOwn(defaults, key) && value !== undefined)
    );
export { matchOptions };
const patternsArray = (patterns: Patterns): Pattern[] => (Array.isArray(patterns) ? patterns : [patterns]);
const emptyMatch = (start: number, end: number): Match => ({ start, end, captures: [], groups: Object.create(null) });
const overlaps = (a: { start: number; end: number }, b: { start: number; end: number }) =>
    a.start < b.end && b.start < a.end;

/** The segmenters of a language, and the last text they split, which the rules of all options share. */
class WordSegmenter {
    private readonly words: Intl.Segmenter;
    private readonly graphemes: Intl.Segmenter;
    private last?: { text: string; segments: Intl.Segments };
    constructor(language: string) {
        this.words = new Intl.Segmenter(language, { granularity: "word" });
        this.graphemes = new Intl.Segmenter(language, { granularity: "grapheme" });
    }
    private segments(text: string): Intl.Segments {
        if (this.last?.text !== text) this.last = { text, segments: this.words.segment(text) };
        return this.last.segments;
    }
    isBoundary(text: string, index: number): boolean {
        return index === text.length || this.segments(text).containing(index)?.index === index;
    }
    tokens(text: string): Token[] {
        return Array.from(this.segments(text), ({ segment, index }) => ({
            text: segment,
            index,
            end: index + segment.length
        }));
    }
    splitGraphemes(text: string): Intl.Segments {
        return this.graphemes.segment(text);
    }
}

/** A text as the patterns of some options see it. Each part is created when a pattern first needs it. */
class TextView {
    private transformed?: string;
    private normalizedView?: { text: string; offsets?: Map<number, number> };
    private tokenList?: Token[];
    constructor(
        private readonly source: string,
        private readonly options: Options,
        private readonly map: CharMap,
        private readonly segmenter: WordSegmenter
    ) {}
    mayContain(needle: string): boolean {
        this.transformed ??= transform(this.source, this.options);
        return this.transformed.includes(needle) || hasContextualCase(this.source, this.options);
    }
    /** Word boundaries, by offset in the original text. */
    isBoundary(index: number): boolean {
        return this.segmenter.isBoundary(this.source, index);
    }
    get tokens(): Token[] {
        return (this.tokenList ??= this.segmenter.tokens(this.source));
    }
    /** The transformed text. Without offsets, every offset is the same as in the original text. */
    normalized(): { text: string; offsets?: Map<number, number> } {
        return (this.normalizedView ??= this.map.isStable(this.source)
            ? { text: transform(this.source, this.options) }
            : this.normalizeTokens());
    }
    /** Retain UTF-16 offsets in the original text, including NFKC expansions. */
    private normalizeTokens(): { text: string; offsets: Map<number, number> } {
        const offsets = new Map<number, number>([[0, 0]]);
        let text = "";
        for (const token of this.tokens) {
            let tokenText = "";
            const tokenStart = text.length;
            for (const g of this.segmenter.splitGraphemes(token.text)) {
                const chunk = transform(g.segment, this.options);
                offsets.set(tokenStart + tokenText.length, token.index + g.index);
                tokenText += chunk;
                offsets.set(tokenStart + tokenText.length, token.index + g.index + g.segment.length);
            }
            // Case conversion of a whole word preserves context (e.g. final Greek sigma).
            const whole = transform(token.text, this.options);
            text += whole.length === tokenText.length ? whole : tokenText;
        }
        return { text, offsets };
    }
}

function compileRegExp(source: string, flags = "", full = false): RegExp {
    if (/[gy]/.test(flags)) throw new Error("regexp flags: g and y are managed by wording; omit them");
    const result = new RegExp(
        full ? `^(?:${source})$` : source,
        flags.includes("u") || flags.includes("v") ? flags : `${flags}u`
    );
    return full ? result : new RegExp(result.source, `${result.flags}g`);
}

const nodeTypeOf = (token: TokenPattern) => (typeof token === "string" ? undefined : token.type);

function compilePattern(pattern: Pattern, options: Options, defaultBoundary: Boundary = "word"): CompiledPattern {
    if (typeof pattern === "string" || "literal" in pattern) {
        const literal = typeof pattern === "string" ? pattern : pattern.literal;
        const boundary = typeof pattern === "string" ? undefined : pattern.boundary;
        const wordBoundary = (boundary ?? defaultBoundary) === "word";
        const needle = transform(literal, options);
        if (!needle) throw new Error("literal: normalization produced an empty pattern");
        const matcher: Matcher = (_text, view) => {
            if (!view.mayContain(needle)) return [];
            const { text, offsets } = view.normalized();
            const results: Match[] = [];
            for (let index = text.indexOf(needle); index !== -1; index = text.indexOf(needle, index + 1)) {
                const start = offsets ? offsets.get(index) : index;
                const end = offsets ? offsets.get(index + needle.length) : index + needle.length;
                if (start === undefined || end === undefined || end <= start) continue;
                if (wordBoundary && (!view.isBoundary(start) || !view.isBoundary(end))) continue;
                results.push(emptyMatch(start, end));
            }
            return results;
        };
        return { text: matcher, keywords: [needle] };
    }
    if ("regexp" in pattern) {
        const regexp = compileRegExp(pattern.regexp, pattern.flags);
        if (regexp.test("")) throw new Error("regexp: patterns matching empty text are not supported");
        const matcher: Matcher = (text, view) => {
            regexp.lastIndex = 0;
            const results: Match[] = [];
            for (const match of text.matchAll(regexp)) {
                if (!match[0]) throw new Error("regexp: zero-width matches are not supported");
                const start = match.index!;
                const end = start + match[0].length;
                if (pattern.boundary === "word" && (!view.isBoundary(start) || !view.isBoundary(end))) continue;
                results.push({ start, end, captures: match.slice(1), groups: match.groups ?? {} });
            }
            return results;
        };
        return { text: matcher, keywords: requiredLiterals(regexp.source, regexp.flags), original: true };
    }
    const { sequence } = pattern;
    const tests = sequence.map((token) =>
        typeof token === "string"
            ? undefined
            : "regexp" in token
              ? compileRegExp(token.regexp, token.flags, true)
              : undefined
    );
    const needles = sequence.filter((token) => typeof token === "string").map((token) => transform(token, options));
    const matchTokens = (tokens: Token[]): Match[] => {
        const matches: Match[] = [];
        for (let start = 0; start <= tokens.length - sequence.length; start++) {
            const found = emptyMatch(tokens[start].index, tokens[start + sequence.length - 1].end);
            let valid = true;
            for (let i = 0; i < sequence.length; i++) {
                const patternToken = sequence[i];
                const { text: actual, type, value } = tokens[start + i];
                // A node matches only a token with its type, and a token with a type matches nothing else.
                if (nodeTypeOf(patternToken) !== type) {
                    valid = false;
                    break;
                }
                if (typeof patternToken === "string") {
                    if (transform(actual, options) !== transform(patternToken, options)) {
                        valid = false;
                        break;
                    }
                } else {
                    if (tests[i] && !tests[i]!.test(value ?? actual)) {
                        valid = false;
                        break;
                    }
                    if (patternToken.capture) {
                        found.captures.push(actual);
                        found.groups[patternToken.capture] = actual;
                    }
                }
            }
            if (valid) matches.push(found);
        }
        return matches;
    };
    // Every string token has to be in the text, so the longest one, which is the rarest, is enough.
    const longest = needles.reduce((a, b) => (b.length > a.length ? b : a), "");
    const keywords = longest ? [longest] : undefined;
    const nodes = sequence.flatMap((token, i) => {
        const type = nodeTypeOf(token);
        return type ? [{ type, test: tests[i] }] : [];
    });
    if (nodes.length > 0) {
        return {
            keywords,
            nodeTypes: nodes.map(({ type }) => type),
            inline: ({ parts, views, tokens }) => {
                const possible =
                    nodes.every(({ type, test }) =>
                        parts.some((part) => part.type === type && (!test || test.test(part.value)))
                    ) && needles.every((needle) => views.some((view) => view.mayContain(needle)));
                return possible ? matchTokens(tokens()) : [];
            }
        };
    }
    return {
        keywords,
        text: (_text, view) => (needles.every((needle) => view.mayContain(needle)) ? matchTokens(view.tokens) : [])
    };
}

/** JavaScript-style replacement references, also shared by messages and sequence captures. */
function expand(template: string, text: string, match: Match): string {
    return template.replace(/\$(\$|&|`|'|\d{1,2}|<[^>]+>)/g, (raw, key: string) => {
        if (key === "$") return "$";
        if (key === "&") return text.slice(match.start, match.end);
        if (key === "`") return text.slice(0, match.start);
        if (key === "'") return text.slice(match.end);
        if (key.startsWith("<")) {
            const name = key.slice(1, -1);
            if (Object.keys(match.groups).length === 0) return raw;
            return Object.hasOwn(match.groups, name) ? (match.groups[name] ?? "") : "";
        }
        const index = Number(key);
        if (index > 0 && index <= match.captures.length) return match.captures[index - 1] ?? "";
        if (key.length === 2 && Number(key[0]) > 0 && Number(key[0]) <= match.captures.length)
            return (match.captures[Number(key[0]) - 1] ?? "") + key[1];
        return raw;
    });
}

/** Apply one deterministic pass. Longest match wins at the same position; dictionary order breaks ties. */
export function applyFixes(text: string, findings: Finding[]): string {
    const fixes = findings
        .filter((f) => f.expected !== undefined)
        .sort((a, b) => a.range[0] - b.range[0] || b.range[1] - a.range[1]);
    let result = "";
    let end = 0;
    for (const f of fixes) {
        if (f.range[0] < end) continue;
        result += text.slice(end, f.range[0]) + f.expected;
        end = f.range[1];
    }
    return result + text.slice(end);
}

export class WordingEngine {
    /** The types in the sequences of the rules. Unless it is empty, callers need to call findInline too. */
    readonly nodeTypes: ReadonlySet<InlineNodeType>;
    private readonly rules: CompiledRule[];
    /** The ids written in the dictionary, without the generated ones. */
    private readonly ids = new Set<string>();
    private readonly textRules: RuleGroup = { scanner: new KeywordScanner(), always: [] };
    private readonly nodeRules: RuleGroup = { scanner: new KeywordScanner(), always: [] };
    private readonly segmenters = new Map<string, WordSegmenter>();
    constructor(rules: WordingRule[], options: MatchOptions = {}) {
        if (typeof Intl.Segmenter !== "function")
            throw new Error("wording requires Intl.Segmenter (Node.js 22 or later with full ICU)");
        validateMatchOptions(options, "wording");
        if (!Array.isArray(rules)) throw new Error("wording.rules: expected an array");
        const validLanguages = new Set<string>();
        const maps = new Map<string, CharMap>();
        this.rules = rules.map((raw, i) => {
            const id = raw?.id ?? `rule-${i + 1}`;
            validateRule(raw, id, validLanguages);
            if (raw.id && this.ids.has(raw.id)) throw new Error(`Duplicate rule id: ${raw.id}`);
            if (raw.id) this.ids.add(raw.id);
            const canonical = raw.patterns === undefined ? { ignoreCase: true, normalize: "NFKC" as const } : {};
            const effective = { ...defaults, ...canonical, ...matchOptions(options), ...matchOptions(raw) };
            try {
                const patterns = patternsArray(raw.patterns ?? raw.expected!).map((p) => compilePattern(p, effective));
                const except =
                    raw.except === undefined
                        ? []
                        : patternsArray(raw.except).map((p) => compilePattern(p, effective, "none"));
                const nodeTypes = new Set([...patterns, ...except].flatMap((p) => ("inline" in p ? p.nodeTypes : [])));
                const mapKey = JSON.stringify(effective);
                const map = maps.get(mapKey) ?? CharMap.forOptions(effective);
                maps.set(mapKey, map);
                return { raw, id, options: effective, patterns, except, nodeTypes, map };
            } catch (error) {
                throw new Error(`${id}: ${(error as Error).message}`, { cause: error });
            }
        });
        this.nodeTypes = new Set(this.rules.flatMap((rule) => [...rule.nodeTypes]));
        for (const [i, { nodeTypes, patterns, map }] of this.rules.entries()) {
            const { scanner, always } = nodeTypes.size > 0 ? this.nodeRules : this.textRules;
            // A pattern without keywords has to be tested on every text.
            if (patterns.some((p) => !p.keywords)) {
                always.push(i);
                continue;
            }
            for (const { keywords, original } of patterns) {
                for (const keyword of keywords!) {
                    if (original) scanner.add(foldAsciiCase(keyword), asciiCaseFold, i);
                    else scanner.add(keyword, map, i);
                }
            }
        }
    }
    private segmenter(language: string): WordSegmenter {
        const segmenter = this.segmenters.get(language) ?? new WordSegmenter(language);
        this.segmenters.set(language, segmenter);
        return segmenter;
    }
    private inlineView(parts: InlinePart[], { options, map }: { options: Options; map: CharMap }): InlineView {
        let index = 0;
        const placed = parts.map((part): PlacedPart => {
            const start = index;
            index += part.text.length;
            return { ...part, index: start };
        });
        const segmenter = this.segmenter(options.language);
        const views = placed.map(
            (part) => new TextView(part.type === undefined ? part.text : "", options, map, segmenter)
        );
        let tokens: Token[] | undefined;
        return {
            parts: placed,
            views,
            tokens: () =>
                (tokens ??= placed.flatMap(({ text, type, value, index }, i) =>
                    type === undefined
                        ? views[i].tokens.map((t) => ({ text: t.text, index: index + t.index, end: index + t.end }))
                        : [{ text, type, value, index, end: index + text.length }]
                ))
        };
    }
    private matchPatterns(patterns: CompiledPattern[], view: InlineView): Match[] {
        const matches: Match[] = [];
        for (const pattern of patterns) {
            if ("inline" in pattern) {
                matches.push(...pattern.inline(view));
                continue;
            }
            for (const [i, { text, type, index }] of view.parts.entries()) {
                if (type !== undefined) continue;
                for (const m of pattern.text(text, view.views[i]))
                    matches.push({ ...m, start: index + m.start, end: index + m.end });
            }
        }
        return matches;
    }
    private findRule(text: string, rule: CompiledRule, view: InlineView): Finding[] {
        const matches = this.matchPatterns(rule.patterns, view).sort((a, b) => a.start - b.start || b.end - a.end);
        if (matches.length === 0) return [];
        const except = this.matchPatterns(rule.except, view);
        let previousEnd = -1;
        const findings: Finding[] = [];
        for (const match of matches) {
            if (match.start < previousEnd || except.some((e) => overlaps(match, e))) continue;
            const actual = text.slice(match.start, match.end);
            const expected = rule.raw.expected === undefined ? undefined : expand(rule.raw.expected, text, match);
            // An already canonical match must still shield a shorter alternative of this rule.
            previousEnd = match.end;
            if (expected === actual) continue;
            const suggestions = (rule.raw.suggestions ?? [])
                .map((s) => {
                    const replacement = expand(typeof s === "string" ? s : s.text, text, match);
                    return {
                        text: replacement,
                        message: typeof s === "string" ? `${actual} => ${replacement}` : expand(s.message, text, match)
                    };
                })
                .filter((s, i, all) => s.text !== actual && all.findIndex((other) => other.text === s.text) === i);
            // The replacement is always shown, so message only has to give the reason.
            const reason = rule.raw.message === undefined ? [] : [expand(rule.raw.message, text, match)];
            const message =
                expected === undefined
                    ? (reason[0] ?? `Review wording: ${actual}`)
                    : [`${actual} => ${expected}`, ...reason].join("\n");
            findings.push({
                ruleId: rule.id,
                range: [match.start, match.end],
                actual,
                message,
                ...(expected !== undefined ? { expected } : {}),
                ...(rule.raw.severity ? { severity: rule.raw.severity } : {}),
                suggestions
            });
        }
        return findings;
    }
    /** Run the specs of every rule, and throw one error that lists all failures. Matching never runs them. */
    verifySpecs(): void {
        const failures = this.rules.flatMap((rule) => this.specFailures(rule));
        if (failures.length > 0) throw new Error(failures.join("\n"));
    }
    private specFailures(rule: CompiledRule): string[] {
        const failures: string[] = [];
        for (const [i, spec] of (rule.raw.specs ?? []).entries()) {
            const findings = this.findRule(
                spec.input,
                rule,
                this.inlineView(
                    rule.nodeTypes.size > 0 ? splitInlineNodes(spec.input, rule.nodeTypes) : [{ text: spec.input }],
                    rule
                )
            );
            const output = applyFixes(spec.input, findings);
            const suggestions = findings.flatMap((f) => f.suggestions.map((s) => s.text));
            if (
                (spec.output !== undefined && spec.output !== output) ||
                (spec.errors !== undefined && spec.errors !== findings.length) ||
                (spec.suggestions !== undefined && JSON.stringify(spec.suggestions) !== JSON.stringify(suggestions))
            ) {
                failures.push(
                    `${rule.id} specs[${i}] failed for ${JSON.stringify(spec.input)}: ${JSON.stringify({ output, errors: findings.length, suggestions })}`
                );
            }
        }
        return failures;
    }
    /** Find matches of the rules without type in one text. */
    find(text: string): Finding[] {
        return this.findInParts([{ text }], this.textRules);
    }
    /** Find matches of the rules with type. Ranges are offsets in the joined text of the parts. */
    findInline(parts: InlinePart[]): Finding[] {
        return this.findInParts(parts, this.nodeRules);
    }
    private findInParts(parts: InlinePart[], { scanner, always }: RuleGroup): Finding[] {
        // The first step: only the rules whose keyword is in the text go on to segments and regexps.
        const found = new Set(always);
        for (const { text, type } of parts) if (type === undefined) scanner.scan(text, found);
        if (found.size === 0) return [];
        const text = parts.map((part) => part.text).join("");
        const views = new Map<CharMap, InlineView>();
        // Dictionary order decides between findings at the same range.
        const findings = [...found]
            .sort((a, b) => a - b)
            .flatMap((index) => {
                const rule = this.rules[index];
                const view = views.get(rule.map) ?? this.inlineView(parts, rule);
                views.set(rule.map, view);
                return this.findRule(text, rule, view);
            });
        if (findings.length === 0) return [];
        // Keep distinct diagnostics, even when fixes overlap, but collapse duplicate dictionary entries.
        const seen = new Set<string>();
        return findings
            .sort((a, b) => a.range[0] - b.range[0] || b.range[1] - a.range[1])
            .filter((f) => {
                const key = JSON.stringify([f.range, f.message, f.expected, f.severity, f.suggestions]);
                if (seen.has(key)) return false;
                seen.add(key);
                return true;
            })
            .map((f) => (this.ids.has(f.ruleId) ? { ...f, message: `${f.message} (${f.ruleId})` } : f));
    }
    /** Find matches of all rules in a text written as the specs of rules with type. */
    findInSpec(text: string): Finding[] {
        const parts = splitInlineNodes(text, this.nodeTypes);
        let offset = 0;
        const findings = parts.flatMap((part) => {
            const start = offset;
            offset += part.text.length;
            if (part.type !== undefined) return [];
            return this.find(part.text).map((finding): Finding => ({
                ...finding,
                range: [start + finding.range[0], start + finding.range[1]]
            }));
        });
        return [...findings, ...this.findInline(parts)];
    }
    fix(text: string): string {
        return applyFixes(text, this.find(text));
    }
}
