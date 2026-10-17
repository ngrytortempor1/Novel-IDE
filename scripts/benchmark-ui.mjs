import { _electron as electron, expect } from "@playwright/test";
import { spawn, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createInterface } from "node:readline";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
const inputSamples = Number(process.env.NOVEL_BENCHMARK_INPUT_SAMPLES || 50);
if (!Number.isSafeInteger(inputSamples) || inputSamples < 12 || inputSamples > 500)
  throw new Error("Input samples must be an integer from 12 to 500");
const root = fs.mkdtempSync(path.join(os.tmpdir(), "novel-benchmark-"));
const workspace = path.join(root, "workspace");
const output = process.argv[2] || "docs/quality/benchmark-ui-current.json";
// Each query has its own line, so old results cannot satisfy the next sample.
const queries = [..."あいうえおかきくけこさしすせそたちつてと"].map(
  (letter) => `検索確認${letter}終`,
);
const sceneContent = queries
  .map((query) => query + "あいうえおかきくけこ".repeat(10).slice(query.length))
  .join("\n");
const binary = path.resolve(
  "target/release",
  process.platform === "win32" ? "novel-core.exe" : "novel-core",
);
const tools = path.resolve(
  process.platform === "win32" ? "resources/platforms/win32-x64" : "resources",
);
const core = spawn(binary, [workspace, tools], {
  env: { ...process.env, NOVEL_RPC_TOKEN: "benchmark" },
  stdio: ["pipe", "pipe", "ignore"],
});
const coreClosed = new Promise((resolve) => core.once("close", resolve));
const waiting = new Map();
let count = 0;
let desktop;
createInterface({ input: core.stdout }).on("line", (line) => {
  const r = JSON.parse(line),
    p = waiting.get(r.id);
  if (!p) return;
  waiting.delete(r.id);
  clearTimeout(p.timer);
  r.error ? p.reject(new Error(r.error.message)) : p.resolve(r.result);
});
function rejectPending(error) {
  for (const p of waiting.values()) {
    clearTimeout(p.timer);
    p.reject(error);
  }
  waiting.clear();
}
core.on("error", rejectPending);
core.on("exit", () => rejectPending(new Error("Benchmark seed Core exited")));
function rpc(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = String(count++);
    const timer = setTimeout(() => {
      waiting.delete(id);
      reject(new Error(`Benchmark seed timeout: ${method}`));
    }, 30000);
    waiting.set(id, { resolve, reject, timer });
    core.stdin.write(
      JSON.stringify({
        id,
        api_version: "1.0",
        actor: "ui",
        token: "benchmark",
        method,
        params,
      }) + "\n",
    );
  });
}
async function stopCore() {
  if (core.exitCode === null && core.signalCode === null) core.kill();
  await coreClosed;
}
try {
  const project = await rpc("project.create", { name: "100万字検証" });
  let first;
  for (let i = 0; i < 500; i++) {
    const n = await rpc("node.create", {
      project_id: project.id,
      title: `場面${i}`,
      kind: "scene",
      content: sceneContent,
    });
    first ||= n;
  }
  await rpc("settings.set", {
    active_project: project.id,
    tabs: [{ id: first.id, project_id: project.id }],
    active: first.id,
    aiVisible: false,
    bottom: false,
    panel: "explorer",
  });
  // Settings must be flushed and Windows handles closed before opening the GUI.
  await stopCore();
  const startups = [],
    inputTimes = [],
    searchTimes = [],
    renderedSearchTimes = [];
  const pageErrors = [];
  let uiEnvironment;
  for (let i = 0; i < 5; i++) {
    const start = performance.now();
    desktop = await electron.launch({
      args: process.env.NOVEL_TEST_EXECUTABLE
        ? ["--disable-gpu"]
        : [".", "--disable-gpu"],
      executablePath: process.env.NOVEL_TEST_EXECUTABLE,
      env: {
        ...process.env,
        DISPLAY: process.env.DISPLAY || ":99",
        NOVEL_WORKSPACE: workspace,
        NOVEL_USER_DATA: path.join(root, "user"),
      },
    });
    const page = await desktop.firstWindow();
    page.on("pageerror", (error) =>
      pageErrors.push(error.stack || error.message),
    );
    await page
      .locator(".editor-pane .monaco-editor textarea.inputarea")
      .waitFor();
    await expect(page.getByLabel("作品を切替")).toHaveValue(project.id);
    startups.push(performance.now() - start);
    if (i === 4) {
      await page
        .locator(".editor-pane .monaco-editor textarea.inputarea")
        .focus();
      const session = await page.context().newCDPSession(page);
      const profileInput = process.env.NOVEL_BENCHMARK_PROFILE === "1";
      const traceInput = process.env.NOVEL_BENCHMARK_TRACE === "1";
      const traceEvents = [];
      const traceCounts = new Map();
      let traceEventCount = 0;
      const traceDone = traceInput
        ? new Promise((resolve) => {
            session.on("Tracing.dataCollected", ({ value }) => {
              traceEventCount += value.length;
              for (const event of value)
                traceCounts.set(
                  event.name,
                  (traceCounts.get(event.name) || 0) + 1,
                );
              const available = Math.max(0, 50000 - traceEvents.length);
              if (available) traceEvents.push(...value.slice(0, available));
            });
            session.once("Tracing.tracingComplete", resolve);
          })
        : undefined;
      if (traceInput)
        await session.send("Tracing.start", {
          categories: "devtools.timeline,blink,cc,accessibility,input",
          transferMode: "ReportEvents",
        });
      if (profileInput) {
        await session.send("Profiler.enable");
        await session.send("Profiler.start");
        await page.evaluate(() => {
          window.__novelInputLongTasks = [];
          window.__novelInputObserver = new PerformanceObserver((list) => {
            window.__novelInputLongTasks.push(
              ...list.getEntries().map((e) => ({
                name: e.name,
                start: e.startTime,
                duration: e.duration,
              })),
            );
          });
          window.__novelInputObserver.observe({ entryTypes: ["longtask"] });
        });
      }
      await page.keyboard.press("Control+End");
      for (let n = 0; n < inputSamples; n++) {
        const begin = performance.now();
        await session.send("Input.insertText", { text: "字" });
        await page.evaluate(
          () =>
            new Promise((resolve) =>
              requestAnimationFrame(() => resolve(null)),
            ),
        );
        inputTimes.push(performance.now() - begin);
      }
      if (profileInput) {
        const { profile } = await session.send("Profiler.stop");
        const longTasks = await page.evaluate(() => {
          window.__novelInputObserver.disconnect();
          return window.__novelInputLongTasks;
        });
        fs.writeFileSync(
          output.replace(/\.json$/, "-input-profile.json"),
          JSON.stringify({
            purpose:
              "Diagnose input stalls; original timing and gates unchanged",
            profile,
            renderer_long_tasks: longTasks,
            input_to_next_frame_ms: inputTimes,
          }),
        );
      }
      if (traceInput) {
        await session.send("Tracing.end");
        await traceDone;
        fs.writeFileSync(
          output.replace(/\.json$/, "-input-trace.json"),
          JSON.stringify({
            purpose:
              "Diagnose native input/render stalls; original gates unchanged",
            traceEvents,
            trace_event_count: traceEventCount,
            trace_event_counts: Object.fromEntries(traceCounts),
            trace_events_truncated: traceEventCount > traceEvents.length,
            input_to_next_frame_ms: inputTimes,
          }),
        );
      }
      await expect(page.locator(".saved-state")).toHaveText("✓ 保存済み", {
        timeout: 10000,
      });
      const saved = await page.evaluate(
        ({ projectId, nodeId }) =>
          window.novel.call("document.read", {
            project_id: projectId,
            node_id: nodeId,
          }),
        { projectId: project.id, nodeId: first.id },
      );
      if (saved.content !== sceneContent + "字".repeat(inputSamples))
        throw new Error(
          `Benchmark input mismatch: length=${saved.content.length}, head=${saved.content.slice(0, 12)}, tail=${saved.content.slice(-12)}`,
        );
      for (let n = 0; n < 20; n++) {
        const begin = performance.now();
        const hits = await page.evaluate(
          ({ projectId, query }) =>
            window.novel.call("search", {
              project_id: projectId,
              query,
            }),
          { projectId: project.id, query: queries[n] },
        );
        searchTimes.push(performance.now() - begin);
        if (
          hits.length !== 500 ||
          hits.some(
            (hit) => hit.line !== n + 1 || !hit.preview.includes(queries[n]),
          ) ||
          new Set(hits.map((hit) => hit.node_id)).size !== 500
        )
          throw new Error(
            `Expected 500 search results, received ${hits.length}`,
          );
      }
      await page.getByRole("button", { name: "検索", exact: true }).click();
      const searchBox = page.getByRole("textbox", { name: "全文検索" });
      for (const [index, query] of queries.entries()) {
        await page.evaluate(
          ({ query, line }) => {
            const input = document.querySelector(
              'input[aria-label="全文検索"]',
            );
            const panel = input.closest(".panel-content");
            window.__novelBenchmarkSearch = new Promise((resolve, reject) => {
              let start,
                checking = false;
              const cleanup = () => {
                observer.disconnect();
                input.removeEventListener("input", onInput, true);
                clearTimeout(timer);
              };
              const ready = () => {
                const hits = [...panel.querySelectorAll(".search-hit")];
                if (
                  input.value !== query ||
                  panel.querySelector("p.muted")?.textContent !==
                    "500件の一致" ||
                  hits.length !== 500 ||
                  hits.some(
                    (hit) =>
                      !hit.querySelector("span")?.textContent.includes(query) ||
                      !hit
                        .querySelector("strong")
                        ?.textContent.endsWith(` : ${line}`),
                  )
                )
                  return false;
                const bounds = hits[0].getBoundingClientRect();
                return (
                  bounds.width > 0 &&
                  bounds.height > 0 &&
                  bounds.top < innerHeight &&
                  bounds.bottom > 0 &&
                  bounds.left < innerWidth &&
                  bounds.right > 0
                );
              };
              const check = () => {
                if (start === undefined || checking || !ready()) return;
                checking = true;
                // Two callbacks give Chromium a paint opportunity after the DOM commit.
                requestAnimationFrame(() =>
                  requestAnimationFrame(() => {
                    checking = false;
                    if (!ready()) return;
                    cleanup();
                    resolve(performance.now() - start);
                  }),
                );
              };
              const observer = new MutationObserver(check);
              const onInput = () => {
                if (input.value === query && start === undefined) {
                  start = performance.now();
                  check();
                }
              };
              const timer = setTimeout(() => {
                cleanup();
                reject(new Error(`Search results did not render: ${query}`));
              }, 10000);
              observer.observe(panel, {
                childList: true,
                subtree: true,
                characterData: true,
              });
              input.addEventListener("input", onInput, true);
            });
          },
          { query, line: index + 1 },
        );
        await searchBox.fill(query);
        renderedSearchTimes.push(
          await page.evaluate(() => window.__novelBenchmarkSearch),
        );
      }
      uiEnvironment = await page.evaluate(() => ({
        viewport: {
          width: innerWidth,
          height: innerHeight,
          dpi: devicePixelRatio,
        },
      }));
      uiEnvironment.versions = await desktop.evaluate(({ app }) => ({
        application: app.getVersion(),
        electron: process.versions.electron,
        node: process.versions.node,
        chrome: process.versions.chrome,
      }));
      fs.mkdirSync(path.dirname(output), { recursive: true });
      await page.screenshot({ path: output.replace(/\.json$/, "") + ".png" });
      await session.detach();
    }
    await desktop.close();
    desktop = undefined;
  }
  const p95 = (a) =>
    [...a].sort((a, b) => a - b)[Math.ceil(a.length * 0.95) - 1];
  const sha = (p) =>
    createHash("sha256").update(fs.readFileSync(p)).digest("hex");
  const data = {
    measured_at: new Date().toISOString(),
    source_base_commit: execFileSync("git", ["rev-parse", "HEAD"], {
      encoding: "utf8",
    }).trim(),
    application_version: uiEnvironment.versions.application,
    source_tree_version: JSON.parse(fs.readFileSync("package.json")).version,
    benchmark_script_sha256: sha("scripts/benchmark-ui.mjs"),
    packaged: Boolean(process.env.NOVEL_TEST_EXECUTABLE),
    core_sha256: sha(binary),
    running_core_sha256: sha(
      process.env.NOVEL_TEST_EXECUTABLE
        ? path.join(
            path.dirname(process.env.NOVEL_TEST_EXECUTABLE),
            "resources/bin",
            path.basename(binary),
          )
        : binary,
    ),
    packaged_app_asar_sha256: process.env.NOVEL_TEST_EXECUTABLE
      ? sha(
          path.join(
            path.dirname(process.env.NOVEL_TEST_EXECUTABLE),
            "resources/app.asar",
          ),
        )
      : undefined,
    environment: {
      os: os.type(),
      release: os.release(),
      arch: os.arch(),
      cpu: os.cpus()[0]?.model,
      logical_processors: os.cpus().length,
      total_ram_bytes: os.totalmem(),
      ...uiEnvironment,
      gpu_disabled: true,
    },
    baseline_machine_acceptance:
      process.env.NOVEL_BENCHMARK_MACHINE_ROLE ||
      "not_run; development machine is not a declared reference machine",
    methodology:
      "Five repeated launches after fixture creation; OS cache is not cleared. Input timing includes CDP/Playwright round-trip to the next animation frame. IPC search and rendered search are measured separately with 20 distinct queries. Rendered search starts at the input event and includes the 250ms debounce, Core IPC, all 500 matching result DOM nodes, visibility of the first result and two animation frames after commit. Animation frames provide a paint opportunity, not a physical-display timestamp. No Microsoft IME input or long-duration soak is measured.",
  };
  data.ui_dataset =
    `500 scenes / 1,000,000 Japanese characters plus 9,500 line breaks; ${inputSamples} typed characters added`;
  data.scene_characters = sceneContent.length;
  data.japanese_characters_before_input =
    sceneContent.replaceAll("\n", "").length * 500;
  data.warm_start_ms = startups.map((n) => Math.round(n));
  data.warm_start_p95_ms = Math.round(p95(startups));
  data.input_to_next_frame_p95_ms = Number(p95(inputTimes).toFixed(2));
  data.input_samples = inputSamples;
  data.search_samples = 20;
  data.search_p95_ms = Number(p95(searchTimes).toFixed(2));
  data.search_input_to_render_p95_ms = Number(
    p95(renderedSearchTimes).toFixed(2),
  );
  data.input_to_next_frame_ms = inputTimes;
  data.search_ms = searchTimes;
  data.search_input_to_render_ms = renderedSearchTimes;
  data.search_queries = queries;
  data.page_errors = pageErrors;
  fs.writeFileSync(output, JSON.stringify(data, null, 2) + "\n");
  console.log(
    JSON.stringify({
      output,
      warm_start_p95_ms: data.warm_start_p95_ms,
      input_p95_ms: data.input_to_next_frame_p95_ms,
      search_p95_ms: data.search_p95_ms,
      search_input_to_render_p95_ms: data.search_input_to_render_p95_ms,
    }),
  );
  if (
    data.warm_start_p95_ms >= 5000 ||
    data.input_to_next_frame_p95_ms >= 50 ||
    data.search_p95_ms >= 2000 ||
    data.search_input_to_render_p95_ms >= 2000 ||
    pageErrors.length > 0
  )
    process.exitCode = 1;
} finally {
  if (desktop) await desktop.close();
  await stopCore();
  const resolved = path.resolve(root);
  if (path.dirname(resolved) !== path.resolve(os.tmpdir()) || !path.basename(resolved).startsWith("novel-benchmark-"))
    throw Error("Unsafe benchmark cleanup");
  await fs.promises.rm(resolved, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 50,
  });
}
