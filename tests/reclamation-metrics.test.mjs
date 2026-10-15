// Deferred acceptance: run after all Bridge implementation stages, per request.
import test from "node:test";
import assert from "node:assert/strict";
import {
  ReclamationLedger,
  RendererReclamationQueue,
} from "../dist/reclamation-metrics.mjs";
import { TextCache } from "../dist/text-cache.mjs";

const operation = (overrides = {}) => ({
  kind: "saved-ranges",
  reason: "saved",
  started_at: 10000,
  finished_at: 10100,
  attempted: 1,
  confirmed: 1,
  estimated_before_bytes: 128,
  estimated_after_bytes: 0,
  failed: false,
  ...overrides,
});
const retrieval = (overrides = {}) => ({
  kind: "saved-ranges",
  started_at: 30000,
  finished_at: 30010,
  duration_ms: 10,
  bytes: 128,
  byte_basis: "utf16-estimate",
  reacquired: true,
  outcome: "succeeded",
  ...overrides,
});
const sample = (time, totalBytes, overrides = {}) => ({
  time,
  complete: true,
  totalBytes,
  growthBytes: 0,
  processes: [
    {
      pid: 10,
      parentPid: 1,
      residentBytes: totalBytes,
      privateBytes: null,
      role: "Main",
    },
  ],
  ...overrides,
});
const report = (epoch, overrides = {}) => ({
  epoch,
  operations: [],
  retrievals: [],
  dropped_operations: 0,
  dropped_retrievals: 0,
  ...overrides,
});

test("disposal acknowledgement and three native observations retain their actual times", () => {
  const ledger = new ReclamationLedger(() => 100000);
  ledger.observe(sample(9900, 2048));
  ledger.operation(operation());
  ledger.observe(sample(11100, 0, { complete: false }));
  ledger.observe(sample(11200, 1800));
  ledger.observe(sample(15100, 1700));
  ledger.observe(sample(25100, 2300));
  const status = ledger.status();
  assert.equal(status.incomplete_samples, 1);
  assert.equal(status.operations[0].confirmed, 1);
  assert.equal(status.operations[0].before.total_bytes, 2048);
  assert.deepEqual(
    status.operations[0].after.map((p) => p.sample.time),
    [11200, 15100, 25100],
  );
  assert.deepEqual(
    status.operations[0].after.map((p) => p.sample.total_bytes),
    [1800, 1700, 2300],
  );
  // A confirmed reference drop does not imply that the later RSS must fall.
  status.operations[0].confirmed = 99;
  assert.equal(ledger.status().operations[0].confirmed, 1);
});

test("one native observation never stands in for two target times, including late reports", () => {
  const ledger = new ReclamationLedger(() => 100000);
  ledger.observe(sample(9900, 2048));
  ledger.observe(sample(15500, 1000));
  ledger.operation(operation());
  const after = ledger.status().operations[0].after;
  assert.equal(after[0].sample.time, 15500);
  assert.equal(after[1].sample, null);
  assert.equal(after[2].sample, null);
  ledger.observe(sample(15600, 1100));
  assert.equal(ledger.status().operations[0].after[1].sample.time, 15600);
});

test("stale, future, backward and incomplete observations do not become zero-byte evidence", () => {
  const ledger = new ReclamationLedger(() => 100000);
  ledger.observe(sample(1000, 2048));
  ledger.observe(sample(100001, 0));
  ledger.observe(sample(999, 0));
  ledger.observe(sample(10000, 0, { complete: false }));
  ledger.operation(operation());
  ledger.observe(sample(40000, 512));
  const row = ledger.status().operations[0];
  assert.equal(row.before, null);
  assert.deepEqual(
    row.after.map((p) => p.sample),
    [null, null, null],
  );
  assert.equal(ledger.status().incomplete_samples, 1);
});

test("a connection reset rejects both previous-epoch reports and delayed old native frames", () => {
  let now = 10000;
  const ledger = new ReclamationLedger(() => now);
  ledger.observe(sample(9000, 2048));
  ledger.operation(operation({ started_at: 9000, finished_at: 9001 }));
  const oldEpoch = ledger.epoch;
  ledger.reset();
  ledger.observe(sample(9999, 4096));
  ledger.operation(operation({ started_at: 10000, finished_at: 10000 }));
  assert.equal(ledger.status().operations[0].before, null);
  assert.deepEqual(
    ledger.report(report(oldEpoch, { operations: [operation()] })),
    { recorded: false, reason: "STALE" },
  );
  ledger.operation(operation(), oldEpoch);
  ledger.retrieval(retrieval(), oldEpoch);
  assert.equal(ledger.status().operations.length, 1);
  assert.equal(ledger.status().retrievals.length, 0);
  now = 10100;
  ledger.observe(sample(10000, 1024));
  ledger.operation(operation({ started_at: 10100, finished_at: 10100 }));
  assert.equal(ledger.status().operations[1].before.total_bytes, 1024);
});

test("renderer reports cannot inject native process events or content fields", () => {
  const ledger = new ReclamationLedger(() => 100000);
  for (const kind of ["browser", "reader", "core-index"]) {
    assert.equal(
      ledger.report(report(ledger.epoch, { operations: [operation({ kind })] }))
        .reason,
      "PERMISSION",
    );
    assert.equal(
      ledger.report(report(ledger.epoch, { retrievals: [retrieval({ kind })] }))
        .reason,
      "PERMISSION",
    );
  }
  for (const extra of [
    { body: "人工原稿" },
    { url: "https://fixture.invalid/private" },
    { error: "private path" },
  ]) {
    assert.equal(
      ledger.report(report(ledger.epoch, { operations: [operation(extra)] }))
        .reason,
      "SCHEMA",
    );
    assert.equal(
      ledger.report(report(ledger.epoch, { retrievals: [retrieval(extra)] }))
        .reason,
      "SCHEMA",
    );
  }
  assert.equal(
    ledger.report(
      report(ledger.epoch, { operations: [operation({ confirmed: 2 })] }),
    ).reason,
    "SCHEMA",
  );
  assert.equal(
    ledger.report(
      report(ledger.epoch, {
        operations: [operation()],
        retrievals: [retrieval()],
      }),
    ).recorded,
    true,
  );
  assert.equal(ledger.status().operations.length, 1);
});

test("native process display bounds detail and replaces unrecognized roles", () => {
  const ledger = new ReclamationLedger(() => 100000);
  const processes = Array.from({ length: 20 }, (_, i) => ({
    pid: i + 1,
    parentPid: 0,
    residentBytes: i + 1,
    privateBytes: null,
    role: i === 19 ? "C:/private/manuscript.txt" : "Core",
    title: "not part of the published observation",
  }));
  ledger.observe(sample(9900, 210, { processes }));
  ledger.operation(operation());
  const before = ledger.status().operations[0].before;
  assert.equal(before.total_bytes, 210);
  assert.equal(before.processes.length, 16);
  assert.equal(before.omitted_processes, 4);
  assert.equal(before.processes[0].role, "Other");
  assert.equal(JSON.stringify(before).includes("private"), false);
  assert.equal(JSON.stringify(before).includes("title"), false);
});

test("reacquisition is linked by completion time and kind even when events arrive out of order", () => {
  const ledger = new ReclamationLedger(() => 100000);
  ledger.retrieval(retrieval({ started_at: 70000, finished_at: 70010 }));
  assert.equal(ledger.status().retrievals[0].temporal_operation_id, null);
  ledger.operation(operation({ started_at: 49000, finished_at: 50000 }));
  const expected = ledger.status().operations[0].id;
  ledger.operation(operation({ started_at: 39000, finished_at: 40000 }));
  ledger.operation(
    operation({ kind: "browser", started_at: 59000, finished_at: 60000 }),
  );
  ledger.operation(
    operation({
      started_at: 64000,
      finished_at: 65000,
      confirmed: 0,
      failed: true,
    }),
  );
  assert.equal(ledger.status().retrievals[0].temporal_operation_id, expected);
  ledger.retrieval(retrieval({ reacquired: false }));
  assert.equal(ledger.status().retrievals[1].temporal_operation_id, null);
  ledger.retrieval(retrieval({ started_at: 200000, finished_at: 200010 }));
  assert.equal(ledger.status().retrievals.length, 2); // Future report is discarded.
});

test("an old disposal cannot be attributed to an unrelated later reacquisition", () => {
  const ledger = new ReclamationLedger(() => 300000);
  ledger.operation(operation());
  ledger.retrieval(retrieval({ started_at: 200000, finished_at: 200010 }));
  assert.equal(ledger.status().retrievals.length, 1);
  assert.equal(ledger.status().retrievals[0].temporal_operation_id, null);
});

test("main history remains bounded without turning rejected events into successful samples", () => {
  const ledger = new ReclamationLedger(() => 100000);
  for (let i = 0; i < 100; i++) {
    ledger.operation(
      operation({ started_at: 10000 + i, finished_at: 10100 + i }),
    );
    ledger.retrieval(retrieval());
  }
  ledger.operation(operation({ started_at: -1 }));
  ledger.retrieval(retrieval({ duration_ms: NaN }));
  const status = ledger.status();
  assert.equal(status.operations.length, 32);
  assert.equal(status.retrievals.length, 64);
  assert.equal(status.dropped_operations, 1);
  assert.equal(status.dropped_retrievals, 1);
});

test("renderer queue sends bounded batches, preserves a same-epoch queue and reports overflow", async () => {
  const queue = new RendererReclamationQueue();
  queue.operation(operation()); // No initialized connection yet.
  queue.reset(7);
  for (let i = 0; i < 40; i++) queue.operation(operation());
  for (let i = 0; i < 80; i++) queue.retrieval(retrieval());
  queue.reset(7);
  const packets = [];
  for (let i = 0; i < 5; i++)
    await queue.flush(async (packet) => {
      packets.push(packet);
      return { recorded: true };
    });
  assert.equal(packets.length, 4);
  assert.equal(
    packets.reduce((n, p) => n + p.operations.length, 0),
    32,
  );
  assert.equal(
    packets.reduce((n, p) => n + p.retrievals.length, 0),
    64,
  );
  assert.equal(packets[0].dropped_operations, 8);
  assert.equal(packets[0].dropped_retrievals, 16);
  assert.ok(
    packets.every(
      (p) =>
        p.epoch === 7 && p.operations.length <= 8 && p.retrievals.length <= 16,
    ),
  );
});

test("failed telemetry never rejects authoring and accounts for dropped batches", async () => {
  const queue = new RendererReclamationQueue();
  queue.reset(1);
  queue.operation(operation());
  queue.retrieval(retrieval());
  await assert.doesNotReject(
    queue.flush(async () => {
      throw Error("artificial unavailable IPC");
    }),
  );
  let packet;
  await queue.flush(async (value) => {
    packet = value;
    return { recorded: true };
  });
  assert.equal(packet.operations.length, 0);
  assert.equal(packet.dropped_operations, 1);
  assert.equal(packet.dropped_retrievals, 1);
});

test("an old in-flight failure cannot pollute a reset queue or duplicate a concurrent flush", async () => {
  const queue = new RendererReclamationQueue();
  queue.reset(1);
  queue.operation(operation());
  let rejectOld;
  const pending = queue.flush(
    () =>
      new Promise((_, reject) => {
        rejectOld = reject;
      }),
  );
  queue.reset(2);
  queue.operation(operation(), 1);
  queue.operation(operation());
  let concurrent = 0;
  await queue.flush(async () => {
    concurrent++;
    return { recorded: true };
  });
  assert.equal(concurrent, 0);
  rejectOld(Error("old connection gone"));
  await pending;
  let packet;
  await queue.flush(async (value) => {
    packet = value;
    return { recorded: true };
  });
  assert.equal(packet.epoch, 2);
  assert.equal(packet.operations.length, 1);
  assert.equal(packet.dropped_operations, 0);
});

test("cache eviction, clear and refetch report numeric estimates without retained text or keys", () => {
  const operations = [],
    retrievals = [];
  const cache = new TextCache(2, 1024, {
    epoch: () => 9,
    operation: (row, epoch) => operations.push({ row, epoch }),
    retrieval: (row, epoch) => retrievals.push({ row, epoch }),
  });
  cache.set("a", "𠮷");
  cache.set("b", "é");
  cache.set("b", "é");
  assert.equal(operations.length, 0);
  cache.set("c", "猫");
  assert.equal(operations[0].row.confirmed, 1);
  assert.equal(operations[0].row.estimated_before_bytes, 12);
  assert.equal(operations[0].row.estimated_after_bytes, 10);
  assert.equal(cache.get("a"), undefined);
  cache.retrieval("a", Date.now(), 3, 4, "succeeded", 9);
  assert.equal(retrievals[0].row.reacquired, true);
  assert.equal(retrievals[0].epoch, 9);
  cache.clear("view-closed");
  assert.equal(operations[1].row.confirmed, 2);
  assert.equal(operations[1].row.estimated_after_bytes, 0);
  const serialized = JSON.stringify({ operations, retrievals });
  for (const secret of ["𠮷", "é", "猫"])
    assert.equal(serialized.includes(secret), false);
  assert.equal(cache.stats().entries, 0);
});

test("idle cache disposal reports the actual acknowledgement and ignores observation failures", async () => {
  const operations = [];
  const cache = new TextCache(2, 1024, {
    operation: (row) => operations.push(row),
    retrieval: () => {},
  });
  cache.set("synthetic-key", "synthetic saved text");
  const result = await cache.trimIdle(
    { maxResources: 1, reason: "step" },
    Date.now() + 60000,
    0,
  );
  assert.equal(result.released, 1);
  assert.equal(operations[0].reason, "step");
  assert.equal(operations[0].confirmed, 1);
  assert.equal(operations[0].estimated_after_bytes, 0);
  const broken = new TextCache(1, 1024, {
    operation: () => {
      throw Error("artificial observer failure");
    },
    retrieval: () => {
      throw Error("artificial observer failure");
    },
  });
  broken.set("a", "a");
  assert.doesNotThrow(() => broken.set("b", "b"));
  assert.doesNotThrow(() =>
    broken.retrieval("a", Date.now(), 1, 2, "succeeded"),
  );
  await assert.doesNotReject(
    broken.trimIdle({ maxResources: 1 }, Date.now() + 60000, 0),
  );
  assert.doesNotThrow(() => broken.clear());
  assert.equal(broken.stats().entries, 0);
});
