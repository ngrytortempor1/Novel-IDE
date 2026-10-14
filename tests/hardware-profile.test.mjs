import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import {
  HardwareProfileStore,
  fingerprint,
  memoryTarget,
  seedProfile,
  selectCandidate,
  overrideSchema,
} from "../dist/hardware-profile.mjs";
import { TextCache } from "../dist/text-cache.mjs";
import { AdmissionLedger } from "../dist/admission-ledger.mjs";
import { HardwareRuntime } from "../dist/hardware-runtime.mjs";
import { HardwareCalibration } from "../dist/hardware-calibration.mjs";
const GiB = 1024 ** 3;
const machine = {
  platform: "win32",
  arch: "x64",
  cpu: "synthetic CPU",
  parallelism: 8,
  ramBytes: 16 * GiB,
  availableBytes: 8 * GiB,
  processConstraintBytes: null,
  graphics: "unknown",
  displayKey: "synthetic-display",
};
const compatibility = {
  app: "1.3.1",
  electron: "44.7.0",
  fixture: "ja-retrieval-v1",
};
function temporary() {
  const p = fs.mkdtempSync(path.join(os.tmpdir(), "novel-hardware-test-"));
  return {
    path: p,
    close() {
      assert.equal(path.dirname(p), path.resolve(os.tmpdir()));
      assert.ok(path.basename(p).startsWith("novel-hardware-test-"));
      fs.rmSync(p, { recursive: true, force: true });
    },
  };
}
test("fingerprint excludes transient memory and display; app updates invalidate processing", () => {
  assert.equal(
    fingerprint(machine, compatibility),
    fingerprint(
      { ...machine, availableBytes: GiB, displayKey: "changed-display" },
      compatibility,
    ),
  );
  assert.notEqual(
    fingerprint(machine, compatibility),
    fingerprint(machine, { ...compatibility, app: "1.3.2" }),
  );
  assert.equal(
    memoryTarget({ ...machine, ramBytes: 4 * GiB, availableBytes: 2 * GiB }),
    614,
  );
  assert.equal(memoryTarget({ ...machine, availableBytes: 0.5 * GiB }), 256);
  assert.equal(memoryTarget({ ...machine, processConstraintBytes: GiB }), 2048);
  assert.equal(
    memoryTarget({ ...machine, ramBytes: null, availableBytes: null }),
    256,
  );
});
test("validated atomic profile keeps previous state and CAS rejects an external replacement", () => {
  const tmp = temporary();
  try {
    const store = new HardwareProfileStore(tmp.path, machine, compatibility);
    store.commit(store.get(), 0);
    const original = fs.readFileSync(store.file);
    store.override({ searchDebounceMs: 150 }, 1);
    assert.deepEqual(fs.readFileSync(store.previousFile), original);
    assert.equal(
      new HardwareProfileStore(tmp.path, machine, compatibility).effective()
        .searchDebounceMs,
      150,
    );
    fs.writeFileSync(store.file, original);
    assert.throws(
      () => store.override({ searchDebounceMs: 400 }, 2),
      /CONFLICT/,
    );
    assert.deepEqual(fs.readFileSync(store.file), original);
    const clean = new HardwareProfileStore(tmp.path, machine, compatibility);
    clean.override(
      { searchDebounceMs: undefined },
      clean.get().profile_revision,
    );
    assert.deepEqual(
      new HardwareProfileStore(tmp.path, machine, compatibility).get()
        .overrides,
      {},
    );
  } finally {
    tmp.close();
  }
});
test("invalid schema/checksum preserves the file and requires explicit reset", () => {
  const tmp = temporary();
  try {
    const file = path.join(tmp.path, "hardware-profile-v1.json");
    const invalid = '{"body":{"schema_version":900},"checksum":"bad"}';
    fs.writeFileSync(file, invalid);
    const store = new HardwareProfileStore(tmp.path, machine, compatibility);
    assert.equal(store.get().state, "provisional");
    assert.ok(store.notices.length);
    assert.throws(() => store.commit(store.get(), 0), /RECOVERY/);
    assert.equal(fs.readFileSync(file, "utf8"), invalid);
    store.reset(0);
    assert.equal(
      new HardwareProfileStore(tmp.path, machine, compatibility).get()
        .profile_revision,
      1,
    );
    for (const fields of [
      { softTargetMiB: 4096 },
      { exportJobs: 32 },
      { piIdleMs: 999999 },
      { guardEnabled: false },
      { restoreJournalMs: 9000 },
      { searchDebounceMs: NaN },
    ])
      assert.equal(overrideSchema.safeParse(fields).success, false);
  } finally {
    tmp.close();
  }
});
test("startup failure rolls a calibrated profile back once; normal ready preserves it", () => {
  const tmp = temporary();
  try {
    const store = new HardwareProfileStore(tmp.path, machine, compatibility);
    store.commit(store.get(), 0);
    store.commit({ ...store.get(), state: "calibrated" }, 1);
    store.beginBoot();
    const recovered = new HardwareProfileStore(
      tmp.path,
      machine,
      compatibility,
    );
    recovered.beginBoot();
    assert.equal(recovered.get().state, "failed");
    assert.equal(recovered.get().profile_revision, 3);
    recovered.completeBoot();
    const again = new HardwareProfileStore(tmp.path, machine, compatibility);
    again.beginBoot();
    assert.equal(again.get().profile_revision, 3);
    again.completeBoot();
  } finally {
    tmp.close();
  }
});
test("display-only stale preserves retrieval and resets only display choice", () => {
  const tmp = temporary();
  try {
    const store = new HardwareProfileStore(tmp.path, machine, compatibility);
    store.commit(
      {
        ...store.get(),
        state: "calibrated",
        settings: { ...store.get().settings, continuousOverscan: 2 },
        groups: {
          ...store.get().groups,
          retrieval: { state: "calibrated", reason: "fixture" },
        },
      },
      0,
    );
    const display = new HardwareProfileStore(
      tmp.path,
      { ...machine, displayKey: "new" },
      compatibility,
    );
    assert.equal(display.get().groups.retrieval.state, "calibrated");
    assert.equal(display.get().groups.display.state, "stale");
    assert.equal(display.effective().continuousOverscan, 1);
    const version = new HardwareProfileStore(tmp.path, machine, {
      ...compatibility,
      app: "1.3.2",
    });
    assert.equal(version.get().state, "stale");
    assert.equal(version.get().evidence, null);
  } finally {
    tmp.close();
  }
});
test("selector keeps equality/noise/bad content/bad tail and accepts substantial repeatable gain", () => {
  assert.equal(
    selectCandidate([100, 99, 101], [90, 89, 91], true, true).accepted,
    true,
  );
  for (const [base, next, correct, same] of [
    [[40, 40, 40], [38, 38, 38], true, true],
    [[100, 70, 130], [90, 60, 120], true, true],
    [[100, 100, 100], [50, 50, 150], true, true],
    [[100, 100, 100], [50, 50, 50], false, true],
    [[100, 100, 100], [50, 50, 50], true, false],
  ])
    assert.equal(selectCandidate(base, next, correct, same).accepted, false);
  assert.throws(() => selectCandidate([0, 0, 0], [1, 1, 1], true, true));
});
test("saved text cache is bounded, LRU, byte-aware and clears all owned resources", () => {
  const cache = new TextCache(8, 128);
  cache.set("first", "𠮷🐈");
  assert.equal(cache.get("first"), "𠮷🐈");
  for (let i = 0; i < 20; i++) cache.set("key" + i, "猫");
  assert.ok(cache.stats().entries <= 8);
  assert.ok(cache.stats().retainedTextEstimateBytes <= 128);
  cache.configure(0, 0);
  assert.equal(cache.stats().entries, 0);
  assert.equal(cache.stats().retainedTextEstimateBytes, 0);
  cache.set("none", "猫");
  assert.equal(cache.get("none"), undefined);
  cache.clear();
});
test("shared reservations queue finitely, cancel and preserve active leases while shrinking", async () => {
  const gate = new AdmissionLedger();
  gate.configure(2, 1024 ** 3);
  const first = await gate.acquire(512 * 1024 ** 2),
    second = await gate.acquire(512 * 1024 ** 2);
  gate.configure(1, 512 * 1024 ** 2);
  const abort = new AbortController();
  const cancelled = gate.acquire(1, abort.signal);
  abort.abort();
  await assert.rejects(cancelled, /CANCELLED/);
  const waiting = gate.acquire(1);
  first();
  assert.equal(gate.stats().active, 1);
  assert.equal(gate.stats().waiting, 1);
  second();
  const third = await waiting;
  third();
  third();
  assert.equal(gate.stats().active, 0);
  assert.equal(gate.stats().reserved_bytes, 0);
  const own = await gate.acquire(512 * 1024 ** 2);
  const controllers = Array.from({ length: 4 }, () => new AbortController());
  const queued = controllers.map((c) =>
    gate.acquire(1, c.signal).catch((e) => e.message),
  );
  await assert.rejects(gate.acquire(1), /BUSY/);
  controllers.forEach((c) => c.abort());
  await Promise.all(queued);
  own();
  assert.equal(gate.stats().waiting, 0);
});
test("power/three-window pressure throttle new work; five-minute recovery does not rewrite the profile", () => {
  const tmp = temporary();
  try {
    const store = new HardwareProfileStore(tmp.path, machine, compatibility);
    let cancelled = 0;
    const calibration = {
      cancel() {
        cancelled++;
      },
      status() {
        return { running: false };
      },
    };
    const runtime = new HardwareRuntime(store, calibration, () => {});
    runtime.power(true);
    assert.equal(runtime.effective().exportJobs, 1);
    runtime.power(false);
    runtime.power(null);
    assert.equal(runtime.status().observed.battery, null);
    assert.equal(runtime.effective().exportJobs, 1);
    assert.equal(runtime.safe(), false);
    runtime.power(false);
    for (const time of [60000, 80000, 100000])
      runtime.observe(3 * GiB, 8 * GiB, time);
    assert.equal(runtime.status().mode, "reduced");
    runtime.observe(GiB, 8 * GiB, 120000);
    runtime.observe(GiB, 8 * GiB, 420000);
    assert.equal(runtime.status().mode, "normal");
    assert.equal(store.get().profile_revision, 0);
    assert.ok(cancelled >= 2);
  } finally {
    tmp.close();
  }
});

test("scratch quota retains unowned data and never starts a ninth calibration", async () => {
  const tmp = temporary();
  try {
    const parent = path.join(tmp.path, "hardware-scratch");
    fs.mkdirSync(parent);
    const folders = Array.from({ length: 8 }, () => randomUUID());
    for (const name of folders) {
      const folder = path.join(parent, name);
      fs.mkdirSync(folder);
      fs.writeFileSync(path.join(folder, "keep.txt"), "unowned data");
    }
    const store = new HardwareProfileStore(tmp.path, machine, compatibility);
    const calibration = new HardwareCalibration(store, {
      changed() {},
      safe() {
        return true;
      },
      conditions() {
        return "fixed";
      },
      executable: "must-not-start",
      worker: "must-not-start",
      core: "must-not-start",
      tools: "must-not-start",
    });
    calibration.start();
    await calibration.settled();
    assert.equal(calibration.status().stage, "failed");
    assert.match(calibration.status().message, /LIMIT/);
    assert.equal(store.get().profile_revision, 0);
    assert.deepEqual(fs.readdirSync(parent).sort(), folders.sort());
    for (const name of folders)
      assert.equal(
        fs.readFileSync(path.join(parent, name, "keep.txt"), "utf8"),
        "unowned data",
      );
  } finally {
    tmp.close();
  }
});

test("stale renderer activity cannot admit calibration; fresh idle reports restore it", () => {
  const tmp = temporary();
  try {
    const store = new HardwareProfileStore(tmp.path, machine, compatibility);
    const calibration = {
      cancel() {},
      status() {
        return { running: false };
      },
    };
    const runtime = new HardwareRuntime(store, calibration, () => {});
    const now = Date.now();
    const idle = {
      ready: true,
      busy: false,
      composing: false,
      dirty: false,
      input_recent: false,
    };
    runtime.power(false);
    assert.equal(runtime.safe(now), false);
    runtime.report({ ...idle, input_recent: true }, now);
    assert.equal(runtime.safe(now + 1501), true);
    assert.equal(runtime.safe(now + 5001), false);
    assert.equal(runtime.activityFresh(now - 1), false);
    runtime.report(idle, now + 6000);
    assert.equal(runtime.safe(now + 6000), true);
    runtime.report({ ...idle, dirty: true }, now + 6001);
    assert.equal(runtime.safe(now + 6001), false);
  } finally {
    tmp.close();
  }
});

test(
  "losing renderer heartbeat closes the calibration worker without committing",
  { timeout: 5000 },
  async () => {
    const tmp = temporary();
    const worker = path.join(tmp.path, "waiting-worker.mjs");
    fs.writeFileSync(
      worker,
      'process.stdin.on("data", () => process.exit(0));',
    );
    const manuscript = path.join(tmp.path, "author.txt");
    fs.writeFileSync(manuscript, "Synthetic manuscript must remain unchanged.");
    const store = new HardwareProfileStore(tmp.path, machine, compatibility);
    let fresh = true;
    const calibration = new HardwareCalibration(store, {
      changed() {},
      safe() {
        return true;
      },
      activityFresh() {
        return fresh;
      },
      conditions() {
        return "fixed";
      },
      executable: process.execPath,
      worker,
      core: "unused",
      tools: "unused",
    });
    try {
      calibration.start();
      fresh = false;
      await calibration.settled();
      assert.equal(calibration.status().stage, "cancelled");
      assert.equal(calibration.status().running, false);
      assert.equal(store.get().profile_revision, 0);
      assert.equal(
        fs.readFileSync(manuscript, "utf8"),
        "Synthetic manuscript must remain unchanged.",
      );
      assert.deepEqual(
        fs.readdirSync(path.join(tmp.path, "hardware-scratch")),
        [],
      );
    } finally {
      calibration.cancel();
      await calibration.settled();
      tmp.close();
    }
  },
);
