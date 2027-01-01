import { test } from "node:test";
import assert from "node:assert/strict";
import { findConflicts } from "../src/conflicts.js";
import type { WordingRule } from "../src/types.js";

const en = (rule: WordingRule): WordingRule => ({ language: "en", ...rule });
const cases: [name: string, rules: WordingRule[], expected: RegExp[]][] = [
    [
        "different fixes of the same text",
        [en({ id: "a", patterns: "foo", expected: "bar" }), en({ id: "b", patterns: "foo", expected: "baz" })],
        [/^a \("foo" => "bar"\) conflicts with b \("foo" => "baz"\)$/]
    ],
    [
        "regexps that conflict in a spec",
        [
            en({ id: "a", patterns: { regexp: "fo+" }, expected: "bar", specs: [{ input: "x fooo", errors: 1 }] }),
            en({ id: "b", patterns: { regexp: "fooo" }, expected: "baz" })
        ],
        [/^a \("fooo" => "bar"\) conflicts with b/]
    ],
    [
        "fixes that undo each other",
        [en({ id: "a", patterns: "foo", expected: "bar" }), en({ id: "b", patterns: "bar", expected: "foo" })],
        [/^Fixes never settle for "foo": a$/, /^Fixes never settle for "bar": b$/]
    ],
    [
        "a fix that contains its own pattern",
        [en({ id: "a", patterns: "foo", expected: "foo foo foo foo foo foo foo foo foo foo" })],
        [/^Fixes never settle for "foo": a$/]
    ],
    [
        "different fixes of the same node",
        [
            en({
                id: "a",
                patterns: { sequence: [{ type: "Code", regexp: "foo" }] },
                expected: "bar",
                specs: [{ input: "a `foo`", output: "a bar" }]
            }),
            en({ id: "b", patterns: { sequence: [{ type: "Code", any: true }] }, expected: "baz" })
        ],
        [/^a \("`foo`" => "bar"\) conflicts with b/]
    ],
    [
        "a node and a text that undo each other",
        [
            en({
                id: "a",
                patterns: { sequence: [{ type: "Code", any: true, capture: "code" }, " ", "foo"] },
                expected: "$<code> bar",
                specs: [{ input: "`x` foo", output: "`x` bar" }]
            }),
            en({ id: "b", patterns: "bar", expected: "foo" })
        ],
        [/^Fixes never settle for "`x` foo": a$/]
    ],
    [
        "fixes that settle after another rule",
        [en({ id: "a", patterns: "foo", expected: "bar" }), en({ id: "b", patterns: "bar", expected: "baz" })],
        []
    ],
    [
        "the same fix, a longer match and a report without a fix",
        [
            en({ id: "a", patterns: "foo", expected: "bar" }),
            en({ id: "b", patterns: "foo", expected: "bar" }),
            en({ id: "c", patterns: "foo foo", expected: "qux" }),
            en({ id: "d", patterns: "foo", message: "review" })
        ],
        []
    ]
];
for (const [name, rules, expected] of cases) {
    test(`findConflicts: ${name}`, () => {
        const actual = findConflicts(rules);
        assert.equal(actual.length, expected.length, actual.join("\n"));
        for (const [i, pattern] of expected.entries()) assert.match(actual[i], pattern);
    });
}
