import { test } from "node:test";
import assert from "node:assert/strict";
import { countCodePoints, countNonWhitespace } from "../dist/text-metrics.mjs";
import { describeError } from "../dist/errors.mjs";
import { normalizeWorkbenchSettings } from "../dist/workbench-settings.mjs";

test("手編集された設定の不正なタブ・ショートカット・表示値でも復元を妨げない", () => {
  const result = normalizeWorkbenchSettings({
    panel: "unknown",
    theme: "sepia",
    sidebar: "false",
    split: null,
    keybindings: { save: null, palette: 7, quick: "Ctrl+k", unknown: "F9" },
    tabs: [
      null,
      42,
      {},
      "legacy-id",
      { id: "a", project_id: "b" },
      { id: "c" },
    ],
    plugin_settings: [],
  });
  assert.equal(result.panel, undefined);
  assert.equal(result.theme, undefined);
  assert.equal(result.sidebar, undefined);
  assert.equal(result.split, undefined);
  assert.deepEqual(result.keybindings, { quick: "Ctrl+k" });
  assert.deepEqual(result.tabs, ["legacy-id", { id: "a", project_id: "b" }]);
  assert.equal(result.plugin_settings, undefined);
  for (const value of [null, [], false, "settings"])
    assert.deepEqual(normalizeWorkbenchSettings(value), {});
});

test("有効な旧設定・Plugin設定を保持し、呼出元のオブジェクトを変更しない", () => {
  const source = {
    theme: "light",
    fontSize: 18,
    focusMode: false,
    sidebar: false,
    keybindings: { save: "Ctrl+s" },
    plugin_settings: { example: { enabled: true } },
    future_setting: 1,
  };
  const before = JSON.stringify(source);
  const result = normalizeWorkbenchSettings(source);
  assert.deepEqual(result, source);
  assert.equal(JSON.stringify(source), before);
});

test("文字サイズの異常値がMonacoのレイアウトへ伝わらない", () => {
  assert.equal(normalizeWorkbenchSettings({ fontSize: 0 }).fontSize, 10);
  assert.equal(normalizeWorkbenchSettings({ fontSize: 1000 }).fontSize, 40);
  assert.equal(normalizeWorkbenchSettings({ fontSize: 18.6 }).fontSize, 19);
  for (const fontSize of [NaN, Infinity, "18", null])
    assert.equal(normalizeWorkbenchSettings({ fontSize }).fontSize, undefined);
});

test("文字数と選択位置は非BMP・結合文字・CRLFを維持", () => {
  const text = "　𠮷とé\r\n\t次の行。😀";
  assert.equal(
    countNonWhitespace(text),
    Array.from(text.replace(/\s/g, "")).length,
  );
  for (let end = 0; end <= text.length; end++)
    assert.equal(
      countCodePoints(text, end),
      Array.from(text.slice(0, end)).length,
    );
});
test("文字数はJavaScriptの全BMP空白規則と一致", () => {
  let text = "";
  for (let code = 0; code < 65536; code++) text += String.fromCharCode(code);
  assert.equal(
    countNonWhitespace(text),
    Array.from(text.replace(/\s/g, "")).length,
  );
});
test("Electronのエラーから競合と復旧手順を取り出す", () => {
  const result = describeError(
    new Error(
      "Error invoking remote method 'novel:call': Error: CONFLICT: 版が変わりました",
    ),
  );
  assert.equal(result.code, "CONFLICT");
  assert.match(result.message, /差分を確認/);
  assert.doesNotMatch(result.message, /invoking remote/);
});
test("Windowsパスをエラーコードと誤認しない", () => {
  assert.equal(describeError("C:\\原稿\\本文.md").code, "INTERNAL");
  assert.match(
    describeError(new Error("IO: 保存失敗")).message,
    /書き込み権限/,
  );
});
test("診断表示の巨大なメッセージを制限", () => {
  assert.ok(describeError("x".repeat(100_000)).message.length <= 2000);
  assert.ok(
    describeError("SCHEMA: " + "x".repeat(100_000)).message.length < 2100,
  );
});
