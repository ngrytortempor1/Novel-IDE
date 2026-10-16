import { test } from "node:test";
import assert from "node:assert/strict";
import { focusSpan, NavigationHistory } from "../dist/writing-experience.mjs";
import {
  normalizeUI,
  uiDefaults,
  normalizeLayout,
  normalizeWorkbenchSettings,
} from "../dist/workbench-settings.mjs";

test("文フォーカスが日本語の閉じ括弧・連続約物・絵文字・CRLFを保つ", () => {
  const text = "「行こう！？」𠮷🐈は答えた。\r\n次の行。\r\n\r\n別段落。";
  const selected = (offset, mode = "sentence") => {
    const [start, end] = focusSpan(text, offset, mode);
    return text.slice(start, end);
  };
  assert.equal(selected(1), "「行こう！？」");
  assert.equal(selected(text.indexOf("𠮷")), "𠮷🐈は答えた。");
  assert.equal(selected(text.indexOf("次")), "次の行。");
  assert.equal(selected(text.indexOf("別"), "paragraph"), "別段落。");
  assert.equal(selected(1, "paragraph"), text.split("\r\n\r\n")[0]);
  assert.deepEqual(focusSpan("", 0, "sentence"), [0, 0]);
  assert.equal(
    "「待って……」次へ。".slice(
      ...focusSpan("「待って……」次へ。", 1, "sentence"),
    ),
    "「待って……」",
  );
});

test("移動履歴が位置・作品を保持し、戻った後の分岐と100件上限を扱う", () => {
  const history = new NavigationHistory();
  const place = (projectId, nodeId, line = 1) => ({
    projectId,
    nodeId,
    location: {
      line,
      column: 2,
      anchorLine: line,
      anchorColumn: 2,
      scrollTop: 33,
      scrollLeft: 0,
    },
  });
  const a = place("one", "a", 20),
    b = place("one", "b", 4),
    c = place("two", "a", 8);
  history.visit(a, b);
  history.visit(b, c);
  assert.deepEqual(history.step(-1), b);
  assert.deepEqual(history.step(-1), a);
  assert.equal(history.step(-1), undefined);
  assert.deepEqual(history.step(1), b);
  history.visit(b, place("one", "d"));
  assert.equal(history.canForward, false);
  assert.deepEqual(history.step(-1), b);
  for (let i = 0; i < 120; i++) history.visit(undefined, place("one", `${i}`));
  assert.equal(history.count, 100);
});

test("旧表示を維持し、表示設定とツールバー項目を検証する", () => {
  assert.equal(normalizeUI({}).proseWidth, "legacy");
  assert.equal(normalizeUI({}).typewriter, false);
  assert.equal(
    normalizeUI({
      proseWidth: "url(evil)",
      textFocus: "invalid",
      typewriter: "true",
    }).textFocus,
    "none",
  );
  const ui = normalizeUI({
    proseWidth: "40",
    textFocus: "sentence",
    typewriter: true,
    toolbarItems: ["ruby", "bold", "ruby", "__proto__", 1, "consult"],
  });
  assert.equal(ui.proseWidth, "40");
  assert.equal(ui.typewriter, true);
  assert.deepEqual(ui.toolbarItems, ["ruby", "bold", "consult"]);
  assert.deepEqual(normalizeUI({ toolbarItems: [] }).toolbarItems, []);
  assert.deepEqual(
    normalizeUI({ toolbarItems: false }).toolbarItems,
    uiDefaults.toolbarItems,
  );
});

test("工程の配置は検証して復元し、未知のパネル・幅・工程を取り込まない", () => {
  const layout = normalizeLayout({
    sidebar: false,
    aiVisible: "yes",
    sidebarWidth: 10000,
    panel: "__proto__",
    ui: { proseWidth: "40" },
  });
  assert.equal(layout.sidebar, false);
  assert.equal(layout.aiVisible, false);
  assert.equal(layout.sidebarWidth, 460);
  assert.equal(layout.panel, "explorer");
  assert.equal(layout.ui.proseWidth, "40");
  const settings = normalizeWorkbenchSettings({
    workflow: "injected",
    workflowProfiles: { draft: layout, alien: layout },
  });
  assert.equal(settings.workflow, undefined);
  assert.deepEqual(Object.keys(settings.workflowProfiles), ["draft"]);
});
