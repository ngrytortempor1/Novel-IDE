import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { ResearchRuntime } from "../dist/research-runtime.mjs";

const runtimeId = "00000000-0000-4000-8000-000000000001";
const config = (enabled) => ({
  enabled,
  connection: { provider: "mock", model: "mock" },
  model_calls_per_hour: 60,
  searches_per_hour: 60,
});
function deferred() {
  let resolve;
  const promise = new Promise((accept) => {
    resolve = accept;
  });
  return { promise, resolve };
}

// Use the actual Runtime and delay only an RPC boundary. The fake durable store
// clones request data like Core's JSON transport and checks revision ownership.
// No model host, credential lookup or network request is allowed in this test.
async function fixture(t, initial = config(false)) {
  const lid = randomUUID();
  const states = new Map();
  if (initial)
    states.set(`runtime/${runtimeId}`, {
      data: { config: initial },
      revision: "1",
    });
  let ledger = { data: { schema_version: 1, entries: [] }, revision: "1" };
  let hook = async () => {};
  const rpc = async (method, raw = {}) => {
    const params = structuredClone(raw);
    await hook(method, params);
    if (method === "library.list") return [{ id: lid, name: "停止の競合検証" }];
    if (method === "library.location") return { root: "/synthetic-workspace" };
    if (method === "research.quota.read") return structuredClone(ledger);
    if (method === "research.quota.write") {
      assert.equal(params.revision, ledger.revision);
      ledger = {
        data: params.data,
        revision: String(Number(ledger.revision) + 1),
      };
      return structuredClone(ledger);
    }
    if (method === "library.state.page")
      return { items: [], next_offset: null };
    const key = `${params.key}/${params.id}`;
    if (method === "library.state.read")
      return structuredClone(states.get(key) || { data: null, revision: "" });
    if (method === "library.state.write") {
      const previous = states.get(key);
      assert.equal(params.revision, previous?.revision || "");
      const next = {
        data: params.data,
        revision: String(Number(previous?.revision || 0) + 1),
      };
      states.set(key, next);
      return structuredClone(next);
    }
    throw Error(`Unexpected RPC: ${method}`);
  };
  const runtimes = [];
  const create = () => {
    const runtime = new ResearchRuntime({
      rpc,
      directory: "/no-model-host",
      workspace: () => "/synthetic-workspace",
      available: () => false,
      emit: () => {},
      credentials: async () => {
        assert.fail("No credential lookup expected");
      },
      network: {
        fetch: async () => {
          assert.fail("No network fetch expected");
        },
        search: async () => {
          assert.fail("No network search expected");
        },
      },
    });
    runtimes.push(runtime);
    return runtime;
  };
  t.after(async () => {
    hook = async () => {};
    for (const runtime of runtimes) await runtime.shutdown();
  });
  const runtime = create();
  await runtime.load();
  return {
    lid,
    runtime,
    create,
    setHook(next) {
      hook = next;
    },
    saved: () =>
      structuredClone(states.get(`runtime/${runtimeId}`)?.data.config),
  };
}

for (const stage of ["before-write", "during-write", "first-configuration"]) {
  test(
    `キー変更の停止は古い設定保存に負けず、再起動後も停止する: ${stage}`,
    { timeout: 5000 },
    async (t) => {
      const f = await fixture(
        t,
        stage === "first-configuration" ? null : config(false),
      );
      const entered = deferred(),
        release = deferred();
      let held = false;
      f.setHook(async (method, params) => {
        if (
          !held &&
          (stage === "before-write"
            ? method === "library.location"
            : method === "library.state.write" &&
              params.key === "runtime" &&
              params.data.config.enabled)
        ) {
          held = true;
          entered.resolve();
          await release.promise;
        }
      });
      const changing = f.runtime.configure(f.lid, config(true)).then(
        (value) => ({ value }),
        (error) => ({ error }),
      );
      try {
        await entered.promise;
        const stopping = f.runtime.suspendAll();
        const attempts = [
          f.runtime.configure(f.lid, config(true)),
          f.runtime.start(f.lid, "停止中の開始"),
          f.runtime.resume(f.lid, randomUUID()),
        ].map((attempt) =>
          attempt.then(
            () => null,
            (error) => error,
          ),
        );
        release.resolve();
        const old = await changing;
        await stopping;
        assert.match(String(old.error), /CANCELLED:/);
        for (const error of await Promise.all(attempts))
          assert.match(String(error), /BUSY:/);
        assert.equal(f.runtime.status(f.lid).config.enabled, false);
        if (stage !== "before-write" || f.saved())
          assert.equal(f.saved().enabled, false);
        const restarted = f.create();
        await restarted.load();
        assert.equal(restarted.status(f.lid).config.enabled, false);
        assert.equal(restarted.status(f.lid).active.length, 0);
        await restarted.shutdown();
        // The barrier only cancels superseded requests, not a later explicit start.
        await f.runtime.configure(f.lid, config(true));
        assert.equal(f.runtime.status(f.lid).config.enabled, true);
        assert.equal(f.saved().enabled, true);
      } finally {
        release.resolve();
      }
    },
  );
}

test(
  "停止前に並んだ設定変更も失効し、同時の停止要求は同じ保存完了を待つ",
  { timeout: 5000 },
  async (t) => {
    const f = await fixture(t);
    const entered = deferred(),
      release = deferred();
    let held = false;
    f.setHook(async (method) => {
      if (!held && method === "library.location") {
        held = true;
        entered.resolve();
        await release.promise;
      }
    });
    const first = f.runtime
      .configure(f.lid, config(true))
      .catch((error) => error);
    try {
      await entered.promise;
      const queued = f.runtime
        .configure(f.lid, { ...config(true), model_calls_per_hour: 100 })
        .catch((error) => error);
      const stops = [f.runtime.suspendAll(), f.runtime.suspendAll()];
      release.resolve();
      assert.match(String(await first), /CANCELLED:/);
      assert.match(String(await queued), /CANCELLED:/);
      await Promise.all(stops);
      assert.equal(f.runtime.status(f.lid).config.enabled, false);
      assert.equal(f.saved().enabled, false);
    } finally {
      release.resolve();
    }
  },
);

test("停止設定の保存失敗は呼出元へ返し、再試行してから明示的に再開できる", async (t) => {
  const f = await fixture(t, config(true));
  let fail = true;
  f.setHook(async (method, params) => {
    if (fail && method === "library.state.write" && params.key === "runtime") {
      fail = false;
      throw Error("Synthetic durable write failure");
    }
  });
  await assert.rejects(
    f.runtime.suspendAll(),
    /Synthetic durable write failure/,
  );
  assert.equal(f.runtime.status(f.lid).config.enabled, false);
  assert.equal(f.saved().enabled, true);
  await f.runtime.suspendAll();
  assert.equal(f.saved().enabled, false);
  await f.runtime.configure(f.lid, config(true));
  assert.equal(f.runtime.status(f.lid).config.enabled, true);
  assert.equal(f.saved().enabled, true);
});
