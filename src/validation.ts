import type { Dictionary, MatchOptions, Patterns, WordingOptions, WordingRule } from "./types.js";

export function object(value: unknown, label: string): asserts value is Record<string, unknown> {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${label}: expected an object`);
}
export function keys(value: Record<string, unknown>, allowed: string[], label: string): void {
    for (const key of Object.keys(value)) {
        if (!allowed.includes(key)) throw new Error(`${label}: unknown property "${key}"`);
    }
}
export function string(value: unknown, label: string, empty = false): asserts value is string {
    if (typeof value !== "string" || (!empty && value.length === 0))
        throw new Error(`${label}: expected ${empty ? "a" : "a non-empty"} string`);
}
export function list(value: unknown, label: string): asserts value is unknown[] {
    if (!Array.isArray(value)) throw new Error(`${label}: expected an array`);
}
const matchKeys = ["language", "ignoreCase", "normalize", "whitespace"];
export function validateMatchOptions(value: MatchOptions, label: string): void {
    if (value.language !== undefined) {
        string(value.language, `${label}.language`);
        try {
            if (Intl.Segmenter.supportedLocalesOf([value.language]).length === 0) throw new Error("unsupported locale");
        } catch {
            throw new Error(`${label}.language: unsupported language tag "${value.language}"`);
        }
    }
    if (value.ignoreCase !== undefined && typeof value.ignoreCase !== "boolean")
        throw new Error(`${label}.ignoreCase: expected a boolean`);
    if (value.normalize !== undefined && ![false, "NFC", "NFKC"].includes(value.normalize))
        throw new Error(`${label}.normalize: expected false, NFC or NFKC`);
    if (value.whitespace !== undefined && !["exact", "flexible"].includes(value.whitespace))
        throw new Error(`${label}.whitespace: expected exact or flexible`);
}
export function validatePatterns(value: unknown, label: string): asserts value is Patterns {
    const patterns = Array.isArray(value) ? value : [value];
    if (patterns.length === 0) throw new Error(`${label}: expected at least one pattern`);
    patterns.forEach((p, i) => {
        const at = `${label}[${i}]`;
        if (typeof p === "string") return string(p, at);
        object(p, at);
        const kinds = ["literal", "regexp", "sequence"].filter((key) => key in p);
        if (kinds.length !== 1) throw new Error(`${at}: use exactly one of literal, regexp or sequence`);
        if ("literal" in p) {
            keys(p, ["literal", "boundary"], at);
            string(p.literal, `${at}.literal`);
        } else if ("regexp" in p) {
            keys(p, ["regexp", "flags", "boundary", "captureEmpty"], at);
            string(p.regexp, `${at}.regexp`);
            if (p.flags !== undefined) string(p.flags, `${at}.flags`, true);
            if (p.captureEmpty !== undefined && (!Number.isInteger(p.captureEmpty) || Number(p.captureEmpty) < 1))
                throw new Error(`${at}.captureEmpty: expected a positive capture index`);
        } else {
            keys(p, ["sequence", "separator"], at);
            if (p.separator !== undefined) string(p.separator, `${at}.separator`);
            if (typeof p.sequence === "string") {
                const parts = p.sequence.split((p.separator as string) ?? "|");
                parts.forEach((part) => string(part, `${at}.sequence token`));
            } else {
                list(p.sequence, `${at}.sequence`);
                if (p.sequence.length === 0) throw new Error(`${at}.sequence: expected at least one token`);
                const captures = new Set<string>();
                p.sequence.forEach((token, n) => {
                    const tokenAt = `${at}.sequence[${n}]`;
                    if (typeof token === "string") return string(token, tokenAt);
                    object(token, tokenAt);
                    keys(token, ["any", "regexp", "flags", "capture"], tokenAt);
                    if (
                        "any" in token
                            ? token.any !== true || "regexp" in token || "flags" in token
                            : typeof token.regexp !== "string"
                    )
                        throw new Error(`${tokenAt}: use any: true or regexp`);
                    if (token.regexp !== undefined) string(token.regexp, `${tokenAt}.regexp`);
                    if (token.flags !== undefined) string(token.flags, `${tokenAt}.flags`, true);
                    if (token.capture !== undefined) {
                        string(token.capture, `${tokenAt}.capture`);
                        if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(token.capture) || captures.has(token.capture))
                            throw new Error(`${tokenAt}.capture: invalid or duplicate capture name`);
                        captures.add(token.capture);
                    }
                });
            }
        }
        if (p.boundary !== undefined && p.boundary !== "word" && p.boundary !== "none")
            throw new Error(`${at}.boundary: expected word or none`);
    });
}
export function validateRule(value: unknown, label: string): asserts value is WordingRule {
    object(value, label);
    keys(
        value,
        [...matchKeys, "id", "description", "patterns", "expected", "message", "suggestions", "except", "specs"],
        label
    );
    validateMatchOptions(value, label);
    for (const field of ["id", "description", "message"])
        if (value[field] !== undefined) string(value[field], `${label}.${field}`);
    if (value.expected !== undefined) string(value.expected, `${label}.expected`, true);
    if (value.patterns !== undefined) validatePatterns(value.patterns, `${label}.patterns`);
    else string(value.expected, `${label}.expected (required when patterns is omitted)`);
    if (value.expected === undefined && value.message === undefined && value.suggestions === undefined)
        throw new Error(`${label}: provide message, expected or suggestions`);
    if (value.except !== undefined) validatePatterns(value.except, `${label}.except`);
    if (value.suggestions !== undefined) {
        list(value.suggestions, `${label}.suggestions`);
        if (value.suggestions.length === 0) throw new Error(`${label}.suggestions: expected at least one suggestion`);
        value.suggestions.forEach((s) => {
            if (typeof s === "string") return;
            object(s, `${label}.suggestions`);
            keys(s, ["text", "message"], `${label}.suggestions`);
            string(s.text, `${label}.suggestions.text`, true);
            string(s.message, `${label}.suggestions.message`);
        });
    }
    if (value.specs !== undefined) {
        list(value.specs, `${label}.specs`);
        value.specs.forEach((s) => {
            object(s, `${label}.specs`);
            keys(s, ["from", "to", "errors", "suggestions"], `${label}.specs`);
            string(s.from, `${label}.specs.from`, true);
            if (s.to !== undefined) string(s.to, `${label}.specs.to`, true);
            if (s.errors !== undefined && (!Number.isInteger(s.errors) || Number(s.errors) < 0))
                throw new Error(`${label}.specs.errors: expected a non-negative integer`);
            if (s.suggestions !== undefined) {
                list(s.suggestions, `${label}.specs.suggestions`);
                s.suggestions.forEach((item) => string(item, `${label}.specs.suggestions`, true));
            }
            if (s.to === undefined && s.errors === undefined && s.suggestions === undefined)
                throw new Error(`${label}.specs: provide to, errors or suggestions`);
            if (value.expected === undefined && s.errors === undefined && s.suggestions === undefined)
                throw new Error(`${label}.specs: report-only rules require errors or suggestions assertions`);
        });
    }
}
export function validateDictionary(value: unknown, label: string): asserts value is Dictionary {
    object(value, label);
    keys(value, [...matchKeys, "version", "imports", "rules"], label);
    if (value.version !== 1) throw new Error(`${label}.version: expected 1`);
    validateMatchOptions(value, label);
    if (value.rules !== undefined) {
        list(value.rules, `${label}.rules`);
        value.rules.forEach((r, i) => validateRule(r, `${label}.rules[${i}]`));
    }
    if (value.imports !== undefined) {
        list(value.imports, `${label}.imports`);
        value.imports.forEach((entry) => {
            if (typeof entry === "string") return string(entry, `${label}.imports`);
            object(entry, `${label}.imports`);
            keys(entry, ["path", "ignoreRules", "disableImports"], `${label}.imports`);
            string(entry.path, `${label}.imports.path`);
            if (entry.disableImports !== undefined && typeof entry.disableImports !== "boolean")
                throw new Error(`${label}.imports.disableImports: expected a boolean`);
            if (entry.ignoreRules !== undefined) {
                list(entry.ignoreRules, `${label}.imports.ignoreRules`);
                entry.ignoreRules.forEach((id) => string(id, `${label}.imports.ignoreRules`));
            }
        });
    }
}
export function validateOptions(value: unknown): asserts value is WordingOptions {
    object(value, "wording");
    keys(
        value,
        [
            ...matchKeys,
            "rules",
            "rulePaths",
            "ruleContents",
            "checkLink",
            "checkBlockQuote",
            "checkEmphasis",
            "checkHeader",
            "checkParagraph",
            "checkCodeComment",
            "debug"
        ],
        "wording"
    );
    validateMatchOptions(value, "wording");
    for (const field of ["rulePaths", "ruleContents", "checkCodeComment"]) {
        if (value[field] !== undefined) {
            list(value[field], `wording.${field}`);
            value[field].forEach((v) => string(v, `wording.${field}`));
        }
    }
    for (const field of ["checkLink", "checkBlockQuote", "checkEmphasis", "checkHeader", "checkParagraph", "debug"]) {
        if (value[field] !== undefined && typeof value[field] !== "boolean")
            throw new Error(`wording.${field}: expected a boolean`);
    }
    if (value.rules !== undefined) {
        list(value.rules, "wording.rules");
        value.rules.forEach((r, i) => validateRule(r, `wording.rules[${i}]`));
    }
    if (value.rules === undefined && value.rulePaths === undefined && value.ruleContents === undefined)
        throw new Error("wording: provide rules, rulePaths or ruleContents");
}
