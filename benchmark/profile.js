// Measure the performance of the working tree, and compare it with another commit.
//
// Usage: node benchmark/profile.js --help
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const ROOT = path.resolve(import.meta.dirname, "..");
const WORKER = path.join(import.meta.dirname, "worker.js");
const DOCUMENTS = {
    repository: "https://github.com/js-primer/js-primer.git",
    commit: "f91b59501701326b73f9f73cd78bbffa995763a3"
};
const ROUNDS = 5;
const CPU_PASSES = 20;
const TOP_FUNCTIONS = 10;
// A smaller difference than these is the noise of the machine.
const NOISE = { ratio: 1.15, ms: 2 };

const help = `Usage:
  pnpm profile                  Measure the working tree.
  pnpm compare [--base <ref>]   Measure another commit too. Default: origin/main.

Options:
  --out-dir <dir>    Where the Markdown, JSON, and CPU profiles go. Default: profile-result
  --cache-dir <dir>  Where the documents and the build of the base are kept.
                     Default: ~/.cache/textlint-rule-wording-profile
`;

const log = (message) => process.stderr.write(`[profile] ${message}\n`);
// The output of a command goes to stderr, because stdout is the Markdown.
const run = (command, args, cwd = ROOT) => execFileSync(command, args, { cwd, stdio: ["ignore", 2, "inherit"] });
const git = (args, cwd = ROOT) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
const median = (values) => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)];

/** Create a directory only when create has finished, so that a run that was stopped leaves nothing incomplete. */
function cached(directory, create) {
    const marker = `${directory}.done`;
    if (fs.existsSync(marker) && fs.existsSync(directory)) return directory;
    fs.rmSync(directory, { recursive: true, force: true });
    fs.mkdirSync(path.dirname(directory), { recursive: true });
    create();
    fs.writeFileSync(marker, "");
    return directory;
}

function prepareDocuments(cacheDir) {
    const { repository, commit } = DOCUMENTS;
    const directory = cached(path.join(cacheDir, `documents-${commit}`), () => {
        const checkout = path.join(cacheDir, `documents-${commit}`);
        log(`downloading the documents of ${repository}`);
        fs.mkdirSync(checkout);
        git(["init", "--quiet"], checkout);
        git(["sparse-checkout", "set", "source"], checkout);
        git(["fetch", "--quiet", "--depth=1", "--filter=blob:none", repository, commit], checkout);
        git(["remote", "add", "origin", repository], checkout);
        git(["checkout", "--quiet", "FETCH_HEAD"], checkout);
    });
    return path.join(directory, "source");
}

function prepareBase(ref, cacheDir) {
    const commit = git(["rev-parse", "--verify", `${ref}^{commit}`]);
    const directory = path.join(cacheDir, `base-${commit}`);
    cached(directory, () => {
        log(`building the base ${ref}`);
        git(["worktree", "prune"]);
        git(["worktree", "add", "--quiet", "--detach", directory, commit]);
        // The scripts of the package would change the Git configuration of this repository.
        run("pnpm", ["install", "--frozen-lockfile", "--ignore-scripts"], directory);
        run("pnpm", ["build"], directory);
    });
    return { name: "base", root: directory, label: `\`${ref}\` (${commit.slice(0, 12)})` };
}

function prepareHead() {
    log("building the working tree");
    run("pnpm", ["build"]);
    const changed = git(["status", "--porcelain", "--untracked-files=no"]) ? " with uncommitted changes" : "";
    return { name: "head", root: ROOT, label: `${git(["rev-parse", "HEAD"]).slice(0, 12)}${changed}` };
}

const worker = (build, documents, measurement, { nodeArgs = [], args = [] } = {}) =>
    JSON.parse(
        execFileSync(process.execPath, [...nodeArgs, WORKER, measurement, build.root, documents, ...args], {
            encoding: "utf8",
            maxBuffer: 256 * 1024 * 1024,
            stdio: ["ignore", "pipe", "inherit"]
        })
    );

/** The time of each function in ms for one pass, without the functions that it calls. */
function functionTimes(profile, root) {
    const nodes = new Map(profile.nodes.map((node) => [node.id, node.callFrame]));
    const times = new Map();
    for (const [i, id] of profile.samples.entries()) {
        const { functionName, url } = nodes.get(id);
        if (functionName === "(idle)" || functionName === "(root)") continue;
        const file = url.startsWith("file:") ? fileURLToPath(url) : url;
        const place = file.includes("/node_modules/")
            ? file.slice(file.lastIndexOf("/node_modules/") + "/node_modules/".length)
            : path.isAbsolute(file)
              ? path.relative(root, file)
              : file;
        const key = `${functionName || "(anonymous)"}${place ? ` — ${place}` : ""}`;
        times.set(key, (times.get(key) ?? 0) + profile.timeDeltas[i] / 1000 / CPU_PASSES);
    }
    return times;
}

function measure(builds, documents, outDir) {
    log("comparing the results");
    const results = Object.fromEntries(builds.map((build) => [build.name, worker(build, documents, "results")]));
    const rounds = Object.fromEntries(builds.map((build) => [build.name, []]));
    for (let round = 1; round <= ROUNDS; round++) {
        log(`measuring the times: ${round} of ${ROUNDS}`);
        // The builds take turns, so that a slow moment of the machine affects both.
        for (const build of builds) rounds[build.name].push(worker(build, documents, "times"));
    }
    return builds.map((build) => {
        log(`profiling the ${build.name}`);
        const file = `${build.name}.cpuprofile`;
        const nodeArgs = ["--cpu-prof", `--cpu-prof-dir=${outDir}`, `--cpu-prof-name=${file}`];
        worker(build, documents, "cpu", { nodeArgs, args: [String(CPU_PASSES)] });
        const of = (key) => rounds[build.name].map((times) => times[key]);
        return {
            ...build,
            ...results[build.name],
            loadMs: median(of("loadMs")),
            firstMs: median(of("firstMs")),
            fastestMs: Math.min(...of("fastestMs")),
            functions: functionTimes(JSON.parse(fs.readFileSync(path.join(outDir, file), "utf8")), build.root)
        };
    });
}

const table = (rows) =>
    [rows[0], rows[0].map((_, i) => (i === 0 ? "---" : "---:")), ...rows.slice(1)]
        .map((row) => `| ${row.join(" | ")} |`)
        .join("\n");
const ms = (value) => (value === undefined ? "-" : `${value.toFixed(1)} ms`);
function change(base, head) {
    const ratio = `${(head / base).toFixed(2)}x`;
    if (Math.abs(head - base) < NOISE.ms) return ratio;
    return head > base * NOISE.ratio ? `${ratio} ⚠️ slower` : base > head * NOISE.ratio ? `${ratio} faster` : ratio;
}

function differences(base, head) {
    const keys = (build) => new Set(build.results.map((result) => JSON.stringify(result)));
    const [baseKeys, headKeys] = [keys(base), keys(head)];
    return [
        ...base.results.filter((r) => !headKeys.has(JSON.stringify(r))).map((r) => ({ ...r, only: "base" })),
        ...head.results.filter((r) => !baseKeys.has(JSON.stringify(r))).map((r) => ({ ...r, only: "head" }))
    ];
}

function renderMarkdown(builds) {
    const head = builds.at(-1);
    const base = builds.length === 2 ? builds[0] : undefined;
    const row = (title, key) => [
        title,
        ...builds.map((build) => ms(build[key])),
        ...(base ? [change(base[key], head[key])] : [])
    ];
    const names = [
        ...new Set(
            builds.flatMap(({ functions }) =>
                [...functions]
                    .sort((a, b) => b[1] - a[1])
                    .slice(0, TOP_FUNCTIONS)
                    .map(([name]) => name)
            )
        )
    ];
    const lines = [
        "## Performance profile",
        "",
        ...builds.map(({ name, label }) => `- ${name}: ${label}`),
        `- ${head.documents} documents of js-primer (${head.characters.toLocaleString("en-US")} characters), Node.js ${process.version}`,
        "",
        table([
            ["Time of the rule", ...builds.map(({ name }) => name), ...(base ? ["head / base"] : [])],
            row("Load the rule and the dictionary", "loadMs"),
            row("First check of all documents", "firstMs"),
            row("Fastest check of all documents", "fastestMs")
        ]),
        "",
        "The time of textlint itself and of the Markdown parser is not included. A run of the `textlint` command loads the rule and checks each document once, so it takes about the first two rows.",
        ""
    ];
    if (base) {
        const changed = differences(base, head);
        lines.push("### Results", "");
        if (changed.length === 0) lines.push(`The ${head.results.length} diagnostics are the same.`);
        else {
            lines.push(`⚠️ ${changed.length} diagnostics are only in one build.`, "");
            for (const { only, file, range, message } of changed.slice(0, 10))
                lines.push(`- only in ${only}: \`${file}\` ${range.join("-")} ${JSON.stringify(message)}`);
            if (changed.length > 10) lines.push(`- and ${changed.length - 10} more`);
        }
        lines.push("");
    }
    lines.push(
        "<details><summary>CPU time by function, for one check of all documents</summary>",
        "",
        table([
            ["Function", ...builds.map(({ name }) => name)],
            ...names.map((name) => [
                name.replaceAll("|", "\\|"),
                ...builds.map(({ functions }) => ms(functions.get(name)))
            ])
        ]),
        "",
        "</details>",
        ""
    );
    return lines.join("\n");
}

const { values } = parseArgs({
    options: {
        compare: { type: "boolean" },
        base: { type: "string" },
        "out-dir": { type: "string", default: path.join(ROOT, "profile-result") },
        "cache-dir": { type: "string", default: path.join(os.homedir(), ".cache/textlint-rule-wording-profile") },
        help: { type: "boolean" }
    }
});
if (values.help) process.stdout.write(help);
else {
    const outDir = path.resolve(values["out-dir"]);
    const cacheDir = path.resolve(values["cache-dir"]);
    fs.mkdirSync(outDir, { recursive: true });
    const documents = prepareDocuments(cacheDir);
    const base = values.compare || values.base ? [prepareBase(values.base ?? "origin/main", cacheDir)] : [];
    const builds = measure([...base, prepareHead()], documents, outDir);
    const markdown = renderMarkdown(builds);
    const json = builds.map(({ root: _root, functions, ...build }) => ({
        ...build,
        functions: Object.fromEntries(functions)
    }));
    fs.writeFileSync(path.join(outDir, "profile.json"), `${JSON.stringify(json, null, 2)}\n`);
    fs.writeFileSync(path.join(outDir, "profile.md"), markdown);
    process.stdout.write(markdown);
    log(`wrote ${outDir}`);
}
