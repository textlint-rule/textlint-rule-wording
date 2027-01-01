import { TextlintKernel } from "@textlint/kernel";
import markdown from "@textlint/textlint-plugin-markdown";
import type * as Browser from "../../src/browser.js";
import type { WordingOptions } from "../../src/types.js";

export interface BrowserAPI {
    wording: typeof Browser.default;
    explicitWording: typeof Browser.default;
    WordingEngine: typeof Browser.WordingEngine;
    loadRules: typeof Browser.loadRules;
    dictionaryLoadRules: typeof Browser.loadRules;
}

export async function smoke(
    { wording, explicitWording, WordingEngine, loadRules, dictionaryLoadRules }: BrowserAPI,
    jsPrimerDictionary: string
) {
    const options: WordingOptions = {
        language: "ja",
        ruleContents: ["version: 1\nlanguage: en\nrules:\n  - patterns: comp\n    expected: component"],
        rules: [
            { patterns: "適応", suggestions: ["適用", "対応"] },
            { patterns: "very", message: "Explain the degree." }
        ],
        checkCodeComment: ["js"]
    };
    const kernel = new TextlintKernel();
    const config = {
        ext: ".md",
        plugins: [{ pluginId: "markdown", plugin: markdown.default }],
        rules: [{ ruleId: "wording", rule: wording, options }]
    };
    const input = "# 😀 comp\n\n- 適応\n\nvery good";
    const lint = await kernel.lintText(input, config);
    const fixed = await kernel.fixText(input, config);
    const code = await kernel.fixText('```js\nconst s = "comp"; // comp\n```', config);
    const migrated = new WordingEngine(loadRules({ ruleContents: [jsPrimerDictionary] }));
    return {
        nodeGlobals: ["process", "Buffer", "require"].map((name) => typeof Reflect.get(globalThis, name)),
        browserExports: wording === explicitWording && loadRules === dictionaryLoadRules,
        ranges: lint.messages.map((message) => message.range),
        suggestions: lint.messages[1].suggestions?.map((suggestion) => suggestion.fix),
        output: fixed.output,
        codeOutput: code.output,
        migratedOutput: migrated.fix("イベントハンドラーとフィルタリング")
    };
}
