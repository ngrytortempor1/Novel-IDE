import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  UI_THEME_STYLES,
  UI_FONT_PRESETS,
  BUILT_IN_LAYOUT_PRESETS,
  workspaceUIDefaults,
  clampUIScale,
  clampBottomHeight,
  clampSplitRatio,
  normalizeWorkspaceUI,
  effectiveThemeColors,
  createFloatingWindow,
} from "../dist/ui-themes.mjs";
import { customUIDefaults, colorLabels } from "../dist/ui-customization.mjs";

test("4スタイルすべてのライト・ダーク12色パレットとカスタム上書きが正しい", () => {
  const tokenKeys = Object.keys(colorLabels);
  for (const id of ["washi", "editorial", "bunko", "atelier"]) {
    const meta = UI_THEME_STYLES[id];
    assert.ok(meta, id);
    assert.equal(meta.swatches.length, 3);
    for (const mode of ["light", "dark"]) {
      for (const key of tokenKeys) {
        assert.match(
          meta.colors[mode][key],
          /^#[0-9a-f]{6}$/i,
          `${id}.${mode}.${key}`,
        );
      }
    }
  }
  const overridden = effectiveThemeColors("washi", "light", {
    ...customUIDefaults,
    enabled: true,
    colors: { light: { accent: "#123456" }, dark: {} },
  });
  assert.equal(overridden.accent, "#123456");
  assert.equal(overridden.surface, UI_THEME_STYLES.washi.colors.light.surface);

  const disabled = effectiveThemeColors("washi", "light", {
    ...customUIDefaults,
    enabled: false,
    colors: { light: { accent: "#123456" }, dark: {} },
  });
  assert.equal(disabled.accent, UI_THEME_STYLES.washi.colors.light.accent);
});

test("normalizeWorkspaceUI が範囲外の値や不正入力を安全にクランプ・保護する", () => {
  const baseline = JSON.stringify(workspaceUIDefaults);
  assert.deepEqual(normalizeWorkspaceUI(null), workspaceUIDefaults);
  assert.equal(clampUIScale(20), 80);
  assert.equal(clampUIScale(999), 150);
  assert.equal(clampBottomHeight(10), 120);
  assert.equal(clampBottomHeight(9999), 480);
  assert.equal(clampSplitRatio(5), 25);
  assert.equal(clampSplitRatio(95), 75);

  const raw = {
    uiStyle: "unknown",
    uiScale: 200,
    bottomHeight: 50,
    splitDirection: "diagonal",
    splitRatio: 90,
    secondaryPaneKind: "invalid",
    proseGuide: "yes",
    floatingSelectionBar: false,
    floatingWindows: Array.from({ length: 12 }, (_, i) => ({
      id: `w-${i}`,
      kind: i === 0 ? "bad" : "preview",
      x: -50,
      y: 9999,
      width: 50,
      height: 5000,
      z: i + 1,
    })),
    scratchpad: Array.from({ length: 35 }, (_, i) => ({
      id: `n-${i}`,
      title: `メモ ${i}`,
      body: "本文",
      updatedAt: i,
    })),
    savedLayouts: Array.from({ length: 25 }, (_, i) => ({
      id: `l-${i}`,
      name: `配置 ${i}`,
      uiStyle: "bunko",
      theme: "light",
      uiScale: 110,
    })),
  };
  const before = JSON.stringify(raw);
  const normalized = normalizeWorkspaceUI(raw);
  assert.equal(normalized.uiStyle, "atelier");
  assert.equal(normalized.uiScale, 150);
  assert.equal(normalized.bottomHeight, 120);
  assert.equal(normalized.splitDirection, "horizontal");
  assert.equal(normalized.splitRatio, 75);
  assert.equal(normalized.secondaryPaneKind, "editor");
  assert.equal(normalized.proseGuide, false);
  assert.equal(normalized.floatingSelectionBar, false);
  assert.equal(normalized.floatingWindows.length, 8);
  assert.equal(normalized.floatingWindows[0].width, 240);
  assert.equal(normalized.floatingWindows[0].height, 820);
  assert.equal(normalized.scratchpad.length, 30);
  assert.equal(normalized.savedLayouts.length, 20);
  assert.equal(JSON.stringify(raw), before);
  assert.equal(JSON.stringify(workspaceUIDefaults), baseline);
});

test("createFloatingWindow・書体プリセット・組込レイアウトが定義されている", () => {
  const first = createFloatingWindow("reference", [], "node-1");
  const second = createFloatingWindow("scratchpad", [first]);
  assert.equal(first.kind, "reference");
  assert.equal(first.nodeId, "node-1");
  assert.ok(second.z > first.z);
  assert.notEqual(first.x, second.x);
  assert.ok(UI_FONT_PRESETS.some((f) => f.id === "yugothic" && f.stack));
  assert.ok(UI_FONT_PRESETS.some((f) => f.id === "yumincho" && f.stack));
  assert.equal(BUILT_IN_LAYOUT_PRESETS.length, 5);
});

test("CSS4テーマ・Main IPC・Preload API が配線されている", () => {
  const css = fs.readFileSync("apps/desktop/src/style.css", "utf8");
  for (const id of ["washi", "editorial", "bunko", "atelier"]) {
    assert.match(css, new RegExp(`\\[data-ui-style="${id}"\\]`));
    assert.match(
      css,
      new RegExp(`:root\\[data-theme="light"\\]:where\\(\\[data-ui-style="${id}"\\]\\)`),
    );
  }
  const main = fs.readFileSync("apps/desktop/src/main.ts", "utf8");
  for (const ch of [
    '"window.openDetached"',
    '"window.syncDetached"',
    '"window.listDetached"',
    '"window.closeDetached"',
    '"novel:detached"',
  ]) {
    assert.ok(main.includes(ch), ch);
  }
  const preload = fs.readFileSync("apps/desktop/src/preload.ts", "utf8");
  for (const api of ["detachedAction", "setZoomFactor", "getZoomFactor"]) {
    assert.ok(preload.includes(api), api);
  }
});
