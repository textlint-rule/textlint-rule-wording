import { test } from "node:test";
import assert from "node:assert/strict";
import { TextlintKernel } from "@textlint/kernel";
import type { TxtNode, TxtParentNode } from "@textlint/ast-node-types";
import markdown from "@textlint/textlint-plugin-markdown";
import { inlineNodeTypes, splitInlineNodes, textOfNode, type InlineNode } from "../src/inline-nodes.js";
import type { InlinePart } from "../src/types.js";

/** The parts of the first paragraph as the Markdown parser of textlint sees them. */
async function parseInlineNodes(text: string): Promise<InlinePart[]> {
    let parts: InlinePart[] = [];
    const types: readonly string[] = inlineNodeTypes;
    await new TextlintKernel().lintText(text, {
        ext: ".md",
        plugins: [{ pluginId: "markdown", plugin: markdown }],
        rules: [
            {
                ruleId: "parts",
                rule: ({ Syntax, getSource }) => ({
                    [Syntax.Paragraph](node: TxtNode) {
                        if (parts.length > 0) return;
                        parts = (node as TxtParentNode).children.map((child): InlinePart =>
                            types.includes(child.type)
                                ? ({
                                      text: getSource(child),
                                      type: child.type,
                                      value: textOfNode(child as InlineNode)
                                  } as InlinePart)
                                : { text: getSource(child) }
                        );
                    }
                })
            }
        ]
    });
    return parts;
}
const definition = "\n\n[id]: https://example.com";
for (const text of [
    "普通の文章です。",
    "`file`スキーマと`` a`b ``と`` `c` ``と` d `。",
    "[こちら](https://example.com)を見る。",
    '[`file` の **説明**](https://example.com/a_(b) "title")と[a [b] c](u)を見る。',
    "[説明][id]と![図][id]を見る。",
    "![図 `a`](a.png)と[![図](a.png)](b)です。",
    "**注意**と*強調*と~~取消~~です。",
    "**[リンク](u)と`code`** と *[a](u)* です。",
    "<https://example.com/a>を見る。",
    "<b>太字</b>と<!-- メモ -->と<br />です。",
    "[<b>太字</b>](u)です。",
    "1行目  \n2行目\\\n3行目\n4行目",
    "\\*強調\\*と\\`code\\`と\\[a](u)です。",
    "`*a*`と`[b](u)`です。",
    "2 * 3 * 4 と a < b です。"
]) {
    test(`specs are split as the Markdown parser does: ${JSON.stringify(text)}`, async () => {
        const parts = splitInlineNodes(text);
        assert.deepEqual(parts, await parseInlineNodes(text + (text.includes("[id]") ? definition : "")));
        assert.equal(parts.map((part) => part.text).join(""), text);
    });
}
