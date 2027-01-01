export type Severity = "error" | "warning" | "info";
export type Boundary = "word" | "none";
export type TokenPattern =
    | string
    /** With type, the token matches one node of that type, and regexp is tested against its text without markup. */
    | { type?: InlineNodeType; regexp: string; flags?: string; capture?: string }
    | { type?: InlineNodeType; any: true; capture?: string };
/** The types of TxtAST nodes that can stand between texts in a paragraph. */
export type InlineNodeType =
    | "Code"
    | "Link"
    | "LinkReference"
    | "Image"
    | "ImageReference"
    | "Strong"
    | "Emphasis"
    | "Delete"
    | "Html"
    | "Break";
/** A piece of a document in order: a text, or a node with its type and its text without markup. */
export type InlinePart =
    | { text: string; type?: undefined; value?: undefined }
    | { text: string; type: InlineNodeType; value: string };
export type Pattern =
    | string
    | { literal: string; boundary?: Boundary }
    | { sequence: TokenPattern[] }
    | { regexp: string; flags?: string; boundary?: Boundary };
export type Patterns = Pattern | Pattern[];
export interface MatchOptions {
    /** BCP 47 language tag. Defaults to ja, independent of the machine's locale. */
    language?: string;
    ignoreCase?: boolean;
    normalize?: false | "NFC" | "NFKC";
}
export interface Spec {
    input: string;
    output?: string;
    errors?: number;
    suggestions?: string[];
}
export interface WordingRule extends MatchOptions {
    id?: string;
    description?: string;
    patterns?: Patterns;
    expected?: string;
    message?: string;
    /** Used unless the textlint options set severity. Needs textlint 16.2.6 or later. */
    severity?: Severity;
    suggestions?: (string | { text: string; message: string })[];
    except?: Patterns;
    specs?: Spec[];
}
export interface Dictionary extends MatchOptions {
    /** For editors. wording does not read it. */
    $schema?: string;
    version: 1;
    rules?: WordingRule[];
}
export interface WordingOptions extends MatchOptions {
    rules?: WordingRule[];
    rulePaths?: string[];
    ruleContents?: string[];
    /** IDs of dictionary rules to turn off, for example in a shared dictionary. */
    disabledRules?: string[];
    checkLink?: boolean;
    checkBlockQuote?: boolean;
    checkEmphasis?: boolean;
    checkHeader?: boolean;
    checkParagraph?: boolean;
}
export interface Finding {
    ruleId: string;
    range: [number, number];
    actual: string;
    /** Ends with the id of the rule in parentheses if the dictionary gives one. */
    message: string;
    expected?: string;
    severity?: Severity;
    suggestions: { text: string; message: string }[];
}
