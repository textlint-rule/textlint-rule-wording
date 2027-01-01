# textlint-rule-wording

English | [日本語](README.ja.md)

A dictionary-based textlint rule that matches phrases using `Intl.Segmenter` word boundaries.
It supports language-specific matching, report-only rules, automatic fixes, and suggestions.
Embedded dictionary tests let you check both intended matches and similar phrases that should stay unchanged.

```yaml
version: 1
language: ja
rules:
    - patterns: 猫である。
      expected: 猫です。
      specs:
          - input: 吾輩は猫である。
            output: 吾輩は猫です。
          - input: 吾輩は子猫である。
            errors: 0

    - patterns: を適応
      message: 文脈に合う言葉を選んでください。
      suggestions: [を適用, に対応]

    - patterns: [絶対, 絶対に]
      message: 断定の根拠を確認してください。

    - language: en
      patterns: comp
      expected: component
```

The design started with [this comment on PRH Issue #133](https://github.com/textlint-rule/textlint-rule-prh/issues/133#issuecomment-5388962156).
See the [dictionary design notes](docs/design.md) and [js-primer migration and comparison](docs/js-primer-migration.md) for the reasoning and validation results (in Japanese).

## Installation

Requires Node.js 22 or later with full ICU and textlint 15.3.0 or later.
Install textlint and this rule in the project where you want to use them:

```sh
npm install --save-dev textlint textlint-rule-wording
```

This package has not been published to npm yet. The command above will work after publication.
To try the current code locally, see [Development and verification](#development-and-verification) at the end of this README.

## Usage

Save the dictionary above as `wording.yml`, then reference it in `.textlintrc.json`.
Relative dictionary paths resolve from the configuration file's directory. Absolute paths and `~/` paths also work.

```json
{
    "rules": {
        "wording": {
            "rulePaths": ["./wording.yml"]
        }
    }
}
```

```sh
npx textlint document.md
npx textlint --fix document.md
```

Dictionaries can be YAML or JSON.
You can also pass rule objects through `rules`, or YAML/JSON strings through `ruleContents`.
Rules load in this order: files, dictionary strings, then inline rules. Explicit rule IDs must be unique.

## Pattern formats

| Format                                        | Meaning                                                               |
| --------------------------------------------- | --------------------------------------------------------------------- |
| `patterns: 猫である。`                        | A literal phrase whose start and end are word boundaries              |
| `patterns: [サーバ, サーバー]`                | Any of the alternatives                                               |
| `patterns: { sequence: [猫, で, ある, 。] }`  | A sequence whose boundaries exactly match those from `Intl.Segmenter` |
| `patterns: { regexp: "ECMAScript([0-9]+)" }`  | A regular expression, without word boundary constraints by default    |
| `patterns: { literal: "猫", boundary: none }` | Explicit substring matching, including matches within a word          |

Use plain strings for ordinary phrases, including English phrases such as `a lot of`.
Characters such as `|`, `/`, and `.` remain literal. A string like PRH's `/pattern/i` is not treated as a regular expression.
A `patterns` array lists alternatives; use `sequence` for a consecutive series of segments.
The [format fixtures](test/fixtures/formats/README.md) show each format alongside input, fixed output, and expected diagnostics.

Literal phrases require boundaries only at their start and end. Their internal segmentation is not fixed because context can change where segments break.
Within one rule, overlapping matches are processed from left to right, preferring the longest match at the same position.

### Inspecting segments and capturing text

After installation, use the `textlint-rule-wording` command to inspect segmentation:

```sh
npx textlint-rule-wording segment '吾輩は猫である。' --language ja
# ["吾輩", "は", "猫", "で", "ある", "。"]
```

`--detail` returns each segment, its UTF-16 start/end offsets, and `isWordLike` as JSON:

```sh
npx textlint-rule-wording segment 'comp.' --language en --detail
```

```json
[
    {
        "segment": "comp",
        "index": 0,
        "end": 4,
        "isWordLike": true
    },
    {
        "segment": ".",
        "index": 4,
        "end": 5,
        "isWordLike": false
    }
]
```

To match an explicit sequence, write its segments as an array. The output of `segment` can be pasted as it is.

```yaml
patterns:
    sequence: [する, こと, が, 可能, です]
message: 「$&」を簡潔な表現にできないか確認してください。
```

An element can also be a regular expression or a capture:

```yaml
patterns:
    sequence:
        - する
        - こと
        - が
        - 可能
        - regexp: だ|だが|です
          capture: ending
message: 「$&」を簡潔な表現にできないか確認してください。
```

Array elements can be strings, `{ regexp: "…", flags: "i", capture: ending }`, or `{ any: true, capture: ending }`. Add `type` to match [inline code, a link, or another node](#inline-code-links-and-other-nodes).
A token regexp must match one entire segment. `any` matches any single segment, including whitespace or punctuation.
English spaces are segments too: use `sequence: [a, " ", lot]` for an explicit sequence.
Refer to captured text in `expected`, `message`, and `suggestions` using `$<ending>`, or `$1`, `$2`, etc. in capture order.

### Inline code, links, and other nodes

Use `type` in a `sequence` array to match one node of the document, such as an inline code or a link.
The name is the one of the [TxtAST](https://textlint.org/docs/txtnode) node, so the same rule works for `` `file` `` in Markdown and for `<code>file</code>` in HTML with [textlint-plugin-html](https://github.com/textlint/textlint-plugin-html).
This rule corrects `` `file`スキーマ `` but leaves `` `User`スキーマ `` unchanged:

```yaml
patterns:
    sequence:
        - { type: Code, regexp: "file|https?", capture: scheme }
        - スキーマ
expected: $<scheme>スキーム
specs:
    - input: "`file`スキーマでは"
      output: "`file`スキームでは"
    - input: "`User`スキーマでは"
      errors: 0
```

This rule asks for a better text of a link:

```yaml
patterns:
    sequence: [{ type: Link, regexp: こちら|ここ }]
message: リンク先の内容がわかる文字にしてください。
specs:
    - input: "詳細は[こちら](https://example.com)です。"
      errors: 1
```

| `type`                    | Node in Markdown                            | Text that `regexp` is tested against |
| ------------------------- | ------------------------------------------- | ------------------------------------ |
| `Code`                    | `` `file` ``                                | `file`                               |
| `Link`                    | `[text](url)`, `<https://example.com>`      | The text of the link, not its URL    |
| `LinkReference`           | `[text][id]`                                | The text of the link                 |
| `Image`, `ImageReference` | `![text](url)`, `![text][id]`               | The alternative text                 |
| `Strong`, `Emphasis`      | `**text**`, `*text*`                        | The text in it                       |
| `Delete`                  | `~~text~~`                                  | The text in it                       |
| `Html`                    | One tag or comment, such as `<br>`          | The tag or comment itself            |
| `Break`                   | A line break in a paragraph, not a soft one | A line feed                          |

The `regexp` must match the whole text of the node, without the markup around it and in it. Use `any: true` instead to match any node of the type.
The node can be at any place in the sequence. A capture keeps the markup, so `$<scheme>` puts the node back as it was written.
As in any sequence, a space between the node and the text is a segment: write `" "` for it.
Only texts and nodes that directly follow each other are matched; code inside a link or strong text is not next to the text outside it.
A rule with `type: Link` or `type: Emphasis` matches the node itself also when `checkLink` or `checkEmphasis` is `false`, because these options are about the text in it.
In `specs`, write nodes with the notations in the table, whatever the document format is. A rule reads only the notations of the types it uses, and the others are plain text.

### Regular expressions

```yaml
patterns:
    regexp: ECMAScript([0-9]+)
expected: ECMAScript $1
```

Write JavaScript regexp source without surrounding `/` delimiters.
In YAML, write a regexp with `\` in single quotes, such as `'bit\b'`. In double quotes, `"bit\b"` means a backspace character, which causes a loading error.
Use `flags` for options such as `i`, `m`, and `s`. The engine adds `u` unless `u` or `v` is present.
Do not specify `g` or `y`; the rule searches for all matches itself. Zero-width matches cause an error.
Set `boundary: word` to require `Intl.Segmenter` boundaries around regexp matches.

Regexps operate on the original text. `ignoreCase` and `normalize` affect literal matching; for regexps, use flags such as `i` and patterns such as `\s` instead.
Capture numbering is independent for each alternative. Replacements support `$1`–`$99`, `$<name>`, `$&`, `$$`, and JavaScript's prefix/suffix substitutions.
Use `except` for exclusions. For example, `patterns: { regexp: "事" }` combined with `except: 記事` excludes the `事` inside `記事`.

### Complete format examples

This dictionary demonstrates alternatives and exceptions, sequences, token captures, regular expressions, explicit substring matching, English spacing and case, canonical spelling, report-only rules, suggestions, and deletion.
Each rule includes a `specs` example. These examples are intentionally independent; use the rules relevant to your writing style.

```yaml
version: 1
language: ja
rules:
    - id: alternatives-with-exceptions
      patterns: [フィルタ, フィルター]
      expected: フィルター
      except: フィルタリング
      specs:
          - input: フィルタとフィルタリング
            output: フィルターとフィルタリング

    - id: sequence
      patterns:
          sequence: [猫, で, ある, 。]
      expected: 猫です。
      specs:
          - input: 猫である。子猫である。
            output: 猫です。子猫である。

    - id: sequence-regexp
      patterns:
          sequence: [する, こと, が, 可能, { regexp: "だ|です", capture: ending }]
      message: "語尾「$<ending>」を含む表現を見直してください。"
      specs:
          - input: 省略することが可能です。
            errors: 1

    - id: any-segment
      patterns:
          sequence: [猫, { any: true, capture: particle }]
      expected: 犬$<particle>
      specs:
          - input: 猫は眠る。
            output: 犬は眠る。

    - id: regexp-capture
      language: en
      patterns:
          regexp: ECMAScript([0-9]+)
          flags: i
          boundary: word
      expected: ECMAScript $1
      specs:
          - input: ecmascript2015 / XECMAScript2015
            output: ECMAScript 2015 / XECMAScript2015

    - id: explicit-substring
      patterns: { literal: ネコ, boundary: none }
      expected: 猫
      specs:
          - input: 子ネコ
            output: 子猫

    - id: english-phrase
      language: en
      patterns: a lot of
      ignoreCase: true
      expected: many
      specs:
          - input: A LOT OF items
            output: many items

    - id: canonical-spelling
      expected: jQuery
      specs:
          - input: JQUERYとｊＱｕｅｒｙ
            output: jQueryとjQuery

    - id: report-only
      patterns: [絶対, 絶対に]
      message: 断定の根拠を確認してください。
      specs:
          - input: 絶対に成功する。
            errors: 1

    - id: suggestions-only
      patterns: を適応
      message: 文脈に合う言葉を選んでください。
      suggestions:
          - を適用
          - text: に対応
            message: 対応関係を表す場合はこちらを使います。
      specs:
          - input: ルールを適応する。
            output: ルールを適応する。
            errors: 1
            suggestions: [を適用, に対応]

    - id: delete-word
      language: en
      patterns: very
      expected: ""
      specs:
          - input: very
            output: ""
```

The same dictionary is available as [examples/formats.yml](examples/formats.yml). Validate it with `textlint-rule-wording check examples/formats.yml`.
For the full Markdown input, fixed output, and diagnostic ranges for each format, see the [format fixtures](test/fixtures/formats/README.md).

## Reporting, fixes, and suggestions

| Property      | Behavior                                                               |
| ------------- | ---------------------------------------------------------------------- |
| `message`     | Give the reason; on its own, report without an automatic fix           |
| `expected`    | Replace the matched range; an empty string deletes it                  |
| `suggestions` | Offer replacements for the user to choose; `--fix` does not apply them |
| `severity`    | `error` (default), `warning`, or `info`                                |

These properties can be combined. With `expected`, the diagnostic always shows the replacement, and `message` follows it, so write only the reason:

```yaml
patterns: 全て
expected: すべて
message: 副詞はひらがなで書きます。
```

```
全て => すべて
副詞はひらがなで書きます。
```

When the rule has an `id`, the diagnostic ends with it in parentheses, such as `サーバ => サーバー (server)`. Use it to [turn off the rule](#turning-off-rules).

Use `severity` to separate rules that must be followed from rules that only ask for a review:

```yaml
patterns: [絶対, 絶対に]
message: 断定の根拠を確認してください。
severity: info
```

`severity` in the textlint options applies to every rule and wins over the dictionary. The `severity` of a rule needs textlint 16.2.6 or later; older versions report it as an error.

Each suggestion is a string or `{ text: "replacement", message: "explanation" }`.
Suggestions use textlint's Suggestion API; their presentation depends on the editor or formatter.

A match already equal to `expected` is not reported.
Overlapping matches from different rules are both reported. Fixes prefer the leftmost match, then the longest match at the same position, then dictionary order for identical ranges.
Overlapping fixes are not applied together, and identical diagnostics are deduplicated.
The engine's `fix()` and a single textlint execution each perform one pass. They do not automatically resolve conflicting rules.

## Language and matching options

| Option       | Default | Purpose                                                         |
| ------------ | ------- | --------------------------------------------------------------- |
| `language`   | `ja`    | A BCP 47 language tag, such as `ja`, `en`, `en-US`, or `tr`     |
| `ignoreCase` | `false` | Lowercase using the selected language before matching           |
| `normalize`  | `NFC`   | Unicode normalization for comparison: `false`, `NFC`, or `NFKC` |

Options can be set at the textlint, dictionary, and individual rule levels; later levels override earlier ones.
Language is not detected automatically. An unsupported language causes a loading error.
Rules in the same dictionary can use different languages.

Omitting `patterns` and writing only `expected: jQuery` enables spelling normalization with defaults of `ignoreCase: true` and `normalize: NFKC`.
Explicit options take precedence. You can also use `normalize: NFKC` with ordinary patterns, but it equates a broad range of compatibility characters; use dictionary tests to verify the intended behavior.
Diagnostics and fixes use offsets in the original text even when normalization changes its length.

### Exceptions

```yaml
patterns: フィルタ
expected: フィルター
except: [フィルター, フィルタリング]
```

`except` accepts the same formats as `patterns`. Any diagnostic overlapping an exception match is excluded.
A literal exception also matches inside a word, unlike a literal in `patterns`. For example, `except: 変更に` excludes `変更によって`, where the word boundary is after `によって`. Use `{ literal: "変更に", boundary: word }` to require word boundaries.
In the tested ICU versions, `フィルタリング` splits into `フィルタ` and `リング`, so word boundaries alone do not prevent this false positive.

## Loading and testing dictionaries

```yaml
version: 1
language: ja
rules:
    - id: comp
      language: en
      patterns: comp
      expected: component
      specs:
          - input: This comp works.
            output: This component works.
            errors: 1
          - input: This component works.
            errors: 0
```

Combine dictionaries in `.textlintrc.json` by listing their paths:

```json
{
    "rules": {
        "wording": {
            "rulePaths": ["./common.yml", "./terms.json", "./wording.yml"]
        }
    }
}
```

Relative paths resolve from the textlint configuration file's directory. Each dictionary inherits textlint's defaults, then applies its own dictionary and rule options. Defaults do not carry over from one dictionary to another.
Dictionaries do not load other dictionaries. For YAML/JSON strings, list each dictionary in `ruleContents` instead.
Unknown properties, duplicate YAML keys, and invalid regexps cause loading errors.

### Turning off rules

Turn off single rules of a shared dictionary with `disabledRules`. List the `id` shown at the end of the diagnostic:

```json
{
    "rules": {
        "wording": {
            "rulePaths": ["./common.yml", "./wording.yml"],
            "disabledRules": ["server"]
        }
    }
}
```

To replace a rule, turn it off and write your own with another `id`. An `id` that no dictionary has causes a loading error. Rules without an `id` cannot be turned off, so give every rule of a shared dictionary an `id`.

`specs` run only in `textlint-rule-wording check`. textlint does not run them, so a failing spec does not stop linting: run `check` in CI or before committing a dictionary.
Each rule's `specs` run in isolation. `output` checks the fixed output, `errors` checks the diagnostic count, and `suggestions` checks replacement strings in diagnostic/candidate order.
Report-only and suggestion-only rules require an `errors` or `suggestions` assertion.
Test actual Markdown separately with textlint.

After the specs, `check` runs all rules together on their literals and spec inputs. It fails if two rules replace the same text differently, or if fixes undo each other and never settle. Pass every dictionary in `rulePaths` to find conflicts between them. Regular expressions are checked only on the spec inputs, so add `specs` to them.

```sh
npx textlint-rule-wording check ./common.yml ./wording.yml
npx textlint-rule-wording --schema > wording.schema.json
```

Use the [JSON Schema](schema.json) for completion and validation in editors. In YAML, write the path in a comment, which the [YAML language server](https://github.com/redhat-developer/yaml-language-server) reads, for example in VS Code with the YAML extension:

```yaml
# yaml-language-server: $schema=./node_modules/textlint-rule-wording/schema.json
version: 1
```

In JSON, write `"$schema": "./node_modules/textlint-rule-wording/schema.json"`.

`textlint-rule-wording check` validates segmentation, regexps, runtime language support, dictionary specs, and conflicts between rules.

`textlint-rule-wording --help` contains a writing workflow and examples covering all formats, exceptions, captures, suggestions, and specs.
When asking AI to write a dictionary, have it read this help and `--schema` first, then run `check` on the result.
`segment --help` and `check --help` show the same reference.

## Markdown scope

The rule checks `Str` nodes using the same default scope as PRH.
Links, block quotes, and emphasis are excluded by default. Headings, paragraphs, and strong text are included.
Code, including the comments in it, images, and HTML comments are not checked as prose. Matches do not span separate `Str` nodes, except for a `sequence` with [`type`](#inline-code-links-and-other-nodes).

`checkLink`, `checkBlockQuote`, and `checkEmphasis` default to `false`; `checkHeader` and `checkParagraph` default to `true`.
Use textlint filter rules for inline suppression.

## Using the engine directly

The matching engine is available as `WordingEngine` from `textlint-rule-wording/engine`.
`find(text)` and `fix(text)` apply the rules without `type`. For rules with it, pass the texts and nodes in order to ``findInline([{ text: "`file`", type: "Code", value: "file" }, { text: "スキーマでは" }])``. `nodeTypes` has the types that the rules use.
It does not depend on the filesystem or PRH. To run the specs of its rules, call `engine.verifySpecs()`, which throws an error listing the failures. For dictionary files, use `loadRules` from `textlint-rule-wording/dictionary`.

## Browser usage

Use a bundler and a browser that supports `Intl.Segmenter`.
Matching an array of rule objects requires neither Node.js polyfills nor a JavaScript parser:

```js
import { WordingEngine } from "textlint-rule-wording/engine";

const engine = new WordingEngine([{ language: "en", patterns: "comp", expected: "component" }]);
engine.find("comp component");
engine.fix("comp component"); // "component component"
```

Import `/browser` explicitly for the textlint rule and YAML/JSON dictionary loading:

```js
import wording, { loadRules, WordingEngine } from "textlint-rule-wording/browser";

const options = {
    ruleContents: ["version: 1\nrules:\n  - patterns: comp\n    expected: component"]
};
const engine = new WordingEngine(loadRules(options));
engine.fix("comp"); // "component"
// Pass { ruleId: "wording", rule: wording, options } to textlint's configuration.
```

Bundlers supporting the `browser` export condition also select the browser implementation for ordinary package imports.
The browser implementation accepts `rules` and `ruleContents`. Filesystem-based `rulePaths` causes an error.
For multiple dictionaries, pass each dictionary as a separate string in `ruleContents`.

When combining the rule with `@textlint/kernel` 15.8.0, the kernel's AST validator needs a browser replacement for `node:assert`.
The [browser integration test](test/browser.test.ts) aliases `node:assert` to `assert` in esbuild and injects `process` for that library.
This rule itself needs neither polyfill.

## Limitations

`Intl.Segmenter` does not provide parts of speech, readings, or base forms of verbs. It cannot replace a morphological analyzer for those rules.
Segmentation depends on the runtime's ICU version. Run dictionary specs in the Node.js version you use.
Typos within words, inflected expressions, and compound words may need additional literal patterns, exceptions, or regexps.
The rule does not load PRH dictionaries directly. A migrated js-primer dictionary is included as an example.

## Development and verification

Use Node.js 22 or later, pnpm 10.15.0, and Git 2.54 or later.
Install dependencies and build in this repository:

```sh
pnpm install --frozen-lockfile
pnpm build
```

The `prepare` script run by `pnpm install` includes the repository's `.gitconfig`, registering `pnpm lint` and `pnpm format:check` as pre-commit checks.
If your environment uses `ignore-scripts=true`, run `pnpm prepare` once.
See the [Git hook documentation](https://git-scm.com/docs/git-hook) for configuration-based hooks.

To try the built rule, install the local package in a consumer project, then follow [Usage](#usage):

```sh
npm install --save-dev textlint /path/to/textlint-rule-wording
```

Inside this repository, invoke the CLI directly with `node lib/cli.js`.
The following commands run checks, migrate the dictionary, compare the corpus, and build a package:

```sh
pnpm test
pnpm lint
pnpm typecheck
pnpm format:check
pnpm migrate:js-primer
pnpm verify:js-primer /path/to/js-primer
pnpm profile
pnpm compare
pnpm pack --out /tmp/textlint-rule-wording.tgz
```

Tests are written in TypeScript and run with `tsx`. `pnpm typecheck` checks both implementation and tests; `pnpm test` includes that check.
Rule tests use `textlint-tester` and Mocha to verify diagnostics, ranges, fixes, and suggestions (`pnpm test:rules`).
Format fixtures run in the same suite; expected results are not updated automatically.
Engine, dictionary, CLI, and PRH comparison tests use `node:test` (`pnpm test:unit`).
Browser tests bundle the published entry points with esbuild and run matching and textlint fixes in a VM without Node.js globals.
Normal tests need neither network access nor a js-primer checkout.
`verify:js-primer` reads the supplied checkout and saves its comparison to `docs/js-primer-comparison.json` in this repository.
`pnpm profile` measures how long the rule takes to load and to check js-primer, and lists the functions that use the most CPU time.
`pnpm compare` measures `origin/main` too, and also compares the diagnostics. Pass `--base <ref>` for another commit. Both download js-primer on the first run.
The results, including CPU profiles for Chrome DevTools, go to `profile-result/`. CI runs the same comparison on pull requests and writes it to the job summary.

## License

MIT © azu. See [third-party materials](test/fixtures/upstream/README.md) for the sources and licenses of migrated dictionaries and test examples.
