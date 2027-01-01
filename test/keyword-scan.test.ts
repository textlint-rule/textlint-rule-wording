import { test } from "node:test";
import assert from "node:assert/strict";
import { WordingEngine } from "../src/engine.js";
import { KeywordScanner, requiredLiterals } from "../src/keyword-scan.js";

test("one scan finds overlapping and shared keywords", () => {
    const scanner = new KeywordScanner();
    scanner.add("サーバ", 1);
    scanner.add("サーバー", 2);
    scanner.add("バー", 3);
    scanner.add("サーバ", 4);
    scanner.add("クライアント", 5);
    const found = new Set<number>();
    scanner.scan("Webサーバー", found);
    assert.deepEqual([...found].sort(), [1, 2, 3, 4]);
});
for (const [source, flags, literals] of [
    ["ECMAScript([0-9]+)", "u", ["ECMAScript"]],
    ["(する)かた", "u", ["する"]],
    ["(?:下記|以下)(の|に)", "u", ["下記", "以下"]],
    ["(\\d+)?真数", "u", ["真数"]],
    ["事(?!情|件)", "u", ["事"]],
    ["(?<=正規表現に)一致", "u", ["一致"]],
    ["(?<word>更に)", "u", ["更に"]],
    ["[\\]ヶか]所", "u", ["所"]],
    ["try\\.{1,2}catch", "u", ["catch"]],
    ["ab?cd*", "u", ["a"]],
    ["a{0}bc", "u", ["bc"]],
    ["thenチェーン", "iu", ["チェーン"]],
    ["prefix", "iu", undefined],
    ["(?:更に|[a-z])", "u", undefined],
    ["更に|", "u", undefined],
    ["(?:更に)?", "u", undefined],
    ["\\u{66f4}に", "u", undefined],
    ["更に", "v", undefined]
] as const) {
    test(`literals required by /${source}/${flags}`, () => {
        assert.deepEqual(requiredLiterals(source, flags), literals);
    });
}
test("a regexp is tested against the original text even when normalization removes its keyword", () => {
    const engine = new WordingEngine([{ patterns: { regexp: "か" }, message: "review" }]);
    assert.equal(engine.find("か\u3099").length, 1);
});
