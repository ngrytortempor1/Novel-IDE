import { test } from "node:test";
import assert from "node:assert/strict";
import { SelfCareLoop, defaultCareConfig } from "../dist/self-care.mjs";

const health = () => ({
  coreAlive: true,
  coreResponsive: true,
  busy: false,
  pendingRequests: 0,
  pendingBytes: 0,
  rendererWorkingSetMiB: 200,
  artifactEntries: 0,
  renderer: {
    ready: true,
    busy: false,
    composing: false,
    openDocuments: 1,
    unsavedDocuments: 1,
    failedSaves: 0,
    conflicts: 0,
    documentModels: 1,
    closedModels: 0,
    closedViewStates: 0,
    orphanedDocuments: 0,
    previewId: "",
    cleaned: 0,
    cacheCleared: false,
  },
});
function harness(t, overrides = {}, config = defaultCareConfig, failures = 0) {
  const events = [],
    saved = [];
  const loop = new SelfCareLoop(
    {
      inspect: async () => health(),
      repair: async () => [],
      changed: (s) => events.push(s),
      persist: (s) => saved.push(s),
      now: () => 10_000,
      ...overrides,
    },
    config,
    [],
    failures,
  );
  loop.start();
  t.after(() => loop.stop());
  return { loop, events, saved };
}
test("停止Coreを復旧してから再点検し、本文を状態記録に含めない", async (t) => {
  let current = health();
  current.coreAlive = false;
  const { loop, events, saved } = harness(t, {
    inspect: async () => structuredClone(current),
    repair: async (_, memory) => {
      assert.equal(memory, false);
      current.coreAlive = true;
      return ["core-restarted"];
    },
  });
  const state = await loop.run();
  assert.equal(state.status, "repaired");
  assert.equal(state.history[0].before.coreAlive, false);
  assert.equal(state.history[0].after.coreAlive, true);
  assert.deepEqual(
    [...new Set(events.map((e) => e.phase))],
    ["inspect", "repair", "verify", "idle"],
  );
  assert.equal(saved.length, 1);
  assert.equal("content" in state.history[0].before.renderer, false);
});
test("IME・入力・保存・未初期化の画面では対処を延期", async (t) => {
  for (const field of ["busy", "composing", "not-ready", "main-busy"]) {
    const h = health();
    h.coreAlive = false;
    h.rendererWorkingSetMiB = 2000;
    if (field === "not-ready") h.renderer.ready = false;
    else if (field === "main-busy") h.busy = true;
    else h.renderer[field] = true;
    const { loop } = harness(t, {
      inspect: async () => h,
      repair: async () => assert.fail("busy repair"),
    });
    assert.equal((await loop.run()).status, "deferred");
  }
});
test("点検後に新しい操作が始まった場合も復旧を延期する", async (t) => {
  const h = health();
  h.coreAlive = false;
  const { loop } = harness(t, {
    inspect: async () => h,
    repair: async () => ["deferred"],
  });
  const state = await loop.run();
  assert.equal(state.status, "deferred");
  assert.equal(state.consecutiveFailures, 0);
});
test("手動と自動が重なっても同じ実行を共有する", async (t) => {
  let release,
    inspections = 0;
  const gate = new Promise((resolve) => (release = resolve));
  const { loop } = harness(t, {
    inspect: async () => {
      inspections++;
      await gate;
      return health();
    },
  });
  const first = loop.run();
  const second = loop.run(false);
  assert.equal(first, second);
  release();
  await first;
  assert.equal(inspections, 2);
  assert.equal(loop.getState().history.length, 1);
});
test("3回の失敗で自動停止し、間隔を2倍・4倍にする", async (t) => {
  let failures = 0;
  const { loop } = harness(t, {
    inspect: async () => {
      failures++;
      throw new Error("private-path-and-body");
    },
  });
  let state = await loop.run();
  assert.equal(state.nextRunAt, 130_000);
  state = await loop.run(false);
  assert.equal(state.nextRunAt, 250_000);
  state = await loop.run(false);
  assert.equal(state.status, "paused");
  assert.equal(state.nextRunAt, null);
  await loop.run(false);
  assert.equal(failures, 3);
  assert.equal(JSON.stringify(state).includes("private-path-and-body"), false);
});
test("自動停止状態を復元し、手動点検で再開できる", async (t) => {
  const { loop } = harness(t, {}, defaultCareConfig, 3);
  assert.equal(loop.getState().nextRunAt, null);
  assert.equal(loop.getState().status, "paused");
  assert.equal((await loop.run()).status, "healthy");
  assert.equal(loop.getState().consecutiveFailures, 0);
  assert.ok(loop.getState().nextRunAt);
});
test("点検中にOFFへ切り替えると自動対処を実行しない", async (t) => {
  let release;
  const gate = new Promise((resolve) => (release = resolve));
  const h = health();
  h.coreAlive = false;
  const { loop } = harness(t, {
    inspect: async () => {
      await gate;
      return h;
    },
    repair: async () => assert.fail("disabled repair"),
  });
  const task = loop.run(false);
  loop.configure({ ...defaultCareConfig, enabled: false });
  release();
  const state = await task;
  assert.equal(state.status, "paused");
  assert.equal(state.nextRunAt, null);
});
test("メモリが下がらなければ要確認とし、整理の自動反復を5分抑える", async (t) => {
  let now = 10_000,
    repairs = 0;
  const h = health();
  h.rendererWorkingSetMiB = 900;
  const { loop } = harness(t, {
    now: () => now,
    inspect: async () => h,
    repair: async (_, memory) => {
      assert.ok(memory);
      repairs++;
      return ["memory-cache"];
    },
  });
  assert.equal((await loop.run()).status, "attention");
  await loop.run(false);
  assert.equal(repairs, 1);
  now += 300_001;
  await loop.run(false);
  assert.equal(repairs, 2);
});
test("閉じた文書だけの整理後にモデル数を再確認する", async (t) => {
  const h = health();
  h.renderer.closedModels = 2;
  h.renderer.closedViewStates = 2;
  const { loop } = harness(t, {
    inspect: async () => structuredClone(h),
    repair: async (_, memory) => {
      assert.ok(memory);
      h.renderer.closedModels = 0;
      h.renderer.closedViewStates = 0;
      return ["closed-documents"];
    },
  });
  const state = await loop.run();
  assert.equal(state.status, "repaired");
  assert.equal(state.history[0].after.renderer.openDocuments, 1);
  assert.equal(state.history[0].after.renderer.unsavedDocuments, 1);
});
test("保存失敗・競合を自動で上書きせず、要確認として返す", async (t) => {
  const h = health();
  h.renderer.failedSaves = 1;
  h.renderer.conflicts = 1;
  const { loop } = harness(t, {
    inspect: async () => h,
    repair: async () => assert.fail("save replay"),
  });
  const state = await loop.run();
  assert.equal(state.status, "attention");
  assert.equal(state.history[0].notes.length, 2);
});
test("点検履歴は32回に制限し、保存失敗からも復帰する", async (t) => {
  let persistFailed = true;
  const { loop } = harness(t, {
    persist: () => {
      if (persistFailed) throw new Error("IO");
    },
  });
  assert.equal((await loop.run()).persistenceError, true);
  persistFailed = false;
  for (let i = 0; i < 40; i++) await loop.run();
  const state = loop.getState();
  assert.equal(state.history.length, 32);
  assert.equal(state.persistenceError, false);
  assert.ok(JSON.stringify(state).length < 256 * 1024);
});
test("自動実行OFFでも明示的な手動点検は利用できる", async (t) => {
  let inspected = 0;
  const { loop } = harness(
    t,
    {
      inspect: async () => {
        inspected++;
        return health();
      },
    },
    { ...defaultCareConfig, enabled: false },
  );
  await loop.run(false);
  assert.equal(inspected, 0);
  assert.equal((await loop.run()).status, "healthy");
  assert.equal(inspected, 2);
  assert.equal(loop.getState().nextRunAt, null);
});
test("終了時に進行中の点検から対処へ進まず、タイマーを解除する", async (t) => {
  for (const rejectsOnExit of [false, true]) {
    let release;
    const gate = new Promise((resolve) => (release = resolve));
    const h = health();
    h.coreAlive = false;
    const { loop } = harness(t, {
      inspect: async () => {
        await gate;
        if (rejectsOnExit) throw new Error("CANCELLED");
        return h;
      },
      repair: async () => assert.fail("shutdown repair"),
    });
    const task = loop.run();
    loop.stop();
    release();
    const state = await task;
    assert.equal(state.status, "paused");
    assert.equal(state.nextRunAt, null);
    assert.equal(state.consecutiveFailures, 0);
  }
});
test("常駐タイマーが自動点検を繰り返し、停止後は実行しない", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { loop } = harness(
    t,
    {},
    { ...defaultCareConfig, intervalSeconds: 10 },
  );
  t.mock.timers.tick(10_000);
  await loop.run(false);
  assert.equal(loop.getState().history[0].trigger, "automatic");
  assert.equal(loop.getState().history.length, 1);
  t.mock.timers.tick(10_000);
  await loop.run(false);
  assert.equal(loop.getState().history.length, 2);
  loop.stop();
  t.mock.timers.tick(100_000);
  assert.equal(loop.getState().history.length, 2);
});
