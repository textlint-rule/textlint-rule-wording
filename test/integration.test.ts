import { test } from "node:test";
import assert from "node:assert/strict";
import { TextlintKernel } from "@textlint/kernel";
import type { TextlintRuleOptions } from "@textlint/types";
import markdown from "@textlint/textlint-plugin-markdown";
import rule from "../src/index.js";
import type { WordingOptions } from "../src/types.js";

// textlint-tester does not assert severity; keep this kernel-level check.
test("textlint severity stays a textlint setting", async () => {
    const result = await new TextlintKernel().lintText("comp", {
        ext: ".md",
        plugins: [{ pluginId: "markdown", plugin: markdown }],
        rules: [
            {
                ruleId: "wording",
                rule,
                options: {
                    rules: [{ patterns: "comp", message: "review" }],
                    severity: "warning"
                } satisfies TextlintRuleOptions<WordingOptions>
            }
        ]
    });
    assert.equal(result.messages[0].severity, 1);
});
