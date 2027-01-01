import { CORE_SCHEMA, load } from "js-yaml";
import type { Dictionary, WordingRule } from "./types.js";
import { validateDictionary } from "./validation.js";

export function parseDictionary(text: string, source = "dictionary"): Dictionary {
    try {
        // The core schema of YAML 1.2 keeps a date such as 2020-01-01 a string.
        const value: unknown = load(text, { schema: CORE_SCHEMA });
        validateDictionary(value, source);
        return value;
    } catch (error) {
        throw new Error(`${source}: ${(error as Error).message}`, { cause: error });
    }
}

/** Turn off rules by id. An unknown id is an error, so that a typo does not leave the rule on. */
export function removeDisabledRules(rules: WordingRule[], disabled: string[] = []): WordingRule[] {
    const unknown = disabled.filter((id) => !rules.some((rule) => rule.id === id));
    if (unknown.length > 0) throw new Error(`wording.disabledRules: unknown rule id: ${unknown.join(", ")}`);
    return rules.filter((rule) => rule.id === undefined || !disabled.includes(rule.id));
}
