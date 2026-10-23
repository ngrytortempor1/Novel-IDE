import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { createHash, randomUUID } from "node:crypto";
import ts from "typescript";
import { z } from "zod";
import { reasoningEffortSchema } from "../dist/reasoning-effort.mjs";

// Execute Main's actual start/cancel functions without launching Electron or
// contacting a provider. Only their process, RPC and UI boundaries are mocked.
const main = fs.readFileSync(
  new URL("../apps/desktop/src/main.ts", import.meta.url),
  "utf8",
);
function section(start, end) {
  const first = main.indexOf(start),
    last = main.indexOf(end, first);
  assert.ok(first >= 0 && last > first, `Main functions: ${start}`);
  return main.slice(first, last);
}
const javascript = (source) =>
  ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
const functions = javascript(
  section("function stopPi(", "function careCheckpointFile(") +
    section("async function startPiRun(", "async function startReview("),
);
const harnessCode = javascript(
  fs.readFileSync(
    new URL("../apps/desktop/src/pi-harness.ts", import.meta.url),
    "utf8",
  ),
);
const { PiHarness, piBudgets, piProgress } = await import(
  "data:text/javascript;base64," + Buffer.from(harnessCode).toString("base64")
);
const revision = "a".repeat(64);
function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
function pause() {
  const entered = deferred(),
    resume = deferred();
  return {
    entered: entered.promise,
    release: resume.resolve,
    fail: resume.reject,
    wait: async () => {
      entered.resolve();
      await resume.promise;
    },
  };
}
function runtime(t, hooks = {}) {
  const calls = [],
    prompts = [],
    bridges = [],
    tasks = new Map(),
    timers = new Set();
  const input = {
    project_id: randomUUID(),
    node_ids: [randomUUID()],
    prompt: "指定した原稿を点検してください",
    mode: "critique",
    provider: "openai",
    model: "test-model",
    consented: true,
  };
  const invoke = async (method, params) => {
    calls.push({ method, params });
    await hooks[method]?.(params);
  };
  const state = {
    z,
    reasoningEffortSchema,
    uuid: z.string().uuid(),
    console,
    createHash,
    randomUUID,
    URL,
    piBudgets,
    piProgress,
    piHarness: new PiHarness(),
    piBusy: false,
    piGeneration: 0,
    pi: null,
    piIdleTimer: undefined,
    piWatchdog: undefined,
    piQueue: { frames: 0, bytes: 0 },
    piContexts: new Map(),
    piToolRegistry: new Map(),
    activePlugins: new Map(),
    reviewWork: undefined,
    core: {},
    workspace: "/test-workspace",
    chatgptBridge: undefined,
    carePlans: new Map(),
    careAnalyses: [],
    careAI: {},
    pending: new Map(),
    clearTimeout,
    setTimeout: (callback, ms) => {
      const timer = setTimeout(callback, ms);
      timer.unref();
      timers.add(timer);
      return timer;
    },
    memoryGuard: { isLocked: () => false, getState: () => ({}) },
    selfCare: { getState: () => ({ running: false }) },
    providerSecret: () => "test-key",
    listPlugins: () => [],
    listExecutablePlugins: () => [],
    readCareCheckpoint: () => undefined,
    rendererHealth: async () => ({}),
    EvidenceRegistry: class {
      dispose() {}
    },
    notify() {},
    completeRun() {},
    flushPiText() {},
    reportPiProgress() {},
    piNotice() {},
    updateCareAI() {},
    chatgptAuth: {
      restore: () => invoke("chatgpt.restore"),
      status: () => ({
        planUsageEnabled: true,
        account: { id: "test-account" },
        busy: false,
      }),
    },
    chatgptConnector: {
      client: {
        listModels: async () => {
          await invoke("chatgpt.models");
          return [{ slug: input.model }];
        },
      },
    },
    ChatGPTBridge: class {
      constructor() {
        this.endpoint = `http://127.0.0.1/${bridges.length}`;
        this.key = "test-bridge-key";
        this.closed = false;
        bridges.push(this);
      }
      async start() {
        await invoke("chatgpt.bridge", this);
        return this;
      }
      close() {
        this.closed = true;
      }
    },
    rpc: async (method, params = {}) => {
      await invoke(method, params);
      if (method === "writing.memory.revision") return { revision };
      if (method === "writing.memory.preflight")
        return { memory_revision: revision };
      if (method === "world_branch.context") return { revision };
      if (method === "writing_task.plan") {
        const task = {
          data: {
            id: params.task_id,
            budget: { turns: 0, tools: 0, wall_ms: 0 },
            leases: [],
          },
          revision,
        };
        tasks.set(params.task_id, task);
        return task;
      }
      if (method === "writing_task.reserve" || method === "writing_task.get")
        return tasks.get(params.task_id);
      if (method === "session.checkpoint.read")
        throw Error("NOT_FOUND: テストに保存済み文脈はありません");
      return {};
    },
    startPi: () => {
      const host = {
        stdin: { write: (payload) => prompts.push(JSON.parse(payload)) },
        kill() {},
      };
      state.pi = host;
      return host;
    },
  };
  vm.createContext(state);
  vm.runInContext(functions, state);
  t.after(() => {
    for (const timer of timers) clearTimeout(timer);
  });
  return {
    state,
    input,
    calls,
    prompts,
    bridges,
    start: (overrides = {}, profile = "author") =>
      state.startPiRun({ ...input, ...overrides }, profile),
    cancel: () => state.cancelPi(),
  };
}

test("通常の開始は著者と保守の各処理を一度だけ送信する", async (t) => {
  for (const profile of ["author", "maintenance"])
    await t.test(profile, async (t) => {
      const r = runtime(t);
      const started = await r.start({ reasoning_effort: "high" }, profile);
      assert.equal(started.started, true);
      assert.equal(r.prompts.length, 1);
      assert.equal(r.prompts[0].run_id, started.run_id);
      assert.equal(r.prompts[0].reasoning_effort, "high");
      assert.equal(r.state.piHarness.current().id, started.run_id);
      assert.equal(r.state.piBusy, true);
      assert.equal(
        r.calls.filter((row) => row.method === "ai.grant").length,
        profile === "author" ? 1 : 0,
      );
    });
});

test("採用設定を取得中のキャンセル完了後に再許可や送信を行わない", async (t) => {
  const gate = pause(),
    r = runtime(t, { "world_branch.context": gate.wait });
  const starting = r.start();
  const rejected = assert.rejects(starting, /CANCELLED:/);
  await gate.entered;
  assert.equal((await r.cancel()).cancelled, true);
  const afterCancel = r.calls.length;
  gate.release();
  await rejected;
  assert.equal(r.calls.length, afterCancel);
  assert.equal(r.prompts.length, 0);
  assert.equal(r.state.piHarness.current(), undefined);
  assert.equal(r.state.piBusy, false);
});

test("認証とモデル一覧の取得中も開始要求を占有し、キャンセルで失効する", async (t) => {
  for (const method of ["chatgpt.restore", "chatgpt.models"])
    await t.test(method, async (t) => {
      const gate = pause(),
        r = runtime(t, { [method]: gate.wait });
      const starting = r.start({ provider: "chatgpt" });
      const rejected = assert.rejects(starting, /CANCELLED:/);
      await gate.entered;
      await assert.rejects(r.start(), /BUSY:/);
      await r.cancel();
      const afterCancel = r.calls.length;
      gate.release();
      await rejected;
      assert.equal(r.calls.length, afterCancel);
      assert.equal(r.prompts.length, 0);
      assert.equal(r.state.piBusy, false);
    });
});

test("準備段階の失敗で処理中状態を解除し、次の開始を受け付ける", async (t) => {
  let fail = true;
  const r = runtime(t, {
    "world_branch.context": () => {
      if (fail) throw Error("CONFLICT: テスト用の設定変更");
    },
  });
  await assert.rejects(r.start(), /CONFLICT:/);
  assert.equal(r.state.piBusy, false);
  assert.equal(r.state.piHarness.current(), undefined);
  assert.equal(r.state.piToolRegistry.size, 0);
  assert.equal(r.prompts.length, 0);
  fail = false;
  assert.equal((await r.start()).started, true);
  assert.equal(r.prompts.length, 1);
});

test("古い開始要求の後始末が再開始中の状態やツール許可を解除しない", async (t) => {
  const oldGate = pause(),
    nextGate = pause();
  let contextReads = 0;
  const r = runtime(t, {
    "world_branch.context": () =>
      (++contextReads === 1 ? oldGate : nextGate).wait(),
  });
  const manifest = {
    plugin_id: "test-reader",
    capabilities: ["ai.tool"],
    agent_tools: [
      {
        name: "read",
        description: "選択した原稿を読む",
        operation: { method: "document.read", args: {} },
      },
    ],
  };
  r.state.listExecutablePlugins = () => [manifest];
  r.state.activePlugins.set(manifest.plugin_id, {
    project_id: r.input.project_id,
    node_ids: r.input.node_ids,
  });
  const first = r.start(),
    rejected = assert.rejects(first, /CANCELLED:/);
  await oldGate.entered;
  await r.cancel();
  const second = r.start({ prompt: "再開した依頼" });
  await nextGate.entered;
  const registry = [...r.state.piToolRegistry];
  assert.equal(registry.length, 1);
  oldGate.release();
  await rejected;
  assert.equal(r.state.piBusy, true);
  assert.equal(r.state.piHarness.current(), undefined);
  assert.deepEqual([...r.state.piToolRegistry], registry);
  await assert.rejects(r.start(), /BUSY:/);
  nextGate.release();
  assert.equal((await second).started, true);
  assert.equal(r.prompts.length, 1);
  assert.equal(r.prompts[0].prompt, "再開した依頼");
});

test("遅れて準備できた接続が再開始したChatGPT接続を上書きしない", async (t) => {
  const gate = pause();
  let connections = 0;
  const r = runtime(t, {
    "chatgpt.bridge": () => (++connections === 1 ? gate.wait() : undefined),
  });
  const first = r.start({ provider: "chatgpt" }),
    rejected = assert.rejects(first, /STALE_RUN:/);
  await gate.entered;
  await r.cancel();
  const second = await r.start({ provider: "chatgpt", prompt: "新しい依頼" });
  const activeBridge = r.state.chatgptBridge;
  gate.release();
  await rejected;
  assert.equal(r.bridges[0].closed, true);
  assert.equal(r.state.chatgptBridge, activeBridge);
  assert.equal(activeBridge.closed, false);
  assert.equal(r.state.piHarness.current().id, second.run_id);
  assert.equal(r.prompts.length, 1);
  assert.equal(r.prompts[0].prompt, "新しい依頼");
});
