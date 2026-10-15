// Compare a pre-refactor contract module with the current public RPC validation.
// Example: node tools/verify-rpc-contract-equivalence.mjs path/to/baseline.ts output.json
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { schemas } from "../dist/rpc-contract.mjs";

const [reference, reportFile] = process.argv.slice(2);
if (!reference) throw Error("Specify the baseline contract TypeScript file");
const output = path.resolve(".tool-cache/rpc-contract-reference.mjs");
await build({
  stdin: {
    contents: fs.readFileSync(reference, "utf8"),
    resolveDir: path.resolve("apps/desktop/src"),
    loader: "ts",
  },
  bundle: true,
  platform: "node",
  format: "esm",
  outfile: output,
});
const { schemas: previous } = await import(pathToFileURL(output).href);

function shape(value, key) {
  if (value?._def) return shape(value._def);
  if (value instanceof RegExp)
    return { source: value.source, flags: value.flags };
  if (typeof value === "function")
    return ["shape", "defaultValue", "getter"].includes(key)
      ? shape(value())
      : undefined;
  if (Array.isArray(value)) return value.map((entry) => shape(entry));
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value)
        .map(([key, entry]) => [key, shape(entry, key)])
        .filter(([, value]) => value !== undefined),
    );
  return value;
}

const uuid = "12345678-1234-4234-8234-123456789abc";
function sample(schema) {
  const d = schema._def;
  switch (d.typeName) {
    case "ZodObject":
      return Object.fromEntries(
        Object.entries(d.shape()).map(([key, value]) => [key, sample(value)]),
      );
    case "ZodEffects":
      return sample(d.schema);
    case "ZodOptional":
    case "ZodNullable":
    case "ZodDefault":
      return sample(d.innerType);
    case "ZodString": {
      const minimum = Math.max(
        1,
        ...(d.checks || [])
          .filter((c) => c.kind === "min" || c.kind === "length")
          .map((c) => c.value),
      );
      return (
        ["x".repeat(minimum), uuid, "a".repeat(64), "", "1", "test.md"].find(
          (value) => schema.safeParse(value).success,
        ) ?? "x"
      );
    }
    case "ZodNumber":
      return (
        [
          0,
          1,
          ...(d.checks || [])
            .map((c) => c.value)
            .filter((v) => typeof v === "number"),
        ].find((value) => schema.safeParse(value).success) ?? 0
      );
    case "ZodLiteral":
      return d.value;
    case "ZodEnum":
      return d.values[0];
    case "ZodBoolean":
      return true;
    case "ZodArray":
      return Array.from(
        { length: d.exactLength?.value ?? d.minLength?.value ?? 0 },
        () => sample(d.type),
      );
    case "ZodUnion":
      return sample(d.options[0]);
    case "ZodRecord":
      return {};
    case "ZodNull":
      return null;
    default:
      return {};
  }
}

assert.deepEqual(Object.keys(schemas).sort(), Object.keys(previous).sort());
let checked = 0,
  positive = 0;
for (const method of Object.keys(previous)) {
  assert.deepEqual(
    shape(schemas[method]),
    shape(previous[method]),
    method + " constraints",
  );
  const valid = sample(previous[method]);
  if (previous[method].safeParse(valid).success) positive++;
  const cases = [
    valid,
    undefined,
    null,
    [],
    true,
    0,
    "",
    {},
    { ...valid, unknown_field: true },
  ];
  if (valid && typeof valid === "object")
    for (const field of Object.keys(valid)) {
      const absent = { ...valid };
      delete absent[field];
      cases.push(absent);
      for (const value of [null, "", "../escape", "f".repeat(65), -1, [], {}])
        cases.push({ ...valid, [field]: value });
    }
  for (const value of cases) {
    const before = previous[method].safeParse(value),
      after = schemas[method].safeParse(value);
    assert.deepEqual(
      JSON.parse(
        JSON.stringify(
          after.success ? { data: after.data } : { issues: after.error.issues },
        ),
      ),
      JSON.parse(
        JSON.stringify(
          before.success
            ? { data: before.data }
            : { issues: before.error.issues },
        ),
      ),
      method,
    );
    checked++;
  }
}
assert.ok(
  positive >= Object.keys(schemas).length * 0.9,
  "Positive fixture coverage",
);
const report = {
  methods: Object.keys(schemas).length,
  positive_fixtures: positive,
  compared_inputs: checked,
  constraints_equal: true,
  behavior_equal: true,
};
if (reportFile)
  fs.writeFileSync(reportFile, JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify(report));
