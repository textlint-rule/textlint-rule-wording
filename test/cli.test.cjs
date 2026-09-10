const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const path = require("node:path");
const cli = (...args) => spawnSync(process.execPath, [path.resolve("lib/cli.js"), ...args], { encoding: "utf8" });
test("help explains formats, languages, detail and schema output", () => {
    const result = cli("--help");
    assert.equal(result.status, 0);
    for (const text of [
        "segment",
        "check",
        "dictionary.yml",
        "dictionary.yaml",
        "dictionary.json",
        "--detail",
        "--schema",
        "--language",
        "default: ja",
        "UTF-16"
    ])
        assert.ok(result.stdout.includes(text), text);
});
test("segment outputs an unambiguous string array", () => {
    const result = cli("segment", "猫である。");
    assert.equal(result.status, 0);
    assert.deepEqual(JSON.parse(result.stdout), ["猫", "で", "ある", "。"]);
});
test("detail includes source offsets and word metadata", () => {
    const result = cli("segment", "😀 comp", "--language", "en", "--detail");
    assert.equal(result.status, 0);
    assert.deepEqual(JSON.parse(result.stdout).at(-1), { segment: "comp", index: 3, end: 7, isWordLike: true });
});
test("check validates migrated dictionary and embedded specs", () => {
    const result = cli("check", "examples/js-primer.yml");
    assert.equal(result.status, 0, result.stderr);
    assert.equal(JSON.parse(result.stdout).rules, 226);
    assert.ok(JSON.parse(result.stdout).specs >= 39);
});
test("schema output is valid JSON Schema", () => {
    const result = cli("--schema");
    assert.equal(result.status, 0);
    assert.equal(JSON.parse(result.stdout).title, "textlint-rule-wording dictionary");
});
for (const args of [
    ["unknown"],
    ["segment"],
    ["segment", "comp", "--language", "made_up"],
    ["segment", "comp", "--language"],
    ["check", "examples/js-primer.yml", "--detail"]
]) {
    test(`invalid CLI arguments fail: ${args.join(" ")}`, () => {
        const result = cli(...args);
        assert.equal(result.status, 1);
        assert.ok(result.stderr);
        assert.equal(result.stdout, "");
    });
}
