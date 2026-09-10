import type { TextlintFixableRuleModule, TextlintRuleReporter } from "@textlint/types";
import type { TxtNode } from "@textlint/ast-node-types";
import { WordingEngine } from "./engine.js";
import type { WordingOptions, WordingRule } from "./types.js";

export function createRule(
    loadRules: (options: WordingOptions, baseDirectory?: string) => WordingRule[]
): TextlintFixableRuleModule<WordingOptions> {
    const reporter: TextlintRuleReporter<WordingOptions> = (context, options = {}) => {
        // textlint consumes severity; it is not a dictionary matching option.
        const { severity: _severity, ...userOptions } = options;
        const engine = new WordingEngine(loadRules(userOptions, context.getConfigBaseDir()));
        const { Syntax, getSource, report, RuleError, fixer, locator } = context;
        const ignoredTypes = new Set<string>([
            ...(!options.checkLink ? [Syntax.Link] : []),
            ...(!options.checkBlockQuote ? [Syntax.BlockQuote] : []),
            ...(!options.checkEmphasis ? [Syntax.Emphasis] : []),
            ...(options.checkHeader === false ? [Syntax.Header] : []),
            ...(options.checkParagraph === false ? [Syntax.Paragraph] : [])
        ]);
        const ignored = (node: TxtNode): boolean => {
            for (let parent = node.parent; parent; parent = parent.parent) {
                if (ignoredTypes.has(parent.type)) return true;
            }
            return false;
        };
        const check = (node: TxtNode, text: string, offset = 0) => {
            for (const finding of engine.find(text)) {
                const range: [number, number] = [offset + finding.range[0], offset + finding.range[1]];
                report(
                    node,
                    new RuleError(finding.message, {
                        padding: locator.range(range),
                        ...(finding.expected !== undefined
                            ? { fix: fixer.replaceTextRange(range, finding.expected) }
                            : {}),
                        ...(finding.suggestions.length
                            ? {
                                  suggestions: finding.suggestions.map((s, i) => ({
                                      id: `${finding.ruleId}-${i + 1}`,
                                      message: s.message,
                                      fix: fixer.replaceTextRange(range, s.text)
                                  }))
                              }
                            : {})
                    })
                );
            }
        };
        return {
            [Syntax.Str](node) {
                if (!ignored(node)) check(node, getSource(node));
            },
            async [Syntax.CodeBlock](node) {
                if (ignored(node) || !node.lang || !options.checkCodeComment?.includes(node.lang)) return;
                // Parse the source with Babel so string/regexp literals are never mistaken for comments.
                const { parse } = await import("@babel/parser");
                const raw = getSource(node);
                const opening = /^(?: {0,3})(`{3,}|~{3,})[^\r\n]*\r?\n/.exec(raw);
                if (!opening) return;
                const closing = new RegExp(`\\r?\\n {0,3}${opening[1][0]}{${opening[1].length},}[ \\t]*$`);
                const closingMatch = closing.exec(raw);
                const codeStart = opening[0].length;
                const code = raw.slice(codeStart, closingMatch ? closingMatch.index : raw.length);
                let ast;
                try {
                    ast = parse(code, {
                        sourceType: "unambiguous",
                        allowReturnOutsideFunction: true,
                        allowAwaitOutsideFunction: true,
                        allowUndeclaredExports: true,
                        allowSuperOutsideMethod: true
                    });
                } catch (error) {
                    if (options.debug)
                        report(node, new RuleError(`Cannot parse code comments: ${(error as Error).message}`));
                    return;
                }
                for (const comment of ast.comments ?? []) {
                    if (comment.start !== undefined && comment.start !== null)
                        check(node, comment.value, codeStart + comment.start + 2);
                }
            }
        };
    };
    return { linter: reporter, fixer: reporter };
}
