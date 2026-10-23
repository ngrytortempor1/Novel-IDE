import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { JSDOM } from "jsdom";

const folder = fs.mkdtempSync(path.join(os.tmpdir(), "novel-ui-draft-"));
const dom = new JSDOM("<!doctype html><body></body>");
const globals = new Map(
  ["window", "document", "IS_REACT_ACT_ENVIRONMENT"].map((key) => [
    key,
    Object.getOwnPropertyDescriptor(globalThis, key),
  ]),
);
Object.assign(globalThis, {
  window: dom.window,
  document: dom.window.document,
  IS_REACT_ACT_ENVIRONMENT: true,
});
after(() => {
  dom.window.close();
  fs.rmSync(folder, { recursive: true, force: true });
  for (const [key, descriptor] of globals) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else delete globalThis[key];
  }
});
const compiled = await build({
  stdin: {
    contents: `export { CustomizationPanel } from "./apps/desktop/src/customization-panel";
      export { createUICustomizationDraft } from "./apps/desktop/src/ui-customization-draft";
      export { normalizeUI, normalizeFeatures } from "./apps/desktop/src/workbench-settings";
      export { act, createElement, useState } from "react";
      export { createRoot } from "react-dom/client";`,
    resolveDir: process.cwd(),
    loader: "tsx",
  },
  bundle: true,
  write: false,
  platform: "node",
  format: "esm",
  jsx: "transform",
  define: { "process.env.NODE_ENV": '"development"' },
  plugins: [
    {
      name: "shared-react",
      setup(plugin) {
        plugin.onResolve(
          { filter: /^(react(?:\/.*)?|react-dom\/client|lucide-react)$/ },
          (args) => ({ path: import.meta.resolve(args.path), external: true }),
        );
      },
    },
  ],
});
const modulePath = path.join(folder, "ui.mjs");
fs.writeFileSync(modulePath, compiled.outputFiles[0].text);
const {
  CustomizationPanel,
  createUICustomizationDraft,
  normalizeUI,
  normalizeFeatures,
  act,
  createElement,
  useState,
  createRoot,
} = await import(pathToFileURL(modulePath).href);
const profiles = [
  {
    pluginId: "test.ui",
    pluginName: "テストUI",
    profile: { id: "guide", title: "操作ガイド", ui: { commandHints: true } },
  },
];

async function control(t, initial = {}) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  let latest;
  function Workspace({ shown }) {
    const [ui, changeUI] = useState(() => normalizeUI(initial));
    const [draft, changeDraft] = useState(createUICustomizationDraft);
    latest = { ui, draft };
    return (
      shown &&
      createElement(CustomizationPanel, {
        ui,
        draft,
        changeDraft,
        changeUI,
        profiles,
        theme: "dark",
        features: normalizeFeatures({}),
        changeFeature() {},
        sidebarWidth: 275,
        assistantWidth: 310,
        changeSidebarWidth() {},
        changeAssistantWidth() {},
        sidebar: true,
        bottom: false,
        aiVisible: true,
        changeSidebar() {},
        changeBottom() {},
        changeAIVisible() {},
        reset() {},
      })
    );
  }
  const render = async (shown) =>
    act(async () => root.render(createElement(Workspace, { shown })));
  t.after(async () => {
    await act(async () => root.unmount());
    container.remove();
  });
  const field = (name) => container.querySelector(`[aria-label="${name}"]`);
  const button = (name) =>
    [...container.querySelectorAll("button")].find(
      (item) => item.textContent.trim() === name,
    );
  const fill = async (name, value) => {
    const input = field(name);
    const prototype =
      input.tagName === "TEXTAREA"
        ? dom.window.HTMLTextAreaElement.prototype
        : dom.window.HTMLInputElement.prototype;
    await act(async () => {
      Object.getOwnPropertyDescriptor(prototype, "value").set.call(
        input,
        value,
      );
      input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    });
  };
  const blur = async (name) =>
    act(async () =>
      field(name).dispatchEvent(
        new dom.window.FocusEvent("focusout", { bubbles: true }),
      ),
    );
  await render(true);
  return { field, button, fill, blur, render, state: () => latest, container };
}

test("ナビ名と配色は保存時の正規化後も入力欄と一致し、無効な色は保存しない", async (t) => {
  const panel = await control(t);
  await panel.fill("作品のナビ名", "   ");
  await panel.blur("作品のナビ名");
  assert.equal(panel.field("作品のナビ名").value, "作品");
  assert.equal(panel.state().ui.custom.navigation[0].label, "作品");
  await panel.fill("自由な配色: 背景", " #abc ");
  await panel.blur("自由な配色: 背景");
  assert.equal(panel.field("自由な配色: 背景").value, "#abc");
  assert.equal(panel.state().ui.custom.colors.dark.bg, "#abc");
  await panel.fill("自由な配色: 背景", "bad");
  await panel.blur("自由な配色: 背景");
  assert.equal(panel.state().ui.custom.colors.dark.bg, "#abc");
  assert.match(panel.container.textContent, /色は #RRGGBB/);
});

test("設定パネルを閉じても未適用CSS・JSON・部品の選択と適用のUndoを保持する", async (t) => {
  const panel = await control(t);
  await panel.fill("カスタムCSS", ".titlebar { height:60px; }");
  await panel.fill("UIプロファイルJSON", '{"編集中":');
  await act(async () => panel.field("UI部品: 操作ガイド").click());
  await act(async () => panel.button("組み合わせを適用").click());
  assert.equal(panel.state().ui.commandHints, true);
  assert.equal(panel.state().ui.custom.css, "");
  await panel.render(false);
  await panel.render(true);
  assert.equal(panel.field("カスタムCSS").value, ".titlebar { height:60px; }");
  assert.equal(panel.field("UIプロファイルJSON").value, '{"編集中":');
  assert.equal(panel.field("UI部品: 操作ガイド").checked, true);
  assert.equal(panel.button("直前の組み合わせを戻す").disabled, false);
  await act(async () => panel.button("直前の組み合わせを戻す").click());
  assert.equal(panel.state().ui.commandHints, false);
  await act(async () => panel.button("CSSを適用").click());
  assert.equal(panel.state().ui.custom.css, ".titlebar { height:60px; }");
});

test("組み合わせJSONを取り込み、未導入部品を明示して適用を止め、旧JSONも読める", async (t) => {
  const panel = await control(t);
  const selected = ["test.ui/guide", "missing.ui/paper"];
  await panel.fill(
    "UIプロファイルJSON",
    JSON.stringify({
      version: 1,
      ui: { accent: "blue" },
      composition: { profiles: selected },
    }),
  );
  await act(async () => panel.button("JSONを適用").click());
  assert.equal(panel.state().ui.accent, "blue");
  assert.deepEqual(panel.state().draft.composition.selected, selected);
  assert.match(
    panel.container.textContent,
    /missing.ui\/paper（利用できません）/,
  );
  assert.equal(panel.button("組み合わせを適用").disabled, true);
  await act(async () => panel.button("現在のUI設定をJSONに表示").click());
  assert.deepEqual(
    JSON.parse(panel.field("UIプロファイルJSON").value).composition.profiles,
    selected,
  );
  await panel.fill(
    "UIプロファイルJSON",
    '{"version":1,"ui":{"accent":"green"}}',
  );
  await act(async () => panel.button("JSONを適用").click());
  assert.equal(panel.state().ui.accent, "green");
  assert.deepEqual(panel.state().draft.composition.selected, []);
});
