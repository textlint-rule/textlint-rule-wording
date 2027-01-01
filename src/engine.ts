import type { Finding, MatchOptions, Pattern, Patterns, TokenPattern, WordingRule } from "./types.js";
import { validateMatchOptions, validateRule } from "./validation.js";
export type * from "./types.js";

type Options = Required<MatchOptions>;
type Match = {
    start: number;
    end: number;
    captures: (string | undefined)[];
    groups: Record<string, string | undefined>;
};
type Token = { text: string; index: number; end: number };
type View = { text: string; offsets: Map<number, number>; boundaries: Set<number>; tokens: Token[] };
/** Segmenting text is the most expensive step, so get() runs it only once a pattern can match. */
type LazyView = { get(): View; mayContain(needle: string): boolean };
type Matcher = (text: string, view: LazyView) => Match[];
type CompiledRule = { raw: WordingRule; id: string; options: Options; patterns: Matcher[]; except: Matcher[] };
const defaults: Options = { language: "ja", ignoreCase: false, normalize: "NFC", whitespace: "exact" };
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
    if (options.whitespace === "flexible") value = value.replace(/[^\S\r\n]+/gu, " ");
    return value;
}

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
            // A flexible space can stand for any horizontal whitespace run; never a line break.
            if (options.whitespace === "flexible" && chunk === " " && (tokenText || normalized).endsWith(" ")) {
                offsets.set(tokenStart + tokenText.length, token.index + g.index + g.segment.length);
                continue;
            }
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

function compilePattern(pattern: Pattern, options: Options): Matcher {
    if (typeof pattern === "string" || "literal" in pattern) {
        const literal = typeof pattern === "string" ? pattern : pattern.literal;
        const wordBoundary = typeof pattern === "string" || pattern.boundary !== "none";
        const needle = transform(literal, options);
        if (!needle) throw new Error("literal: normalization produced an empty pattern");
        return (_text, lazyView) => {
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
    }
    if ("regexp" in pattern) {
        const regexp = compileRegExp(pattern.regexp, pattern.flags);
        if (regexp.test("")) throw new Error("regexp: patterns matching empty text are not supported");
        return (text, lazyView) => {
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
    return (_text, lazyView) => {
        if (!needles.every((needle) => lazyView.mayContain(needle))) return [];
        const view = lazyView.get();
        const matches: Match[] = [];
        for (let start = 0; start <= view.tokens.length - sequence.length; start++) {
            const found = emptyMatch(view.tokens[start].index, view.tokens[start + sequence.length - 1].end);
            let valid = true;
            for (let i = 0; i < sequence.length; i++) {
                const patternToken = sequence[i];
                const actual = view.tokens[start + i].text;
                if (typeof patternToken === "string") {
                    if (transform(actual, options) !== transform(patternToken, options)) {
                        valid = false;
                        break;
                    }
                } else {
                    if (tests[i] && !tests[i]!.test(actual)) {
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
    private readonly rules: CompiledRule[];
    private readonly segmenters = new Map<string, { words: Intl.Segmenter; graphemes: Intl.Segmenter }>();
    constructor(rules: WordingRule[], options: MatchOptions = {}) {
        if (typeof Intl.Segmenter !== "function")
            throw new Error("wording requires Intl.Segmenter (Node.js 22 or later with full ICU)");
        validateMatchOptions(options, "wording");
        if (!Array.isArray(rules)) throw new Error("wording.rules: expected an array");
        const ids = new Set<string>();
        this.rules = rules.map((raw, i) => {
            const id = raw?.id ?? `rule-${i + 1}`;
            validateRule(raw, id);
            if (raw.id && ids.has(raw.id)) throw new Error(`Duplicate rule id: ${raw.id}`);
            if (raw.id) ids.add(raw.id);
            const canonical = raw.patterns === undefined ? { ignoreCase: true, normalize: "NFKC" as const } : {};
            const effective = { ...defaults, ...canonical, ...matchOptions(options), ...matchOptions(raw) };
            try {
                return {
                    raw,
                    id,
                    options: effective,
                    patterns: patternsArray(raw.patterns ?? raw.expected!).map((p) => compilePattern(p, effective)),
                    except:
                        raw.except === undefined
                            ? []
                            : patternsArray(raw.except).map((p) => compilePattern(p, effective))
                };
            } catch (error) {
                throw new Error(`${id}: ${(error as Error).message}`, { cause: error });
            }
        });
        for (const rule of this.rules) this.verifySpecs(rule);
    }
    private view(text: string, options: Options): LazyView {
        let view: View | undefined;
        let transformed: string | undefined;
        return {
            get: () => (view ??= this.createView(text, options)),
            mayContain: (needle) => {
                transformed ??= transform(text, options);
                // The lowercase of Σ depends on its place in the word, so only the segmented view is accurate.
                return transformed.includes(needle) || (options.ignoreCase && /[Σσς]/u.test(text));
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
    private findRule(text: string, rule: CompiledRule, view: LazyView): Finding[] {
        const matches = rule.patterns.flatMap((p) => p(text, view)).sort((a, b) => a.start - b.start || b.end - a.end);
        if (matches.length === 0) return [];
        const except = rule.except.flatMap((p) => p(text, view));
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
            const message = rule.raw.message
                ? expand(rule.raw.message, text, match)
                : expected !== undefined
                  ? `${actual} => ${expected}`
                  : `Review wording: ${actual}`;
            findings.push({
                ruleId: rule.id,
                range: [match.start, match.end],
                actual,
                message,
                ...(expected !== undefined ? { expected } : {}),
                suggestions
            });
        }
        return findings;
    }
    private verifySpecs(rule: CompiledRule): void {
        for (const [i, spec] of (rule.raw.specs ?? []).entries()) {
            const findings = this.findRule(spec.from, rule, this.view(spec.from, rule.options));
            const output = applyFixes(spec.from, findings);
            const suggestions = findings.flatMap((f) => f.suggestions.map((s) => s.text));
            if (
                (spec.to !== undefined && spec.to !== output) ||
                (spec.errors !== undefined && spec.errors !== findings.length) ||
                (spec.suggestions !== undefined && JSON.stringify(spec.suggestions) !== JSON.stringify(suggestions))
            ) {
                throw new Error(
                    `${rule.id} specs[${i}] failed for ${JSON.stringify(spec.from)}: ${JSON.stringify({ output, errors: findings.length, suggestions })}`
                );
            }
        }
    }
    find(text: string): Finding[] {
        const views = new Map<string, LazyView>();
        const findings: Finding[] = [];
        for (const rule of this.rules) {
            const key = JSON.stringify(rule.options);
            let view = views.get(key);
            if (!view) {
                view = this.view(text, rule.options);
                views.set(key, view);
            }
            findings.push(...this.findRule(text, rule, view));
        }
        // Keep distinct diagnostics, even when fixes overlap, but collapse duplicate dictionary entries.
        const seen = new Set<string>();
        return findings
            .sort((a, b) => a.range[0] - b.range[0] || b.range[1] - a.range[1])
            .filter((f) => {
                const key = JSON.stringify([f.range, f.message, f.expected, f.suggestions]);
                if (seen.has(key)) return false;
                seen.add(key);
                return true;
            });
    }
    fix(text: string): string {
        return applyFixes(text, this.find(text));
    }
}
