import { test, after } from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { JSDOM } from "jsdom";

// Render the actual control with React in an isolated DOM and temporary module.
// This test neither needs Electron nor changes the app's build during UI tests.
const folder = fs.mkdtempSync(
  path.join(os.tmpdir(), "novel-reasoning-control-"),
);
after(() => fs.rmSync(folder, { recursive: true, force: true }));
const compiled = await build({
  stdin: {
    contents: `export { ReasoningEffortControl } from "./apps/desktop/src/reasoning-effort-control";
      export { act, createElement } from "react";
      export { createRoot } from "react-dom/client";`,
    resolveDir: process.cwd(),
    loader: "tsx",
  },
  bundle: true,
  write: false,
  platform: "node",
  jsx: "transform",
  plugins: [
    {
      name: "shared-react-runtime",
      setup(plugin) {
        plugin.onResolve(
          { filter: /^(react(?:\/.*)?|react-dom\/client)$/ },
          (args) => ({
            path: import.meta.resolve(args.path),
            external: true,
          }),
        );
      },
    },
  ],
  format: "esm",
  define: { "process.env.NODE_ENV": '"development"' },
});
const modulePath = path.join(folder, "control.mjs");
fs.writeFileSync(modulePath, compiled.outputFiles[0].text);
const { ReasoningEffortControl, act, createElement, createRoot } = await import(
  pathToFileURL(modulePath).href
);

async function control(t, system, initial = {}) {
  const dom = new JSDOM("<div id='root'></div>");
  const original = new Map(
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
  dom.window.novel = { system };
  const changes = [];
  let props = {
    provider: "local",
    model: "test",
    value: "high",
    change: (value) => changes.push(value),
    ...initial,
  };
  const root = createRoot(dom.window.document.getElementById("root"));
  const render = async (patch = {}) => {
    props = { ...props, ...patch };
    await act(async () =>
      root.render(createElement(ReasoningEffortControl, props)),
    );
  };
  const button = (label) =>
    [...dom.window.document.querySelectorAll("button")].find(
      (item) => item.textContent.trim() === label,
    );
  t.after(async () => {
    await act(async () => root.unmount());
    dom.window.close();
    for (const [key, descriptor] of original) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  });
  await render();
  return { document: dom.window.document, render, button, changes };
}

test("対応設定の一時的な取得失敗から、モデルを変えずに再試行できる", async (t) => {
  let calls = 0;
  const ui = await control(t, async () => {
    if (++calls === 1) throw Error("temporary IPC error");
    return ["off", "low", "medium", "high"];
  });
  assert.equal(ui.document.querySelector("select").disabled, true);
  assert.match(ui.document.body.textContent, /取得できませんでした/);
  // A lookup failure is not evidence that the saved effort is unsupported.
  assert.doesNotMatch(ui.document.body.textContent, /このモデルでは標準/);
  await act(async () => ui.button("推論設定を再取得").click());
  assert.equal(calls, 2);
  assert.equal(ui.document.querySelector("select").disabled, false);
  assert.equal(ui.document.querySelector("select").value, "high");
  assert.doesNotMatch(ui.document.body.textContent, /取得できませんでした/);
  assert.match(
    ui.document.querySelector('option[value="off"]').textContent,
    /パラメーターを送らない/,
  );
});

test("非対応モデルでも保存した推論設定を標準に戻せ、実行中は変更しない", async (t) => {
  const ui = await control(t, async () => [], {
    provider: "mock",
    model: "mock",
  });
  assert.equal(ui.document.querySelector("select").disabled, true);
  assert.equal(ui.document.querySelector("select").value, "high");
  await ui.render({ disabled: true });
  assert.equal(ui.button("推論設定を標準に戻す").disabled, true);
  await act(async () => ui.button("推論設定を標準に戻す").click());
  assert.deepEqual(ui.changes, []);
  await ui.render({ disabled: false });
  await act(async () => ui.button("推論設定を標準に戻す").click());
  assert.deepEqual(ui.changes, ["default"]);
  await ui.render({ value: "default" });
  assert.equal(ui.document.querySelector("select").value, "default");
  assert.equal(ui.button("推論設定を標準に戻す"), undefined);
});
