import { test } from "node:test";
import assert from "node:assert/strict";
import { asciiCaseFold, CharMap, transform, type Options } from "../src/char-map.js";
import { WordingEngine } from "../src/engine.js";
import { KeywordScanner, requiredLiterals } from "../src/keyword-scan.js";

test("one scan finds overlapping and shared keywords", () => {
    const scanner = new KeywordScanner();
    scanner.add("サーバ", asciiCaseFold, 1);
    scanner.add("サーバー", asciiCaseFold, 2);
    scanner.add("バー", asciiCaseFold, 3);
    scanner.add("サーバ", asciiCaseFold, 4);
    scanner.add("クライアント", asciiCaseFold, 5);
    const found = new Set<number>();
    scanner.scan("Webサーバー", found);
    assert.deepEqual([...found].sort(), [1, 2, 3, 4]);
});
for (const [source, flags, literals] of [
    ["ECMAScript([0-9]+)", "u", ["ECMAScript"]],
    ["(する)かた", "u", ["するかた"]],
    ["(の)時(?!点|代)", "u", ["の時"]],
    ["(す|する)かた", "u", ["かた"]],
    ["(?:下記|以下)(の|に)", "u", ["下記", "以下"]],
    ["(\\d+)?真数", "u", ["真数"]],
    ["事(?!情|件)", "u", ["事"]],
    ["(?<=正規表現に)一致", "u", ["一致"]],
    ["(?<word>更に)", "u", ["更に"]],
    ["[\\]ヶか]所", "u", ["所"]],
    ["try\\.{1,2}catch", "u", ["catch"]],
    ["ab?cd*", "u", ["a"]],
    ["a{0}bc", "u", ["bc"]],
    ["thenチェーン", "iu", ["thenチェーン"]],
    ["(\\d+)?Bit\\b", "iu", ["bit"]],
    ["éa", "iu", ["a"]],
    ["é", "iu", undefined],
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
test("the i flag matches the other forms of ASCII letters", () => {
    const engine = new WordingEngine([{ patterns: { regexp: "task", flags: "i" }, message: "review" }]);
    for (const text of ["TASK", "ta\u017fk", "tas\u212a"]) assert.equal(engine.find(text).length, 1, text);
});
const options: Options = { language: "ja", ignoreCase: true, normalize: "NFKC" };
for (const [text, stable] of [
    ["JavaScriptの値、ＡＢＣ", true],
    ["か\u3099", false],
    ["ﾊﾟ", false],
    ["①は㍿", false],
    ["Σ", false],
    ["😀", false],
    ["\r\n", false],
    ["각", true],
    ["\u1100\u1161", false]
] as const) {
    test(`${JSON.stringify(text)} ${stable ? "can" : "cannot"} be transformed one code unit at a time`, () => {
        const map = CharMap.forOptions(options);
        assert.equal(map.isStable(text), stable);
        if (!stable) return;
        const mapped = Array.from(text, (char) => String.fromCharCode(map.get(char.charCodeAt(0))!)).join("");
        assert.equal(mapped, transform(text, options));
    });
}
test("a stable character never composes with the one before it", () => {
    for (const normalize of ["NFC", "NFKC"] as const) {
        const map = CharMap.forOptions({ language: "ja", ignoreCase: false, normalize });
        for (let code = 0; code <= 0xffff; code++) {
            if (map.get(code) === undefined) continue;
            const decomposed = [...String.fromCharCode(code).normalize("NFD")];
            // The parts after the first are the only characters that compose.
            for (const part of decomposed.slice(1)) assert.equal(map.get(part.charCodeAt(0)), undefined);
        }
    }
});
