#!/usr/bin/env node
import { readFileSync } from "node:fs";
import path from "node:path";
import { WordingEngine } from "./engine.js";
import { loadRules } from "./dictionary.js";
import { findConflicts } from "./conflicts.js";
import { validateMatchOptions } from "./validation.js";

const help = `textlint-rule-wording: Write and validate dictionaries for textlint-rule-wording.

Usage:
  textlint-rule-wording segment <text> [--language ja] [--detail]
  textlint-rule-wording check <dictionary.yml|dictionary.yaml|dictionary.json>... [--language ja]
  textlint-rule-wording --schema
  textlint-rule-wording --help

Commands:
  segment  Print Intl.Segmenter word segments as a JSON array.
           --language is a BCP 47 language tag (default: ja), e.g. en or tr.
           --detail adds UTF-16 index/end and isWordLike for each segment.
  check    Load YAML/JSON dictionaries and verify every rule's specs. Then run all
           rules together on their literals and specs, and fail if two rules fix
           the same text differently or if fixes undo each other. Pass all the
           dictionaries you list in rulePaths to check them together.
           Print JSON rule/spec counts. Does not lint or modify documents.
           --language supplies a default; dictionary/rule language overrides it.
  --schema Print the complete JSON Schema; no dictionary is required.

Writing workflow:
  1. Start with literal patterns. Add expected, message or suggestions.
  2. For an exact segment sequence, inspect the text with segment first.
  3. Add specs for an intended match and a similar text that must not match.
  4. Run check. Then test the dictionary on real documents with textlint.

Dictionary example (wording.yml):
  version: 1
  language: ja
  rules:
    - patterns: 猫である。
      expected: 猫です。
      specs:
        - input: 吾輩は猫である。
          output: 吾輩は猫です。
          errors: 1
        - input: 吾輩は子猫である。
          errors: 0

    - patterns: [絶対, 絶対に]
      message: 断定の根拠を確認してください。
      specs:
        - input: 絶対に成功する。
          errors: 1

    - patterns: を適応
      message: 文脈に合う言葉を選んでください。
      suggestions: [を適用, に対応]
      specs:
        - input: ルールを適応する。
          errors: 1
          suggestions: [を適用, に対応]

    - patterns:
        sequence: [する, こと, が, 可能, { regexp: "だ|です", capture: ending }]
      message: "冗長な表現です（語尾: $<ending>）。"
      specs:
        - input: これは省略することが可能です。
          errors: 1

    - language: en
      patterns: { regexp: "ECMAScript([0-9]+)" }
      expected: ECMAScript $1
      specs:
        - input: ECMAScript2015
          output: ECMAScript 2015

    - patterns:
        sequence: [{ type: Code, regexp: "file|https?", capture: scheme }, スキーマ]
      expected: $<scheme>スキーム
      specs:
        - input: "\`file\`スキーマでは"
          output: "\`file\`スキームでは"
        - input: "\`User\`スキーマでは"
          errors: 0

Pattern forms:
  patterns: 猫である。                   Literal phrase with outer word boundaries.
  patterns: [サーバ, サーバー]           Alternatives (OR), not a sequence.
  patterns: { sequence: [する, こと, が, 可能, です] }
                                         Exact sequence of segments. Paste the output
                                         of segment, or use the tokens below.
  patterns: { regexp: "ECMAScript([0-9]+)", flags: "i" }
                                         Raw JavaScript regexp, without / delimiters.
                                         Use single quotes for \\ in YAML: 'bit\\b'.
  patterns: { literal: "猫", boundary: none }
                                         Explicit substring matching.
  expected: jQuery                        Shorthand for case/NFKC normalization.

  In literal strings, | and / are ordinary characters: "/foo/i" alone is NOT
  a regexp. Use the explicit object forms.
  sequence tokens: string, { regexp: "...", capture: name }, or
  { any: true, capture: name }. Token regexps match one complete segment.
  { type: Code, regexp: "...", capture: name } matches one inline code, such as
  \`file\` in Markdown and <code>file</code> in HTML. type is a node of textlint: Code,
  Link, LinkReference, Image, ImageReference, Strong, Emphasis, Delete, Html or Break.
  Its regexp is tested against the whole text of the node without markup (the
  alternative text of an image, not the URL of a link); its capture keeps the markup.
  Use any: true instead of regexp for any node of the type.
  English spaces are segments: sequence: [a, " ", lot, " ", of].
  For ordinary English phrases, prefer patterns: "a lot of".

Actions and captures:
  expected     Automatic replacement; an empty string deletes the match.
  message      The reason. Alone, it reports a problem without automatic correction.
               With expected, the report shows "match => replacement" and then
               message, so do not repeat the replacement in it.
  suggestions  Choices for the user; never applied by textlint --fix.
               Items are strings or { text: "replacement", message: "reason" }.
  severity     error (default), warning or info; for example, info for a rule that
               only asks for a review. severity in the textlint options wins over it.
               Needs textlint 16.2.6 or later; older versions report an error.
  Actions may be combined. expected equal to the match produces no diagnostic.
  Captures: $& = full match, $1...$99 = numbered captures, $<name> = named capture.
  Captures expand in expected, message and suggestions. Use $$ for a literal $.

Matching options:
  language: ja       Set at textlint, dictionary or rule level (last wins).
  ignoreCase: false  Locale-aware case folding for literals and sequences.
  normalize: NFC     Unicode normalization: false, NFC or NFKC.
  Spaces in literals match exactly. For any whitespace, including a line break,
  use a regexp such as { regexp: "a\\s+lot\\s+of", boundary: word }.
  except: [...]     Same forms as patterns; overlapping matches are excluded.
                    Literals in except also match inside a word; add boundary: word
                    to { literal: ... } to require word boundaries.
  Raw regexps use original text and their own flags; g/y and zero-width matches
  are rejected. Add boundary: word to require outer word boundaries.
  Intl.Segmenter boundaries vary by runtime; verify specs in the target runtime.

Dictionary tests and loading:
  specs.input        Input text for this rule alone.
  specs.output       Expected automatically fixed text.
  specs.errors       Expected diagnostic count; 0 checks a non-match.
  Write nodes in specs as \`code\`, [link](url), ![image](url), **strong**,
  *emphasis*, ~~delete~~ and <tag>, whatever the document format is. A rule reads only
  the notations of the types it uses; the others are plain text.
  specs.suggestions  Flat replacement strings in diagnostic/candidate order.
  Report-only and suggestion-only specs require errors or suggestions.
  Combine dictionaries in textlint options: rulePaths: ["./common.yml", "./project.yml"].
  Paths resolve relative to .textlintrc.json. For YAML/JSON strings use ruleContents.
  Each dictionary inherits textlint options, then applies its own defaults.
  Dictionaries do not load other dictionaries; imports is unsupported.
  Specs run only in check. textlint does not run them, so run check in CI.
  For completion in editors, start a YAML dictionary with this comment:
    # yaml-language-server: $schema=./node_modules/textlint-rule-wording/schema.json
  Unknown properties, invalid patterns and failing specs fail check.
  See test/fixtures/formats in the package for dictionaries, input/output Markdown
  and expected diagnostics (errors.json) for each format.

Examples:
  npx textlint-rule-wording segment 'することが可能です' --language ja
  npx textlint-rule-wording segment 'a lot of' --language en --detail
  npx textlint-rule-wording check ./common.yml ./wording.yml
  npx textlint-rule-wording --schema > wording.schema.json

Use with textlint (.textlintrc.json):
  { "rules": { "wording": { "rulePaths": ["./wording.yml"] } } }

  npx textlint document.md
  npx textlint --fix document.md

Exit codes: 0 = success; 1 = invalid arguments, dictionary, failed specs or conflicts.
check validates dictionary rules; document diagnostics come from textlint.
`;

function main(args: string[]): void {
    if (
        args.length === 0 ||
        args[0] === "--help" ||
        args[0] === "-h" ||
        (args.length === 2 && ["segment", "check"].includes(args[0]) && ["--help", "-h"].includes(args[1]))
    ) {
        process.stdout.write(help);
        return;
    }
    if (args[0] === "--schema" && args.length === 1) {
        process.stdout.write(readFileSync(path.join(import.meta.dirname, "../schema.json"), "utf8"));
        return;
    }
    const [command, ...rest] = args;
    // segment takes any text, even one that looks like an option.
    const count = command === "check" ? rest.findIndex((arg) => arg.startsWith("--")) : 1;
    const values = count === -1 ? rest : rest.slice(0, count);
    const flags = count === -1 ? [] : rest.slice(count);
    if (!["segment", "check"].includes(command) || values.length === 0)
        throw new Error("Expected segment <text> or check <dictionary>...; see --help");
    let language = "ja";
    let detail = false;
    for (let i = 0; i < flags.length; i++) {
        if (flags[i] === "--language" && flags[i + 1]) {
            language = flags[++i];
        } else if (flags[i] === "--detail" && command === "segment") detail = true;
        else throw new Error(`Unknown or incomplete option: ${flags[i]}`);
    }
    validateMatchOptions({ language }, "wording");
    if (command === "segment") {
        const segments = [...new Intl.Segmenter(language, { granularity: "word" }).segment(values[0])];
        process.stdout.write(
            JSON.stringify(
                segments.map((s) =>
                    detail
                        ? {
                              segment: s.segment,
                              index: s.index,
                              end: s.index + s.segment.length,
                              isWordLike: s.isWordLike
                          }
                        : s.segment
                ),
                null,
                2
            ) + "\n"
        );
    } else {
        const rules = loadRules({ rulePaths: values, language });
        new WordingEngine(rules).verifySpecs();
        const conflicts = findConflicts(rules);
        if (conflicts.length > 0) throw new Error(conflicts.join("\n"));
        process.stdout.write(
            JSON.stringify(
                { rules: rules.length, specs: rules.reduce((count, rule) => count + (rule.specs?.length ?? 0), 0) },
                null,
                2
            ) + "\n"
        );
    }
}
try {
    main(process.argv.slice(2));
} catch (error) {
    console.error((error as Error).message);
    process.exitCode = 1;
}
