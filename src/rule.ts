import type { TextlintFixableRuleModule, TextlintRuleOptions, TextlintRuleReporter } from "@textlint/types";
import type { TxtNode, TxtParentNode } from "@textlint/ast-node-types";
import { WordingEngine } from "./engine.js";
import { textOfNode, type InlineNode } from "./inline-nodes.js";
import type { Finding, InlineNodeType, InlinePart, WordingOptions, WordingRule } from "./types.js";

export function createRule(
    loadRules: (options: WordingOptions, baseDirectory?: string) => WordingRule[],
    ruleFileVersions: (options: WordingOptions, baseDirectory?: string) => string[] | undefined = () => []
): TextlintFixableRuleModule<WordingOptions> {
    // textlint creates the rule for each document with the same options object, and parsing a dictionary
    // takes longer than matching it. An engine lives as long as its options, and a changed file replaces it.
    const loaded = new WeakMap<WordingOptions, { baseDirectory?: string; files: string[]; engine: WordingEngine }>();
    const getEngine = (options: TextlintRuleOptions<WordingOptions>, baseDirectory?: string): WordingEngine => {
        const files = ruleFileVersions(options, baseDirectory);
        const last = loaded.get(options);
        if (
            last &&
            last.baseDirectory === baseDirectory &&
            last.files.length === files?.length &&
            last.files.every((version, i) => version === files[i])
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
        const reportAll = (node: TxtNode, findings: Finding[]) => {
            for (const finding of findings) {
                const { range } = finding;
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
        const isNodeType = (type: string): type is InlineNodeType => engine.nodeTypes.has(type as InlineNodeType);
        /** Check texts and nodes that follow each other, starting from the first of them. */
        const checkInline = (node: TxtNode) => {
            if (engine.nodeTypes.size === 0 || !node.parent || ignored(node)) return;
            const siblings: readonly TxtNode[] = (node.parent as TxtParentNode).children;
            const isInline = (sibling?: TxtNode) =>
                sibling !== undefined && (sibling.type === Syntax.Str || isNodeType(sibling.type));
            const start = siblings.indexOf(node);
            if (isInline(siblings[start - 1])) return;
            const parts: InlinePart[] = [];
            for (let i = start; isInline(siblings[i]); i++) {
                const { type } = siblings[i];
                const text = getSource(siblings[i]);
                parts.push(isNodeType(type) ? { text, type, value: textOfNode(siblings[i] as InlineNode) } : { text });
            }
            reportAll(node, engine.findInline(parts));
        };
        return {
            [Syntax.Str](node) {
                if (!ignored(node)) reportAll(node, engine.find(getSource(node)));
                checkInline(node);
            },
            ...Object.fromEntries([...engine.nodeTypes].map((type) => [type, checkInline]))
        };
    };
    return { linter: reporter, fixer: reporter };
}
