import type {
    Boundary,
    Finding,
    InlinePart,
    MatchOptions,
    Pattern,
    Patterns,
    TokenPattern,
    WordingRule
} from "./types.js";
import { KeywordScanner, requiredLiterals } from "./keyword-scan.js";
import { validateMatchOptions, validateRule } from "./validation.js";
export type * from "./types.js";

type Options = Required<MatchOptions>;
type Match = {
    start: number;
    end: number;
    captures: (string | undefined)[];
    groups: Record<string, string | undefined>;
};
/** code is set only for an inline code, whose text includes the markup around it. */
type Token = { text: string; index: number; end: number; code?: string };
type View = { text: string; offsets: Map<number, number>; boundaries: Set<number>; tokens: Token[] };
/** Segmenting text is the most expensive step, so get() runs it only once a pattern can match. */
type LazyView = { get(): View; mayContain(needle: string): boolean };
type Matcher = (text: string, view: LazyView) => Match[];
type PlacedPart = InlinePart & { index: number };
type InlineView = { parts: PlacedPart[]; views: LazyView[]; tokens(): Token[] };
type CompiledPattern = ({ text: Matcher } | { inline: (view: InlineView) => Match[] }) & {
    /** A text without any of these cannot match. undefined if the pattern has to be tested on every text. */
    keywords?: string[];
    /** True if the pattern reads the original text, not the normalized one. */
    original?: boolean;
};
/** Rules with the same options see the same transformed text, so one scan finds the keywords of them all. */
type RuleGroup = {
    options: Options;
    usesCode: boolean;
    /** Indexes of all rules, and of the rules that no keyword can rule out. */
    all: number[];
    always: number[];
    normalized: KeywordScanner;
    original: KeywordScanner;
};
type CompiledRule = {
    raw: WordingRule;
    id: string;
    options: Options;
    patterns: CompiledPattern[];
    except: CompiledPattern[];
    usesCode: boolean;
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

function transform(text: string, options: Options): string {
    let value = options.normalize ? text.normalize(options.normalize) : text;
    if (options.ignoreCase) value = value.toLocaleLowerCase(options.language);
    return value;
}

/** The lowercase of Σ depends on its place in the word, so only the segmented view is accurate. */
const hasContextualCase = (text: string, options: Options) => options.ignoreCase && /[Σσς]/u.test(text);

/** The transformed view retains UTF-16 offsets in the original text, including NFKC expansions. */
function makeView(text: string, options: Options, segmenter: Intl.Segmenter, graphemes: Intl.Segmenter): View {
    const tokens = [...segmenter.segment(text)].map((s) => ({
        text: s.segment,
        index: s.index,
        end: s.index + s.segment.length
    }));
    const boundaries = new Set(tokens.flatMap((t) => [t.index, t.end]));
    const offsets = new Map<number, number>([[0, 0]]);
    let normalized = "";
    for (const token of tokens) {
        let tokenText = "";
        const tokenStart = normalized.length;
        for (const g of graphemes.segment(token.text)) {
            const chunk = transform(g.segment, options);
            offsets.set(tokenStart + tokenText.length, token.index + g.index);
            tokenText += chunk;
            offsets.set(tokenStart + tokenText.length, token.index + g.index + g.segment.length);
        }
        // Case conversion of a whole word preserves context (e.g. final Greek sigma).
        const whole = transform(token.text, options);
        normalized += whole.length === tokenText.length ? whole : tokenText;
    }
    return { text: normalized, offsets, boundaries, tokens };
}

function compileRegExp(source: string, flags = "", full = false): RegExp {
    if (/[gy]/.test(flags)) throw new Error("regexp flags: g and y are managed by wording; omit them");
    const result = new RegExp(
        full ? `^(?:${source})$` : source,
        flags.includes("u") || flags.includes("v") ? flags : `${flags}u`
    );
    return full ? result : new RegExp(result.source, `${result.flags}g`);
}

const isCodeToken = (token: TokenPattern): boolean => typeof token !== "string" && token.type === "Code";

function compilePattern(pattern: Pattern, options: Options, defaultBoundary: Boundary = "word"): CompiledPattern {
    if (typeof pattern === "string" || "literal" in pattern) {
        const literal = typeof pattern === "string" ? pattern : pattern.literal;
        const boundary = typeof pattern === "string" ? undefined : pattern.boundary;
        const wordBoundary = (boundary ?? defaultBoundary) === "word";
        const needle = transform(literal, options);
        if (!needle) throw new Error("literal: normalization produced an empty pattern");
        const matcher: Matcher = (_text, lazyView) => {
            if (!lazyView.mayContain(needle)) return [];
            const view = lazyView.get();
            const results: Match[] = [];
            for (let index = view.text.indexOf(needle); index !== -1; index = view.text.indexOf(needle, index + 1)) {
                const start = view.offsets.get(index);
                const end = view.offsets.get(index + needle.length);
                if (start === undefined || end === undefined || end <= start) continue;
                if (wordBoundary && (!view.boundaries.has(start) || !view.boundaries.has(end))) continue;
                results.push(emptyMatch(start, end));
            }
            return results;
        };
        return { text: matcher, keywords: [needle] };
    }
    if ("regexp" in pattern) {
        const regexp = compileRegExp(pattern.regexp, pattern.flags);
        if (regexp.test("")) throw new Error("regexp: patterns matching empty text are not supported");
        const matcher: Matcher = (text, lazyView) => {
            regexp.lastIndex = 0;
            const results: Match[] = [];
            for (const match of text.matchAll(regexp)) {
                if (!match[0]) throw new Error("regexp: zero-width matches are not supported");
                const start = match.index!;
                const end = start + match[0].length;
                if (pattern.boundary === "word") {
                    const { boundaries } = lazyView.get();
                    if (!boundaries.has(start) || !boundaries.has(end)) continue;
                }
                results.push({ start, end, captures: match.slice(1), groups: match.groups ?? {} });
            }
            return results;
        };
        return { text: matcher, keywords: requiredLiterals(regexp.source, regexp.flags), original: true };
    }
    const sequence: TokenPattern[] =
        typeof pattern.sequence === "string" ? pattern.sequence.split(pattern.separator ?? "|") : pattern.sequence;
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
                const { text: actual, code } = tokens[start + i];
                // An inline code matches only type: Code, and type: Code matches nothing else.
                if (isCodeToken(patternToken) !== (code !== undefined)) {
                    valid = false;
                    break;
                }
                if (typeof patternToken === "string") {
                    if (transform(actual, options) !== transform(patternToken, options)) {
                        valid = false;
                        break;
                    }
                } else {
                    if (tests[i] && !tests[i]!.test(code ?? actual)) {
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
    const codeTests = sequence.flatMap((token, i) => (isCodeToken(token) ? [tests[i]] : []));
    if (codeTests.length > 0) {
        return {
            keywords,
            inline: ({ parts, views, tokens }) => {
                const hasCode = (test?: RegExp) =>
                    parts.some(({ code }) => code !== undefined && (!test || test.test(code)));
                const possible =
                    codeTests.every(hasCode) &&
                    needles.every((needle) => views.some((view) => view.mayContain(needle)));
                return possible ? matchTokens(tokens()) : [];
            }
        };
    }
    return {
        keywords,
        text: (_text, lazyView) =>
            needles.every((needle) => lazyView.mayContain(needle)) ? matchTokens(lazyView.get().tokens) : []
    };
}

/** Split a spec at inline code (equal runs of backticks) without a Markdown parser. */
function splitInlineCode(text: string): InlinePart[] {
    const parts: InlinePart[] = [];
    let end = 0;
    for (const match of text.matchAll(/(?<!`)(`+)(?!`)(.+?)(?<!`)\1(?!`)/gsu)) {
        if (match.index > end) parts.push({ text: text.slice(end, match.index) });
        // As in Markdown, one space on both sides is not part of the code.
        parts.push({ text: match[0], code: match[2].replace(/^ (.*[^ ].*) $/su, "$1") });
        end = match.index + match[0].length;
    }
    if (end < text.length) parts.push({ text: text.slice(end) });
    return parts;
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
    /** True when a rule has type: Code, so callers need to call findInline too. */
    readonly usesCode: boolean;
    private readonly rules: CompiledRule[];
    /** The ids written in the dictionary, without the generated ones. */
    private readonly ids = new Set<string>();
    private readonly groups: RuleGroup[];
    private readonly segmenters = new Map<string, { words: Intl.Segmenter; graphemes: Intl.Segmenter }>();
    constructor(rules: WordingRule[], options: MatchOptions = {}) {
        if (typeof Intl.Segmenter !== "function")
            throw new Error("wording requires Intl.Segmenter (Node.js 22 or later with full ICU)");
        validateMatchOptions(options, "wording");
        if (!Array.isArray(rules)) throw new Error("wording.rules: expected an array");
        this.rules = rules.map((raw, i) => {
            const id = raw?.id ?? `rule-${i + 1}`;
            validateRule(raw, id);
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
                const usesCode = [...patterns, ...except].some((p) => "inline" in p);
                return { raw, id, options: effective, patterns, except, usesCode };
            } catch (error) {
                throw new Error(`${id}: ${(error as Error).message}`, { cause: error });
            }
        });
        this.usesCode = this.rules.some((rule) => rule.usesCode);
        const groups = new Map<string, RuleGroup>();
        for (const [i, { options, usesCode, patterns }] of this.rules.entries()) {
            const key = JSON.stringify([options, usesCode]);
            const group = groups.get(key) ?? {
                options,
                usesCode,
                all: [],
                always: [],
                normalized: new KeywordScanner(),
                original: new KeywordScanner()
            };
            groups.set(key, group);
            group.all.push(i);
            if (patterns.some((p) => !p.keywords)) group.always.push(i);
            else {
                for (const { keywords, original } of patterns)
                    for (const keyword of keywords!) (original ? group.original : group.normalized).add(keyword, i);
            }
        }
        this.groups = [...groups.values()];
    }
    private view(text: string, options: Options): LazyView {
        let view: View | undefined;
        let transformed: string | undefined;
        return {
            get: () => (view ??= this.createView(text, options)),
            mayContain: (needle) => {
                transformed ??= transform(text, options);
                return transformed.includes(needle) || hasContextualCase(text, options);
            }
        };
    }
    private createView(text: string, options: Options): View {
        let segmenters = this.segmenters.get(options.language);
        if (!segmenters) {
            segmenters = {
                words: new Intl.Segmenter(options.language, { granularity: "word" }),
                graphemes: new Intl.Segmenter(options.language, { granularity: "grapheme" })
            };
            this.segmenters.set(options.language, segmenters);
        }
        return makeView(text, options, segmenters.words, segmenters.graphemes);
    }
    private inlineView(parts: InlinePart[], options: Options): InlineView {
        let index = 0;
        const placed = parts.map((part): PlacedPart => {
            const start = index;
            index += part.text.length;
            return { ...part, index: start };
        });
        const views = placed.map((part) => this.view(part.code === undefined ? part.text : "", options));
        let tokens: Token[] | undefined;
        return {
            parts: placed,
            views,
            tokens: () =>
                (tokens ??= placed.flatMap(({ text, code, index }, i) =>
                    code === undefined
                        ? views[i]
                              .get()
                              .tokens.map((t) => ({ text: t.text, index: index + t.index, end: index + t.end }))
                        : [{ text, code, index, end: index + text.length }]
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
            for (const [i, { text, code, index }] of view.parts.entries()) {
                if (code !== undefined) continue;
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
                this.inlineView(rule.usesCode ? splitInlineCode(spec.input) : [{ text: spec.input }], rule.options)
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
    /** Find matches of the rules without type: Code in one text. */
    find(text: string): Finding[] {
        return this.findInParts([{ text }], false);
    }
    /** Find matches of the rules with type: Code. Ranges are offsets in the joined text of the parts. */
    findInline(parts: InlinePart[]): Finding[] {
        return this.findInParts(parts, true);
    }
    /** The first step of matching: only the rules whose keyword is in the text go on to segments and regexps. */
    private selectRules(
        parts: InlinePart[],
        { options, all, always, normalized, original }: RuleGroup
    ): Iterable<number> {
        const found = new Set(always);
        for (const { text, code } of parts) {
            if (code !== undefined) continue;
            if (hasContextualCase(text, options)) return all;
            normalized.scan(transform(text, options), found);
            original.scan(text, found);
        }
        return found;
    }
    private findInParts(parts: InlinePart[], usesCode: boolean): Finding[] {
        const text = parts.map((part) => part.text).join("");
        const candidates: { index: number; view: InlineView }[] = [];
        for (const group of this.groups) {
            if (group.usesCode !== usesCode) continue;
            const view = this.inlineView(parts, group.options);
            for (const index of this.selectRules(parts, group)) candidates.push({ index, view });
        }
        // Dictionary order decides between findings at the same range.
        candidates.sort((a, b) => a.index - b.index);
        const findings = candidates.flatMap(({ index, view }) => this.findRule(text, this.rules[index], view));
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
    fix(text: string): string {
        return applyFixes(text, this.find(text));
    }
}
