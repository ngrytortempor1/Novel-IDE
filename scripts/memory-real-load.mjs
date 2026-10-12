import { _electron as electron, expect } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";

// Opt-in acceptance experiment. Native RSS frames and guard thresholds are
// untouched. Test-owned, page-touched Main buffers supply a bounded real load.
if (!process.argv.includes("--run")) throw new Error("Explicit --run required");
if (process.platform !== "win32")
  throw new Error("This experiment targets native Windows");
if (os.totalmem() < 24 * 1024 ** 3 || os.freemem() < 12 * 1024 ** 3)
  throw new Error(
    "Real-load experiment requires >=24GiB RAM and >=12GiB available",
  );
const output =
  process.argv.find((a) => a.endsWith(".json")) ||
  "docs/quality/memory-real-load.json";
const root = fs.mkdtempSync(path.join(os.tmpdir(), "novel-real-rss-"));
const chunk = 256 * 1024 ** 2;
const report = {
  version: JSON.parse(fs.readFileSync("package.json", "utf8")).version,
  experiment: "bounded native RSS load, no frame or threshold injection",
  os: {
    platform: os.platform(),
    release: os.release(),
    cpu: os.cpus()[0].model,
    total_ram_bytes: os.totalmem(),
    available_before_bytes: os.freemem(),
  },
  allocation: {
    process: "Electron Main",
    chunk_bytes: chunk,
    max_bytes: 4 * 1024 ** 3,
    storage: "test-owned Buffers, each byte filled",
    release: "explicitly clear test buffers and request GC",
  },
  source_commit: process.env.NOVEL_VALIDATION_COMMIT || null,
  source_core_sha256: createHash("sha256")
    .update(fs.readFileSync("target/release/novel-core.exe"))
    .digest("hex"),
  samples: [],
  renderer_errors: [],
  checks: {},
  limits: [
    "Artificial Main allocations, not ordinary manuscript/cache growth or a long soak",
    "Cleanup cannot free held test buffers; experiment explicitly releases them",
    "Saved text and Undo/Redo are exercised; unsaved/IME preservation has separate tests",
    "Real Microsoft IME and reference-machine performance are separate acceptance gates",
  ],
};
let desktop, page;
const system = (action, params = {}) =>
  page.evaluate(({ action, params }) => window.novel.system(action, params), {
    action,
    params,
  });
const call = (method, params = {}) =>
  page.evaluate(({ method, params }) => window.novel.call(method, params), {
    method,
    params,
  });
function record(state, stage) {
  const s = state.sample;
  if (!s || report.samples.at(-1)?.time === s.time) return;
  report.samples.push({
    stage,
    time: s.time,
    complete: s.complete,
    total_bytes: s.totalBytes,
    phase: state.phase,
    locked: state.locked,
    processes: s.processes.map((p) => ({
      role: p.role,
      resident_bytes: p.residentBytes,
    })),
  });
}
async function nextSample(previous, stage) {
  let state;
  await expect
    .poll(
      async () => {
        state = await system("memory.status");
        return state.sample?.complete && state.sample.time > previous;
      },
      { timeout: 10000, intervals: [100] },
    )
    .toBe(true);
  record(state, stage);
  return state;
}
async function releaseBuffers() {
  if (!desktop) return;
  await desktop.evaluate(() => {
    globalThis.__novelRealRSSBuffers = [];
    const proc = globalThis.process;
    proc.getBuiltinModule("v8").setFlagsFromString("--expose-gc");
    proc.getBuiltinModule("vm").runInNewContext("gc")();
  });
}
try {
  desktop = await electron.launch({
    executablePath: process.env.NOVEL_TEST_EXECUTABLE,
    args: process.env.NOVEL_TEST_EXECUTABLE
      ? ["--disable-gpu"]
      : [".", "--disable-gpu"],
    env: {
      ...process.env,
      NOVEL_WORKSPACE: path.join(root, "workspace"),
      NOVEL_USER_DATA: path.join(root, "user"),
    },
  });
  page = await desktop.firstWindow();
  page.on("pageerror", (e) => report.renderer_errors.push(e.message));
  await page.getByRole("button", { name: "新しい作品をはじめる" }).click();
  await page.getByLabel("作品名").fill("実RSS・人工検査");
  await page.getByRole("button", { name: "作品を作成", exact: true }).click();
  const project = (await call("workspace.list"))[0].id;
  await page.getByRole("button", { name: "シーンを追加", exact: true }).click();
  await page.getByLabel("タイトル", { exact: true }).fill("保持する人工原稿");
  await page.getByRole("button", { name: "追加", exact: true }).click();
  await expect(
    page.getByRole("tab", { name: "保持する人工原稿" }),
  ).toBeVisible();
  const scene = (
    await call("project.structure", { project_id: project })
  ).nodes.find((n) => n.kind === "scene");
  const manuscript = path.join(root, "workspace/projects", project, scene.path);
  const care = await system("self-care.status");
  await system("self-care.configure", { ...care.config, enabled: false });
  await page.locator(".editor-pane textarea.inputarea").first().focus();
  await page.keyboard.insertText("保存した人工原稿。𠮷野とé。");
  await page.keyboard.press("Control+s");
  await expect(page.locator(".saved-state")).toHaveText("✓ 保存済み");
  const firstSaved = fs.readFileSync(manuscript, "utf8");
  await page.keyboard.press("Control+End");
  await page.keyboard.insertText(" 保持する人工追記。");
  await page.keyboard.press("Control+s");
  await expect(page.locator(".saved-state")).toHaveText("✓ 保存済み");
  const saved = fs.readFileSync(manuscript, "utf8");
  expect(saved).toBe(firstSaved + " 保持する人工追記。");
  let state = await nextSample(0, "baseline");
  expect(state.limitBytes).toBe(4294967296);
  expect(state.resumeBytes).toBe(3758096384);
  let allocated = 0;
  while (!state.locked && allocated < report.allocation.max_bytes) {
    if (os.freemem() < 8 * 1024 ** 3)
      throw new Error("Available RAM fell below 8GiB");
    await desktop.evaluate((_, bytes) => {
      const B = globalThis.process.getBuiltinModule("buffer").Buffer;
      (globalThis.__novelRealRSSBuffers ||= []).push(B.alloc(bytes, 0x5a));
    }, chunk);
    allocated += chunk;
    state = await nextSample(state.sample.time, "allocating");
  }
  report.allocation.actual_bytes = allocated;
  expect(state.locked).toBe(true);
  expect(state.sample.totalBytes).toBeGreaterThanOrEqual(state.limitBytes);
  const panel = page.getByRole("alertdialog", {
    name: "メモリ上限による入力停止",
  });
  await expect(panel).toBeVisible();
  await expect
    .poll(async () => (await system("memory.status")).phase, { timeout: 10000 })
    .toBe("blocked");
  state = await system("memory.status");
  const log = fs.readFileSync(
    path.join(root, "user/memory-diagnostics", state.logFile),
    "utf8",
  );
  const incident = JSON.parse(log);
  expect(incident.before.totalBytes).toBeGreaterThanOrEqual(state.limitBytes);
  expect(incident.before.complete).toBe(true);
  expect(state.actions.length).toBeGreaterThan(0);
  for (const value of [firstSaved, "保持する人工追記", "実RSS・人工検査", root])
    expect(log).not.toContain(value);
  expect(fs.readFileSync(manuscript, "utf8")).toBe(saved);
  await expect(
    call("project.create", { name: "停止中は拒否する" }),
  ).rejects.toThrow(/MEMORY_LIMIT/);
  const body = await page.locator(".view-lines").first().innerText();
  await page.keyboard.insertText("停止中の入力");
  expect(await page.locator(".view-lines").first().innerText()).toBe(body);
  fs.mkdirSync(path.dirname(output), { recursive: true });
  await panel.screenshot({ path: output.replace(/\.json$/, ".png") });
  report.checks = {
    real_native_threshold: true,
    incident_log_exists_after_cleanup: true,
    incident_log_excludes_manuscript: true,
    saved_manuscript_unchanged: true,
    mutation_rpc_refused_while_locked: true,
    visible_text_unchanged_by_input: true,
    cleanup_actions: state.actions,
  };
  await releaseBuffers();
  let cursor = state.sample.time;
  const low = [];
  for (let i = 0; i < 20; i++) {
    state = await nextSample(cursor, "after_explicit_release");
    cursor = state.sample.time;
    if (state.sample.totalBytes <= state.resumeBytes)
      low.push({ time: cursor, locked: state.locked });
    else low.length = 0;
    if (!state.locked) break;
  }
  expect(state.locked).toBe(false);
  expect(low.length).toBeGreaterThanOrEqual(2);
  expect(low[0].locked).toBe(true);
  report.checks.complete_low_samples_before_resume = low;
  await expect(panel).toHaveCount(0);
  await page.locator(".editor-pane textarea.inputarea").first().focus();
  await page.keyboard.press("Control+z");
  await expect(page.locator(".view-lines").first()).not.toContainText(
    "保持する人工追記",
  );
  report.checks.undo_after_resume = true;
  await page.keyboard.press("Control+y");
  await expect(page.locator(".view-lines").first()).toContainText(
    "保持する人工追記",
  );
  await page.keyboard.press("Control+s");
  await expect(page.locator(".saved-state")).toHaveText("✓ 保存済み");
  expect(fs.readFileSync(manuscript, "utf8")).toBe(saved);
  report.checks.redo_and_save_after_resume = true;
  expect(report.renderer_errors).toEqual([]);
  report.status = "passed";
  report.available_after_bytes = os.freemem();
} catch (e) {
  report.status = "failed";
  report.failure = String(e).replaceAll(root, "[isolated test directory]");
  throw e;
} finally {
  await releaseBuffers().catch(() => {});
  await desktop?.close().catch(() => {});
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, JSON.stringify(report, null, 2) + "\n");
  await fs.promises.rm(root, {
    recursive: true,
    force: true,
    maxRetries: 10,
    retryDelay: 150,
  });
}
console.log(
  JSON.stringify({
    status: report.status,
    allocation: report.allocation.actual_bytes,
    peak_native_rss: Math.max(...report.samples.map((s) => s.total_bytes)),
    samples: report.samples.length,
  }),
);
