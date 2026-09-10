// Read-only comparison against a local js-primer checkout. All outputs stay in this project.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { execFileSync } = require("node:child_process");
const { TextlintKernel } = require("@textlint/kernel");
const markdown = require("@textlint/textlint-plugin-markdown").default;
const prh = require("textlint-rule-prh").default;
const wording = require("../lib/index.js");
const { original, migrate } = require("./migrate-js-primer.cjs");
const { WordingEngine } = require("../lib/engine.js");
const root = path.resolve(__dirname, "..");
if (!process.argv[2]) {
    console.error("Usage: pnpm verify:js-primer /path/to/js-primer");
    process.exit(1);
}
const repo = path.resolve(process.argv[2]);
const git = (...args) =>
    execFileSync("git", ["-C", repo, ...args], { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 }).trimEnd();
const kernel = new TextlintKernel();
const base = { ext: ".md", plugins: [{ pluginId: "markdown", plugin: markdown }] };
const oldOptions = {
    ...base,
    rules: [
        {
            ruleId: "prh",
            rule: prh,
            options: { rulePaths: [path.join(root, "test/fixtures/upstream/js-primer-prh.yml")] }
        }
    ]
};
const exactOptions = {
    ...base,
    rules: [
        {
            ruleId: "wording",
            rule: wording,
            options: { rulePaths: [path.join(root, "test/fixtures/js-primer-exact.json")] }
        }
    ]
};
const newOptions = {
    ...base,
    rules: [{ ruleId: "wording", rule: wording, options: { rulePaths: [path.join(root, "examples/js-primer.yml")] } }]
};
const key = (message) => JSON.stringify([message.fix?.range ?? message.range, message.fix?.text ?? null]);
const details = (m, text) => ({
    line: m.line,
    column: m.column,
    range: m.fix?.range ?? m.range,
    actual: text.slice(...(m.fix?.range ?? m.range)),
    expected: m.fix?.text,
    context: text.slice(Math.max(0, m.index - 35), m.index + 65).replace(/\r?\n/g, " ")
});

async function main() {
    const files = git("ls-files", "-z", "source/**/*.md").split("\0").filter(Boolean).sort();
    if (!files.length) throw new Error(`No tracked source Markdown files in ${repo}`);
    const report = {
        sourceCommit: git("rev-parse", "HEAD"),
        dictionaryCommit: "f3a51627d773122221a230604b49a65444980b09",
        workingTree: git("status", "--porcelain"),
        dictionarySha256: crypto
            .createHash("sha256")
            .update(fs.readFileSync(path.join(root, "test/fixtures/upstream/js-primer-prh.yml")))
            .digest("hex"),
        runtime: { node: process.version, icu: process.versions.icu, unicode: process.versions.unicode },
        scope: "Tracked source/**/*.md working tree; each rule in isolation, PRH-default Markdown scopes, without js-primer's other rules or filters",
        rules: original.rules.length,
        sourceSpecs: original.rules.flatMap((r) => r.specs ?? []).length,
        files: files.length,
        bytes: 0,
        originalFindings: 0,
        migratedFindings: 0,
        exactFindings: 0,
        shared: 0,
        rangeChanges: [],
        originalOnly: [],
        migratedOnly: [],
        exactDifferences: [],
        history: []
    };
    const corpusHash = crypto.createHash("sha256");
    for (const [i, file] of files.entries()) {
        const text = fs.readFileSync(path.join(repo, file), "utf8");
        corpusHash.update(file + "\0" + text + "\0");
        report.bytes += Buffer.byteLength(text);
        const old = (await kernel.lintText(text, oldOptions)).messages;
        const exact = (await kernel.lintText(text, exactOptions)).messages;
        const next = (await kernel.lintText(text, newOptions)).messages;
        // Compare actual edits; duplicate dictionary messages do not mean extra corrections.
        const oldKeys = new Set(old.map(key));
        const nextKeys = new Set(next.map(key));
        const exactKeys = new Set(exact.map(key));
        report.originalFindings += oldKeys.size;
        report.exactFindings += exactKeys.size;
        report.migratedFindings += nextKeys.size;
        report.shared += [...oldKeys].filter((k) => nextKeys.has(k)).length;
        const apply = (m) => text.slice(0, m.fix.range[0]) + m.fix.text + text.slice(m.fix.range[1]);
        const oldOnly = old.filter((m) => !nextKeys.has(key(m)));
        const nextOnly = next.filter((m) => !oldKeys.has(key(m)));
        const pairedOld = new Set();
        const pairedNew = new Set();
        for (const oldMessage of oldOnly) {
            const nextMessage = nextOnly.find((m) => apply(m) === apply(oldMessage));
            if (nextMessage) {
                pairedOld.add(key(oldMessage));
                pairedNew.add(key(nextMessage));
                report.rangeChanges.push({
                    file,
                    original: details(oldMessage, text),
                    migrated: details(nextMessage, text)
                });
            }
        }
        report.originalOnly.push(
            ...oldOnly.filter((m) => !pairedOld.has(key(m))).map((m) => ({ file, ...details(m, text) }))
        );
        report.migratedOnly.push(
            ...nextOnly.filter((m) => !pairedNew.has(key(m))).map((m) => ({ file, ...details(m, text) }))
        );
        if (JSON.stringify([...oldKeys].sort()) !== JSON.stringify([...exactKeys].sort())) {
            const originalOnly = old.filter((m) => !exactKeys.has(key(m)));
            const exactOnly = exact.filter((m) => !oldKeys.has(key(m)));
            const unexpected =
                originalOnly.length > 0 ||
                exactOnly.some(
                    (m) => !old.some((o) => o.fix.range[0] < m.fix.range[1] && m.fix.range[0] < o.fix.range[1])
                );
            report.exactDifferences.push({
                file,
                originalOnly: originalOnly.map((m) => details(m, text)),
                exactOnly: exactOnly.map((m) => details(m, text)),
                unexpected
            });
        }
        if ((i + 1) % 20 === 0) console.log(`Compared ${i + 1}/${files.length} files`);
    }
    report.corpusSha256 = corpusHash.digest("hex");
    // These historical commits explicitly changed terminology and explain intended corrections.
    for (const [commit, before, after] of [
        ["615ef21925fd37042c5432869aab36d5dcc3f0e2", "匿名関数", "無名関数"],
        ["3f690cc34", "戻り値", "返り値"]
    ]) {
        const fullCommit = git("rev-parse", commit);
        const diff = git("show", "--format=", "--unified=0", fullCommit, "--", "source");
        const lines = [
            ...new Set(
                diff
                    .split("\n")
                    .filter((line) => line.startsWith("-") && !line.startsWith("---") && line.includes(before))
                    .map((line) => line.slice(1))
            )
        ];
        const index = original.rules.findIndex(
            (r) => r.expected === after && [r.pattern, r.patterns].flat().includes(before)
        );
        if (index < 0) throw new Error(`Missing historical rule: ${before}`);
        const engine = new WordingEngine([migrate(original.rules[index], index)]);
        const failures = lines.filter((line) => engine.fix(line) !== line.replaceAll(before, after));
        report.history.push({
            commit: fullCommit,
            before,
            after,
            cases: lines.length,
            passed: lines.length - failures.length,
            failures
        });
    }
    fs.writeFileSync(path.join(root, "docs/js-primer-comparison.json"), JSON.stringify(report, null, 2) + "\n");
    console.log(
        JSON.stringify(
            {
                files: report.files,
                bytes: report.bytes,
                original: report.originalFindings,
                exact: report.exactFindings,
                migrated: report.migratedFindings,
                shared: report.shared,
                equivalentRangeChanges: report.rangeChanges.length,
                originalOnly: report.originalOnly.length,
                migratedOnly: report.migratedOnly.length,
                exactDifferenceFiles: report.exactDifferences.length,
                history: report.history.map(({ failures, ...r }) => r)
            },
            null,
            2
        )
    );
    if (
        report.exactDifferences.some((entry) => entry.unexpected) ||
        report.history.some((entry) => entry.failures.length)
    )
        process.exitCode = 1;
}
main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
