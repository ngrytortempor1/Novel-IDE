import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { JSDOM } from "jsdom";

// Exercise the real panel without contacting an account or modifying dist.
const folder = fs.mkdtempSync(path.join(os.tmpdir(), "novel-chatgpt-panel-"));
after(() => fs.rmSync(folder, { recursive: true, force: true }));
const compiled = await build({
  stdin: {
    contents: `export { ChatGPTPanel } from "./apps/desktop/src/chatgpt-panel";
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
          { filter: /^(react(?:\/.*)?|react-dom\/client|lucide-react)$/ },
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
const modulePath = path.join(folder, "panel.mjs");
fs.writeFileSync(modulePath, compiled.outputFiles[0].text);
const { ChatGPTPanel, act, createElement, createRoot } = await import(
  pathToFileURL(modulePath).href
);
const connected = {
  busy: false,
  connected: true,
  planUsageEnabled: true,
  account: { id: "account-1", email: "fixture@example.invalid" },
};
const models = [{ slug: "saved-model", displayName: "Saved model" }];

async function panel(t, handle) {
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
  const calls = [],
    changes = [];
  dom.window.novel = {
    system: async (method, params) => {
      calls.push({ method, params });
      if (handle) {
        const response = await handle(method, params);
        if (response !== undefined) return response;
      }
      if (method === "auth.chatgpt.status") return connected;
      if (method === "auth.chatgpt.profiles")
        return [
          { id: connected.account.id, label: "Account", status: "ready" },
        ];
      if (method === "auth.chatgpt.models") return models;
      throw Error(`Unexpected action ${method}`);
    },
  };
  let props = {
    model: "saved-model",
    disabled: false,
    onModel: (value) => changes.push(value),
  };
  const root = createRoot(dom.window.document.getElementById("root"));
  const render = async (patch = {}) => {
    props = { ...props, ...patch };
    await act(async () => root.render(createElement(ChatGPTPanel, props)));
  };
  t.after(async () => {
    await act(async () => root.unmount());
    dom.window.close();
    for (const [key, descriptor] of original) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  });
  const button = (label) =>
    [...dom.window.document.querySelectorAll("button")].find(
      (el) => el.textContent.trim() === label,
    );
  await render();
  return { document: dom.window.document, render, calls, changes, button };
}

test("初回のChatGPTモデル一覧取得失敗から、再ログインせず再確認で復帰する", async (t) => {
  let attempts = 0;
  const ui = await panel(t, async (method) => {
    if (method === "auth.chatgpt.models" && ++attempts === 1)
      throw Error("offline fixture");
  });
  assert.match(ui.document.body.textContent, /確認できません/);
  assert.deepEqual(ui.changes, []);
  assert.ok(ui.button("接続状態を再確認"));
  await act(async () => ui.button("接続状態を再確認").click());
  assert.equal(attempts, 2);
  assert.equal(
    ui.document.querySelector('[aria-label="ChatGPTモデル"]').value,
    "saved-model",
  );
  assert.equal(ui.document.querySelector('[role="alert"]'), null);
  assert.deepEqual(ui.changes, []);
  assert.equal(
    ui.calls.some(({ method }) => method === "auth.chatgpt.signin"),
    false,
  );
});

test("モデル一覧の再読込失敗は保存したモデルを消さず、復旧後に同じモデルを選ぶ", async (t) => {
  let attempts = 0;
  const ui = await panel(t, async (method) => {
    if (method === "auth.chatgpt.models" && ++attempts === 2)
      throw Error("offline fixture");
  });
  await act(async () => ui.button("モデル一覧を再読込").click());
  assert.deepEqual(ui.changes, []);
  const select = ui.document.querySelector('[aria-label="ChatGPTモデル"]');
  assert.equal(select.disabled, true);
  assert.equal(select.value, "saved-model");
  assert.match(select.textContent, /保存値/);
  await act(async () => ui.button("接続状態を再確認").click());
  assert.equal(
    ui.document.querySelector('[aria-label="ChatGPTモデル"]').disabled,
    false,
  );
  assert.equal(
    ui.document.querySelector('[aria-label="ChatGPTモデル"]').value,
    "saved-model",
  );
  assert.deepEqual(ui.changes, []);
  await ui.render({ disabled: true });
  assert.equal(ui.button("接続状態を再確認").disabled, true);
});

test("初回の遅れた取得失敗で、再確認後の正常な接続表示を上書きしない", async (t) => {
  let failFirst;
  const pending = new Promise((_, reject) => {
    failFirst = reject;
  });
  let attempts = 0;
  const ui = await panel(t, async (method) => {
    if (method === "auth.chatgpt.models" && ++attempts === 1) return pending;
  });
  await act(async () => ui.button("接続状態を再確認").click());
  assert.equal(
    ui.document.querySelector('[aria-label="ChatGPTモデル"]').value,
    "saved-model",
  );
  await act(async () => failFirst(Error("late fixture failure")));
  assert.equal(ui.document.querySelector('[role="alert"]'), null);
  assert.deepEqual(ui.changes, []);
});

test("ログイン中止のIPC失敗を画面で案内し、再操作と接続確認を続けられる", async (t) => {
  let finishSignIn;
  const pending = new Promise((resolve) => {
    finishSignIn = resolve;
  });
  const ui = await panel(t, async (method) => {
    if (method === "auth.chatgpt.signin") return pending;
    if (method === "auth.chatgpt.cancel")
      throw Error("sensitive fixture response");
  });
  await act(async () => ui.button("ChatGPTへ再接続").click());
  assert.equal(ui.button("接続状態を再確認").disabled, true);
  await act(async () => ui.button("ログインを中止").click());
  assert.match(
    ui.document.querySelector('[role="alert"]').textContent,
    /ログインを中止できませんでした/,
  );
  assert.doesNotMatch(ui.document.body.textContent, /sensitive fixture/);
  assert.equal(ui.button("ログインを中止").disabled, false);
  await act(async () => finishSignIn({}));
  await act(async () => ui.button("接続状態を再確認").click());
  assert.equal(ui.document.querySelector('[role="alert"]'), null);
  assert.deepEqual(ui.changes, []);
});
