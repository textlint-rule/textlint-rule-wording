import fs from "node:fs";
import path from "node:path";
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
    normalize: { enum: [false, "NFC", "NFKC"] }
};
const boundary = { enum: ["word", "none"] };
// The same types as inlineNodeTypes in src/inline-nodes.ts. A test compares them.
const type = {
    enum: ["Code", "Link", "LinkReference", "Image", "ImageReference", "Strong", "Emphasis", "Delete", "Html", "Break"]
};
const capture = { type: "string", pattern: "^[A-Za-z_][A-Za-z0-9_]*$" };
const spec = object(
    { input: str, output: str, errors: { type: "integer", minimum: 0 }, suggestions: array(str) },
    ["input"],
    { anyOf: [{ required: ["output"] }, { required: ["errors"] }, { required: ["suggestions"] }] }
);
const rule = object(
    {
        ...match,
        id: nonEmpty,
        description: nonEmpty,
        patterns: ref("patterns"),
        expected: str,
        message: nonEmpty,
        severity: { enum: ["error", "warning", "info"] },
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
            $schema: nonEmpty,
            version: { const: 1 },
            ...match,
            rules: array(ref("rule"))
        },
        ["version"]
    ),
    $defs: {
        rule,
        token: {
            oneOf: [
                nonEmpty,
                object({ type, regexp: nonEmpty, flags: str, capture }, ["regexp"]),
                object({ type, any: { const: true }, capture }, ["any"])
            ]
        },
        pattern: {
            oneOf: [
                nonEmpty,
                object({ literal: nonEmpty, boundary }, ["literal"]),
                object({ regexp: nonEmpty, flags: str, boundary }, ["regexp"]),
                object({ sequence: array(ref("token"), { minItems: 1 }) }, ["sequence"])
            ]
        },
        patterns: { oneOf: [ref("pattern"), array(ref("pattern"), { minItems: 1 })] }
    }
};
fs.writeFileSync(path.join(import.meta.dirname, "../schema.json"), JSON.stringify(schema, null, 2) + "\n");
