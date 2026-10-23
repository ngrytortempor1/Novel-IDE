import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  normalizeCustomUI,
  customUIStyles,
  workbenchOrders,
} from "../dist/ui-customization.mjs";
import {
  normalizeUI,
  uiDefaults,
  parseUIProfile,
  serializeUIProfile,
  applyPluginUIProfile,
} from "../dist/workbench-settings.mjs";
import { manifestSchema } from "../dist/plugin-sdk.mjs";

test("UI設定の旧形式・不正値・CSS値を分離し、入力と初期値を変更しない", () => {
  const defaults = JSON.stringify(uiDefaults);
  const raw = {
    colors: { dark: { bg: "#abc", surface: "url(evil)", unknown: "#123456" } },
    fontFamily: "serif; display:none",
    fontSize: Infinity,
    radius: 200,
    navigation: [
      { id: "search", label: " 探す ", visible: false },
      { id: "search" },
      { id: "settings", visible: false },
    ],
  };
  const before = JSON.stringify(raw);
  const custom = normalizeCustomUI(raw);
  assert.deepEqual(custom.colors, { dark: { bg: "#abc" }, light: {} });
  assert.equal(custom.fontFamily, "");
  assert.equal(
    normalizeCustomUI({ fontFamily: '"Yu Gothic", ' }).fontFamily,
    '"Yu Gothic", ',
  );
  assert.equal(custom.fontSize, 12);
  assert.equal(custom.radius, 24);
  assert.equal(custom.navigation.length, 6);
  assert.deepEqual(custom.navigation[0], {
    id: "search",
    label: "探す",
    visible: false,
  });
  custom.navigation[1].label = "変更";
  assert.equal(JSON.stringify(uiDefaults), defaults);
  assert.equal(JSON.stringify(raw), before);
  assert.deepEqual(normalizeUI({}), uiDefaults);
});

test("明暗別の配色とCSSの停止・復帰を同じ設定から生成する", () => {
  const custom = normalizeCustomUI({
    colors: { dark: { surface: "#112233" }, light: { surface: "#ffffff" } },
    css: ".titlebar { height:60px; }",
  });
  assert.match(customUIStyles(custom, "dark"), /--surface:#112233/);
  assert.doesNotMatch(customUIStyles(custom, "light"), /#112233/);
  assert.match(customUIStyles(custom, "light"), /--surface:#ffffff/);
  assert.match(customUIStyles(custom, "light"), /height:60px/);
  assert.equal(customUIStyles({ ...custom, enabled: false }, "dark"), "");
});

test("すべての左右配置で、ナビ・サイドバー・リサイズ境界の順序を維持する", () => {
  for (const side of ["left", "right"])
    for (const ai of ["left", "right"]) {
      const order = workbenchOrders(side, ai);
      const index = (id) => order[`--${id}-order`];
      assert.equal(new Set(Object.values(order)).size, 6);
      assert.ok(
        side === "left"
          ? index("navigation") < index("sidebar") &&
              index("sidebar") < index("sidebar-resizer") &&
              index("sidebar-resizer") < index("editor")
          : index("editor") < index("sidebar-resizer") &&
              index("sidebar-resizer") < index("sidebar") &&
              index("sidebar") < index("navigation"),
      );
      assert.ok(
        ai === "left"
          ? index("assistant") < index("assistant-resizer") &&
              index("assistant-resizer") < index("editor")
          : index("editor") < index("assistant-resizer") &&
              index("assistant-resizer") < index("assistant"),
      );
    }
});

test("プロファイルJSONはUIのみを復元し、不正・未対応・過大入力を拒否する", () => {
  const ui = normalizeUI({
    accent: "blue",
    custom: { css: ".titlebar { height:60px; }" },
  });
  assert.deepEqual(parseUIProfile(serializeUIProfile(ui)), ui);
  for (const raw of [
    "{}",
    "null",
    '{"version":2,"ui":{}}',
    "x".repeat(131073),
    JSON.stringify({ version: 1, ui: { custom: { css: "x".repeat(32769) } } }),
  ])
    assert.throws(() => parseUIProfile(raw));
  const restored = parseUIProfile(
    JSON.stringify({
      version: 1,
      ui: { accent: "green" },
      active_project: "other",
      features: { ai: false },
    }),
  );
  assert.equal(restored.accent, "green");
  assert.equal(restored.active_project, undefined);
  assert.equal(restored.features, undefined);
});

test("SDKの拡張UI宣言を検証し、適用時は宣言した設定だけを変更する", () => {
  const manifest = JSON.parse(
    fs.readFileSync(
      new URL("../plugins/novel.paper-ui/manifest.json", import.meta.url),
      "utf8",
    ),
  );
  const parsed = manifestSchema.parse(manifest);
  const old = normalizeUI({
    toolbar: false,
    lineHeight: 2.3,
    custom: { css: ".brand { opacity:.9; }", sidebarPosition: "right" },
  });
  const updated = applyPluginUIProfile(old, parsed.ui_profiles[0]);
  assert.equal(updated.toolbar, false);
  assert.equal(updated.lineHeight, 2.3);
  assert.equal(updated.custom.sidebarPosition, "right");
  assert.equal(updated.custom.css, old.custom.css);
  assert.equal(updated.custom.colors.dark.surface, "#29251f");
  assert.equal(updated.custom.navigation[0].label, "原稿");
  assert.equal(old.custom.navigation[0].label, "作品");
  for (const custom of [
    { css: "body{display:none}" },
    { colors: { dark: { bg: "url(https://evil.invalid)" } } },
    { navigation: [{ id: "settings", visible: false }] },
  ]) {
    assert.equal(
      manifestSchema.safeParse({
        ...manifest,
        ui_profiles: [{ id: "bad", title: "bad", ui: { custom } }],
      }).success,
      false,
    );
  }
  assert.equal(
    manifestSchema.safeParse({
      ...manifest,
      ui_profiles: [parsed.ui_profiles[0], parsed.ui_profiles[0]],
    }).success,
    false,
  );
});

test("長いナビ名を切り詰めても絵文字や拡張漢字を壊さず、ネイティブJSONに渡せる", () => {
  const labels = [
    "あ".repeat(39) + "🐈",
    "𠮷".repeat(21),
    "あ".repeat(38) + "🐈後",
    "壊れた\ud800名前",
  ];
  const expected = [
    "あ".repeat(39),
    "𠮷".repeat(20),
    "あ".repeat(38) + "🐈",
    "壊れた\ufffd名前",
  ];
  for (let index = 0; index < labels.length; index++) {
    const ui = normalizeCustomUI({
      navigation: [{ id: "explorer", label: labels[index] }],
    });
    assert.equal(ui.navigation[0].label, expected[index]);
    assert.ok(ui.navigation[0].label.length <= 40);
    // UTF-8 round trip exposes lone surrogates: Node would otherwise replace
    // them, while Rust's JSON reader rejects the corresponding escaped string.
    assert.equal(
      Buffer.from(ui.navigation[0].label).toString("utf8"),
      ui.navigation[0].label,
    );
  }
});

test("配色拡張を適用しても緊急復旧で停止した個人CSSを再有効化しない", () => {
  const before = normalizeUI({
    custom: { enabled: false, css: "body { display:none; }" },
  });
  const applied = applyPluginUIProfile(before, {
    id: "paper",
    title: "紙の配色",
    ui: { custom: { colors: { dark: { surface: "#123456" } } } },
  });
  assert.equal(applied.custom.colors.dark.surface, "#123456");
  assert.equal(applied.custom.css, before.custom.css);
  assert.equal(applied.custom.enabled, false);
  assert.equal(customUIStyles(applied.custom, "dark"), "");
  assert.match(
    customUIStyles({ ...applied.custom, enabled: true }, "dark"),
    /--surface:#123456/,
  );
});
