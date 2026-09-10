import { readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import os from "node:os";
import { parseDocument } from "yaml";
import type { Dictionary, MatchOptions, WordingOptions, WordingRule } from "./types.js";
import { validateDictionary, validateOptions } from "./validation.js";
import { matchOptions } from "./engine.js";
export type * from "./types.js";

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

function expandHome(file: string): string {
    return file.replace(/^~(?=$|[/\\])/, os.homedir());
}

/** Imports inherit the importing dictionary's defaults, then override them locally. No process-wide cache. */
export function loadRules(options: WordingOptions, baseDirectory = process.cwd()): WordingRule[] {
    validateOptions(options);
    const defaults = matchOptions(options);
    const fromDictionary = (
        dictionary: Dictionary,
        directory: string,
        inherited: MatchOptions,
        stack: string[],
        disableImports = false
    ): WordingRule[] => {
        const effective = { ...inherited, ...matchOptions(dictionary) };
        const imported = disableImports
            ? []
            : (dictionary.imports ?? []).flatMap((entry) => {
                  const spec = typeof entry === "string" ? { path: entry } : entry;
                  const importedRules = fromFile(spec.path, directory, effective, stack, spec.disableImports);
                  const ignored = new Set(spec.ignoreRules ?? []);
                  return importedRules.filter((rule) => !rule.id || !ignored.has(rule.id));
              });
        return [...imported, ...(dictionary.rules ?? []).map((rule) => ({ ...effective, ...rule }))];
    };
    const fromFile = (
        file: string,
        directory: string,
        inherited: MatchOptions,
        stack: string[],
        disableImports = false
    ): WordingRule[] => {
        const absolute = path.resolve(directory, expandHome(file));
        try {
            const canonical = realpathSync(absolute);
            if (stack.includes(canonical))
                throw new Error(`Circular dictionary import: ${[...stack, canonical].join(" -> ")}`);
            const dictionary = parseDictionary(readFileSync(canonical, "utf8"), absolute);
            return fromDictionary(
                dictionary,
                path.dirname(canonical),
                inherited,
                [...stack, canonical],
                disableImports
            );
        } catch (error) {
            throw new Error(`Cannot load ${absolute}: ${(error as Error).message}`, { cause: error });
        }
    };
    return [
        ...(options.rulePaths ?? []).flatMap((file) => fromFile(file, baseDirectory, defaults, [])),
        ...(options.ruleContents ?? []).flatMap((content, i) =>
            fromDictionary(parseDictionary(content, `ruleContents[${i}]`), baseDirectory, defaults, [])
        ),
        ...(options.rules ?? []).map((rule) => ({ ...defaults, ...rule }))
    ];
}
