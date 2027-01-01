import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { Rule } from "prh/lib/rule.js";
import { ChangeSet } from "prh";
import { original, migrate, exactRule, additionalRules } from "../scripts/migrate-js-primer.js";
import { WordingEngine } from "../src/engine.js";
import { loadRules } from "../src/dictionary.js";
import type { Rule as PrhRule } from "prh/lib/raw.js";

const sourceFix = (raw: PrhRule, input: string) =>
    new ChangeSet({ content: input, diffs: new Rule(raw).applyRule(input) }).applyChangeSets(input);
const regexExamples: Record<number, string[]> = {
    4: ["ECMAScript2015"],
    8: ["広義のソフトウエア", "日経ソフトウエア"],
    12: ["A行コメント"],
    18: ["実行中のループ文"],
    19: ["現在実行中のループ文"],
    21: ["浮動小数点を"],
    23: ["for.in", "for..in", "for\\-in"],
    24: ["for.of", "for..of", "for\\-of"],
    25: ["try.catch", "try..catch", "try-catch"],
    29: ["thenチェーン", "promise chain"],
    40: ["TemplateLiteral", "template literal"],
    41: ["Template Strings"],
    42: ["Tagged template literals"],
    44: ["utf16"],
    52: [" Destructuring assignment", " DestructuringX"],
    53: ["ガーベジコレクション"],
    57: ["TODOアプリ"],
    58: ["TODOアイテム"],
    66: ["イベントハンドラ", "イベントハンドラー", "イベントハンドラ関数", "イベントハンドラー関数"],
    74: ["PREFIX", "プレフィックス"],
    81: ["32bit整数", "BitBucket"],
    84: ["正規表現に一致", "パターンに一致"],
    85: ["正規表現に一致", "パターンに一致"],
    86: ["ネイティブ関数", "ネイティブメソッド"],
    89: ["2真数"],
    90: ["同じ変数を"],
    91: ["機械がある", "機械が多い", "機械があり"],
    102: ["第1部"],
    103: ["第2部"],
    111: ["2つづつ"],
    112: ["一ヶ所", "2か所"],
    115: ["関数の中からのみ"],
    117: ["3コ"],
    124: ["見て行きたい"],
    126: ["その時", "その時刻", "その時期", "その時代"],
    141: ["するさい"],
    146: ["始めに", "始める"],
    147: ["するひと"],
    148: ["するかた"],
    179: ["上手く", "上手い"],
    191: ["そうですね(笑)"],
    195: ["更に", "変更に"],
    200: ["そのなか"],
    202: ["ある事", "記事", "事件"],
    203: ["出来上がった"],
    205: ["の様に"],
    206: ["下記の", "以下に"],
    210: ["して後で"]
};

for (const [i, raw] of original.rules.entries()) {
    const migrated = migrate(raw, i);
    test(`js-primer rule ${i + 1}: original and migrated specs load`, () => {
        new Rule(raw);
        new WordingEngine([exactRule(raw, i)]).verifySpecs();
        new WordingEngine([migrated]).verifySpecs();
    });
    const source = raw.pattern || raw.patterns;
    const literals = source
        ? (Array.isArray(source) ? source : [source]).filter((p) => !/^\/(.*)\/([gimy]*)$/.test(p))
        : [
              raw.expected.toUpperCase(),
              raw.expected.replace(/[a-zA-Z0-9]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0xfee0))
          ];
    const inputs = [
        ...new Set([...literals, ...(raw.specs ?? []).map((s) => s.from), ...(regexExamples[i + 1] ?? [])])
    ];
    if (
        (Array.isArray(migrated.patterns) ? migrated.patterns : [migrated.patterns]).some(
            (p) => p && typeof p === "object" && "regexp" in p
        )
    ) {
        test(`js-primer regex rule ${i + 1} has independent examples`, () => assert.ok(regexExamples[i + 1]?.length));
    }
    for (const [n, input] of inputs.entries()) {
        test(`js-primer ${i + 1}/${n + 1}: original PRH and exact matcher produce the same edit`, () => {
            assert.equal(new WordingEngine([exactRule(raw, i)]).fix(input), sourceFix(raw, input));
        });
    }
    for (const input of literals) {
        test(`js-primer ${i + 1} literal ${JSON.stringify(input)} is preserved`, () => {
            // PRH's ASCII \\b makes these Japanese rules ineffective. Native word boundaries enable the declared correction.
            const expected = [30, 31].includes(i + 1) ? raw.expected : sourceFix(raw, input);
            assert.equal(new WordingEngine([migrated]).fix(input), expected);
        });
    }
}

test("checked-in migration matches the source plus reviewed changes", () => {
    const rules = loadRules({ rulePaths: [path.resolve("examples/js-primer.yml")] });
    assert.equal(rules.length, 226);
    assert.deepEqual(
        rules.map(({ language, ...rule }) => rule),
        [...original.rules.map(migrate), ...additionalRules]
    );
    new WordingEngine(rules).verifySpecs();
});
test("readable example loads and verifies all embedded specs", () => {
    new WordingEngine(loadRules({ rulePaths: [path.resolve("examples/wording.yml")] })).verifySpecs();
});
test("documented format examples load and verify all embedded specs", () => {
    new WordingEngine(loadRules({ rulePaths: [path.resolve("examples/formats.yml")] })).verifySpecs();
});
test("morpheme-match example loads and verifies all embedded specs", () => {
    new WordingEngine(loadRules({ rulePaths: [path.resolve("examples/morpheme-match.yml")] })).verifySpecs();
});
