import { test } from "node:test";
import assert from "node:assert/strict";
import { Ajv2020 } from "ajv/dist/2020.js";
import fs from "node:fs";
import { parse } from "yaml";
import { inlineNodeTypes } from "../src/inline-nodes.js";
const validate = new Ajv2020({ strict: false }).compile(JSON.parse(fs.readFileSync("schema.json", "utf8")));
for (const imports of [[], ["./common.yml"], [{ path: "./common.yml", ignoreRules: ["term"], disableImports: true }]]) {
    test(`schema rejects dictionary imports ${JSON.stringify(imports)}`, () => {
        assert.equal(validate({ version: 1, imports }), false);
    });
}
for (const file of [
    "examples/wording.yml",
    "examples/formats.yml",
    "examples/js-primer.yml",
    "examples/morpheme-match.yml",
    "test/fixtures/js-primer-exact.json"
]) {
    test(`schema validates ${file}`, () =>
        assert.ok(validate(parse(fs.readFileSync(file, "utf8"))), JSON.stringify(validate.errors)));
}
test("schema has the types of nodes that the engine supports", () => {
    for (const type of inlineNodeTypes)
        assert.ok(validate({ version: 1, rules: [{ patterns: { sequence: [{ type, any: true }] }, message: "x" }] }));
});
test("schema accepts the $schema of a JSON dictionary", () =>
    assert.ok(validate({ $schema: "./schema.json", version: 1 })));
for (const rule of [
    { patterns: "foo" },
    { patterns: [], expected: "bar" },
    { patterns: { regexp: "foo", captureEmpty: 1 }, expected: "bar" },
    { patterns: "foo", suggestons: ["bar"] },
    { patterns: "foo", expected: false },
    { patterns: { sequence: [] }, expected: "bar" },
    { patterns: { sequence: "a|b" }, expected: "bar" },
    { patterns: { sequence: [{ type: "Paragraph", any: true }] }, expected: "bar" },
    { patterns: "foo", suggestions: [] },
    { patterns: "foo", message: "review", severity: "off" },
    { patterns: "foo", message: "review", specs: [{ input: "foo", output: "foo" }] }
]) {
    test(`schema rejects invalid rule ${JSON.stringify(rule)}`, () =>
        assert.equal(validate({ version: 1, rules: [rule] }), false));
}
