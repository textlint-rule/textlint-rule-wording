import type { CharMap } from "./char-map.js";

type Keyword = { text: string; ids: number[] };

/** The bit of a code unit that bitsOf has seen. */
const KNOWN = 0x80;
const pairHash = (first: number, second: number) => (first * 31 + second) & 0xffff;

/** The keywords that are compared with a text through the same map. */
class KeywordSet {
    /** Keywords by their first UTF-16 code unit, because most positions of a text start no keyword. */
    private readonly byFirst = new Map<number, Keyword[]>();
    /** Hashes of the first two code units. Most positions that could start a keyword are ruled out here. */
    private readonly pairs = new Uint8Array(0x10000);
    /** Code units that are a keyword of their own. */
    private readonly single = new Uint8Array(0x10000);
    constructor(readonly map: CharMap) {}
    add(text: string, id: number): void {
        const first = text.charCodeAt(0);
        if (text.length === 1) this.single[first] = 1;
        else this.pairs[pairHash(first, text.charCodeAt(1))] = 1;
        const keywords = this.byFirst.get(first) ?? [];
        this.byFirst.set(first, keywords);
        const keyword = keywords.find((k) => k.text === text);
        if (keyword) keyword.ids.push(id);
        else keywords.push({ text, ids: [id] });
    }
    /** True if a keyword can start here, or if the text has to be mapped as a whole. */
    needs(code: number): boolean {
        const mapped = this.map.get(code);
        return mapped === undefined || this.byFirst.has(mapped);
    }
    /** Add the keywords that start at index. False if the text has to be mapped as a whole. */
    match(text: string, index: number, found: Set<number>): boolean {
        const mapped = this.map.get(text.charCodeAt(index));
        if (mapped === undefined) return false;
        if (this.single[mapped] === 0) {
            const next = index + 1 < text.length ? this.map.get(text.charCodeAt(index + 1)) : undefined;
            if (next === undefined || this.pairs[pairHash(mapped, next)] === 0) return true;
        }
        for (const { text: keyword, ids } of this.byFirst.get(mapped) ?? []) {
            let length = 1;
            while (
                length < keyword.length &&
                index + length < text.length &&
                this.map.get(text.charCodeAt(index + length)) === keyword.charCodeAt(length)
            )
                length++;
            if (length === keyword.length) for (const id of ids) found.add(id);
        }
        return true;
    }
    /** Slower than match, but for every text. */
    matchWhole(text: string, found: Set<number>): void {
        const mapped = this.map.mapText(text);
        for (const keywords of this.byFirst.values())
            for (const keyword of keywords)
                if (mapped === undefined || mapped.includes(keyword.text)) for (const id of keyword.ids) found.add(id);
    }
}

/** Find which keywords occur in a text, by reading the text once however many keywords and maps there are. */
export class KeywordScanner {
    private readonly sets: KeywordSet[] = [];
    /** For each code unit, one bit for each set that needs it. Most positions need only this one look. */
    private neededBy = new Uint8Array(0);
    /** keyword is in the form that map gives to a text. */
    add(keyword: string, map: CharMap, id: number): void {
        let set = this.sets.find((s) => s.map === map);
        if (!set) this.sets.push((set = new KeywordSet(map)));
        set.add(keyword, id);
        this.neededBy = new Uint8Array(0);
    }
    private bitsOf(code: number): number {
        // The sets after the seventh share the last bit.
        return this.sets.reduce((bits, set, i) => (set.needs(code) ? bits | (1 << Math.min(i, 6)) : bits), KNOWN);
    }
    /** Add the ids of the keywords in the text to found. */
    scan(text: string, found: Set<number>): void {
        const { sets } = this;
        if (sets.length === 0) return;
        if (this.neededBy.length === 0) this.neededBy = new Uint8Array(0x10000);
        const { neededBy } = this;
        let whole: Set<KeywordSet> | undefined;
        for (let i = 0; i < text.length; i++) {
            const code = text.charCodeAt(i);
            let bits = neededBy[code];
            if (bits === KNOWN) continue;
            if (bits === 0) bits = neededBy[code] = this.bitsOf(code);
            for (let s = 0; s < sets.length; s++) {
                if ((bits & (1 << Math.min(s, 6))) === 0) continue;
                if (!sets[s].match(text, i, found)) (whole ??= new Set()).add(sets[s]);
            }
        }
        if (whole) for (const set of whole) set.matchWhole(text, found);
    }
}

type Literals = string[];
const longer = (a: Literals | undefined, b: Literals | undefined): Literals | undefined => {
    if (!a || !b) return a ?? b;
    const shortest = (literals: Literals) => Math.min(...literals.map((l) => l.length));
    return shortest(b) > shortest(a) ? b : a;
};

/**
 * Return literals of which at least one is in every match of the regexp, or undefined if they are unknown.
 * With the i flag, the literals are in the form of asciiCaseFold.
 * It reads only plain characters, groups, alternatives, classes and quantifiers, and gives up on anything else:
 * without literals the regexp is always tested, so giving up is slow but never wrong.
 */
export function requiredLiterals(source: string, flags: string): string[] | undefined {
    // The v flag changes how a class is written.
    if (flags.includes("v")) return undefined;
    const ignoreCase = flags.includes("i");
    const hasCase = (char: string) => char.toLowerCase() !== char || char.toUpperCase() !== char;
    let index = 0;
    class Unsupported extends Error {}
    const parseAlternatives = (): Literals | undefined => {
        const alternatives = [parseSequence()];
        while (source[index] === "|") {
            index++;
            alternatives.push(parseSequence());
            exact = undefined;
        }
        // Every alternative needs literals, because any of them can match.
        return alternatives.every((a) => a !== undefined) ? alternatives.flat() : undefined;
    };
    /** The text of the last sequence if it is the only text that the sequence matches. */
    let exact: string | undefined;
    const parseSequence = (): Literals | undefined => {
        let onlyLiterals = true;
        let best: Literals | undefined;
        let run = "";
        const endRun = () => {
            if (run) best = longer(best, [run]);
            run = "";
        };
        while (index < source.length && source[index] !== "|" && source[index] !== ")") {
            const char = String.fromCodePoint(source.codePointAt(index)!);
            let literal: string | undefined;
            let literals: Literals | undefined;
            if (char === "(") {
                const open = /\((?:\?(?:[:=!]|<[=!]|<[^>]+>))?/y;
                open.lastIndex = index;
                const prefix = open.exec(source)![0];
                if (prefix === "(" && source[index + 1] === "?") throw new Unsupported();
                index += prefix.length;
                const inner = parseAlternatives();
                if (source[index] !== ")") throw new Unsupported();
                index++;
                // The text of a lookaround is not in the match.
                if (!/[=!]$/.test(prefix)) {
                    literals = inner;
                    literal = exact;
                }
            } else if (char === "[") {
                for (index++; source[index] !== "]"; index++) if (source[index] === "\\") index++;
                index++;
            } else if (char === "\\") {
                const escaped = source[index + 1];
                if (/[dDsSwWbB]/.test(escaped)) index += 2;
                else if (/[\^$\\.*+?()[\]{}|/-]/.test(escaped)) {
                    literal = escaped;
                    index += 2;
                } else throw new Unsupported();
            } else {
                if (!/[.^$]/.test(char)) literal = char;
                index += char.length;
            }
            // With the i flag, only the other forms of ASCII letters are known.
            if (literal && char !== "(" && ignoreCase && hasCase(literal))
                literal = /[a-z]/i.test(literal) ? literal.toLowerCase() : undefined;
            const quantifier = /(?:[*+?]|\{(\d+)(?:,\d*)?\})\??/y;
            quantifier.lastIndex = index;
            const match = quantifier.exec(source);
            if (match) {
                index += match[0].length;
                const optional = /^[*?]/.test(match[0]) || Number(match[1]) === 0;
                endRun();
                onlyLiterals = false;
                if (!optional) best = longer(best, literal ? [literal] : literals);
            } else if (literal !== undefined) run += literal;
            else {
                endRun();
                onlyLiterals = false;
                best = longer(best, literals);
            }
        }
        exact = onlyLiterals && !best ? run : undefined;
        endRun();
        return best;
    };
    try {
        const literals = parseAlternatives();
        return index === source.length ? literals : undefined;
    } catch (error) {
        if (error instanceof Unsupported) return undefined;
        throw error;
    }
}
