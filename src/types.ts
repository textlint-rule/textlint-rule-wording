export type Boundary = "word" | "none";
export type TokenPattern =
    | string
    /** type: Code matches one inline code; regexp is then tested against its content without the markup around it. */
    | { type?: "Code"; regexp: string; flags?: string; capture?: string }
    | { type?: "Code"; any: true; capture?: string };
/** A piece of text in document order. code is the content if the piece is an inline code. */
export interface InlinePart {
    text: string;
    code?: string;
}
export type Pattern =
    | string
    | { literal: string; boundary?: Boundary }
    | { sequence: string | TokenPattern[]; separator?: string }
    | { regexp: string; flags?: string; boundary?: Boundary };
export type Patterns = Pattern | Pattern[];
export interface MatchOptions {
    /** BCP 47 language tag. Defaults to ja, independent of the machine's locale. */
    language?: string;
    ignoreCase?: boolean;
    normalize?: false | "NFC" | "NFKC";
    whitespace?: "exact" | "flexible";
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
    suggestions?: (string | { text: string; message: string })[];
    except?: Patterns;
    specs?: Spec[];
}
export interface Dictionary extends MatchOptions {
    version: 1;
    rules?: WordingRule[];
}
export interface WordingOptions extends MatchOptions {
    rules?: WordingRule[];
    rulePaths?: string[];
    ruleContents?: string[];
    checkLink?: boolean;
    checkBlockQuote?: boolean;
    checkEmphasis?: boolean;
    checkHeader?: boolean;
    checkParagraph?: boolean;
    checkCodeComment?: string[];
    debug?: boolean;
}
export interface Finding {
    ruleId: string;
    range: [number, number];
    actual: string;
    message: string;
    expected?: string;
    suggestions: { text: string; message: string }[];
}
