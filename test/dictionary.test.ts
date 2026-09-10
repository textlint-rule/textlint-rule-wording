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
    assert.throws(() => parseDictionary("version: 1\nversion: 1"), /unique/);
    assert.throws(() => parseDictionary("version: 2"), /version/);
    assert.throws(() => parseDictionary("version: 1\nrules:\n - patterns: foo\n   suggestons: [bar]"), /suggestons/);
});
test("imports resolve relative to each dictionary and support exclusions by ID", (t) => {
    const dir = temp(t);
    fs.mkdirSync(path.join(dir, "nested"));
    fs.writeFileSync(
        path.join(dir, "root.yml"),
        "version: 1\nlanguage: en\nimports:\n - path: nested/child.json\n   ignoreRules: [skip]\nrules:\n - patterns: comp\n   expected: component\n"
    );
    fs.writeFileSync(
        path.join(dir, "nested/child.json"),
        JSON.stringify({
            version: 1,
            rules: [
                { id: "skip", expected: "Foo" },
                { id: "keep", patterns: "colour", expected: "color" }
            ]
        })
    );
    const rules = loadRules({ rulePaths: ["root.yml"] }, dir);
    assert.equal(rules.length, 2);
    assert.equal(rules[0].language, "en");
    assert.equal(new WordingEngine(rules).fix("colour comp"), "color component");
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
test("circular imports including symlinks fail with the import chain", (t) => {
    const dir = temp(t);
    fs.writeFileSync(path.join(dir, "a.yml"), "version: 1\nimports: [b.yml]");
    fs.symlinkSync("a.yml", path.join(dir, "b.yml"));
    assert.throws(() => loadRules({ rulePaths: ["a.yml"] }, dir), /Circular dictionary import/);
});
test("disableImports intentionally omits child imports", (t) => {
    const dir = temp(t);
    fs.writeFileSync(path.join(dir, "a.yml"), "version: 1\nimports:\n - path: b.yml\n   disableImports: true");
    fs.writeFileSync(path.join(dir, "b.yml"), "version: 1\nimports: [missing.yml]\nrules:\n - expected: Hello");
    assert.equal(loadRules({ rulePaths: ["a.yml"] }, dir).length, 1);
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
const invalidOptions: unknown[] = [
    {},
    { rulePaths: "a" },
    { rules: null },
    { rules: [], checkLink: "true" },
    { rules: [], checkCodeComment: true },
    { rules: [], languages: ["en"] }
];
for (const options of invalidOptions) {
    test(`invalid options fail: ${JSON.stringify(options)}`, () => {
        // @ts-expect-error Intentionally pass invalid external input to exercise runtime validation.
        assert.throws(() => loadRules(options));
    });
}
