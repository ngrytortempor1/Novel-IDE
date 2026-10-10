import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { once } from "node:events";
import {
  MemoryGuard,
  MEMORY_LIMIT_BYTES,
  MEMORY_RESUME_BYTES,
} from "../dist/memory-guard.mjs";
import {
  writeMemoryDiagnostic,
  finishMemoryDiagnostic,
} from "../dist/memory-diagnostics.mjs";
const LIMIT = MEMORY_LIMIT_BYTES;
function fixture(overrides = {}) {
  let clock = 1000;
  const trace = [],
    logs = [],
    states = [];
  const guard = new MemoryGuard({
    now: () => clock,
    changed: (state) => states.push(state),
    pause: async () => {
      trace.push("pause");
    },
    diagnostics: async () => {
      trace.push("diagnostics");
      return { models: 5, bufferedBytes: 800 };
    },
    writeLog: async (incident) => {
      trace.push("log");
      logs.push(incident);
      return "memory.json";
    },
    repair: async () => {
      trace.push("repair");
      return ["cache"];
    },
    ...overrides,
  });
  const sample = (bytes = LIMIT, complete = true) => ({
    time: ++clock,
    complete,
    totalBytes: bytes,
    growthBytes: 0,
    processes: [
      {
        pid: 123,
        parentPid: 1,
        residentBytes: bytes,
        privateBytes: null,
        role: "Renderer",
      },
    ],
  });
  return {
    guard,
    trace,
    logs,
    states,
    sample,
    advance: (delta) => {
      clock += delta;
    },
  };
}
test("4GiB到達で同期的に入力停止し、ログの保存完了後にだけ整理する", async () => {
  const f = fixture();
  f.guard.accept(f.sample());
  assert.equal(f.guard.isLocked(), true);
  await f.guard.retry();
  assert.deepEqual(f.trace, ["pause", "diagnostics", "log", "repair"]);
  assert.equal(f.logs[0].before.totalBytes, LIMIT);
  assert.match(f.logs[0].findings[0], /Renderer.*123/);
});
test("上限未満は停止せず、4GiB保護を設定から解除できない", () => {
  const f = fixture();
  f.guard.accept(f.sample(LIMIT - 1));
  assert.equal(f.guard.isLocked(), false);
  assert.equal(f.guard.getState().limitBytes, 4294967296);
  assert.deepEqual(f.trace, []);
});
test("ログ書込み失敗なら整理しない。低い使用量だけでは入力再開しない", async () => {
  const f = fixture({
    writeLog: async () => {
      throw new Error("private manuscript text");
    },
  });
  f.guard.accept(f.sample());
  await f.guard.retry();
  assert.equal(f.guard.getState().phase, "log-error");
  for (let i = 0; i < 3; i++) f.guard.accept(f.sample(100));
  assert.equal(f.guard.isLocked(), true);
  assert.ok(!f.trace.includes("repair"));
  assert.ok(!JSON.stringify(f.guard.getState()).includes("private manuscript"));
});
test("3.5GiB以下の新しい完全な2計測後に再開し、途中の増加で連続数をリセット", async () => {
  const f = fixture();
  f.guard.accept(f.sample());
  await f.guard.retry();
  f.guard.accept(f.sample(MEMORY_RESUME_BYTES));
  assert.equal(f.guard.isLocked(), true);
  f.guard.accept(f.sample(MEMORY_RESUME_BYTES + 1));
  f.guard.accept(f.sample(MEMORY_RESUME_BYTES));
  assert.equal(f.guard.isLocked(), true);
  f.guard.accept(f.sample(MEMORY_RESUME_BYTES));
  assert.equal(f.guard.isLocked(), false);
});
test("不完全・古い計測と監視停止は入力停止を解除しない", async () => {
  const f = fixture();
  f.guard.accept(f.sample());
  await f.guard.retry();
  const old = f.sample(100);
  f.guard.accept(old);
  f.guard.accept({ ...old, time: old.time - 1 });
  assert.equal(f.guard.isLocked(), true);
  f.guard.accept(f.sample(100, false));
  f.guard.unavailable();
  assert.equal(f.guard.isLocked(), true);
  f.guard.accept(f.sample(100));
  assert.equal(f.guard.isLocked(), true);
  f.guard.accept(f.sample(100));
  assert.equal(f.guard.isLocked(), false);
});
test("重複した再点検は1処理を共有し、診断中の変動でも到達時のログを残す", async () => {
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const f = fixture({
    pause: async () => {
      await gate;
    },
  });
  f.guard.accept(f.sample());
  const a = f.guard.retry(),
    b = f.guard.retry();
  assert.equal(a, b);
  await Promise.resolve();
  f.guard.accept(f.sample(100));
  release();
  await a;
  assert.equal(f.logs[0].before.totalBytes, LIMIT);
  assert.equal(f.trace.filter((t) => t === "repair").length, 1);
});
test("高メモリが続く自動整理は5秒間隔・3回まで。手動再点検は継続できる", async () => {
  const f = fixture();
  f.guard.accept(f.sample());
  await f.guard.retry();
  f.guard.accept(f.sample());
  assert.equal(f.guard.getState().attempts, 1);
  for (let i = 0; i < 2; i++) {
    f.advance(5000);
    f.guard.accept(f.sample());
    await f.guard.retry();
  }
  f.advance(5000);
  f.guard.accept(f.sample());
  await Promise.resolve();
  assert.equal(f.guard.getState().attempts, 3);
  assert.equal(f.guard.isLocked(), true);
  await f.guard.retry();
  assert.equal(f.guard.getState().attempts, 4);
});
test("整理失敗は成功扱いせず、停止中の未確認計測でも入力再開しない", async () => {
  const f = fixture({
    repair: async () => {
      throw new Error("repair failed");
    },
  });
  f.guard.accept(f.sample());
  await f.guard.retry();
  for (let i = 0; i < 3; i++) f.guard.accept(f.sample(100));
  assert.equal(f.guard.isLocked(), true);
  assert.equal(f.guard.getState().phase, "blocked");
});
test("終了中は対処を開始せず、後続計測も受け付けない", async () => {
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const f = fixture({
    pause: async () => {
      await gate;
    },
  });
  f.guard.accept(f.sample());
  const task = f.guard.retry();
  await Promise.resolve();
  f.guard.stop();
  release();
  await task;
  assert.deepEqual(f.trace, []);
  const state = f.guard.getState();
  f.guard.accept(f.sample(100));
  assert.deepEqual(f.guard.getState(), state);
});
test("原因ログは最大8件、各256KiBまで。無関係なファイルは削除しない", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "novel-memory-logs-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, "keep.txt"), "keep");
  const f = fixture();
  f.guard.accept(f.sample());
  await f.guard.retry();
  for (let i = 0; i < 12; i++)
    writeMemoryDiagnostic(dir, { ...f.logs[0], time: 100000 + i });
  assert.equal(
    fs.readdirSync(dir).filter((f) => f.endsWith(".json")).length,
    8,
  );
  assert.equal(fs.readFileSync(path.join(dir, "keep.txt"), "utf8"), "keep");
  assert.throws(
    () =>
      writeMemoryDiagnostic(dir, {
        ...f.logs[0],
        diagnostics: "x".repeat(300 * 1024),
      }),
    /LIMIT/,
  );
  assert.equal(fs.readdirSync(dir).filter((f) => f.endsWith(".tmp")).length, 0);
});
test(
  "独立したネイティブ監視は指定アプリの子孫だけを計測し、stdin終了で停止",
  { timeout: 15000 },
  async (t) => {
    const core = path.resolve(
      process.env.NOVEL_TEST_CORE ||
        (process.platform === "win32"
          ? "target/release/novel-core.exe"
          : "target/release/novel-core"),
    );
    const owner = spawn(
      process.execPath,
      [
        "-e",
        "const {spawn}=require('node:child_process');const c=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore'});console.log(c.pid);process.on('SIGTERM',()=>{c.kill();process.exit()});setInterval(()=>{},1000)",
      ],
      {
        env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
        stdio: ["pipe", "pipe", "pipe"],
      },
    );
    let monitor, grandchild;
    t.after(() => {
      monitor?.kill();
      owner.kill();
      if (grandchild) {
        try {
          process.kill(grandchild);
        } catch {}
      }
    });
    const lines = createInterface({ input: owner.stdout });
    grandchild = Number((await once(lines, "line"))[0]);
    monitor = spawn(core, ["--memory-monitor", String(owner.pid)], {
      stdio: ["pipe", "pipe", "pipe"],
    });
    const frames = createInterface({ input: monitor.stdout });
    const [line] = await once(frames, "line");
    const sample = JSON.parse(line);
    assert.equal(sample.complete, true);
    assert.ok(
      sample.processes.some((p) => p.pid === owner.pid && p.residentBytes > 0),
    );
    assert.ok(sample.processes.some((p) => p.pid === grandchild));
    assert.ok(!sample.processes.some((p) => p.pid === process.pid));
    assert.equal(
      sample.totalBytes,
      sample.processes.reduce((sum, p) => sum + p.residentBytes, 0),
    );
    const exit = once(monitor, "exit");
    monitor.stdin.end();
    await exit;
  },
);

test("入力再開時に対処と再計測結果を同じ原因ログへ追記する", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "novel-memory-final-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const f = fixture({
    writeLog: async (incident) => writeMemoryDiagnostic(dir, incident),
    settled: (file, after, actions) =>
      finishMemoryDiagnostic(dir, file, after, actions),
  });
  f.guard.accept(f.sample());
  await f.guard.retry();
  const name = f.guard.getState().logFile;
  f.guard.accept(f.sample(100));
  f.guard.accept(f.sample(100));
  const log = JSON.parse(fs.readFileSync(path.join(dir, name), "utf8"));
  assert.equal(log.before.totalBytes, LIMIT);
  assert.equal(log.after.totalBytes, 100);
  assert.deepEqual(log.actions, ["cache"]);
  assert.equal(fs.readdirSync(dir).length, 1);
});

test("一括受信した次の低い計測でも、上限に達した最初の値を原因ログに残す", async () => {
  const f = fixture();
  f.guard.accept(f.sample());
  f.guard.accept(f.sample(100));
  await f.guard.retry();
  assert.equal(f.logs[0].before.totalBytes, LIMIT);
});
