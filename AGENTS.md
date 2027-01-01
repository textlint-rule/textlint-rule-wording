# Repository instructions

Use pnpm for repository development. Keep implementation and tests in TypeScript; use `textlint-tester` with Mocha for rule behavior and `node:test` for engine, dictionary, CLI, and comparison tests.

## Documentation

- `README.md` is the English README; `README.ja.md` is the Japanese README.
- Update both READMEs in the same change when behavior, options, CLI commands, installation, or examples change. Keep their features, defaults, limitations, and runnable examples consistent.
- Keep links between the two READMEs near the top. Put installation and usage before development instructions.
- Use `npm install` and `npx` for consumer installation and usage examples, including CLI help. Keep repository development commands on pnpm.
- When changing dictionary formats, update `src/types.ts`, runtime validation, `scripts/generate-schema.js`, CLI help, and the relevant format fixtures. Regenerate `schema.json` with `node scripts/generate-schema.js`.
- Keep CLI help self-contained for people and AI writing dictionaries: show formats, matching behavior, examples, and how to verify `specs` with `textlint-rule-wording check`.

## Fixtures and verification

Format examples live in `test/fixtures/formats/<name>/`: `wording.yml`, `input.md`, `output.md`, and `errors.json`. An optional `options.json` specifies rule options, with `rulePaths` relative to the fixture directory; otherwise the suite loads `wording.yml`. The `textlint-tester` suite discovers these directories automatically. Review expected diagnostics and fixes together with the dictionary; do not automatically accept snapshots just to make a failing test pass. Preserve whitespace in input/output fixtures.

Run `pnpm test`, `pnpm lint`, and `pnpm format:check` after code changes. `pnpm test` builds and type-checks both implementation and tests. For documentation-only changes, check formatting, links, and example consistency without adding tests that merely duplicate prose.

Keep the matching engine free of Node.js APIs. Browser exports must not import the filesystem loader. Browser bundling tests cover this boundary; do not describe a VM check as verification in an actual browser.

## Performance

When a change touches loading or matching, run `pnpm compare` and paste its Markdown into the pull request description. It measures the working tree and `origin/main` on js-primer. Explain every difference in the diagnostics. CI runs it on pull requests too. Times vary between runs; do not call a change within the noise an improvement.
