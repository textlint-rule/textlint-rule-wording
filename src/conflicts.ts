import { WordingEngine } from "./engine.js";
import type { Finding, WordingRule } from "./types.js";

/** One text can need several passes, but a dictionary that still changes it after this many never settles. */
const maxPasses = 10;
const list = <T>(value: T | T[] | undefined): T[] =>
    value === undefined ? [] : Array.isArray(value) ? value : [value];

/** Texts that the rules are known to match: their literals, and the inputs of their specs. */
function sampleTexts(rules: WordingRule[]): Set<string> {
    const texts = new Set<string>();
    for (const { patterns, specs } of rules) {
        for (const pattern of list(patterns)) {
            if (typeof pattern === "string") texts.add(pattern);
            else if ("literal" in pattern) texts.add(pattern.literal);
        }
        for (const { input } of specs ?? []) texts.add(input);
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
    for (const sample of sampleTexts(rules)) {
        const fixes = engine.find(sample).filter((finding) => finding.expected !== undefined);
        for (const [i, a] of fixes.entries()) {
            const b = fixes
                .slice(i + 1)
                .find((f) => f.range[0] === a.range[0] && f.range[1] === a.range[1] && f.expected !== a.expected);
            if (b) conflicts.add(`${describe(a)} conflicts with ${describe(b)}`);
        }
        let text = sample;
        for (let pass = 0; pass < maxPasses; pass++) {
            const fixed = engine.fix(text);
            if (fixed === text) break;
            text = fixed;
            // A correction that contains its own pattern can also grow the text quickly.
            if (pass === maxPasses - 1 || text.length > sample.length * 10 + 1000) {
                const ids = [...new Set(engine.find(text).map((finding) => finding.ruleId))].join(", ");
                conflicts.add(`Fixes never settle for ${JSON.stringify(sample)}: ${ids}`);
                break;
            }
        }
    }
    return [...conflicts];
}
