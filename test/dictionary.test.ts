import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadRules, parseDictionary } from "../src/dictionary.js";
import { WordingEngine } from "../src/engine.js";
function temp(t: TestContext) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wording-test-"));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    return dir;
}
test("JSON and YAML dictionaries use the same validation", () => {
    assert.deepEqual(
        parseDictionary('{"version":1,"rules":[{"expected":"jQuery"}]}'),
        parseDictionary("version: 1\nrules:\n  - expected: jQuery\n")
    );
    assert.throws(() => parseDictionary("version: 1\nversion: 1"), /duplicated mapping key/);
    assert.throws(() => parseDictionary("version: 2"), /version/);
    assert.throws(() => parseDictionary("version: 1\nrules:\n - patterns: foo\n   suggestons: [bar]"), /suggestons/);
});
test("configured files, contents and inline rules preserve order and independent defaults", (t) => {
    const dir = temp(t);
    fs.mkdirSync(path.join(dir, "nested"));
    fs.writeFileSync(
        path.join(dir, "common.yml"),
        "version: 1\nlanguage: en\nrules:\n - patterns: comp\n   expected: component\n"
    );
    fs.writeFileSync(
        path.join(dir, "nested/project.json"),
        JSON.stringify({
            version: 1,
            rules: [
                { patterns: "猫", expected: "犬" },
                { language: "tr", patterns: "İZİN", expected: "onay", ignoreCase: true }
            ]
        })
    );
    const rules = loadRules(
        {
            language: "ja",
            rulePaths: ["common.yml", "nested/project.json"],
            ruleContents: ["version: 1\nlanguage: en\nrules:\n - patterns: colour\n   expected: color"],
            rules: [{ patterns: "サーバ", expected: "サーバー" }]
        },
        dir
    );
    assert.deepEqual(
        rules.map((rule) => rule.expected),
        ["component", "犬", "onay", "color", "サーバー"]
    );
    assert.deepEqual(
        rules.map((rule) => rule.language),
        ["en", "ja", "tr", "en", "ja"]
    );
    assert.equal(new WordingEngine(rules).fix("comp 猫 izin colour サーバ"), "component 犬 onay color サーバー");
});
test("dictionary and rule languages override outer defaults", () => {
    const rules = loadRules({
        language: "ja",
        ruleContents: ["version: 1\nlanguage: en\nrules:\n - expected: Hello\n - expected: İstanbul\n   language: tr"]
    });
    assert.deepEqual(
        rules.map((r) => r.language),
        ["en", "tr"]
    );
});
test("dictionary imports are rejected instead of silently dropping referenced rules", (t) => {
    const dir = temp(t);
    fs.writeFileSync(path.join(dir, "a.yml"), "version: 1\nimports: [b.yml]");
    assert.throws(() => loadRules({ rulePaths: ["a.yml"] }, dir), /a\.yml:.*unknown property "imports"/);
    assert.throws(() => loadRules({ ruleContents: ["version: 1\nimports: []"] }), /unknown property "imports"/);
});
test("configured paths can point to symlinked dictionaries", (t) => {
    const dir = temp(t);
    fs.writeFileSync(path.join(dir, "a.yml"), "version: 1\nrules:\n - expected: Hello");
    fs.symlinkSync("a.yml", path.join(dir, "b.yml"));
    assert.equal(loadRules({ rulePaths: ["b.yml"] }, dir)[0].expected, "Hello");
});
test("read changes without stale process-wide dictionary cache", (t) => {
    const dir = temp(t);
    const file = path.join(dir, "rules.yml");
    fs.writeFileSync(file, "version: 1\nrules:\n - expected: Hello");
    assert.equal(loadRules({ rulePaths: [file] })[0].expected, "Hello");
    fs.writeFileSync(file, "version: 1\nrules:\n - expected: World");
    assert.equal(loadRules({ rulePaths: [file] })[0].expected, "World");
});
test("file errors identify the path", () =>
    assert.throws(() => loadRules({ rulePaths: ["missing-wording.yml"] }), /missing-wording.yml/));
test("disabledRules turns off rules of any source by id", (t) => {
    const dir = temp(t);
    fs.writeFileSync(
        path.join(dir, "common.yml"),
        "version: 1\nrules:\n - { id: a, expected: Hello }\n - { id: b, expected: World }"
    );
    const options = { rulePaths: ["common.yml"], rules: [{ id: "c", expected: "Foo" }, { expected: "Bar" }] };
    assert.deepEqual(
        loadRules({ ...options, disabledRules: ["a", "c"] }, dir).map((r) => r.expected),
        ["World", "Bar"]
    );
    assert.throws(
        () => loadRules({ ...options, disabledRules: ["a", "typo"] }, dir),
        /disabledRules: unknown rule id: typo$/
    );
});
test("a dictionary can name its schema", () => {
    assert.deepEqual(parseDictionary('{ "$schema": "./schema.json", "version": 1 }').version, 1);
});
for (const [name, rule, message] of [
    ["a double-quoted \\b", '{ patterns: { regexp: "bit\\b" }, message: x }', /\.regexp: contains .* U\+0008/],
    ["an unquoted number", "{ patterns: [2027], message: x }", /patterns\[0\]: expected a string, .* number 2027/],
    ["an unquoted number in expected", "{ patterns: a, expected: 2027 }", /expected: expected a string, .* 2027/],
    ["an unquoted boolean in a sequence", "{ patterns: { sequence: [true] }, message: x }", /boolean true; put/]
] satisfies [string, string, RegExp][]) {
    test(`a YAML mistake is explained: ${name}`, () =>
        assert.throws(() => parseDictionary(`version: 1\nrules:\n  - ${rule}`), message));
}
test("regexps in single quotes or without quotes keep their backslash", () => {
    const rules = ["'bit\\b'", "bit\\b"].map((regexp) => `\n  - patterns: { regexp: ${regexp} }\n    message: x`);
    for (const rule of parseDictionary(`version: 1\nrules:${rules.join("")}`).rules!)
        assert.deepEqual(rule.patterns, { regexp: "bit\\b" });
});
const invalidOptions: unknown[] = [
    {},
    { rulePaths: "a" },
    { rules: null },
    { rules: [], checkLink: "true" },
    { rules: [], disabledRules: "a" },
    { rules: [], languages: ["en"] }
];
for (const options of invalidOptions) {
    test(`invalid options fail: ${JSON.stringify(options)}`, () => {
        // @ts-expect-error Intentionally pass invalid external input to exercise runtime validation.
        assert.throws(() => loadRules(options));
    });
}
