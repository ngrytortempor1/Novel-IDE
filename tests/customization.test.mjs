import { test } from "node:test";
import assert from "node:assert/strict";
import {
  normalizeUI,
  normalizeFeatures,
  normalizeWorkbenchSettings,
  uiDefaults,
  featureDefaults,
  commandEnabled,
} from "../dist/workbench-settings.mjs";

test("旧設定と不正なカスタマイズ値を安全な初期値で復元する", () => {
  for (const raw of [
    null,
    [],
    true,
    "bad",
    {
      accent: "url(evil)",
      density: 1,
      editorFont: "unknown",
      lineHeight: Infinity,
      toolbar: "false",
    },
  ])
    assert.deepEqual(normalizeUI(raw), uiDefaults);
  assert.equal(normalizeUI({ lineHeight: -99 }).lineHeight, 1.4);
  assert.equal(normalizeUI({ lineHeight: 99 }).lineHeight, 2.6);
  assert.equal(normalizeUI({ lineHeight: 1.89 }).lineHeight, 1.9);
  assert.deepEqual(
    normalizeFeatures({ ai: "false", export: 0, unknown: false }),
    featureDefaults,
  );
  assert.deepEqual(normalizeWorkbenchSettings({}), {});
});

test("部分設定を補完し、保存済みの無効機能に紐づく表示を復元しない", () => {
  const raw = {
    ui: { accent: "blue", toolbar: false },
    features: { ai: false, split: false, export: false },
    aiVisible: true,
    split: true,
    reference: "ref",
    panel: "export",
    tabs: ["draft"],
    plugin_settings: { sample: true },
  };
  const before = JSON.stringify(raw);
  const normalized = normalizeWorkbenchSettings(raw);
  assert.equal(normalized.ui.accent, "blue");
  assert.equal(normalized.ui.toolbar, false);
  assert.equal(normalized.ui.editorFont, "serif");
  assert.equal(normalized.features.writing, true);
  assert.equal(normalized.aiVisible, false);
  assert.equal(normalized.split, false);
  assert.equal(normalized.reference, "");
  assert.equal(normalized.panel, "settings");
  assert.deepEqual(normalized.tabs, ["draft"]);
  assert.deepEqual(normalized.plugin_settings, raw.plugin_settings);
  assert.equal(JSON.stringify(raw), before);
});

test("無効機能のコマンドを除外し、保存・設定・復旧の経路を維持する", () => {
  const off = Object.fromEntries(
    Object.keys(featureDefaults).map((key) => [key, false]),
  );
  for (const command of [
    "ai",
    "importDocx",
    "today-desk",
    "snippet",
    "selectionSnippet",
    "split",
    "reference",
    "preview",
    "export",
  ])
    assert.equal(commandEnabled(command, off), false, command);
  for (const command of [
    "save",
    "sidebar",
    "theme",
    "help",
    "drafts",
    "backup",
    "search",
  ])
    assert.equal(commandEnabled(command, off), true, command);
  for (const command of ["ai", "snippet", "split", "preview", "export"])
    assert.equal(commandEnabled(command, featureDefaults), true, command);
});
