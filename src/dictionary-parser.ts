import { CORE_SCHEMA, load } from "js-yaml";
import type { Dictionary } from "./types.js";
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
