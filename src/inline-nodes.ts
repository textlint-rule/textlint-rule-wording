import type { InlineNodeType, InlinePart } from "./types.js";

/** The nodes of TxtAST that can stand between texts in a paragraph. */
export const inlineNodeTypes = [
    "Code",
    "Link",
    "LinkReference",
    "Image",
    "ImageReference",
    "Strong",
    "Emphasis",
    "Delete",
    "Html",
    "Break"
] as const satisfies readonly InlineNodeType[];

export type InlineNode = {
    type: string;
    value?: unknown;
    alt?: unknown;
    children?: readonly InlineNode[];
};

/** The text that a reader sees in a node, without the markup around it or in it. */
export function textOfNode(node: InlineNode): string {
    if (node.type === "Break") return "\n";
    if (node.children) return node.children.map((child) => (child.type === "Html" ? "" : textOfNode(child))).join("");
    return typeof node.value === "string" ? node.value : typeof node.alt === "string" ? node.alt : "";
}

// The label and the destination of a link, with one level of brackets inside.
const label = /(?:\\.|`[^`]*`|!?\[[^[\]]*\](?:\([^()\s]*\))?|[^[\]\\`])/u.source;
const destination = /\((?:[^()\s]|\([^()\s]*\))*(?:\s+"[^"]*")?\)/u.source;
const reference = /\[[^[\]]+\]/u.source;
/** How each type is written in Markdown. The name of the group is the type, and holds the content. */
const notations: Record<InlineNodeType, string> = {
    Code: /(?<!`)(?<fence>`+)(?!`)(?<Code>.+?)(?<!`)\k<fence>(?!`)/u.source,
    Image: `!\\[(?<Image>${label}*)\\]${destination}`,
    ImageReference: `!\\[(?<ImageReference>${label}*)\\]${reference}`,
    Link: `\\[(?<Link>${label}*)\\]${destination}|<(?<autolink>https?:\\/\\/[^\\s<>]+)>`,
    LinkReference: `\\[(?<LinkReference>${label}+)\\]${reference}`,
    Html: /(?<Html><!--.*?-->|<\/?[A-Za-z][^<>]*>)/u.source,
    Strong: /\*\*(?=\S)(?<Strong>.+?)(?<=\S)\*\*(?!\*)/u.source,
    Emphasis: /\*(?![\s*])(?<Emphasis>[^*]+?)(?<=\S)\*(?!\*)/u.source,
    Delete: /~~(?=\S)(?<Delete>.+?)(?<=\S)~~/u.source,
    Break: /(?<Break>(?: {2,}|\\)\n)/u.source
};
const escape = /\\[!-/:-@[-`{-~]/u.source;
/** Other notations have no effect inside these, so they are always read, even if they end up as text. */
const opaqueTypes: readonly InlineNodeType[] = ["Code", "Image", "ImageReference"];
const allTypes: ReadonlySet<InlineNodeType> = new Set(inlineNodeTypes);

/**
 * Split a spec into texts and nodes of the types, without a Markdown parser, so that the engine does not depend on one.
 * It reads the common notations of Markdown, and is not a replacement for the parser of a document.
 * The notations of other types stay in the text, so a node inside them is found as in a document.
 */
export function splitInlineNodes(text: string, types: ReadonlySet<InlineNodeType> = allTypes): InlinePart[] {
    const read = [...new Set([...opaqueTypes, ...types])].map((type) => notations[type]);
    const parts: InlinePart[] = [];
    let end = 0;
    for (const match of text.matchAll(new RegExp([escape, ...read].join("|"), "gsu"))) {
        const { autolink, ...contents } = match.groups!;
        const type = autolink === undefined ? inlineNodeTypes.find((t) => contents[t] !== undefined) : "Link";
        if (!type || !types.has(type)) continue;
        if (match.index > end) parts.push({ text: text.slice(end, match.index) });
        parts.push({ text: match[0], type, value: autolink ?? valueOf(type, contents[type]!) });
        end = match.index + match[0].length;
    }
    if (end < text.length) parts.push({ text: text.slice(end) });
    return parts;
}

function valueOf(type: InlineNodeType, content: string): string {
    if (type === "Break") return "\n";
    if (type === "Html") return content;
    // As in Markdown, one space on both sides is not part of the code.
    if (type === "Code") return content.replace(/^ (.*[^ ].*) $/su, "$1");
    return splitInlineNodes(content)
        .map((part) => (part.type === "Html" ? "" : (part.value ?? part.text)))
        .join("");
}
