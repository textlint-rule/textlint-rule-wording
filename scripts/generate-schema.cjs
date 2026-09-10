const fs = require("node:fs");
const path = require("node:path");
const str = { type: "string" };
const nonEmpty = { type: "string", minLength: 1 };
const ref = (name) => ({ $ref: `#/$defs/${name}` });
const array = (items, extra = {}) => ({ type: "array", items, ...extra });
const object = (properties, required = [], extra = {}) => ({
    type: "object",
    properties,
    required,
    additionalProperties: false,
    ...extra
});
const match = {
    language: nonEmpty,
    ignoreCase: { type: "boolean" },
    normalize: { enum: [false, "NFC", "NFKC"] },
    whitespace: { enum: ["exact", "flexible"] }
};
const boundary = { enum: ["word", "none"] };
const capture = { type: "string", pattern: "^[A-Za-z_][A-Za-z0-9_]*$" };
const spec = object(
    { from: str, to: str, errors: { type: "integer", minimum: 0 }, suggestions: array(str) },
    ["from"],
    { anyOf: [{ required: ["to"] }, { required: ["errors"] }, { required: ["suggestions"] }] }
);
const rule = object(
    {
        ...match,
        id: nonEmpty,
        description: nonEmpty,
        patterns: ref("patterns"),
        expected: str,
        message: nonEmpty,
        suggestions: array(
            { oneOf: [str, object({ text: str, message: nonEmpty }, ["text", "message"])] },
            { minItems: 1 }
        ),
        except: ref("patterns"),
        specs: array(spec)
    },
    [],
    {
        allOf: [
            { anyOf: [{ required: ["patterns"] }, { required: ["expected"], properties: { expected: nonEmpty } }] },
            { anyOf: [{ required: ["expected"] }, { required: ["message"] }, { required: ["suggestions"] }] },
            {
                if: { not: { required: ["expected"] } },
                // oxlint-disable-next-line unicorn/no-thenable -- JSON Schema conditional keyword, not a Promise.
                then: {
                    properties: {
                        specs: array({ ...spec, anyOf: [{ required: ["errors"] }, { required: ["suggestions"] }] })
                    }
                }
            }
        ]
    }
);
const schema = {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    title: "textlint-rule-wording dictionary",
    description:
        "Patterns are literal strings with Intl.Segmenter boundaries, explicit sequences, or explicit regular expressions.",
    ...object(
        {
            version: { const: 1 },
            ...match,
            rules: array(ref("rule")),
            imports: array({
                oneOf: [
                    nonEmpty,
                    object({ path: nonEmpty, ignoreRules: array(nonEmpty), disableImports: { type: "boolean" } }, [
                        "path"
                    ])
                ]
            })
        },
        ["version"]
    ),
    $defs: {
        rule,
        token: {
            oneOf: [
                nonEmpty,
                object({ regexp: nonEmpty, flags: str, capture }, ["regexp"]),
                object({ any: { const: true }, capture }, ["any"])
            ]
        },
        pattern: {
            oneOf: [
                nonEmpty,
                object({ literal: nonEmpty, boundary }, ["literal"]),
                object({ regexp: nonEmpty, flags: str, boundary, captureEmpty: { type: "integer", minimum: 1 } }, [
                    "regexp"
                ]),
                object({ sequence: { oneOf: [nonEmpty, array(ref("token"), { minItems: 1 })] }, separator: nonEmpty }, [
                    "sequence"
                ])
            ]
        },
        patterns: { oneOf: [ref("pattern"), array(ref("pattern"), { minItems: 1 })] }
    }
};
fs.writeFileSync(path.join(__dirname, "../schema.json"), JSON.stringify(schema, null, 2) + "\n");
