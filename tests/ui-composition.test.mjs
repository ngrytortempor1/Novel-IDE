import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  composeUIProfiles,
  filterUIProfiles,
  uiSettingValue,
  profileKey,
  revertUIComposition,
  parseUICompositionProfile,
  serializeUICompositionProfile,
} from "../dist/ui-composition.mjs";
import {
  normalizeUI,
  parseUIProfile,
  serializeUIProfile,
} from "../dist/workbench-settings.mjs";
import { manifestSchema } from "../dist/plugin-sdk.mjs";
const manifest = manifestSchema.parse(
  JSON.parse(
    fs.readFileSync(
      new URL("../plugins/novel.ui-patterns/manifest.json", import.meta.url),
      "utf8",
    ),
  ),
);
const option = (id) => ({
  pluginId: manifest.plugin_id,
  pluginName: manifest.name,
  profile: manifest.ui_profiles.find((p) => p.id === id),
});
const custom = (id, ui, pluginId = "test.ui") => ({
  pluginId,
  pluginName: "テスト",
  profile: { id, title: id, ui },
});

test("8個の同梱UI部品を既存のプロファイル形式で検証し、原稿の権限を要求しない", () => {
  assert.equal(manifest.ui_profiles.length, 8);
  assert.deepEqual(manifest.capabilities, []);
  for (const profile of manifest.ui_profiles) {
    assert.ok(profile.category);
    assert.ok(profile.description);
    assert.ok(!Object.hasOwn(profile.ui, "features"));
  }
  const plain = {
    ...manifest,
    ui_profiles: [{ id: "old", title: "旧形式", ui: { toolbar: false } }],
  };
  assert.equal(manifestSchema.safeParse(plain).success, true);
  for (const profile of [
    { id: "bad", title: "bad", ui: { commandHints: "yes" } },
    { id: "bad", title: "bad", ui: { reduceMotion: true, code: "bad" } },
    { id: "bad", title: "bad", category: "unknown", ui: {} },
    { id: "bad", title: "bad", description: "a".repeat(501), ui: {} },
  ])
    assert.equal(
      manifestSchema.safeParse({ ...manifest, ui_profiles: [profile] }).success,
      false,
    );
});

test("独立したUI部品を合成し、原設定・省略値・CSS・書体を保持する", () => {
  const base = normalizeUI({
    toolbarItems: ["ruby"],
    custom: { enabled: false, css: ".x{}", editorFontFamily: "serif" },
  });
  const snapshot = JSON.stringify(base);
  const result = composeUIProfiles(base, [
    option("guided"),
    option("reading"),
    option("typewriter"),
  ]);
  assert.equal(result.ui.navigationLabels, true);
  assert.equal(result.ui.commandHints, true);
  assert.equal(result.ui.proseWidth, "40");
  assert.equal(result.ui.lineHeight, 2.2);
  assert.equal(result.ui.typewriter, true);
  assert.deepEqual(result.ui.toolbarItems, ["ruby"]);
  assert.equal(result.ui.custom.css, ".x{}");
  assert.equal(result.ui.custom.enabled, false);
  assert.equal(result.ui.custom.editorFontFamily, "serif");
  assert.equal(JSON.stringify(base), snapshot);
  assert.equal(result.conflicts.length, 0);
  assert.equal(result.changes.length, 5);
  assert.deepEqual(parseUIProfile(serializeUIProfile(result.ui)), result.ui);
});

test("設定の衝突は後の部品を優先し、順序変更で結果と説明が一致する", () => {
  const base = normalizeUI({});
  const result = composeUIProfiles(base, [
    option("guided"),
    option("focus"),
    option("compact"),
  ]);
  assert.equal(result.ui.commandHints, false);
  assert.equal(result.ui.navigationLabels, false);
  assert.equal(result.ui.textFocus, "paragraph");
  assert.deepEqual(result.conflicts, [
    {
      path: "commandHints",
      previous: profileKey(option("guided")),
      winner: profileKey(option("focus")),
    },
    {
      path: "navigationLabels",
      previous: profileKey(option("guided")),
      winner: profileKey(option("compact")),
    },
  ]);
  const reversed = composeUIProfiles(base, [
    option("focus"),
    option("compact"),
    option("guided"),
  ]);
  assert.equal(reversed.ui.commandHints, true);
  assert.equal(reversed.ui.navigationLabels, true);
  assert.equal(reversed.ui.density, "compact");
  assert.equal(
    composeUIProfiles(base, [
      option("guided"),
      custom("same", { commandHints: true }),
    ]).conflicts.length,
    0,
  );
});

test("配色はトークン単位、ナビはID単位で省略した設定を維持する", () => {
  const base = normalizeUI({
    custom: {
      navigation: [{ id: "search", label: "検索箱", visible: false }],
      colors: { dark: { danger: "#aabbcc" } },
    },
  });
  const result = composeUIProfiles(base, [
    custom("one", {
      custom: {
        colors: { dark: { text: "#eee" } },
        navigation: [{ id: "research", label: "資料庫" }],
      },
    }),
    custom("two", {
      custom: {
        colors: { light: { text: "#111" } },
        navigation: [{ id: "search" }],
      },
    }),
  ]);
  assert.deepEqual(result.ui.custom.colors, {
    dark: { danger: "#aabbcc", text: "#eee" },
    light: { text: "#111" },
  });
  assert.deepEqual(result.ui.custom.navigation[0], {
    id: "search",
    label: "検索箱",
    visible: false,
  });
  assert.deepEqual(result.ui.custom.navigation[1], {
    id: "research",
    label: "資料庫",
    visible: true,
  });
  assert.equal(result.conflicts.length, 1);
  assert.equal(result.conflicts[0].path, "custom.navigation");
});

test("取り消しは適用した値だけを戻し、後から変更した設定と色を保持する", () => {
  const base = normalizeUI({
    custom: { css: ".x{}", colors: { dark: { text: "#eee" } } },
  });
  const applied = composeUIProfiles(base, [
    option("guided"),
    option("calm"),
    option("contrast"),
  ]).ui;
  assert.deepEqual(revertUIComposition(applied, base, applied), base);
  const current = normalizeUI({
    ...applied,
    navigationLabels: false,
    lineHeight: 2.5,
    custom: {
      ...applied.custom,
      fontSize: 18,
      colors: {
        ...applied.custom.colors,
        dark: { ...applied.custom.colors.dark, text: "#aaa" },
      },
    },
  });
  const snapshot = JSON.stringify(current);
  const undone = revertUIComposition(current, base, applied);
  assert.equal(undone.commandHints, false);
  assert.equal(undone.reduceMotion, false);
  assert.equal(undone.custom.fontSize, 18);
  assert.equal(undone.lineHeight, 2.5);
  assert.deepEqual(undone.custom.colors.dark, { text: "#aaa" });
  assert.deepEqual(undone.custom.colors.light, {});
  assert.equal(undone.custom.css, ".x{}");
  assert.equal(JSON.stringify(current), snapshot);
});

test("空の合成は何も変えず、重複ID・過多・不正な部品は適用前に拒否する", () => {
  const base = normalizeUI({});
  assert.deepEqual(composeUIProfiles(base, []).ui, base);
  assert.throws(() =>
    composeUIProfiles(base, [option("guided"), option("guided")]),
  );
  assert.throws(() =>
    composeUIProfiles(
      base,
      Array.from({ length: 21 }, (_, i) => custom(String(i), {})),
    ),
  );
  assert.throws(() =>
    composeUIProfiles(base, [
      option("guided"),
      custom("bad", { custom: { css: "*{display:none}" } }),
    ]),
  );
  assert.deepEqual(base, normalizeUI({}));
  assert.doesNotThrow(() =>
    composeUIProfiles(base, [custom("same", {}, "a"), custom("same", {}, "b")]),
  );
});

test("配色部品の主要文字は明暗両テーマの背景に対して4.5:1以上のコントラストを持つ", () => {
  const luminance = (hex) => {
    const rgb = hex
      .slice(1)
      .match(/../g)
      .map((value) => parseInt(value, 16) / 255)
      .map((value) =>
        value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4,
      );
    return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
  };
  for (const [theme, palette] of Object.entries(
    option("contrast").profile.ui.custom.colors,
  ))
    for (const foreground of ["text", "muted", "accent", "danger", "green"])
      for (const background of [
        "bg",
        "surface",
        "sidebar",
        "raised",
        "hover",
        "accent-bg",
      ]) {
        const a = luminance(palette[foreground]),
          b = luminance(palette[background]);
        const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        assert.ok(
          ratio >= 4.5,
          `${theme} ${foreground}/${background}: ${ratio}`,
        );
      }
});

test("分類のない旧UIプロファイルも表示される分類から検索できる", () => {
  const legacy = custom("old-paper", { accent: "amber" });
  legacy.pluginName = "My Paper";
  const navigation = option("guided");
  const profiles = [legacy, navigation, option("contrast")];
  assert.deepEqual(filterUIProfiles(profiles, "", "appearance"), [
    legacy,
    option("contrast"),
  ]);
  assert.deepEqual(filterUIProfiles(profiles, "  PAPER  ", "appearance"), [
    legacy,
  ]);
  assert.deepEqual(filterUIProfiles(profiles, "", "navigation"), [navigation]);
  assert.deepEqual(filterUIProfiles(profiles, "存在しない", ""), []);
  // Confirm the preview explains the actual author-facing toolbar commands.
  assert.equal(uiSettingValue(["ruby", "annotation"]), "ルビ → 注釈");
});

test("UIのJSONに部品の順序を保存し、旧形式と未導入の部品を安全に復元できる", () => {
  const ui = normalizeUI({ custom: { css: ".titlebar { height:60px; }" } });
  const selected = [profileKey(option("guided")), "my.missing-ui/paper"];
  const text = serializeUICompositionProfile(ui, selected);
  assert.deepEqual(parseUICompositionProfile(text), { ui, selected });
  // Existing consumers can still restore the concrete UI without a recipe.
  assert.deepEqual(parseUIProfile(text), ui);
  assert.deepEqual(parseUICompositionProfile(serializeUIProfile(ui)), { ui, selected: [] });
  assert.deepEqual(Object.keys(JSON.parse(serializeUICompositionProfile(ui, []))), ["version", "ui"]);
  for (const composition of [
    null, [], {}, { profiles: "bad" }, { profiles: ["bad"] },
    { profiles: [selected[0], selected[0]] },
    { profiles: Array.from({ length: 21 }, (_, i) => `test.ui/p${i}`) },
    { profiles: ["../external/profile"] },
    { profiles: selected, script: "ignored?" },
  ]) {
    assert.throws(() => parseUICompositionProfile(JSON.stringify({ version: 1, ui, composition })));
  }
});
