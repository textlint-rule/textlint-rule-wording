import textlintTester from "textlint-tester";
import path from "node:path";
import rule from "../../src/index.js";
import type { WordingOptions } from "../../src/types.js";

const tester = new textlintTester.default();
const options: WordingOptions = { rulePaths: [path.resolve(import.meta.dirname, "../../examples/morpheme-match.yml")] };

// Public examples from textlint-rule-morpheme-match; provenance is in docs/design.md.
tester.run(
    "wording: morpheme-match published examples",
    { rules: [{ ruleId: "wording", rule, options }] },
    {
        valid: ["text", "長さは可変だ", "人は1人では育つことができない"],
        invalid: [
            {
                text: "これは省略することが可能だが、省略しない。",
                output: "これは省略することが可能だが、省略しない。",
                errors: [{ index: 5, message: "「することが可能だが」は冗長な表現です。 (possible)" }]
            },
            {
                text: "これは省略することが可能です。",
                output: "これは省略することが可能です。",
                errors: [{ index: 5, message: "「することが可能です」は冗長な表現です。 (possible)" }]
            },
            {
                text: "必要なら解析することができます。",
                output: "必要なら解析できます。",
                errors: [{ index: 6, message: "することができます => できます (can)" }]
            },
            {
                text: "これは必要であると言えます。",
                output: "これは必要であると言えます。",
                errors: [{ index: 5, message: "「である」または「と言えます」を省けないか確認してください。 (say)" }]
            },
            {
                text: "このコマンドの後には任意の値を設定することができる。このため、設定した値ごとに、システムの動作の確認を行わなければならない。この作業には時間がかかるため、テスト要員の追加が必要であると考えている。",
                output: "このコマンドの後には任意の値を設定できる。このため、設定した値ごとに、システムの動作の確認を行わなければならない。この作業には時間がかかるため、テスト要員の追加が必要であると考えている。",
                errors: [
                    { index: 17, message: "することができる。 => できる。 (can)" },
                    {
                        index: 48,
                        suggestions: [{ id: "perform-1", range: [48, 57], output: "確認しなければ" }]
                    },
                    { index: 88, message: "簡潔な表現にできないか確認してください。 (think)" }
                ]
            },
            {
                text: "ウインドウ幅が可変すると",
                output: "ウインドウ幅が可変すると",
                errors: [{ index: 7, message: "「可変する」という使い方を確認してください。 (variable)" }]
            }
        ]
    }
);
