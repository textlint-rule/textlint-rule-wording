#!/usr/bin/env node
import { readFileSync } from "node:fs";
import path from "node:path";
import { WordingEngine } from "./engine.js";
import { loadRules } from "./dictionary.js";
import { validateMatchOptions } from "./validation.js";

const help = `Usage:
  wording segment <text> [--language ja] [--detail]
  wording check <dictionary.yml|dictionary.yaml|dictionary.json> [--language ja]
  wording --schema

segment: Print an array of Intl.Segmenter word segments as JSON.
  --language: BCP 47 language tag (default: ja), for example en or tr.
  --detail: Print segment text, UTF-16 index/end and isWordLike.
check: Load YAML/JSON dictionaries and imports, then verify every rule's specs.
  Does not modify documents. Prints rule and spec counts.
--schema: Print the JSON Schema for dictionaries (no dictionary required).
Use textlint / textlint --fix to check and fix documents.
`;

function main(args: string[]): void {
    if (args.length === 0 || args[0] === "--help" || args[0] === "-h") {
        process.stdout.write(help);
        return;
    }
    if (args[0] === "--schema" && args.length === 1) {
        process.stdout.write(readFileSync(path.join(__dirname, "../schema.json"), "utf8"));
        return;
    }
    const [command, value, ...flags] = args;
    if (!["segment", "check"].includes(command) || value === undefined)
        throw new Error("Expected segment <text> or check <dictionary>; see --help");
    let language = "ja";
    let detail = false;
    for (let i = 0; i < flags.length; i++) {
        if (flags[i] === "--language" && flags[i + 1]) {
            language = flags[++i];
        } else if (flags[i] === "--detail" && command === "segment") detail = true;
        else throw new Error(`Unknown or incomplete option: ${flags[i]}`);
    }
    validateMatchOptions({ language }, "wording");
    if (command === "segment") {
        const segments = [...new Intl.Segmenter(language, { granularity: "word" }).segment(value)];
        process.stdout.write(
            JSON.stringify(
                segments.map((s) =>
                    detail
                        ? {
                              segment: s.segment,
                              index: s.index,
                              end: s.index + s.segment.length,
                              isWordLike: s.isWordLike
                          }
                        : s.segment
                ),
                null,
                2
            ) + "\n"
        );
    } else {
        const rules = loadRules({ rulePaths: [value], language });
        new WordingEngine(rules);
        process.stdout.write(
            JSON.stringify(
                { rules: rules.length, specs: rules.reduce((count, rule) => count + (rule.specs?.length ?? 0), 0) },
                null,
                2
            ) + "\n"
        );
    }
}
try {
    main(process.argv.slice(2));
} catch (error) {
    console.error((error as Error).message);
    process.exitCode = 1;
}
