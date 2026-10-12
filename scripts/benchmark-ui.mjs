import { _electron as electron, expect } from "@playwright/test";
import { spawn, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createInterface } from "node:readline";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
const root = fs.mkdtempSync(path.join(os.tmpdir(), "novel-benchmark-"));
const workspace = path.join(root, "workspace");
const output = process.argv[2] || "docs/quality/benchmark-ui-current.json";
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
      content: "あいうえおかきくけこ".repeat(200),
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
    searchTimes = [];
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
      await page.keyboard.press("Control+End");
      for (let n = 0; n < 50; n++) {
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
      if (
        saved.content !==
        "あいうえおかきくけこ".repeat(200) + "字".repeat(50)
      )
        throw new Error(
          `Benchmark input mismatch: length=${saved.content.length}, head=${saved.content.slice(0, 12)}, tail=${saved.content.slice(-12)}`,
        );
      for (let n = 0; n < 20; n++) {
        const begin = performance.now();
        const hits = await page.evaluate(
          (projectId) =>
            window.novel.call("search", {
              project_id: projectId,
              query: "あいうえお",
            }),
          project.id,
        );
        searchTimes.push(performance.now() - begin);
        if (hits.length !== 500)
          throw new Error(
            `Expected 500 search results, received ${hits.length}`,
          );
      }
      uiEnvironment = await page.evaluate(() => ({
        viewport: {
          width: innerWidth,
          height: innerHeight,
          dpi: devicePixelRatio,
        },
      }));
      uiEnvironment.versions = await desktop.evaluate(() => ({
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
    application_version: JSON.parse(fs.readFileSync("package.json")).version,
    benchmark_script_sha256: sha("scripts/benchmark-ui.mjs"),
    packaged: Boolean(process.env.NOVEL_TEST_EXECUTABLE),
    core_sha256: sha(binary),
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
      "not_run; development machine is not a declared reference machine",
    methodology:
      "Five repeated launches after fixture creation; OS cache is not cleared. Input timing includes CDP/Playwright round-trip to the next animation frame; search timing includes UI-to-Core IPC, not search-result rendering. No Microsoft IME input or long-duration soak is measured.",
  };
  data.ui_dataset = "500 scenes / 1,000,000 Japanese characters";
  data.warm_start_ms = startups.map((n) => Math.round(n));
  data.warm_start_p95_ms = Math.round(p95(startups));
  data.input_to_next_frame_p95_ms = Number(p95(inputTimes).toFixed(2));
  data.input_samples = 50;
  data.search_samples = 20;
  data.search_p95_ms = Number(p95(searchTimes).toFixed(2));
  data.input_to_next_frame_ms = inputTimes;
  data.search_ms = searchTimes;
  fs.writeFileSync(output, JSON.stringify(data, null, 2) + "\n");
  console.log(
    JSON.stringify({
      output,
      warm_start_p95_ms: data.warm_start_p95_ms,
      input_p95_ms: data.input_to_next_frame_p95_ms,
      search_p95_ms: data.search_p95_ms,
    }),
  );
  if (
    data.warm_start_p95_ms >= 5000 ||
    data.input_to_next_frame_p95_ms >= 50 ||
    data.search_p95_ms >= 2000
  )
    process.exitCode = 1;
} finally {
  if (desktop) await desktop.close();
  await stopCore();
  await fs.promises.rm(root, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 50,
  });
}
