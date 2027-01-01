import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { build } from "esbuild";
import { loadRules, parseDictionary } from "../src/dictionary-browser.js";
import { loadRules as loadNodeRules } from "../src/dictionary.js";
import { WordingEngine } from "../src/engine.js";
import type { WordingOptions } from "../src/types.js";
import type { smoke } from "./browser/smoke.js";

test("browser dictionaries preserve languages, validation and embedded specs", () => {
    const options: WordingOptions = {
        language: "ja",
        ruleContents: [
            "version: 1\nlanguage: en\nrules:\n  - patterns: comp\n    expected: component\n    specs:\n      - input: comp\n        output: component",
            '{"version":1,"rules":[{"patterns":"猫","expected":"犬"}]}'
        ],
        rules: [{ language: "en", patterns: "colour", expected: "color" }]
    };
    assert.deepEqual(loadRules(options), loadNodeRules(options));
    assert.equal(new WordingEngine(loadRules(options)).fix("comp 猫 colour"), "component 犬 color");
    assert.throws(() => parseDictionary("version: 1\nversion: 1"), /duplicated mapping key/);
    assert.throws(
        () =>
            new WordingEngine(
                loadRules({
                    rules: [{ patterns: "comp", expected: "component", specs: [{ input: "comp", output: "wrong" }] }]
                })
            ).verifySpecs(),
        /specs/
    );
});

test("browser dictionaries reject file access instead of ignoring rules", () => {
    assert.throws(() => loadRules({ rulePaths: ["./wording.yml"] }), /rulePaths is unavailable in browsers/);
    assert.throws(
        () => loadRules({ ruleContents: ["version: 1\nimports: [./other.yml]"] }),
        /unknown property "imports"/
    );
});

test("standalone browser entry runs without polyfills", async () => {
    const result = await build({
        entryPoints: ["lib/browser.js"],
        bundle: true,
        platform: "browser",
        format: "iife",
        globalName: "wording",
        write: false
    });
    const context = vm.createContext({});
    vm.runInContext(result.outputFiles[0].text, context);
    assert.equal(
        vm.runInContext(
            `new wording.WordingEngine(wording.loadRules({
        ruleContents: ['version: 1\\nrules:\\n  - patterns: comp\\n    expected: component']
    })).fix("comp component")`,
            context
        ),
        "component component"
    );
});

test("published browser exports bundle and run with textlint without Node globals", async () => {
    const result = await build({
        absWorkingDir: path.resolve(import.meta.dirname, ".."),
        stdin: {
            contents: `
                import wording from "textlint-rule-wording";
                import explicitWording, { WordingEngine, loadRules } from "textlint-rule-wording/browser";
                import { loadRules as dictionaryLoadRules } from "textlint-rule-wording/dictionary";
                import { smoke as run } from "./test/browser/smoke.ts";
                export const smoke = (dictionary) => run(
                    { wording, explicitWording, WordingEngine, loadRules, dictionaryLoadRules }, dictionary
                );`,
            resolveDir: path.resolve(import.meta.dirname, "..")
        },
        bundle: true,
        platform: "browser",
        // @textlint/kernel 15.8's AST validator imports node:assert. The rule itself needs no polyfills.
        alias: { "node:assert": "assert" },
        inject: ["test/browser/process-shim.ts"],
        format: "iife",
        globalName: "browserTest",
        write: false,
        metafile: true
    });
    const inputs = Object.keys(result.metafile.inputs);
    assert.ok(inputs.includes("lib/browser.js"));
    assert.ok(inputs.includes("lib/dictionary-browser.js"));
    assert.ok(!inputs.includes("lib/dictionary.js"));
    const context = vm.createContext({ console, setTimeout, clearTimeout });
    vm.runInContext(result.outputFiles[0].text, context);
    const run: (dictionary: string) => ReturnType<typeof smoke> = vm.runInContext("browserTest.smoke", context);
    const actual = await run(fs.readFileSync("examples/js-primer.yml", "utf8"));
    assert.deepEqual(JSON.parse(JSON.stringify(actual)), {
        nodeGlobals: ["undefined", "undefined", "undefined"],
        browserExports: true,
        ranges: [
            [5, 9],
            [13, 15],
            [17, 21]
        ],
        suggestions: [
            { range: [13, 15], text: "適用" },
            { range: [13, 15], text: "対応" }
        ],
        output: "# 😀 component\n\n- 適応\n\nvery good",
        codeOutput: '```js\nconst s = "comp"; // component\n```',
        migratedOutput: "イベントリスナーとフィルタリング"
    });
});
