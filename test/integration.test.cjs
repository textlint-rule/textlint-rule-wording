const { test } = require("node:test");
const assert = require("node:assert/strict");
const { TextlintKernel } = require("@textlint/kernel");
const rule = require("../lib/index.js");
const markdown = require("@textlint/textlint-plugin-markdown").default;
const plain = require("@textlint/textlint-plugin-text").default;
const kernel = new TextlintKernel();
const options = (rules, extra = {}, ext = ".md") => ({
    ext,
    plugins: [{ pluginId: ext === ".md" ? "markdown" : "text", plugin: ext === ".md" ? markdown : plain }],
    rules: [{ ruleId: "wording", rule, options: { rules, ...extra } }]
});

// textlint-tester does not assert severity; keep this kernel-level check.
test("textlint severity stays a textlint setting", async () => {
    const result = await kernel.lintText(
        "comp",
        options([{ patterns: "comp", message: "review" }], { severity: "warning" })
    );
    assert.equal(result.messages[0].severity, 1);
});
