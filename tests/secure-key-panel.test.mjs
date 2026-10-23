import { test, after } from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<body></body>");
const previous = new Map();
for (const [key, value] of Object.entries({
  window: dom.window,
  document: dom.window.document,
  navigator: dom.window.navigator,
  Event: dom.window.Event,
  HTMLElement: dom.window.HTMLElement,
  IS_REACT_ACT_ENVIRONMENT: true,
})) {
  previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
}
const folder = fs.mkdtempSync(path.join(os.tmpdir(), "novel-secure-key-panel-"));
after(() => {
  dom.window.close();
  for (const [key, descriptor] of previous) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else delete globalThis[key];
  }
  fs.rmSync(folder, { recursive: true, force: true });
});
const compiled = await build({
  stdin: {
    contents: `export { SearchKeyPanel } from "./apps/desktop/src/search-key-panel";
      export { OpenAIKeyPanel } from "./apps/desktop/src/openai-key-panel";
      export { act, createElement, StrictMode } from "react";
      export { createRoot } from "react-dom/client";`,
    resolveDir: process.cwd(),
    loader: "tsx",
  },
  bundle: true,
  write: false,
  platform: "node",
  jsx: "transform",
  plugins: [{
    name: "shared-react-runtime",
    setup(plugin) {
      plugin.onResolve({ filter: /^(react(?:\/.*)?|react-dom\/client)$/ },
        (args) => ({ path: import.meta.resolve(args.path), external: true }));
    },
  }],
  format: "esm",
  define: { "process.env.NODE_ENV": '"development"' },
});
const modulePath = path.join(folder, "control.mjs");
fs.writeFileSync(modulePath, compiled.outputFiles[0].text);
const { SearchKeyPanel, OpenAIKeyPanel, act, createElement, createRoot, StrictMode } =
  await import(pathToFileURL(modulePath).href);

async function panel(t, system, Component = SearchKeyPanel, strict = false) {
  dom.window.novel = { system };
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(strict
    ? createElement(StrictMode, null, createElement(Component))
    : createElement(Component)));
  t.after(async () => {
    await act(async () => root.unmount());
    container.remove();
  });
  const input = () => container.querySelector("input");
  const button = (text) => [...container.querySelectorAll("button")]
    .find((element) => element.textContent.trim() === text);
  const fill = async (value) => act(async () => {
    Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value")
      .set.call(input(), value);
    input().dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  });
  const click = async (text) => act(async () => button(text).click());
  return { container, input, button, fill, click };
}

for (const [name, Component, keyLabel, statusAction, saveAction, removeAction] of [
  ["Brave Search", SearchKeyPanel, "検索APIキー", "research.search_key.status", "research.search_key.set", "research.search_key.remove"],
  ["OpenAI", OpenAIKeyPanel, "APIキー", "auth.status", "auth.set", "auth.signout"],
]) {
  test(`${name}: 空欄で削除せず、明示した保存・置換・削除を行い失敗したキーを表示に残さない`, async (t) => {
    let configured = false;
    let fail = false;
    const calls = [];
    const ui = await panel(t, async (method, params) => {
      if (method === statusAction) return { configured, secure: true };
      calls.push({ method, params });
      if (method === saveAction) {
        if (fail) throw Error(`encryption failed for ${params.key}`);
        configured = true;
      } else if (method === removeAction) configured = false;
      else throw Error("unexpected request");
      return { configured };
    }, Component);
    assert.equal(ui.input().type, "password");
    assert.equal(ui.button(`${keyLabel}を保存`).disabled, true);
    await ui.click(`${keyLabel}を保存`);
    assert.equal(calls.length, 0);
    await ui.fill(" synthetic-first ");
    await ui.click(`${keyLabel}を保存`);
    assert.deepEqual(calls[0], { method: saveAction, params: { key: "synthetic-first" } });
    assert.equal(ui.input().value, "");
    assert.match(ui.container.textContent, /保存済み/);
    fail = true;
    await ui.fill("synthetic-failed-secret");
    await ui.click(`${keyLabel}を置き換える`);
    assert.equal(ui.input().value, "");
    assert.doesNotMatch(ui.container.textContent, /synthetic-failed-secret|encryption failed/);
    assert.match(ui.container.textContent, /保存できませんでした/);
    assert.match(ui.container.textContent, /保存済み/);
    await ui.click(`${keyLabel}を削除`);
    assert.deepEqual(calls[2], { method: removeAction, params: {} });
    assert.match(ui.container.textContent, /未設定/);
  });
}

test("安全な保存領域が利用不可でも保存済みの検索キーは明示して削除できる", async (t) => {
  let configured = true;
  const calls = [];
  const ui = await panel(t, async (method, params) => {
    if (method === "research.search_key.status") return { configured, secure: false };
    calls.push({ method, params });
    configured = false;
    return { configured };
  });
  assert.equal(ui.input().disabled, true);
  assert.equal(ui.button("検索APIキーを置き換える").disabled, true);
  assert.equal(ui.button("検索APIキーを削除").disabled, false);
  assert.match(ui.container.textContent, /OSの安全な保存領域を利用できない/);
  await ui.click("検索APIキーを削除");
  assert.deepEqual(calls, [{ method: "research.search_key.remove", params: {} }]);
  assert.match(ui.container.textContent, /未設定/);
});

test("検索キーの状態取得失敗から再試行し、古い初期化の応答を採用しない", async (t) => {
  let releaseOld;
  let calls = 0;
  const ui = await panel(t, async () => {
    calls++;
    if (calls === 1) return new Promise((resolve) => { releaseOld = resolve; });
    if (calls === 2) throw Error("synthetic-secret-in-error");
    return { configured: false, secure: true };
  }, SearchKeyPanel, true);
  assert.match(ui.container.textContent, /保存状態を確認できませんでした/);
  assert.doesNotMatch(ui.container.textContent, /synthetic-secret-in-error/);
  await ui.click("状態を再確認");
  assert.equal(ui.input().disabled, false);
  await act(async () => releaseOld({ configured: true, secure: false }));
  assert.equal(ui.input().disabled, false);
  assert.match(ui.container.textContent, /未設定/);
});
