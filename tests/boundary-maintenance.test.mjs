// Deferred acceptance: run after all Bridge implementation stages, per request.
import test from "node:test";
import assert from "node:assert/strict";
import { BoundaryMaintenance } from "../dist/boundary-maintenance.mjs";
import { ResourceRegistry } from "../dist/resource-registry.mjs";

const resource = (id, dispose, overrides = {}) => ({
  id,
  owner: "fixture",
  generation: 1,
  estimatedBytes: 0,
  lastUsed: 0,
  reproducible: true,
  pins: new Set(),
  dispose,
  ...overrides,
});

test("a batch bounds attempts even when disposal fails or estimated bytes are zero", async () => {
  const registry = new ResourceRegistry();
  let attempts = 0;
  for (let i = 0; i < 6; i++)
    registry.register(
      resource(String(i), () => {
        attempts++;
        return i % 2 === 0;
      }),
    );
  const result = await registry.trim(1000, 0, Infinity, { maxResources: 2 });
  assert.equal(attempts, 2);
  assert.equal(result.attempted, 2);
  assert.equal(result.released, 1);
  assert.equal(result.releasedEstimatedBytes, 0);
  assert.equal(registry.stats().entries, 5);
});

test("pin, last-use and generation changes during another disposal protect the new state", async () => {
  const registry = new ResourceRegistry();
  let finish;
  const waiting = new Promise((resolve) => {
    finish = resolve;
  });
  const removed = [];
  registry.register(
    resource("a", async () => {
      await waiting;
      removed.push("a");
      return true;
    }),
  );
  registry.register(
    resource("b", () => {
      removed.push("b");
      return true;
    }),
  );
  registry.register(
    resource("c", () => {
      removed.push("c");
      return true;
    }),
  );
  const trim = registry.trim(1000, 10, Infinity);
  registry.pin("b", "fixture", 1, "current-step", true);
  registry.touch("c", "fixture", 1, 1000);
  finish();
  await trim;
  assert.deepEqual(removed, ["a"]);
  assert.equal(registry.stats().entries, 2);
});

test("a concurrent trim does not dispose a snapshot candidate twice", async () => {
  const registry = new ResourceRegistry();
  let finish,
    calls = 0;
  registry.register(
    resource(
      "a",
      () =>
        new Promise((resolve) => {
          finish = resolve;
          calls++;
        }),
    ),
  );
  const first = registry.trim(100, 0, Infinity);
  await registry.trim(100, 0, Infinity);
  assert.equal(calls, 1);
  finish(true);
  await first;
  assert.equal(registry.stats().disposing, 0);
});

test("an old disposal cannot remove a replacement registered under the same ID", async () => {
  const registry = new ResourceRegistry();
  let finish;
  registry.register(
    resource(
      "same",
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    ),
  );
  const trim = registry.trim(100, 0, Infinity);
  registry.removed("same");
  registry.register(
    resource("same", () => true, { generation: 2, pins: new Set(["undo"]) }),
  );
  finish(true);
  assert.equal((await trim).released, 0);
  assert.equal(registry.get("same", "fixture", 2).pins.has("undo"), true);
});

test("the time budget and a renewed input guard stop the next resource", async () => {
  const registry = new ResourceRegistry();
  let clock = 0,
    safe = true;
  registry.register(
    resource("a", () => {
      clock = 9;
      safe = false;
      return true;
    }),
  );
  registry.register(
    resource("b", () => {
      throw Error("must stay retained");
    }),
  );
  const result = await registry.trim(100, 0, Infinity, {
    clock: () => clock,
    maxDurationMs: 8,
    canContinue: () => safe,
  });
  assert.equal(result.released, 1);
  assert.equal(registry.stats().entries, 1);
});

test("saved boundaries wait for idle and preserve a newer boundary across async cleanup", async () => {
  let now = 0,
    safe = false,
    finish,
    calls = 0;
  const maintenance = new BoundaryMaintenance(() => now);
  maintenance.register(async () => {
    calls++;
    await new Promise((resolve) => {
      finish = resolve;
    });
    return { attempted: 1, released: 1, releasedEstimatedBytes: 128 };
  });
  maintenance.boundary("saved");
  now = 3000;
  await maintenance.tick(() => safe);
  assert.equal(calls, 0);
  safe = true;
  const active = maintenance.tick(() => safe);
  maintenance.boundary("step");
  finish();
  await active;
  assert.equal(maintenance.status().pending, true);
  now = 14000;
  const next = maintenance.tick(() => safe);
  finish();
  await next;
  assert.equal(maintenance.status().pending, false);
  assert.equal(maintenance.status().history.length, 1);
  assert.equal(maintenance.status().history[0].reason, "step");
});

test("workspace reset invalidates in-flight maintenance records", async () => {
  let now = 0,
    finish;
  const maintenance = new BoundaryMaintenance(() => now);
  maintenance.register(async () => {
    await new Promise((resolve) => {
      finish = resolve;
    });
    return { attempted: 1, released: 0, releasedEstimatedBytes: 0 };
  });
  maintenance.boundary("saved");
  now = 3000;
  const active = maintenance.tick(() => true);
  maintenance.reset();
  finish();
  await active;
  assert.deepEqual(maintenance.status().history, []);
});
