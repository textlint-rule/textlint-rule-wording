// Reproducible migration of the pinned js-primer dictionary, not a general PRH importer.
const fs = require("node:fs");
const path = require("node:path");
const { parse, stringify } = require("yaml");
const { Rule } = require("prh/lib/rule");
const { WordingEngine } = require("../lib/engine.js");
const root = path.resolve(__dirname, "..");
/** @typedef {import("prh/lib/raw").Rule & { prh?: string }} PrhRule */
/** @typedef {import("../src/types.js").WordingRule} WordingRule */
/** @type {{ rules: PrhRule[] }} */
const original = parse(fs.readFileSync(path.join(root, "test/fixtures/upstream/js-primer-prh.yml"), "utf8"));

// Preserve the explicit exceptions even where ICU currently treats a longer word as one segment.
const rewrites = new Map([
    ["/クロージャ(?!ー)/", { patterns: "クロージャ", except: "クロージャー" }],
    ["/ローカルサーバ(?!ー)/", { patterns: "ローカルサーバ", except: "ローカルサーバー" }],
    ["/エディタ(?!ー)/", { patterns: "エディタ", except: "エディター" }],
    ["/エントリ(?!ー)/", { patterns: "エントリ", except: "エントリー" }],
    ["/サーバ(?!ー)/", { patterns: "サーバ", except: "サーバー" }],
    ["/フィルタ(?!ー)(?!リング)/", { patterns: "フィルタ", except: ["フィルター", "フィルタリング"] }],
    ["/ユーザ(?!ー)/", { patterns: "ユーザ", except: "ユーザー" }],
    ["/空文字(?!列)/", { patterns: "空文字", except: "空文字列" }],
    ["/どういう(?!こと)/", { patterns: "どういう", except: "どういうこと" }],
    ["/良い(?!例)/", { patterns: "良い", except: "良い例" }],
    ["/関わ?らず/", { patterns: ["関わらず", "関らず"] }],
    ["/(丁度|調度)/", { patterns: ["丁度", "調度"] }],
    ["/(一|ひと)通り/", { patterns: ["一通り", "ひと通り"] }],
    ["/ReVIEW/", { patterns: "ReVIEW" }],
    ["/->/", { patterns: "->" }]
]);

// These are the only regexpMustEmpty rules in the pinned source. Express them
// using the regular exception syntax rather than exposing a PRH-specific option.
const captureExceptions = new Map([
    ["(変)?更に", { regexp: "更に", except: "変更に" }],
    [
        "(記|大|仕|議)?事(?!情|件|前|後|例|実|体|態|項|録)",
        { regexp: "事(?!情|件|前|後|例|実|体|態|項|録)", except: "(?:記|大|仕|議)事" }
    ]
]);

/** @param {PrhRule} raw @param {number} i @returns {WordingRule} */
function exactRule(raw, i) {
    const compiled = new Rule(raw);
    const exception = raw.regexpMustEmpty ? captureExceptions.get(compiled.pattern.source) : undefined;
    if (raw.regexpMustEmpty && !exception) throw new Error("Unreviewed regexpMustEmpty rule");
    return {
        id: `js-primer-${String(i + 1).padStart(3, "0")}`,
        patterns: {
            regexp: exception?.regexp ?? compiled.pattern.source,
            flags: compiled.pattern.flags.replace(/[gy]/g, "")
        },
        ...(exception ? { except: { regexp: exception.except } } : {}),
        expected: raw.expected,
        ...(raw.prh ? { message: `$& => ${raw.expected}\n${raw.prh}` } : {}),
        ...(raw.specs ? { specs: raw.specs.map(({ from, to }) => ({ input: from, output: to })) } : {})
    };
}

/** @param {PrhRule} raw @param {number} i @returns {WordingRule} */
function migrate(raw, i) {
    const exact = exactRule(raw, i);
    if (raw.regexpMustEmpty) return exact;
    const source = raw.pattern || raw.patterns;
    if (source === undefined || source === null) {
        const { patterns, ...canonical } = exact;
        return canonical;
    }
    const alternatives = Array.isArray(source) ? source : [source];
    const exceptions = [];
    const patterns = alternatives.flatMap((p) => {
        if (rewrites.has(p)) {
            const rewrite = rewrites.get(p);
            exceptions.push(
                ...(Array.isArray(rewrite.except) ? rewrite.except : rewrite.except ? [rewrite.except] : [])
            );
            return Array.isArray(rewrite.patterns) ? rewrite.patterns : [rewrite.patterns];
        }
        const regex = /^\/(.*)\/([gimy]*)$/.exec(p);
        if (regex)
            return [
                {
                    regexp: regex[1],
                    flags: [...new Set(`${regex[2].replace(/[gy]/g, "")}mu`)].join("")
                }
            ];
        return [p];
    });
    const migrated = { ...exact, patterns: patterns.length === 1 ? patterns[0] : patterns };
    if (exceptions.length) migrated.except = exceptions;
    if (raw.expected === "$1分割代入$2") {
        migrated.patterns = ["Destructuring assignment", "Destructuring"];
        migrated.ignoreCase = true;
        migrated.expected = "分割代入";
        migrated.except = [
            { regexp: "分割代入[（(]Destructuring(?: assignment)?", flags: "i" },
            { regexp: "\\{#[^}]+\\}" }
        ];
        migrated.description = "元辞書の未定義キャプチャ $1/$2 と前後の文字の巻き込みを修正。対訳の併記は除外する。";
        migrated.specs = [
            { input: " Destructuring assignment", output: " 分割代入" },
            { input: "DestructuringX", errors: 0 },
            { input: "分割代入（Destructuring assignment）", errors: 0 },
            { input: "{#object-destructuring}", errors: 0 },
            { input: "{#destructuring-assignment}", errors: 0 }
        ];
    }
    if (raw.expected === "リスナー関数") {
        migrated.except = ["イベントハンドラ", "イベントハンドラー", "イベントハンドラ関数", "イベントハンドラー関数"];
        migrated.description = "イベントハンドラの訂正は、その語句全体のルールに任せる。";
    }
    // The source's dangling '$' demonstrably turns 上手く into うま$. Retain the captured inflection.
    if (raw.expected === "うま$") {
        migrated.expected = "うま$1";
        migrated.description = "元辞書の expected: うま$ を うま$1 に修正。活用語尾を残す。";
        migrated.specs = [
            { input: "上手く", output: "うまく" },
            { input: "上手い", output: "うまい" }
        ];
    }
    return migrated;
}

/** @type {WordingRule[]} */
const additionalRules = [
    {
        id: "js-primer-nanika",
        description: "なにか は Intl.Segmenter では1語。元の なに => 何 の訂正を、この表現でも維持する。",
        patterns: "なにか",
        expected: "何か",
        specs: [
            { input: "thisとはなにか", output: "thisとは何か" },
            { input: "なにか間違っています", output: "何か間違っています" }
        ]
    }
];

function generate() {
    const migrated = [...original.rules.map(migrate), ...additionalRules];
    const exact = original.rules.map(exactRule);
    const failures = [];
    for (const rule of migrated) {
        try {
            new WordingEngine([rule]).verifySpecs();
        } catch (error) {
            failures.push(error.message);
        }
    }
    if (failures.length) throw new Error(failures.join("\n"));
    new WordingEngine(exact).verifySpecs();
    const dictionary = { version: 1, language: "ja", rules: migrated };
    fs.writeFileSync(
        path.join(root, "examples/js-primer.yml"),
        "# js-primer/prh.yml を移植。出典・差分は docs/js-primer-migration.md を参照。\n" +
            stringify(dictionary, { lineWidth: 0 })
    );
    fs.writeFileSync(
        path.join(root, "test/fixtures/js-primer-exact.json"),
        JSON.stringify({ version: 1, language: "ja", rules: exact }, null, 2) + "\n"
    );
    console.log(
        JSON.stringify(
            {
                rules: migrated.length,
                sourceSpecs: original.rules.flatMap((r) => r.specs ?? []).length,
                canonical: migrated.filter((r) => !r.patterns).length,
                regexRules: migrated.filter((r) =>
                    (Array.isArray(r.patterns) ? r.patterns : [r.patterns]).some(
                        (p) => p && typeof p === "object" && "regexp" in p
                    )
                ).length
            },
            null,
            2
        )
    );
}
if (require.main === module) generate();
module.exports = { original, migrate, exactRule, additionalRules, generate };
