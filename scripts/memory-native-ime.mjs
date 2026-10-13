import { _electron as electron, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// The controller never generates composition events or injects memory frames.
// Native Windows keyboard input must be supplied separately while it waits.
const args = process.argv.slice(2);
const probeOnly = args.includes("--probe-ime");
if (!args.includes("--run")) throw new Error("Explicit --run required");
if (
  args.some(
    (a) => a !== "--run" && a !== "--probe-ime" && !a.startsWith("--output="),
  )
)
  throw new Error("Use --run --output=fresh-report.json");
if (
  process.platform !== "win32" ||
  os.totalmem() < 24 * 1024 ** 3 ||
  os.freemem() < 12 * 1024 ** 3
)
  throw new Error("Native Windows, >=24GiB RAM and >=12GiB available required");
const output = path.resolve(
  args.find((a) => a.startsWith("--output="))?.slice(9) ||
    `.native-ime-rss/report-${Date.now()}.json`,
);
if (!output.endsWith(".json"))
  throw new Error("Report output must end in .json");
if (fs.existsSync(output))
  throw new Error("Choose a fresh report; prior evidence is immutable");
const root = fs.mkdtempSync(path.join(os.tmpdir(), "novel-native-ime-rss-"));
const control = path.join(root, "control.json");
const baseline = "保存済みの人工原稿。𠮷野と結合文字é、絵文字🐈。\r\n";
const suffix = "テスト";
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const report = {
  application_version: JSON.parse(fs.readFileSync("package.json", "utf8"))
    .version,
  source_base_commit: execFileSync("git", ["rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim(),
  controller_script_sha256: sha(
    fs.readFileSync("scripts/memory-native-ime.mjs"),
  ),
  status: "starting",
  started_at: new Date().toISOString(),
  fixture_root: root,
  control_file: control,
  runner_pid: process.pid,
  environment: {
    os: os.type(),
    release: os.release(),
    cpu: os.cpus()[0]?.model.trim(),
    ram_bytes: os.totalmem(),
    initial_available_bytes: os.freemem(),
    gpu_disabled: true,
  },
  methodology:
    "Native composition through Windows SendInput, observed trusted browser events and OS candidate UI; bounded page-touched Main Buffers; unchanged native monitor and 4GiB/3.5GiB thresholds",
  expected_suffix: suffix,
  experiment: probeOnly
    ? "IME event provenance probe; no RSS load and no acceptance claim"
    : "combined native IME and real RSS load",
  allocation: {
    chunk_bytes: 256 * 1024 ** 2,
    max_bytes: 4 * 1024 ** 3,
    actual_bytes: 0,
    release: "Explicit release of test-owned Main Buffers",
  },
  samples: [],
  commands: [],
  renderer_errors: [],
  checks: {},
  limits: [
    "One Windows machine and installed Microsoft IME profile, synthetic short CRLF manuscript",
    "Bounded artificial buffers, not an OS allocation limit or ordinary growth",
    "DOM event evidence is supplemented by native screenshots; no injected CompositionEvent is accepted",
  ],
};
let desktop, page, manuscript, projectId, nodeId;
class ProbeComplete extends Error {}
const checkpoint = () => {
  fs.mkdirSync(path.dirname(output), { recursive: true });
  const pending = output + ".pending";
  fs.writeFileSync(pending, JSON.stringify(report, null, 2) + "\n");
  fs.renameSync(pending, output);
};
const call = (method, params = {}) =>
  page.evaluate(({ method, params }) => window.novel.call(method, params), {
    method,
    params,
  });
const system = (action, params = {}) =>
  page.evaluate(({ action, params }) => window.novel.system(action, params), {
    action,
    params,
  });
const ime = () => page.evaluate(() => window.__nativeIMEObservation);
async function waitCommand(command) {
  report.status = `waiting_for_${command}`;
  checkpoint();
  console.log(
    JSON.stringify({ phase: report.status, control_file: control, output }),
  );
  const deadline = Date.now() + 15 * 60_000;
  while (Date.now() < deadline) {
    if (fs.existsSync(control)) {
      let value;
      try {
        value = JSON.parse(fs.readFileSync(control, "utf8"));
      } catch {}
      if (
        value?.command === command &&
        !report.commands.some((c) => c.id === value.id)
      ) {
        if (typeof value.id !== "string" || !value.id)
          throw new Error("A unique control id is required");
        report.commands.push({
          id: value.id,
          command,
          time: new Date().toISOString(),
        });
        return;
      }
    }
    if (page.isClosed())
      throw new Error("Native IME fixture window closed unexpectedly");
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Native operation timed out: ${command}`);
}
function record(state, stage) {
  const s = state.sample;
  if (!s || report.samples.at(-1)?.time === s.time) return;
  report.samples.push({
    stage,
    time: s.time,
    complete: s.complete,
    total_bytes: s.totalBytes,
    locked: state.locked,
    phase: state.phase,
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
    globalThis.__nativeIMEBuffers = [];
    const p = globalThis.process;
    p.getBuiltinModule("v8").setFlagsFromString("--expose-gc");
    p.getBuiltinModule("vm").runInNewContext("gc")();
  });
}
async function launch() {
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
  page.on("pageerror", (e) =>
    report.renderer_errors.push(e.stack || e.message),
  );
  report.app_main_pid = await desktop.evaluate(() => process.pid);
  report.runtime_versions = await desktop.evaluate(() => process.versions);
}
try {
  checkpoint();
  await launch();
  await expect(
    page.getByRole("button", { name: "新しい作品をはじめる" }),
  ).toBeVisible();
  const project = await call("project.create", {
    name: "実IMEと実4GiB・人工作品",
  });
  const node = await call("node.create", {
    project_id: project.id,
    title: "実IMEを保持する原稿",
    kind: "scene",
    content: baseline,
  });
  projectId = project.id;
  nodeId = node.id;
  manuscript = path.join(root, "workspace/projects", projectId, node.path);
  await call("settings.set", {
    active_project: projectId,
    tabs: [{ id: nodeId, project_id: projectId }],
    active: nodeId,
    aiVisible: false,
    bottom: false,
    theme: "dark",
    panel: "explorer",
  });
  const care = await system("self-care.status");
  await system("self-care.configure", { ...care.config, enabled: false });
  await page.reload();
  await expect(
    page.getByRole("tab", { name: "実IMEを保持する原稿" }),
  ).toBeVisible();
  await expect(page.locator(".editor-pane textarea.inputarea")).toBeAttached();
  await page.evaluate(() => {
    window.__nativeIMEObservation = {
      composing: false,
      events: [],
      script_composition_dispatches: [],
    };
    // Observe JS dispatch without altering any event or generating composition.
    // Chromium's native end uses ScopedEventQueue and keeps isTrusted=false.
    const originalDispatch = EventTarget.prototype.dispatchEvent;
    EventTarget.prototype.dispatchEvent = function (event) {
      if (event.type.startsWith("composition"))
        window.__nativeIMEObservation.script_composition_dispatches.push({
          type: event.type,
          time: performance.now(),
          stack: new Error("Script composition dispatch").stack,
        });
      return Reflect.apply(originalDispatch, this, [event]);
    };
    for (const type of [
      "compositionstart",
      "compositionupdate",
      "compositionend",
      "keydown",
      "focusin",
    ]) {
      document.addEventListener(
        type,
        (e) => {
          const o = window.__nativeIMEObservation;
          if (type === "compositionstart") o.composing = true;
          if (type === "compositionend") o.composing = false;
          o.events.push({
            type,
            time: performance.now(),
            trusted: e.isTrusted,
            data: e.data,
            key: e.key,
            code: e.code,
            keyCode: e.keyCode,
            origin_stack:
              type.startsWith("composition") && !e.isTrusted
                ? new Error("Untrusted composition event origin").stack
                : undefined,
            ctrl: e.ctrlKey,
            isComposing: e.isComposing,
            active_label: document.activeElement?.getAttribute("aria-label"),
          });
          o.events = o.events.slice(-200);
        },
        true,
      );
    }
  });
  report.project_id = projectId;
  report.node_id = nodeId;
  report.baseline_sha256 = sha(fs.readFileSync(manuscript));
  expect(fs.readFileSync(manuscript, "utf8")).toBe(baseline);
  report.packaged = Boolean(process.env.NOVEL_TEST_EXECUTABLE);
  if (process.env.NOVEL_TEST_EXECUTABLE) {
    const appRoot = path.dirname(process.env.NOVEL_TEST_EXECUTABLE);
    report.app_asar_sha256 = sha(
      fs.readFileSync(path.join(appRoot, "resources/app.asar")),
    );
    report.running_core_sha256 = sha(
      fs.readFileSync(path.join(appRoot, "resources/bin/novel-core.exe")),
    );
  }
  console.log(
    JSON.stringify({
      fixture_root: root,
      app_main_pid: report.app_main_pid,
      manuscript,
      expected_suffix: suffix,
    }),
  );
  if (probeOnly) {
    await waitCommand("probe");
    report.probe_ime = await ime();
    report.status = "probe_observed; not_an_acceptance_result";
    throw new ProbeComplete();
  }
  await waitCommand("load");
  report.before_load_ime = await ime();
  expect(report.before_load_ime.composing).toBe(true);
  expect(
    report.before_load_ime.events.some(
      (e) => e.type === "compositionstart" && e.trusted,
    ),
  ).toBe(true);
  expect(
    report.before_load_ime.events
      .filter((e) => e.type.startsWith("composition"))
      .every((e) => e.trusted),
  ).toBe(true);
  expect(fs.readFileSync(manuscript, "utf8")).toBe(baseline);
  report.checks.unconfirmed_text_not_saved = true;
  let state = await nextSample(0, "baseline");
  expect(state.limitBytes).toBe(4294967296);
  expect(state.resumeBytes).toBe(3758096384);
  report.status = "allocating_real_rss";
  checkpoint();
  while (
    !state.locked &&
    report.allocation.actual_bytes < report.allocation.max_bytes
  ) {
    if (os.freemem() < 8 * 1024 ** 3)
      throw new Error("Available RAM fell below 8GiB");
    await desktop.evaluate((_, bytes) => {
      const B = globalThis.process.getBuiltinModule("buffer").Buffer;
      (globalThis.__nativeIMEBuffers ||= []).push(B.alloc(bytes, 0x5a));
    }, report.allocation.chunk_bytes);
    report.allocation.actual_bytes += report.allocation.chunk_bytes;
    state = await nextSample(state.sample.time, "allocating");
  }
  expect(state.locked).toBe(true);
  expect(state.sample.totalBytes).toBeGreaterThanOrEqual(state.limitBytes);
  await expect
    .poll(async () => (await system("memory.status")).phase, { timeout: 10000 })
    .toBe("blocked");
  state = await system("memory.status");
  const incidentPath = path.join(
    root,
    "user/memory-diagnostics",
    state.logFile,
  );
  const incidentText = fs.readFileSync(incidentPath, "utf8");
  const incident = JSON.parse(incidentText);
  expect(incident.diagnostics.renderer.composing).toBe(true);
  expect(incident.before.complete).toBe(true);
  expect(incident.before.totalBytes).toBeGreaterThanOrEqual(state.limitBytes);
  expect(state.actions).toContain("IME・保存処理の完了まで画面の整理を延期");
  const strings = (value) =>
    typeof value === "string"
      ? [value]
      : value && typeof value === "object"
        ? Object.values(value).flatMap(strings)
        : [];
  const decodedLogStrings = strings(incident);
  for (const secret of [
    baseline,
    "保存済みの人工原稿",
    "𠮷野と結合文字é",
    "絵文字🐈",
    root,
  ])
    expect(decodedLogStrings.some((value) => value.includes(secret))).toBe(
      false,
    );
  expect(fs.readFileSync(manuscript, "utf8")).toBe(baseline);
  report.while_locked_ime = await ime();
  expect(report.while_locked_ime.composing).toBe(true);
  report.checks.real_threshold_with_pending_ime = true;
  report.checks.cleanup_deferred_during_pending_ime = true;
  report.checks.incident_excludes_manuscript_and_fixture_path = true;
  await expect(
    call("project.create", { name: "停止中は拒否" }),
  ).rejects.toThrow(/MEMORY_LIMIT/);
  report.checks.mutation_rejected_while_locked = true;
  await waitCommand("commit");
  report.after_commit_ime = await ime();
  expect(report.after_commit_ime.composing).toBe(false);
  expect(report.after_commit_ime.script_composition_dispatches).toEqual([]);
  const end = report.after_commit_ime.events.findLast(
    (e) => e.type === "compositionend" && e.data === suffix,
  );
  expect(end).toBeDefined();
  const nativeCommitKey = report.after_commit_ime.events.findLast(
    (e) =>
      e.type === "keydown" &&
      e.trusted &&
      e.isComposing &&
      e.keyCode === 229 &&
      e.time <= end.time &&
      end.time - e.time < 1000,
  );
  expect(nativeCommitKey).toBeDefined();
  expect(
    report.after_commit_ime.events.some(
      (e) =>
        e.type === "compositionupdate" &&
        e.trusted &&
        e.data === suffix &&
        e.time >= nativeCommitKey.time &&
        e.time <= end.time,
    ),
  ).toBe(true);
  report.commit_provenance = {
    end_is_trusted: end.trusted,
    native_commit_key: nativeCommitKey,
    script_composition_dispatches: 0,
    rationale:
      "Chromium152 native compositionend is queued without SetTrusted; validate trusted native key/update, OS UI and no JS composition dispatch instead",
    review: "docs/quality/native-0.4.4/ime-provenance-review.json",
  };
  await expect(page.locator(".view-lines").first()).toContainText(suffix);
  expect(fs.readFileSync(manuscript, "utf8")).toBe(baseline);
  report.checks.committed_text_retained_while_locked = true;
  await system("memory.retry");
  state = await system("memory.status");
  record(state, "committed_still_locked");
  expect(state.locked).toBe(true);
  expect(state.actions).toContain("未使用キャッシュとプレビューを解放");
  report.checks.cleanup_after_commit = true;
  await waitCommand("release");
  await releaseBuffers();
  const low = [];
  let cursor = state.sample.time;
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
  const keyCheckpoint = async () => (await ime()).events.at(-1)?.time || 0;
  const requireKey = async (after, key, keyCode) => {
    expect(
      (await ime()).events.some(
        (e) =>
          e.type === "keydown" &&
          e.time > after &&
          e.trusted &&
          e.ctrl &&
          e.key.toLowerCase() === key &&
          e.keyCode === keyCode,
      ),
    ).toBe(true);
  };
  const beforeSaved = await keyCheckpoint();
  await waitCommand("saved");
  await requireKey(beforeSaved, "s", 83);
  await expect
    .poll(() => fs.readFileSync(manuscript, "utf8"))
    .toBe(baseline + suffix);
  report.checks.saved_after_resume = true;
  const beforeUndo = await keyCheckpoint();
  await waitCommand("undo");
  await requireKey(beforeUndo, "z", 90);
  await requireKey(beforeUndo, "s", 83);
  await expect.poll(() => fs.readFileSync(manuscript, "utf8")).toBe(baseline);
  report.checks.native_undo_after_resume = true;
  const beforeRedo = await keyCheckpoint();
  await waitCommand("redo");
  await requireKey(beforeRedo, "y", 89);
  await requireKey(beforeRedo, "s", 83);
  await expect
    .poll(() => fs.readFileSync(manuscript, "utf8"))
    .toBe(baseline + suffix);
  report.checks.native_redo_after_resume = true;
  report.final_ime_events = (await ime()).events;
  expect(report.renderer_errors).toEqual([]);
  report.final_manuscript_sha256 = sha(fs.readFileSync(manuscript));
  await waitCommand("finish");
  await desktop.close();
  desktop = undefined;
  await launch();
  await expect(
    page.getByRole("tab", { name: "実IMEを保持する原稿" }),
  ).toBeVisible();
  await expect(page.locator(".view-lines").first()).toContainText(suffix);
  expect(sha(fs.readFileSync(manuscript))).toBe(report.final_manuscript_sha256);
  expect(fs.readFileSync(manuscript, "utf8")).toBe(baseline + suffix);
  report.checks.restart_unicode_crlf_hash = true;
  await page.screenshot({ path: output.replace(/\.json$/, "-restart.png") });
  report.status = "passed";
} catch (e) {
  if (!(e instanceof ProbeComplete)) {
    report.status = "failed";
    report.failure = e.stack || String(e);
    process.exitCode = 1;
    await page
      ?.screenshot({ path: output.replace(/\.json$/, "-failure.png") })
      .catch(() => {});
  }
} finally {
  await releaseBuffers().catch(() => {});
  await desktop?.close().catch(() => {});
  report.finished_at = new Date().toISOString();
  report.peak_native_rss_bytes = Math.max(
    0,
    ...report.samples.map((s) => s.total_bytes),
  );
  checkpoint();
  // Preserve this synthetic fixture and incident log for independent verification.
  console.log(
    JSON.stringify({
      status: report.status,
      output,
      fixture_root: root,
      peak_native_rss_bytes: report.peak_native_rss_bytes,
    }),
  );
}
