import { test } from "node:test";
import assert from "node:assert/strict";
import { schemas } from "../dist/rpc-contract.mjs";
import { normalizeLayout } from "../dist/workbench-settings.mjs";

const project_id = "12345678-1234-4234-8234-123456789abc";
const node_id = "22345678-1234-4234-8234-123456789abc";
const revision = "a".repeat(64);

test("今日の机は正規化済みUIを旧形式とともに受け付け、不正な拡張設定を拒否する", () => {
  const valid = {
    project_id,
    revision,
    operation_id: node_id,
    data_revision: revision,
    profile: {
      node_id,
      reference_ids: [],
      task_id: null,
      focus: false,
      show_task: false,
      theme: "dark",
      font_size: 16,
      wrap: true,
      line_numbers: true,
      workbench: { workflow: "manual", layout: normalizeLayout({}) },
    },
  };
  Object.assign(valid.profile.workbench.layout.ui, { navigationLabels: true, commandHints: true, reduceMotion: true });
  for (const key of ["navigationLabels", "commandHints", "reduceMotion"]) {
    const bad = structuredClone(valid);
    bad.profile.workbench.layout.ui[key] = "yes";
    assert.equal(schemas["desk.save"].safeParse(bad).success, false);
  }
  const custom = valid.profile.workbench.layout.ui.custom;
  custom.colors.dark.surface = "#123456";
  custom.css = '[data-ui-region="titlebar"] { height: 60px; }';
  assert.deepEqual(schemas["desk.save"].parse(valid), valid);
  for (const changes of [
    { enabled: "yes" },
    { fontSize: 21 },
    { fontFamily: "serif; color:red" },
    { colors: { dark: { bg: "url(file:///private)" }, light: {} } },
    { navigation: [custom.navigation[0], custom.navigation[0]] },
    { navigation: [{ id: "settings", label: "隠す", visible: false }] },
    { css: "𠮷".repeat(16385) },
    { unknown: true },
  ]) {
    const bad = structuredClone(valid);
    Object.assign(bad.profile.workbench.layout.ui.custom, changes);
    assert.equal(schemas["desk.save"].safeParse(bad).success, false);
  }
  const legacy = structuredClone(valid);
  delete legacy.profile.workbench.layout.ui.custom;
  for (const key of ["navigationLabels", "commandHints", "reduceMotion"])
    delete legacy.profile.workbench.layout.ui[key];
  assert.deepEqual(schemas["desk.save"].parse(legacy), legacy);
});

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
