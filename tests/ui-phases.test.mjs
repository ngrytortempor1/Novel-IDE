import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { JSDOM } from "jsdom";
import {
  UI_PHASE_META,
  PANEL_PHASE,
  WRITING_TAB_PHASE,
  STORY_TOOL_PHASE,
  KEYBINDING_LABELS,
  commandPhase,
  sortCommandsByPhase,
  isNavigationCustomized,
} from "../dist/ui-phases.mjs";
import { uiDefaults, normalizeUI, normalizeFeatures } from "../dist/workbench-settings.mjs";
import { navigationDefaults } from "../dist/ui-customization.mjs";

const folder = fs.mkdtempSync(path.join(os.tmpdir(), "novel-ui-phases-"));
const dom = new JSDOM("<!doctype html><body></body>");
dom.window.novel = {
  async call(method) {
    if (method === "annotations.list") return { revision: "r1", data: { items: [] } };
    if (method === "writing_task.list") return [];
    if (method === "writing_task.get")
      return {
        revision: "r1",
        data: {
          id: "t1",
          goal: "テスト作業",
          state: "pending",
          scope: [],
          steps: [],
          budget: { turns: 0, tools: 0 },
          leases: [],
        },
      };
    if (method === "research.resume.list") return { revision: "r1", items: [] };
    if (method === "writing_task.sources.get")
      return {
        revision: "r1",
        task_revision: "r1",
        step_id: "",
        step_active: false,
        references: [],
      };
    if (method === "sources.catalog")
      return { items: [], total: 0, offset: 0, research_revision: "r1" };
    if (method === "artifact.list") return { items: [], omitted: 0 };
    return { revision: "r1", data: {} };
  },
  async system() {
    return {};
  },
  onEvent() {
    return () => {};
  },
};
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

const requireFromReactDOM = createRequire(import.meta.resolve("react-dom/client"));
const compiled = await build({
  stdin: {
    contents: `export { CustomizationPanel } from "./apps/desktop/src/customization-panel";
      export { WritingPanel } from "./apps/desktop/src/writing-panel";
      export { createUICustomizationDraft } from "./apps/desktop/src/ui-customization-draft";
      export { storyToolLabels } from "./apps/desktop/src/story-tool-contributions";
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
          (args) => ({
            path:
              args.path === "react" || args.path.startsWith("react/")
                ? pathToFileURL(requireFromReactDOM.resolve(args.path)).href
                : import.meta.resolve(args.path),
            external: true,
          }),
        );
        plugin.onResolve({ filter: /^\.\/editor-adapter$/ }, () => ({
          path: "stub-editor-adapter",
          namespace: "stub",
        }));
        plugin.onLoad({ filter: /.*/, namespace: "stub" }, () => ({
          contents: `export function DiffEditor() { return null; }`,
          loader: "js",
        }));
      },
    },
  ],
});
const modulePath = path.join(folder, "ui-phases-components.mjs");
fs.writeFileSync(modulePath, compiled.outputFiles[0].text);
const {
  CustomizationPanel,
  WritingPanel,
  createUICustomizationDraft,
  storyToolLabels,
  act,
  createElement,
  useState,
  createRoot,
} = await import(pathToFileURL(modulePath).href);

test("全パネル・執筆管理タブ・場面ツールがPhase 1〜4に漏れなく分類されている", () => {
  assert.deepEqual(Object.keys(UI_PHASE_META), ["1", "2", "3", "4"]);
  assert.deepEqual(PANEL_PHASE, {
    explorer: 1,
    search: 1,
    research: 2,
    export: 2,
    snippets: 3,
    plugins: 4,
    settings: 4,
  });

  const expectedWritingTabs = [
    "annotations",
    "progress",
    "milestones",
    "timeline",
    "references",
    "speech",
    "library",
    "series",
    "knowledge",
    "impact",
    "memory",
    "metadata",
    "tasks",
  ];
  assert.equal(Object.keys(WRITING_TAB_PHASE).length, 13);
  for (const tab of expectedWritingTabs) {
    assert.ok([1, 2, 3].includes(WRITING_TAB_PHASE[tab]), tab);
  }
  assert.equal(WRITING_TAB_PHASE.annotations, 1);
  assert.equal(WRITING_TAB_PHASE.progress, 1);
  assert.equal(WRITING_TAB_PHASE.milestones, 1);
  assert.equal(WRITING_TAB_PHASE.timeline, 2);
  assert.equal(WRITING_TAB_PHASE.library, 3);
  assert.equal(WRITING_TAB_PHASE.tasks, 3);

  const storyKeys = Object.keys(storyToolLabels);
  assert.equal(storyKeys.length, 7);
  for (const key of storyKeys) {
    assert.ok([2, 3].includes(STORY_TOOL_PHASE[key]), key);
  }
  assert.equal(STORY_TOOL_PHASE.scene, 2);
  assert.equal(STORY_TOOL_PHASE.matrix, 3);

  for (const key of [
    "save",
    "palette",
    "quick",
    "search",
    "sidebar",
    "bottom",
    "split",
    "export",
    "ai",
    "snippet",
    "focus",
    "help",
  ]) {
    assert.ok(KEYBINDING_LABELS[key], key);
  }
});

test("コマンドパレットのソートがPhase 1を先頭、Phase 4を末尾に並べる", () => {
  const input = [
    { id: "backup", name: "ワークスペースをバックアップ" },
    { id: "ai", name: "AIパネルを表示／非表示" },
    { id: "bottom", name: "ログパネルを表示／非表示" },
    { id: "export", name: "DOCX / PDFを書き出す" },
    { id: "save", name: "原稿を保存" },
    { id: "self-care", name: "自己改善ループを開く" },
    { id: "search", name: "全文検索を開く" },
  ];
  const sorted = sortCommandsByPhase(input, "");
  assert.deepEqual(
    sorted.map((item) => [item.id, item.phase]),
    [
      ["save", 1],
      ["search", 1],
      ["export", 2],
      ["ai", 3],
      ["backup", 4],
      ["bottom", 4],
      ["self-care", 4],
    ],
  );
  assert.equal(commandPhase("aiAction:0"), 3);
  assert.equal(commandPhase("plugin.custom"), 4);

  const searched = sortCommandsByPhase(
    [
      { id: "backup", name: "保存バックアップ" },
      { id: "save", name: "原稿を保存" },
      { id: "bottom", name: "診断保存" },
    ],
    "保存",
  );
  // Prefix match comes first, and non-prefix substring matches still respect Phase order.
  assert.deepEqual(
    searched.map((item) => item.id),
    ["backup", "save", "bottom"],
  );
});

test("ナビ変更検出と小説向け初期ツールバー項目を保持する", () => {
  assert.equal(isNavigationCustomized(navigationDefaults), false);
  assert.equal(
    isNavigationCustomized([
      { ...navigationDefaults[0], label: "原稿" },
      ...navigationDefaults.slice(1),
    ]),
    true,
  );
  assert.equal(
    isNavigationCustomized([navigationDefaults[1], navigationDefaults[0], ...navigationDefaults.slice(2)]),
    true,
  );
  assert.equal(
    isNavigationCustomized([
      { ...navigationDefaults[0], visible: false },
      ...navigationDefaults.slice(1),
    ]),
    true,
  );

  for (const required of ["dialogue", "ruby", "link", "annotation"]) {
    assert.ok(uiDefaults.toolbarItems.includes(required), required);
  }
});

test("設定画面はPhase 1だけ展開し、Phase 2〜4を奥まった折りたたみ内に配置する", async (t) => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  t.after(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  function Harness() {
    const [ui, changeUI] = useState(() => normalizeUI({}));
    const [draft, changeDraft] = useState(createUICustomizationDraft);
    return createElement(CustomizationPanel, {
      ui,
      theme: "dark",
      profiles: [],
      changeUI,
      draft,
      changeDraft,
      features: normalizeFeatures({}),
      changeFeature() {},
      sidebarWidth: 275,
      assistantWidth: 310,
      changeSidebarWidth() {},
      changeAssistantWidth() {},
      sidebar: true,
      bottom: false,
      aiVisible: false,
      changeSidebar() {},
      changeBottom() {},
      changeAIVisible() {},
      reset() {},
    });
  }

  await act(async () => {
    root.render(createElement(Harness));
  });

  const phase1 = container.querySelector('section.settings-phase[data-phase="1"]');
  const phase2 = container.querySelector('details.settings-phase[data-phase="2"]');
  const phase3 = container.querySelector('details.settings-phase[data-phase="3"]');
  const phase4 = container.querySelector('details.settings-phase[data-phase="4"]');

  assert.ok(phase1);
  assert.ok(phase2 && phase2.open === false);
  assert.ok(phase3 && phase3.open === false);
  assert.ok(phase4 && phase4.open === false);

  for (const label of [
    "本文の書体",
    "本文幅",
    "本文の行間",
    "本文内のフォーカス",
    "入力行を中央に保つ",
    "今日の進捗をステータスバーに表示",
  ]) {
    assert.ok(
      phase1.textContent.includes(label) ||
        phase1.querySelector(`[aria-label="${label}"]`),
      label,
    );
  }

  assert.ok(phase4.querySelector(".ui-composer"));
  assert.ok(phase4.querySelector(".dynamic-customization"));
  assert.ok(phase4.textContent.includes("同梱拡張のオン・オフ"));
  assert.ok(phase4.textContent.includes("ログパネルを表示"));

  // Existing aria-labels inside collapsed Phase 4 details remain interactive & preserve draft state.
  const cssInput = container.querySelector('[aria-label="カスタムCSS"]');
  assert.ok(cssInput);
  const proto = dom.window.HTMLTextAreaElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, "value").set.call(cssInput, ".titlebar { height: 44px; }");
    cssInput.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  });
  const applyCssBtn = [...container.querySelectorAll("button")].find(
    (b) => b.textContent.trim() === "CSSを適用",
  );
  assert.ok(applyCssBtn);
  await act(async () => applyCssBtn.click());
  assert.ok(container.querySelector('[aria-label="本文の書体"]'));
});

test("執筆管理パネルはPhase 1・2を前面に出し、Phase 3タブを初期折りたたみする", async (t) => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  t.after(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  await act(async () => {
    root.render(
      createElement(WritingPanel, {
        projectId: "proj-1",
        nodes: [],
        selection: () => null,
        save: async () => true,
        open() {},
        close() {},
        restore: async () => {},
        resume: async () => {},
        collection: async () => {},
      }),
    );
  });

  const p1Group = container.querySelector('.writing-phase-group[data-phase="1"]');
  const p2Group = container.querySelector('.writing-phase-group[data-phase="2"]');
  const p3Details = container.querySelector('details.writing-advanced-tabs[data-phase="3"]');
  assert.ok(p1Group);
  assert.ok(p2Group);
  assert.ok(p3Details && p3Details.open === false);

  for (const label of ["注釈", "目標・進捗", "固定版"]) {
    assert.ok(p1Group.textContent.includes(label), label);
  }
  for (const label of ["二軸の時系列", "逆リンクと別名", "日本語読み上げ"]) {
    assert.ok(p2Group.textContent.includes(label), label);
  }
  for (const label of [
    "資料庫と世界観",
    "シリーズ共通設定",
    "知識と開示順",
    "設定変更の影響",
    "執筆記憶",
    "項目と絞り込み",
    "AI作業",
  ]) {
    assert.ok(p3Details.textContent.includes(label), label);
  }

  // initialTaskId opens Phase 3 automatically.
  await act(async () => {
    root.render(
      createElement(WritingPanel, {
        projectId: "proj-1",
        initialTaskId: "t1",
        initialTaskKey: 1,
        nodes: [],
        selection: () => null,
        save: async () => true,
        open() {},
        close() {},
        restore: async () => {},
        resume: async () => {},
        collection: async () => {},
      }),
    );
  });
  const reopenedDetails = container.querySelector('details.writing-advanced-tabs[data-phase="3"]');
  assert.ok(reopenedDetails && reopenedDetails.open === true);
  const taskTabBtn = [...reopenedDetails.querySelectorAll("button")].find(
    (b) => b.textContent.trim() === "AI作業",
  );
  assert.equal(taskTabBtn?.getAttribute("aria-pressed"), "true");
});
