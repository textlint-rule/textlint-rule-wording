import textlintTester from "textlint-tester";
import path from "node:path";
import rule from "../../src/index.js";
import type { WordingOptions } from "../../src/types.js";

const tester = new textlintTester.default();

tester.run(
    "wording: reviewed js-primer migration",
    {
        rules: [
            {
                ruleId: "wording",
                rule,
                options: {
                    rulePaths: [path.resolve(import.meta.dirname, "../../examples/js-primer.yml")]
                } satisfies WordingOptions
            }
        ]
    },
    {
        valid: ["どういうこと", "関連付ける", "{#object-destructuring}"],
        invalid: (
            [
                [
                    "イベントハンドラーとイベントハンドラ",
                    "イベントリスナーとイベントリスナー",
                    [
                        [0, 9],
                        [10, 18]
                    ]
                ],
                ["フィルタとフィルタリング", "フィルターとフィルタリング", [[0, 4]]],
                ["サーバとサーバー", "サーバーとサーバー", [[0, 3]]],
                ["正規表現に一致", "正規表現にマッチ", [[0, 7]]],
                ["パターンに一致", "パターンにマッチ", [[0, 7]]],
                ["ネイティブメソッド", "ビルトインメソッド", [[0, 9]]],
                [
                    "上手く上手い",
                    "うまくうまい",
                    [
                        [0, 3],
                        [3, 6]
                    ]
                ],
                ["なにか間違っています", "何か間違っています", [[0, 3]]],
                [" Destructuring assignment", " 分割代入", [[1, 25]]]
            ] satisfies [string, string, [number, number][]][]
        ).map(([text, output, ranges]) => ({ text, output, errors: ranges.map((range) => ({ range })) }))
    }
);
