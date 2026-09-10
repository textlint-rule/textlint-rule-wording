import { parseDocument } from "yaml";
import type { Dictionary } from "./types.js";
import { validateDictionary } from "./validation.js";

export function parseDictionary(text: string, source = "dictionary"): Dictionary {
    try {
        const document = parseDocument(text, { uniqueKeys: true });
        if (document.errors.length > 0) throw document.errors[0];
        const value: unknown = document.toJS({ maxAliasCount: 100 });
        validateDictionary(value, source);
        return value;
    } catch (error) {
        throw new Error(`${source}: ${(error as Error).message}`, { cause: error });
    }
}
