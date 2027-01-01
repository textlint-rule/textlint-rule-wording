import { test } from "node:test";
import assert from "node:assert/strict";
import { WordingEngine } from "../src/engine.js";
import { inlineNodeTypes, splitInlineNodes } from "../src/inline-nodes.js";
import type { InlinePart, TokenPattern, WordingRule } from "../src/types.js";

const cases: [name: string, rule: WordingRule, input: string, output: string][] = [
    [
        "Japanese word boundary",
        { patterns: "猫", expected: "犬" },
        "吾輩は猫である。子猫と山猫。",
        "吾輩は犬である。子猫と山猫。"
    ],
    [
        "Japanese phrase",
        { patterns: "猫である。", expected: "犬です。" },
        "吾輩は猫である。子猫である。",
        "吾輩は犬です。子猫である。"
    ],
    [
        "English word boundary",
        { language: "en", patterns: "comp", expected: "component" },
        "comp, component, accompany, comp.",
        "component, component, accompany, component."
    ],
    [
        "English phrase",
        { language: "en", patterns: "a lot of", expected: "many" },
        "a lot of words; a lottery",
        "many words; a lottery"
    ],
    ["exact whitespace", { patterns: "a lot of", expected: "many" }, "a  lot of", "a  lot of"],
    [
        "regexp for any whitespace",
        { patterns: { regexp: "a\\s+lot\\s+of", boundary: "word" }, expected: "many" },
        "a \t lot\tof; a\nlot of",
        "many; many"
    ],
    ["punctuation is not whitespace", { patterns: "a lot", expected: "many" }, "a, lot", "a, lot"],
    ["literal pipe", { patterns: "a|b", expected: "c" }, "a|b a b", "c a b"],
    ["literal regex-looking string", { patterns: "/comp/i", expected: "x" }, "/comp/i comp", "x comp"],
    [
        "punctuation in technical words",
        { patterns: "Node.js", expected: "Node" },
        "Node.js is not NodeXjs",
        "Node is not NodeXjs"
    ],
    [
        "canonical shorthand",
        { expected: "jQuery" },
        "jquery ＪＱＵＥＲＹ jQuery jqueryPlugin",
        "jQuery jQuery jQuery jqueryPlugin"
    ],
    ["case-sensitive strings", { patterns: "comp", expected: "component" }, "Comp comp", "Comp component"],
    [
        "explicit ignoreCase",
        { patterns: "comp", ignoreCase: true, expected: "component" },
        "Comp COMP comp",
        "component component component"
    ],
    [
        "Turkish case mapping",
        { language: "tr", patterns: "istanbul", ignoreCase: true, expected: "İstanbul" },
        "İSTANBUL istanbul",
        "İstanbul İstanbul"
    ],
    ["Greek contextual case", { language: "el", patterns: "ος", ignoreCase: true, expected: "σωστό" }, "ΟΣ", "σωστό"],
    ["NFC offsets", { patterns: "café", expected: "coffee" }, "😀 cafe\u0301!", "😀 coffee!"],
    ["NFKC expansion offsets", { patterns: "リットル", normalize: "NFKC", expected: "L" }, "😀㍑！", "😀L！"],
    [
        "no partial match inside an expansion",
        { patterns: { literal: "リッ", boundary: "none" }, normalize: "NFKC", expected: "L" },
        "㍑",
        "㍑"
    ],
    ["normalization disabled", { patterns: "café", normalize: false, expected: "coffee" }, "cafe\u0301", "cafe\u0301"],
    ["empty replacement", { patterns: "very", expected: "" }, "very good", " good"],
    ["explicit substring", { patterns: { literal: "猫", boundary: "none" }, expected: "犬" }, "子猫", "子犬"],
    [
        "sequence",
        { patterns: { sequence: ["猫", "で", "ある", "。"] }, expected: "犬です。" },
        "吾輩は猫である。子猫である。",
        "吾輩は犬です。子猫である。"
    ],
    ["sequence boundaries are exact", { patterns: { sequence: ["子", "猫"] }, expected: "犬" }, "子猫", "子猫"],
    ["array sequence with literal pipe", { patterns: { sequence: ["a", "|", "b"] }, expected: "c" }, "a|b", "c"],
    [
        "English sequence preserves spaces",
        { patterns: { sequence: ["a", " ", "lot"] }, expected: "many" },
        "a lot",
        "many"
    ],
    [
        "named sequence capture",
        {
            patterns: { sequence: ["する", "こと", "が", "可能", { regexp: "だ|です", capture: "ending" }] },
            expected: "できるの$<ending>"
        },
        "することが可能です。",
        "できるのです。"
    ],
    [
        "numeric sequence capture",
        { patterns: { sequence: ["猫", { any: true, capture: "particle" }] }, expected: "犬$1" },
        "猫は",
        "犬は"
    ],
    [
        "regexp capture",
        { patterns: { regexp: "ECMAScript([0-9]+)" }, expected: "ECMAScript $1" },
        "ECMAScript2015",
        "ECMAScript 2015"
    ],
    ["regexp backreferences", { patterns: { regexp: "(foo)\\1" }, expected: "$1" }, "foofoo", "foo"],
    ["regexp named capture", { patterns: { regexp: "(?<name>foo)" }, expected: "$<name>bar" }, "foo", "foobar"],
    [
        "unknown named capture follows JavaScript semantics",
        { patterns: { regexp: "(?<name>foo)" }, expected: "$<missing>$<constructor>bar" },
        "foo",
        "bar"
    ],
    ["regexp optional capture", { patterns: { regexp: "(foo)?bar" }, expected: "$1baz" }, "bar", "baz"],
    [
        "replacement dollar semantics",
        { patterns: { regexp: "(foo)" }, expected: "$$ $& $1 $2 $12" },
        "foo",
        "$ foo foo $2 foo2"
    ],
    [
        "regexp boundary is explicit",
        { patterns: { regexp: "comp", boundary: "word" }, expected: "component" },
        "comp component",
        "component component"
    ],
    [
        "regexp exact raw input",
        { patterns: { regexp: "Comp", flags: "i" }, expected: "component" },
        "COMP",
        "component"
    ],
    [
        "negative lookahead",
        { patterns: { regexp: "サーバ(?!ー)" }, expected: "サーバー" },
        "サーバとサーバー",
        "サーバーとサーバー"
    ],
    [
        "regexp exceptions",
        { patterns: { regexp: "事" }, except: { regexp: "記事" }, expected: "こと" },
        "記事と事",
        "記事とこと"
    ],
    [
        "exception for a split compound",
        { patterns: "フィルタ", except: "フィルタリング", expected: "フィルター" },
        "フィルタとフィルタリング",
        "フィルターとフィルタリング"
    ],
    [
        "a literal exception matches where its end is not a word boundary",
        { patterns: { regexp: "更に" }, except: "変更に", expected: "さらに" },
        "変更によって、更に",
        "変更によって、さらに"
    ],
    [
        "an exception can require word boundaries",
        { patterns: { regexp: "更に" }, except: { literal: "変更に", boundary: "word" }, expected: "さらに" },
        "変更によって、更に",
        "変さらによって、さらに"
    ],
    [
        "exceptions only skip overlapping occurrences",
        { patterns: "猫", except: "猫の手", expected: "犬" },
        "猫の手と猫",
        "猫の手と犬"
    ],
    ["longest alternative", { patterns: ["foo", "foo bar"], expected: "baz" }, "foo bar", "baz"],
    [
        "canonical shields shorter alternative",
        { patterns: [{ literal: "foo", boundary: "none" }, "foobar"], expected: "foobar" },
        "foobar",
        "foobar"
    ],
    ["all occurrences", { patterns: "foo", expected: "bar" }, "foo foo\nfoo", "bar bar\nbar"]
];
for (const [name, rule, input, output] of cases) {
    test(name, () => assert.equal(new WordingEngine([rule]).fix(input), output));
}

test("report-only rules have no automatic fix", () => {
    const engine = new WordingEngine([{ patterns: "obviously", message: "Explain why." }]);
    assert.equal(engine.fix("obviously"), "obviously");
    assert.equal(engine.find("obviously")[0].expected, undefined);
    assert.equal(engine.find("obviously")[0].message, "Explain why.");
});
test("a report with a fix shows the replacement before the reason", () => {
    const engine = new WordingEngine([
        { patterns: { regexp: "([0-9]+)コ" }, expected: "$1個", message: "「$&」の数え方をそろえます。" }
    ]);
    assert.equal(engine.find("3コ")[0].message, "3コ => 3個\n「3コ」の数え方をそろえます。");
});
test("a report ends with the id that the dictionary gives", () => {
    const message = (rule: WordingRule) => new WordingEngine([rule]).find("foo").map((f) => f.message);
    assert.deepEqual(message({ id: "a", patterns: "foo", expected: "bar" }), ["foo => bar (a)"]);
    assert.deepEqual(message({ patterns: "foo", expected: "bar" }), ["foo => bar"]);
});
test("the same report of two rules stays one report with the first id", () => {
    const rule = { patterns: "foo", expected: "bar" };
    const findings = new WordingEngine([
        { id: "a", ...rule },
        { id: "b", ...rule }
    ]).find("foo");
    assert.deepEqual(
        findings.map((f) => f.message),
        ["foo => bar (a)"]
    );
});
test("suggestions do not become automatic fixes", () => {
    const engine = new WordingEngine([
        { patterns: "適応", message: "意味を確認", suggestions: ["適用", { text: "対応", message: "対応を検討" }] }
    ]);
    assert.equal(engine.fix("適応"), "適応");
    assert.deepEqual(engine.find("適応")[0].suggestions, [
        { text: "適用", message: "適応 => 適用" },
        { text: "対応", message: "対応を検討" }
    ]);
});
test("messages and suggestions expand original captures", () => {
    const engine = new WordingEngine([
        {
            patterns: { sequence: ["可能", { any: true, capture: "ending" }] },
            message: "$& ($<ending>)",
            suggestions: ["できます$1"]
        }
    ]);
    assert.equal(engine.find("可能です")[0].message, "可能です (です)");
    assert.equal(engine.find("可能です")[0].suggestions[0].text, "できますです");
});
test("positions remain UTF-16 indices after emoji, decomposed accents and CRLF", () => {
    const input = "😀\r\ncafe\u0301 comp";
    const findings = new WordingEngine([
        { patterns: "café", expected: "☕" },
        { patterns: "comp", expected: "component" }
    ]).find(input);
    assert.deepEqual(
        findings.map((f) => f.range),
        [
            [4, 9],
            [10, 14]
        ]
    );
    for (const f of findings) assert.equal(input.slice(...f.range), f.actual);
});
test("overlapping diagnostics remain visible; only disjoint fixes are applied", () => {
    const engine = new WordingEngine([
        { patterns: "foo", expected: "short" },
        { patterns: "foo bar", expected: "long" }
    ]);
    assert.equal(engine.find("foo bar").length, 2);
    assert.equal(engine.fix("foo bar"), "long");
});
test("identical diagnostics from duplicate rules are collapsed", () => {
    const r = { patterns: "foo", expected: "bar" };
    assert.equal(new WordingEngine([r, r]).find("foo").length, 1);
});
test("matching is reusable and does not retain regexp lastIndex", () => {
    const engine = new WordingEngine([{ patterns: { regexp: "foo" }, expected: "bar" }]);
    for (let n = 0; n < 3; n++) assert.equal(engine.fix("foo foo"), "bar bar");
});
test("specs verify detection, fixing, suggestions and no-match examples", () => {
    new WordingEngine([
        {
            patterns: "foo",
            expected: "bar",
            specs: [
                { input: "foo", output: "bar", errors: 1 },
                { input: "foobar", output: "foobar", errors: 0 }
            ]
        }
    ]).verifySpecs();
    new WordingEngine([
        {
            patterns: "foo",
            suggestions: ["bar"],
            specs: [{ input: "foo", output: "foo", errors: 1, suggestions: ["bar"] }]
        }
    ]).verifySpecs();
    new WordingEngine([{ patterns: "foo", message: "review", specs: [{ input: "foo", errors: 1 }] }]).verifySpecs();
    assert.throws(
        () =>
            new WordingEngine([
                { patterns: "foo", expected: "bar", specs: [{ input: "foo", output: "baz" }] }
            ]).verifySpecs(),
        /specs\[0\] failed/
    );
    assert.throws(
        () =>
            new WordingEngine([
                { patterns: "foo", suggestions: ["bar"], specs: [{ input: "foo", errors: 0 }] }
            ]).verifySpecs(),
        /failed/
    );
});
test("type: Code matches the content of inline code next to text", () => {
    const engine = new WordingEngine([
        {
            patterns: { sequence: [{ type: "Code", regexp: "file|https?", capture: "scheme" }, "スキーマ"] },
            expected: "$<scheme>スキーム",
            specs: [
                { input: "`file`スキーマでは", output: "`file`スキームでは", errors: 1 },
                { input: "`` file ``スキーマ", output: "`` file ``スキーム" },
                { input: "`profile`スキーマ、`file`のスキーマ、fileスキーマ、`file` スキーマ", errors: 0 }
            ]
        },
        { patterns: "スキーマ", message: "plain" }
    ]);
    engine.verifySpecs();
    assert.deepEqual([...engine.nodeTypes], ["Code"]);
    const parts = [
        { text: "この" },
        { text: "`file`", type: "Code", value: "file" },
        { text: "スキーマでは" }
    ] satisfies InlinePart[];
    assert.deepEqual(
        engine.findInline(parts).map((f) => [f.range, f.expected]),
        [[[2, 12], "`file`スキーム"]]
    );
    assert.deepEqual(
        engine.find("スキーマ").map((f) => f.message),
        ["plain"]
    );
});
test("a token with a type matches only nodes of that type", () => {
    const nodes = {
        Code: "`a`",
        Link: "[a](u)",
        LinkReference: "[a][b]",
        Image: "![a](u)",
        ImageReference: "![a][b]",
        Strong: "**a**",
        Emphasis: "*a*",
        Delete: "~~a~~",
        Html: "<a>",
        Break: "  \n"
    };
    for (const type of inlineNodeTypes) {
        const engine = new WordingEngine([{ patterns: { sequence: [{ type, any: true }] }, message: "x" }]);
        for (const [other, text] of Object.entries(nodes))
            assert.equal(engine.findInline(splitInlineNodes(text)).length, other === type ? 1 : 0, `${type}: ${text}`);
    }
});
test("notations of types that a rule does not use are text in its specs", () => {
    const sequence: TokenPattern[] = [{ type: "Code", regexp: "file", capture: "code" }, "スキーマ"];
    new WordingEngine([
        {
            patterns: [{ sequence }, "サーバ"],
            message: "x",
            specs: [
                { input: "**`file`スキーマ**と**サーバ**", errors: 2 },
                { input: "**`file`**スキーマと[`file`](u)スキーマと![`file`スキーマ](u)", errors: 0 }
            ]
        },
        {
            patterns: { sequence: [{ type: "Link", any: true }] },
            message: "x",
            specs: [{ input: "**[a](u)**と`[a](u)`と![a](u)と[`a`](u)", errors: 2 }]
        }
    ]).verifySpecs();
});
test("rules without a type read the notations of nodes in specs as text", () => {
    new WordingEngine([
        { patterns: { regexp: "\\*\\*a\\*\\*" }, message: "x", specs: [{ input: "**a**", errors: 1 }] },
        { patterns: { sequence: [{ any: true }] }, message: "x", specs: [{ input: "`a`", errors: 3 }] }
    ]).verifySpecs();
});
test("text patterns and exceptions work in a rule with type: Code", () => {
    new WordingEngine([
        {
            patterns: [{ sequence: [{ type: "Code", any: true }, "スキーマ"] }, "サーバ"],
            except: [{ sequence: [{ type: "Code", regexp: "User" }, "スキーマ"] }, { regexp: "サーバ室" }],
            message: "review",
            specs: [{ input: "`file`スキーマ、`User`スキーマ、サーバ、サーバ室", errors: 2 }]
        }
    ]).verifySpecs();
});
test("failing specs do not stop matching", () => {
    const engine = new WordingEngine([{ patterns: "foo", expected: "bar", specs: [{ input: "foo", output: "baz" }] }]);
    assert.equal(engine.fix("foo"), "bar");
});
const invalid: unknown[] = [
    null,
    {},
    { patterns: "" },
    { patterns: [] },
    { expected: "" },
    { patterns: "foo" },
    { patterns: "foo", expected: false },
    { patterns: "foo", suggestions: [] },
    { patterns: "foo", suggestions: [null] },
    { patterns: "foo", message: "" },
    { patterns: "foo", message: "x", severity: "off" },
    { patterns: "foo", expected: "x", ignoreCase: "false" },
    { expected: "x", normalize: "nfc" },
    { expected: "x", language: "made_up" },
    { expected: "x", language: "zz" },
    { patterns: { regexp: "(" }, expected: "x" },
    { patterns: { regexp: "x", flags: "gg" }, expected: "x" },
    { patterns: { regexp: "x*" }, expected: "x" },
    { patterns: { sequence: ["a", "", "b"] }, expected: "x" },
    { patterns: { sequence: [] }, expected: "x" },
    { patterns: { sequence: [null] }, expected: "x" },
    { patterns: { sequence: [{ any: false }] }, expected: "x" },
    {
        patterns: {
            sequence: [
                { any: true, capture: "x" },
                { any: true, capture: "x" }
            ]
        },
        expected: "x"
    },
    { patterns: { sequence: [{ type: "Paragraph", any: true }] }, message: "x" },
    { patterns: { sequence: [{ type: "Code" }] }, message: "x" },
    { patterns: { literal: "a", regexp: "b" }, expected: "x" },
    { patterns: { literal: "a", boundary: "auto" }, expected: "x" },
    { patterns: "a", except: [], expected: "x" },
    { patterns: "a", expected: "x", unknown: true },
    { patterns: "a", expected: "x", specs: [{ input: "a" }] },
    { patterns: "a", message: "x", specs: [{ input: "a", output: "a" }] },
    { patterns: "a", expected: "x", specs: [{ input: "a", errors: -1 }] }
];
for (const [i, rule] of invalid.entries())
    test(`invalid rule ${i + 1} fails early`, () => {
        // @ts-expect-error Intentionally pass invalid external input to exercise runtime validation.
        assert.throws(() => new WordingEngine([rule]));
    });
test("context-dependent zero-width patterns fail instead of looping", () => {
    const engine = new WordingEngine([{ patterns: { regexp: "(?=foo)" }, expected: "x" }]);
    assert.throws(() => engine.find("foo"), /zero-width/);
});
test("duplicate explicit IDs fail", () =>
    assert.throws(
        () =>
            new WordingEngine([
                { id: "x", expected: "foo" },
                { id: "x", expected: "bar" }
            ]),
        /Duplicate/
    ));
test("missing Intl.Segmenter gives an actionable error", () => {
    const saved = Intl.Segmenter;
    try {
        Reflect.set(Intl, "Segmenter", undefined);
        assert.throws(() => new WordingEngine([]), /Intl.Segmenter/);
    } finally {
        Reflect.set(Intl, "Segmenter", saved);
    }
});
