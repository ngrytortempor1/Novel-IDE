import { test } from "node:test";
import assert from "node:assert/strict";
import { schemas } from "../dist/rpc-contract.mjs";

const project_id = "12345678-1234-4234-8234-123456789abc";
const node_id = "22345678-1234-4234-8234-123456789abc";
const revision = "a".repeat(64);

test("保存のID・版・本文の型検査と、旧読取要求の余分なフィールド除去を保つ", () => {
  assert.deepEqual(
    schemas["document.read"].parse({ project_id, node_id, extra: 1 }),
    { project_id, node_id },
  );
  const valid = { project_id, node_id, revision, content: "原稿。𠮷\r\n" };
  assert.equal(schemas["document.write"].safeParse(valid).success, true);
  for (const value of [
    { ...valid, project_id: "../escape" },
    { ...valid, content: 1 },
    { ...valid, revision: undefined },
  ])
    assert.equal(schemas["document.write"].safeParse(value).success, false);
});

test("厳密な要求は未知のフィールドを拒否し、設定の任意項目は保持する", () => {
  assert.deepEqual(schemas["desk.saved"].parse({ project_id }), { project_id });
  assert.equal(
    schemas["desk.saved"].safeParse({ project_id, extra: 1 }).success,
    false,
  );
  assert.equal(
    schemas["memory.resume.list"].safeParse({ extra: 1 }).success,
    false,
  );
  const settings = {
    ui: { accent: "blue" },
    features: { ai: false },
    future: [1, 2],
  };
  assert.deepEqual(schemas["settings.set"].parse(settings), settings);
  assert.equal(schemas["settings.set"].safeParse([]).success, false);
});

test("資料の版確認はUUID・64桁の版・500件の上限を変更しない", () => {
  const sources = Object.fromEntries(
    Array.from({ length: 500 }, (_, i) => [
      `${i.toString(16).padStart(8, "0")}-1234-4234-8234-123456789abc`,
      revision,
    ]),
  );
  assert.equal(
    schemas["bridge.sources.check"].safeParse({
      project_id,
      source_revisions: sources,
    }).success,
    true,
  );
  assert.equal(
    schemas["bridge.sources.check"].safeParse({
      project_id,
      source_revisions: { ...sources, [node_id]: revision },
    }).success,
    false,
  );
  assert.equal(
    schemas["bridge.sources.check"].safeParse({
      project_id,
      source_revisions: { [node_id]: "bad" },
    }).success,
    false,
  );
  assert.equal(
    schemas["bridge.sources.check"].safeParse({
      project_id,
      source_revisions: { "../escape": revision },
    }).success,
    false,
  );
});
