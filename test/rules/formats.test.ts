import fs from "node:fs";
import path from "node:path";
import TextlintTester from "textlint-tester";
import rule from "../../src/index.js";
import type { WordingOptions } from "../../src/types.js";

const tester = new TextlintTester();
type FixtureErrors = NonNullable<Parameters<TextlintTester["run"]>[2]["invalid"]>[number]["errors"];
const root = path.resolve(__dirname, "../fixtures/formats");
for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const directory = path.join(root, entry.name);
    const errors: FixtureErrors = JSON.parse(fs.readFileSync(path.join(directory, "errors.json"), "utf8"));
    tester.run(`wording format: ${entry.name}`, rule, {
        valid: [],
        invalid: [
            {
                inputPath: path.join(directory, "input.md"),
                output: fs.readFileSync(path.join(directory, "output.md"), "utf8"),
                options: { rulePaths: [path.join(directory, "wording.yml")] } satisfies WordingOptions,
                errors
            }
        ]
    });
}
