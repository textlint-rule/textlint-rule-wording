import { readFileSync } from "node:fs";
import path from "node:path";
import os from "node:os";
import { parseDictionary } from "./dictionary-parser.js";
export { parseDictionary } from "./dictionary-parser.js";
import type { Dictionary, WordingOptions, WordingRule } from "./types.js";
import { validateOptions } from "./validation.js";
import { matchOptions } from "./engine.js";
export type * from "./types.js";

function expandHome(file: string): string {
    return file.replace(/^~(?=$|[/\\])/, os.homedir());
}

/** Load dictionaries in configured order. Each dictionary inherits only the caller's defaults. */
export function loadRules(options: WordingOptions, baseDirectory = process.cwd()): WordingRule[] {
    validateOptions(options);
    const defaults = matchOptions(options);
    const fromDictionary = (dictionary: Dictionary): WordingRule[] => {
        const effective = { ...defaults, ...matchOptions(dictionary) };
        return (dictionary.rules ?? []).map((rule) => ({ ...effective, ...rule }));
    };
    const fromFile = (file: string): WordingRule[] => {
        const absolute = path.resolve(baseDirectory, expandHome(file));
        try {
            return fromDictionary(parseDictionary(readFileSync(absolute, "utf8"), absolute));
        } catch (error) {
            throw new Error(`Cannot load ${absolute}: ${(error as Error).message}`, { cause: error });
        }
    };
    return [
        ...(options.rulePaths ?? []).flatMap(fromFile),
        ...(options.ruleContents ?? []).flatMap((content, i) =>
            fromDictionary(parseDictionary(content, `ruleContents[${i}]`))
        ),
        ...(options.rules ?? []).map((rule) => ({ ...defaults, ...rule }))
    ];
}
