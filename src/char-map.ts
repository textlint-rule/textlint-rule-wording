import type { MatchOptions } from "./types.js";

export type Options = Required<MatchOptions>;

export function transform(text: string, options: Options): string {
    let value = options.normalize ? text.normalize(options.normalize) : text;
    if (options.ignoreCase) value = value.toLocaleLowerCase(options.language);
    return value;
}

/** The lowercase of Σ depends on its place in the word, so only the segmented view is accurate. */
export const hasContextualCase = (text: string, options: Options): boolean => options.ignoreCase && /[Σσς]/u.test(text);

const EMPTY = 0;
const UNSTABLE = 0xffff;
/** Characters that can join the character before them, or that are half of a character. */
const joining = /[\p{M}\p{Cs}\r\u1100-\u11ff\ua960-\ua97f\ud7b0-\ud7ff]/u;
const graphemes = () => new Intl.Segmenter("en", { granularity: "grapheme" });

/** Kana, ideographs and common punctuation never change, which saves checking thousands of them one by one. */
const isUnchanged = (code: number) =>
    (code >= 0x3041 && code <= 0x3096) ||
    (code >= 0x30a1 && code <= 0x30fa) ||
    code === 0x30fc ||
    (code >= 0x4e00 && code <= 0x9fff) ||
    (code >= 0x3001 && code <= 0x3020) ||
    code === 0x0a ||
    (code >= 0x20 && code <= 0x40) ||
    (code >= 0x5b && code <= 0x7e);

/**
 * Transform a text one UTF-16 code unit at a time, without creating the transformed text.
 * A code unit is stable if its transformed form is one code unit whatever the characters next to it are,
 * and if it is a grapheme of its own. In a text of stable code units, every offset stays the same.
 */
export class CharMap {
    private readonly table = new Uint16Array(0x10000);
    private segmenter?: Intl.Segmenter;
    /** mapText maps a whole text. It returns undefined if the result depends on how the text is split. */
    constructor(
        private readonly mapChar: (char: string) => string | undefined,
        readonly mapText: (text: string) => string | undefined
    ) {}
    static forOptions(options: Options): CharMap {
        const map: CharMap = new CharMap(
            (char) => {
                if (isUnchanged(char.charCodeAt(0))) return char;
                if (joining.test(char) || hasContextualCase(char, options)) return undefined;
                const transformed = transform(char, options);
                if (transformed.length !== 1 || joining.test(transformed)) return undefined;
                map.segmenter ??= graphemes();
                return [...map.segmenter.segment(`a${char}a`)].length === 3 ? transformed : undefined;
            },
            (text) => (hasContextualCase(text, options) ? undefined : transform(text, options))
        );
        return map;
    }
    /** The transformed code unit, or undefined if it is not stable. */
    get(code: number): number | undefined {
        let mapped = this.table[code];
        if (mapped === EMPTY) {
            mapped = this.mapChar(String.fromCharCode(code))?.charCodeAt(0) ?? UNSTABLE;
            this.table[code] = mapped;
        }
        return mapped === UNSTABLE ? undefined : mapped;
    }
    isStable(text: string): boolean {
        for (let i = 0; i < text.length; i++) if (this.get(text.charCodeAt(i)) === undefined) return false;
        return true;
    }
}

/**
 * Give the letters that match each other with the i and u flags the same form, for ASCII letters only.
 * ſ and the Kelvin sign are the only other characters that match an ASCII letter.
 */
export const foldAsciiCase = (text: string): string =>
    text.replace(/[A-Z\u017f\u212a]/g, (char) =>
        char === "\u017f" ? "s" : char === "\u212a" ? "k" : char.toLowerCase()
    );
export const asciiCaseFold = new CharMap(foldAsciiCase, foldAsciiCase);
