import textlintTester from "textlint-tester";
import rule from "../../src/index.js";
import type { WordingOptions, WordingRule } from "../../src/types.js";

const tester = new textlintTester.default();
const comp: WordingRule = { patterns: "comp", expected: "component" };
const options = (extra: Omit<WordingOptions, "rules"> = {}): WordingOptions => ({ rules: [comp], ...extra });
const compError = (index: number) => ({ message: "comp => component", range: [index, index + 4] as const });

tester.run("wording: fixes, suggestions and report-only rules", rule, {
    valid: [{ text: "component", options: options() }],
    invalid: [
        {
            text: "# 😀 comp\n\n- 適応\n\nvery good",
            output: "# 😀 component\n\n- 適応\n\nvery good",
            options: {
                rules: [
                    comp,
                    { patterns: "適応", suggestions: ["適用", "対応"] },
                    { patterns: "very", message: "Explain the degree." }
                ]
            } satisfies WordingOptions,
            errors: [
                { ...compError(5), line: 1, column: 6 },
                {
                    range: [13, 15],
                    suggestions: [
                        { id: "rule-2-1", message: "適応 => 適用", range: [13, 15], output: "適用" },
                        { id: "rule-2-2", message: "適応 => 対応", range: [13, 15], output: "対応" }
                    ]
                },
                { message: "Explain the degree.", range: [17, 21] }
            ]
        },
        { text: "comp", output: "component", ext: ".txt", options: options(), errors: [compError(0)] }
    ]
});

tester.run("wording: Markdown scope", rule, {
    valid: [
        {
            text: "a `code` lot of",
            options: { rules: [{ patterns: "a lot of", expected: "many" }] } satisfies WordingOptions
        },
        {
            text: "[comp](url) *comp* `comp`\n\n> comp\n\n```js\n// comp\n```\n\n![comp](comp.png)\n\n<!-- comp -->",
            options: options()
        }
    ],
    invalid: [
        {
            // Strong is distinct from Emphasis in textlint's AST, as in textlint-rule-prh.
            text: "# comp\n\ncomp **comp**",
            output: "# component\n\ncomponent **component**",
            options: options(),
            errors: [compError(2), compError(8), compError(15)]
        },
        {
            text: "# comp\n\ncomp [comp](url) *comp*\n\n> comp",
            output: "# comp\n\ncomponent [component](url) *component*\n\n> component",
            options: options({ checkLink: true, checkEmphasis: true, checkBlockQuote: true, checkHeader: false }),
            errors: [compError(8), compError(14), compError(26), compError(35)]
        },
        {
            text: "# comp\n\ncomp **comp**",
            output: "# component\n\ncomp **comp**",
            options: options({ checkParagraph: false }),
            errors: [compError(2)]
        }
    ]
});

const invalidCode = "```js\nconst =; // comp\n```";
tester.run("wording: JavaScript comments", rule, {
    valid: [{ text: invalidCode, options: options({ checkCodeComment: ["js"] }) }],
    invalid: [
        ...["```", "~~~~", "````"].map((fence) => {
            const text = `${fence}js\r\nconst text = "// comp"; // comp\r\n/* 😀 comp */\r\n${fence}`;
            return {
                text,
                output: `${fence}js\r\nconst text = "// comp"; // component\r\n/* 😀 component */\r\n${fence}`,
                options: options({ checkCodeComment: ["js"] }),
                errors: [compError(text.indexOf("; // comp") + 5), compError(text.lastIndexOf("comp"))]
            };
        }),
        {
            text: invalidCode,
            output: invalidCode,
            options: options({ checkCodeComment: ["js"], debug: true }),
            errors: [{ message: "Cannot parse code comments: Unexpected token (1:6)" }]
        }
    ]
});
