import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadRules } from "../src/dictionary.js";
import { WordingEngine } from "../src/engine.js";
const cli = (...args: string[]) =>
    spawnSync(process.execPath, [path.resolve("lib/cli.js"), ...args], { encoding: "utf8" });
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
test("help dictionary examples are valid and their specs pass", () => {
    const result = cli("--help");
    const dictionary = result.stdout.split("Dictionary example (wording.yml):\n")[1].split("\nPattern forms:")[0];
    const rules = loadRules({ ruleContents: [dictionary] });
    assert.equal(rules.length, 6);
    new WordingEngine(rules).verifySpecs();
});
for (const command of ["segment", "check"]) {
    test(`${command} --help explains dictionary syntax instead of treating help as input`, () => {
        const result = cli(command, "--help");
        assert.equal(result.status, 0);
        for (const term of ["patterns:", "sequence:", "regexp:", "capture:", "suggestions:", "specs:", "--schema"]) {
            assert.ok(result.stdout.includes(term), term);
        }
    });
}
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
test("check reports every failing spec", () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "wording-"));
    try {
        const file = path.join(directory, "wording.json");
        const rule = { patterns: "foo", expected: "bar", specs: [{ input: "foo", output: "baz" }] };
        fs.writeFileSync(
            file,
            JSON.stringify({
                version: 1,
                rules: [
                    { id: "a", ...rule },
                    { id: "b", ...rule }
                ]
            })
        );
        const result = cli("check", file);
        assert.equal(result.status, 1);
        assert.match(result.stderr, /a specs\[0\] failed[^\n]*\nb specs\[0\] failed/);
    } finally {
        fs.rmSync(directory, { recursive: true });
    }
});
test("check loads several dictionaries together", (t) => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "wording-"));
    t.after(() => fs.rmSync(directory, { recursive: true }));
    const write = (name: string, expected: string) => {
        const file = path.join(directory, name);
        fs.writeFileSync(
            file,
            JSON.stringify({ version: 1, rules: [{ id: name, patterns: "全て", expected, specs: [] }] })
        );
        return file;
    };
    const a = write("a.json", "すべて");
    const b = write("b.json", "全部");
    assert.equal(cli("check", a).status, 0);
    assert.equal(cli("check", b).status, 0);
    const result = cli("check", a, b, "--language", "ja");
    assert.equal(result.status, 1);
    assert.equal(result.stderr, 'a.json ("全て" => "すべて") conflicts with b.json ("全て" => "全部")\n');
});
test("segment takes a text that looks like an option", () => {
    assert.deepEqual(JSON.parse(cli("segment", "--a", "--language", "en").stdout), ["-", "-", "a"]);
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
for (const file of fs.globSync("test/fixtures/formats/*/*.{yml,json}")) {
    if (/(?:errors|options)\.json$/.test(file)) continue;
    test(`check passes for ${file}`, () => {
        const result = cli("check", file);
        assert.equal(result.status, 0, result.stderr);
    });
}
