import test from "node:test";
import assert from "node:assert/strict";
import { ResourceRegistry, BoundedGate } from "../dist/resource-registry.mjs";
test("dirty/IME/Undo pins survive normal trimming; disposal must confirm", async () => {
  const registry = new ResourceRegistry(3),
    disposed = [];
  const resource = (id, pins = [], confirmed = true) => ({
    id,
    owner: "project",
    generation: 1,
    estimatedBytes: 100,
    lastUsed: 0,
    reproducible: true,
    pins: new Set(pins),
    dispose: async () => {
      disposed.push(id);
      return confirmed;
    },
  });
  registry.register(resource("dirty", ["unsaved", "ime", "undo"]));
  registry.register(resource("reader", [], false));
  registry.register(resource("cache"));
  const result = await registry.trim(10000, 1000, 1000);
  assert.equal(result.released, 1);
  assert.equal(result.remaining, 2);
  assert.deepEqual(disposed, ["cache", "reader"]);
  assert.equal(registry.stats().pinned, 1);
  assert.throws(() => registry.get("dirty", "other", 1), /STALE/);
  assert.throws(() => registry.get("dirty", "project", 2), /STALE/);
});
test("queue admission is bounded; cancelling removes waiting work", async () => {
  const gate = new BoundedGate(1, 1),
    release = await gate.acquire(),
    controller = new AbortController(),
    waiting = gate.acquire(controller.signal);
  assert.deepEqual(gate.stats(), { active: 1, waiting: 1 });
  await assert.rejects(gate.acquire(), /BUSY/);
  controller.abort();
  await assert.rejects(waiting, /CANCELLED/);
  assert.equal(gate.stats().waiting, 0);
  release();
  release();
  assert.equal(gate.stats().active, 0);
});
