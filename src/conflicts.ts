import { applyFixes, WordingEngine } from "./engine.js";
import type { Finding, Pattern, WordingRule } from "./types.js";

/** One text can need several passes, but a dictionary that still changes it after this many never settles. */
const maxPasses = 10;
const list = <T>(value: T | T[] | undefined): T[] =>
    value === undefined ? [] : Array.isArray(value) ? value : [value];

const usesNodes = (pattern: Pattern) =>
    typeof pattern !== "string" &&
    "sequence" in pattern &&
    pattern.sequence.some((token) => typeof token !== "string" && token.type !== undefined);

/**
 * Texts that the rules are known to match: their literals, and the inputs of their specs.
 * The value is true if the text has to be read with the notations of nodes, such as `code`.
 */
function sampleTexts(rules: WordingRule[]): Map<string, boolean> {
    const texts = new Map<string, boolean>();
    for (const { patterns, except, specs } of rules) {
        const hasNodes = [...list(patterns), ...list(except)].some(usesNodes);
        for (const pattern of list(patterns)) {
            if (typeof pattern === "string") texts.set(pattern, false);
            else if ("literal" in pattern) texts.set(pattern.literal, false);
        }
        for (const { input } of specs ?? []) texts.set(input, hasNodes);
    }
    return texts;
}

const describe = ({ ruleId, actual, expected }: Finding) =>
    `${ruleId} (${JSON.stringify(actual)} => ${JSON.stringify(expected)})`;

/**
 * Find rules that correct the same text differently, and corrections that undo each other.
 * Each rule can pass its own specs and still conflict with another one, so this runs all rules together.
 */
export function findConflicts(rules: WordingRule[]): string[] {
    const engine = new WordingEngine(rules);
    const conflicts = new Set<string>();
    for (const [sample, hasNodes] of sampleTexts(rules)) {
        const find = (text: string) => (hasNodes ? engine.findInSpec(text) : engine.find(text));
        const fixes = find(sample).filter((finding) => finding.expected !== undefined);
        for (const [i, a] of fixes.entries()) {
            const b = fixes
                .slice(i + 1)
                .find((f) => f.range[0] === a.range[0] && f.range[1] === a.range[1] && f.expected !== a.expected);
            if (b) conflicts.add(`${describe(a)} conflicts with ${describe(b)}`);
        }
        let text = sample;
        for (let pass = 0; pass < maxPasses; pass++) {
            const fixed = applyFixes(text, find(text));
            if (fixed === text) break;
            text = fixed;
            // A correction that contains its own pattern can also grow the text quickly.
            if (pass === maxPasses - 1 || text.length > sample.length * 10 + 1000) {
                const ids = [...new Set(find(text).map((finding) => finding.ruleId))].join(", ");
                conflicts.add(`Fixes never settle for ${JSON.stringify(sample)}: ${ids}`);
                break;
            }
        }
    }
    return [...conflicts];
}
