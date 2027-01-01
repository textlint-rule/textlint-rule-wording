/** Find which groups of keywords occur in a text, by reading the text once however many keywords there are. */
export class KeywordScanner {
    /** Keywords by their first UTF-16 code unit, because most positions of a text start no keyword. */
    private readonly keywordsByFirst = new Map<number, { keyword: string; ids: number[] }[]>();
    add(keyword: string, id: number): void {
        const first = keyword.charCodeAt(0);
        const entries = this.keywordsByFirst.get(first) ?? [];
        this.keywordsByFirst.set(first, entries);
        const entry = entries.find((e) => e.keyword === keyword);
        if (entry) entry.ids.push(id);
        else entries.push({ keyword, ids: [id] });
    }
    scan(text: string, found: Set<number>): void {
        for (let i = 0; i < text.length; i++) {
            const entries = this.keywordsByFirst.get(text.charCodeAt(i));
            if (!entries) continue;
            for (const { keyword, ids } of entries) {
                if (text.startsWith(keyword, i)) for (const id of ids) found.add(id);
            }
        }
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
        }
        // Every alternative needs literals, because any of them can match.
        return alternatives.every((a) => a !== undefined) ? alternatives.flat() : undefined;
    };
    const parseSequence = (): Literals | undefined => {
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
                if (!/[=!]$/.test(prefix)) literals = inner;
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
            // With the i flag, a character with upper and lower case is not always written like this.
            if (literal && ignoreCase && hasCase(literal)) literal = undefined;
            const quantifier = /(?:[*+?]|\{(\d+)(?:,\d*)?\})\??/y;
            quantifier.lastIndex = index;
            const match = quantifier.exec(source);
            if (match) {
                index += match[0].length;
                const optional = /^[*?]/.test(match[0]) || Number(match[1]) === 0;
                endRun();
                if (!optional) best = longer(best, literal ? [literal] : literals);
            } else if (literal) run += literal;
            else {
                endRun();
                best = longer(best, literals);
            }
        }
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
