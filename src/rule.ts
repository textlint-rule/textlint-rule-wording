import type { TextlintFixableRuleModule, TextlintRuleOptions, TextlintRuleReporter } from "@textlint/types";
import type { TxtCodeNode, TxtNode, TxtParentNode } from "@textlint/ast-node-types";
import { WordingEngine } from "./engine.js";
import type { Finding, InlinePart, WordingOptions, WordingRule } from "./types.js";

export function createRule(
    loadRules: (options: WordingOptions, baseDirectory?: string) => WordingRule[],
    readRuleFiles: (options: WordingOptions, baseDirectory?: string) => string[] | undefined = () => []
): TextlintFixableRuleModule<WordingOptions> {
    // textlint creates the rule for each document with the same options object, and parsing a dictionary
    // takes longer than matching it. An engine lives as long as its options, and a changed file replaces it.
    const loaded = new WeakMap<WordingOptions, { baseDirectory?: string; files: string[]; engine: WordingEngine }>();
    const getEngine = (options: TextlintRuleOptions<WordingOptions>, baseDirectory?: string): WordingEngine => {
        const files = readRuleFiles(options, baseDirectory);
        const last = loaded.get(options);
        if (
            last &&
            last.baseDirectory === baseDirectory &&
            last.files.length === files?.length &&
            last.files.every((text, i) => text === files[i])
        )
            return last.engine;
        // textlint consumes severity; it is not a dictionary matching option.
        const { severity: _severity, ...userOptions } = options;
        const engine = new WordingEngine(loadRules(userOptions, baseDirectory));
        if (files) loaded.set(options, { baseDirectory, files, engine });
        return engine;
    };
    const reporter: TextlintRuleReporter<WordingOptions> = (context, options = {}) => {
        const engine = getEngine(options, context.getConfigBaseDir());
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
        const reportAll = (node: TxtNode, findings: Finding[], offset = 0) => {
            for (const finding of findings) {
                const range: [number, number] = [offset + finding.range[0], offset + finding.range[1]];
                report(
                    node,
                    new RuleError(finding.message, {
                        padding: locator.range(range),
                        ...(finding.severity ? { severity: finding.severity } : {}),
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
        /** Check text and inline code that follow each other, starting from the first of them. */
        const checkInline = (node: TxtNode) => {
            if (!engine.usesCode || !node.parent || ignored(node)) return;
            const siblings: readonly TxtNode[] = (node.parent as TxtParentNode).children;
            const isInline = (sibling?: TxtNode) => sibling?.type === Syntax.Str || sibling?.type === Syntax.Code;
            const start = siblings.indexOf(node);
            if (isInline(siblings[start - 1])) return;
            const parts: InlinePart[] = [];
            for (let i = start; isInline(siblings[i]); i++) {
                const text = getSource(siblings[i]);
                parts.push(
                    siblings[i].type === Syntax.Code ? { text, code: (siblings[i] as TxtCodeNode).value } : { text }
                );
            }
            reportAll(node, engine.findInline(parts));
        };
        return {
            [Syntax.Str](node) {
                if (!ignored(node)) reportAll(node, engine.find(getSource(node)));
                checkInline(node);
            },
            [Syntax.Code](node) {
                checkInline(node);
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
                        reportAll(node, engine.find(comment.value), codeStart + comment.start + 2);
                }
            }
        };
    };
    return { linter: reporter, fixer: reporter };
}
