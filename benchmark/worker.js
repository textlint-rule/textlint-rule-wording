// Measure one build of the rule in this process, and print the result as JSON.
//
// Usage: node worker.js <times|results|cpu> <root of the build> <directory of the documents> [passes]
//
// It uses only the published entry and the dictionary of the build, so it can measure any commit.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { TextlintKernel } from "@textlint/kernel";
import markdown from "@textlint/textlint-plugin-markdown";

const [measurement, root, documents, passes] = process.argv.slice(2);
const PASSES = 8;

const texts = fs
    .readdirSync(documents, { recursive: true })
    .filter((file) => file.endsWith(".md"))
    .sort()
    .map((file) => ({ file, text: fs.readFileSync(path.join(documents, file), "utf8") }));

// Parse each document once. The time of the Markdown parser is not the time of the rule.
const parsed = new Map();
const { preProcess, postProcess } = new markdown.default.Processor().processor(".md");
const plugin = {
    Processor: class {
        availableExtensions() {
            return [".md"];
        }
        processor() {
            return {
                preProcess(text) {
                    if (!parsed.has(text)) parsed.set(text, preProcess(text));
                    return parsed.get(text);
                },
                postProcess
            };
        }
    }
};
const kernel = new TextlintKernel();
const lint = (text, rules) => kernel.lintText(text, { ext: ".md", plugins: [{ pluginId: "markdown", plugin }], rules });
const pass = async (rules) => {
    const start = performance.now();
    for (const { text } of texts) await lint(text, rules);
    return performance.now() - start;
};
// A rule that does nothing shows the time that textlint itself takes.
const noRule = [{ ruleId: "nothing", rule: (context) => ({ [context.Syntax.Str]() {} }) }];
const loadRule = async () => {
    const { default: rule } = await import(pathToFileURL(path.join(root, "lib/index.js")).href);
    return [{ ruleId: "wording", rule, options: { rulePaths: [path.join(root, "examples/js-primer.yml")] } }];
};

const measurements = {
    async times() {
        const textlint = [];
        for (let i = 0; i < PASSES; i++) textlint.push(await pass(noRule));
        const textlintMs = Math.min(...textlint);
        const start = performance.now();
        const rules = await loadRule();
        await lint("", rules);
        const loadMs = performance.now() - start;
        const times = [];
        for (let i = 0; i < PASSES; i++) times.push((await pass(rules)) - textlintMs);
        return { loadMs, firstMs: times[0], fastestMs: Math.min(...times) };
    },
    async results() {
        const rules = await loadRule();
        const results = [];
        for (const { file, text } of texts) {
            for (const { message, range, fix, suggestions } of (await lint(text, rules)).messages)
                results.push({ file, message, range, fix, suggestions });
        }
        return { documents: texts.length, characters: texts.reduce((sum, t) => sum + t.text.length, 0), results };
    },
    async cpu() {
        const rules = await loadRule();
        for (let i = 0; i < Number(passes); i++) await pass(rules);
        return {};
    }
};
process.stdout.write(JSON.stringify(await measurements[measurement]()));
