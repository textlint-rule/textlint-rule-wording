import fs from "node:fs";
import path from "node:path";
import textlintTester from "textlint-tester";
import rule from "../../src/index.js";
import type { WordingOptions } from "../../src/types.js";

const tester = new textlintTester.default();
type FixtureErrors = NonNullable<Parameters<typeof tester.run>[2]["invalid"]>[number]["errors"];
const root = path.resolve(import.meta.dirname, "../fixtures/formats");
for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const directory = path.join(root, entry.name);
    const errors: FixtureErrors = JSON.parse(fs.readFileSync(path.join(directory, "errors.json"), "utf8"));
    const optionsPath = path.join(directory, "options.json");
    const options: WordingOptions = fs.existsSync(optionsPath)
        ? JSON.parse(fs.readFileSync(optionsPath, "utf8"))
        : { rulePaths: ["./wording.yml"] };
    tester.run(`wording format: ${entry.name}`, rule, {
        valid: [],
        invalid: [
            {
                inputPath: path.join(directory, "input.md"),
                output: fs.readFileSync(path.join(directory, "output.md"), "utf8"),
                options: {
                    ...options,
                    rulePaths: options.rulePaths?.map((file) => path.resolve(directory, file))
                } satisfies WordingOptions,
                errors
            }
        ]
    });
}
