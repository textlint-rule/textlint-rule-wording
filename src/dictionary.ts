import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import os from "node:os";
import { parseDictionary, removeDisabledRules } from "./dictionary-parser.js";
export { parseDictionary } from "./dictionary-parser.js";
import type { Dictionary, WordingOptions, WordingRule } from "./types.js";
import { validateOptions } from "./validation.js";
import { matchOptions } from "./engine.js";
export type * from "./types.js";

function expandHome(file: string): string {
    return file.replace(/^~(?=$|[/\\])/, os.homedir());
}

const resolveRulePath = (file: string, baseDirectory: string) => path.resolve(baseDirectory, expandHome(file));

/** Identify the contents of the dictionary files without reading them. undefined if a file cannot be read. */
export function ruleFileVersions(options: WordingOptions, baseDirectory = process.cwd()): string[] | undefined {
    try {
        return (options.rulePaths ?? []).map((file) => {
            const { dev, ino, size, mtimeNs, ctimeNs } = statSync(resolveRulePath(file, baseDirectory), {
                bigint: true
            });
            return [dev, ino, size, mtimeNs, ctimeNs].join(":");
        });
    } catch {
        // loadRules reports the error with the path.
        return undefined;
    }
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
        const absolute = resolveRulePath(file, baseDirectory);
        try {
            return fromDictionary(parseDictionary(readFileSync(absolute, "utf8"), absolute));
        } catch (error) {
            throw new Error(`Cannot load ${absolute}: ${(error as Error).message}`, { cause: error });
        }
    };
    const rules = [
        ...(options.rulePaths ?? []).flatMap(fromFile),
        ...(options.ruleContents ?? []).flatMap((content, i) =>
            fromDictionary(parseDictionary(content, `ruleContents[${i}]`))
        ),
        ...(options.rules ?? []).map((rule) => ({ ...defaults, ...rule }))
    ];
    return removeDisabledRules(rules, options.disabledRules);
}
