import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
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

test("severity of a rule is used unless the textlint options have one", async () => {
    const rules: WordingOptions["rules"] = [
        { patterns: "foo", expected: "bar", severity: "warning" },
        { patterns: "very", message: "review", severity: "info" },
        { patterns: "comp", message: "review" }
    ];
    const severities = async (options: TextlintRuleOptions<WordingOptions>) =>
        (await lint("foo very comp", options, process.cwd())).messages.map((message) => message.severity);
    assert.deepEqual(await severities({ rules }), [1, 3, 2]);
    assert.deepEqual(await severities({ rules, severity: "error" }), [2, 2, 2]);
});

function lint(text: string, options: WordingOptions, configBaseDir: string) {
    return new TextlintKernel().lintText(text, {
        ext: ".md",
        configBaseDir,
        plugins: [{ pluginId: "markdown", plugin: markdown }],
        rules: [{ ruleId: "wording", rule, options }]
    });
}
function temp(t: TestContext) {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "wording-test-"));
    t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
    return directory;
}
const writeRule = (directory: string, message: string) =>
    fs.writeFileSync(
        path.join(directory, "wording.yml"),
        `version: 1\nrules:\n  - patterns: comp\n    message: ${message}`
    );
test("the same options use a changed dictionary file", async (t) => {
    const directory = temp(t);
    const options: WordingOptions = { rulePaths: ["./wording.yml"] };
    writeRule(directory, "first");
    assert.equal((await lint("comp", options, directory)).messages[0].message, "first");
    assert.equal((await lint("a comp", options, directory)).messages[0].message, "first");
    writeRule(directory, "other");
    assert.equal((await lint("comp", options, directory)).messages[0].message, "other");
    fs.unlinkSync(path.join(directory, "wording.yml"));
    await assert.rejects(async () => lint("comp", options, directory), /wording\.yml/);
});
test("the same options use the dictionary of each base directory", async (t) => {
    const [a, b] = [temp(t), temp(t)];
    const options: WordingOptions = { rulePaths: ["./wording.yml"] };
    writeRule(a, "from a");
    writeRule(b, "from b");
    assert.equal((await lint("comp", options, a)).messages[0].message, "from a");
    assert.equal((await lint("comp", options, b)).messages[0].message, "from b");
});
