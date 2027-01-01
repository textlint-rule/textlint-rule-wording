import { parseDictionary, removeDisabledRules } from "./dictionary-parser.js";
import { matchOptions } from "./engine.js";
import { validateOptions } from "./validation.js";
import type { WordingOptions, WordingRule } from "./types.js";
export { parseDictionary } from "./dictionary-parser.js";
export type * from "./types.js";

/** Browser callers provide dictionaries as strings or rule arrays; no file or network access. */
export function loadRules(options: WordingOptions): WordingRule[] {
    validateOptions(options);
    if (options.rulePaths?.length) {
        throw new Error("wording: rulePaths is unavailable in browsers; pass rules or ruleContents instead");
    }
    const defaults = matchOptions(options);
    const rules = [
        ...(options.ruleContents ?? []).flatMap((content, i) => {
            const dictionary = parseDictionary(content, `ruleContents[${i}]`);
            const effective = { ...defaults, ...matchOptions(dictionary) };
            return (dictionary.rules ?? []).map((rule) => ({ ...effective, ...rule }));
        }),
        ...(options.rules ?? []).map((rule) => ({ ...defaults, ...rule }))
    ];
    return removeDisabledRules(rules, options.disabledRules);
}
