import { _electron as electron } from "playwright";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
const root = fs.mkdtempSync(path.join(os.tmpdir(), "novel-benchmark-"));
const workspace = path.join(root, "workspace");
const core = spawn(
  "target/release/novel-core",
  [workspace, path.resolve("resources")],
  {
    env: { ...process.env, NOVEL_RPC_TOKEN: "benchmark" },
    stdio: ["pipe", "pipe", "ignore"],
  },
);
const waiting = new Map();
let count = 0;
createInterface({ input: core.stdout }).on("line", (line) => {
  const r = JSON.parse(line),
    p = waiting.get(r.id);
  waiting.delete(r.id);
  r.error ? p.reject(new Error(r.error.message)) : p.resolve(r.result);
});
function rpc(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = String(count++);
    waiting.set(id, { resolve, reject });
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
  core.kill();
  const startups = [],
    inputTimes = [];
  let desktop;
  for (let i = 0; i < 5; i++) {
    const start = performance.now();
    desktop = await electron.launch({
      args: [".", "--disable-gpu"],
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
    startups.push(performance.now() - start);
    if (i === 4) {
      await page
        .locator(".editor-pane .monaco-editor textarea.inputarea")
        .focus();
      const session = await page.context().newCDPSession(page);
      await session.send("Input.dispatchKeyEvent", {
        type: "keyDown",
        key: "End",
        code: "End",
        modifiers: 2,
      });
      await session.send("Input.dispatchKeyEvent", {
        type: "keyUp",
        key: "End",
        code: "End",
        modifiers: 2,
      });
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
      await page.screenshot({ path: "docs/benchmark-ui.png" });
      await session.detach();
    }
    await desktop.close();
  }
  const p95 = (a) =>
    [...a].sort((a, b) => a - b)[Math.ceil(a.length * 0.95) - 1];
  const data = JSON.parse(fs.readFileSync("docs/benchmark.json"));
  data.ui_dataset = "500 scenes / 1,000,000 Japanese characters";
  data.warm_start_ms = startups.map((n) => Math.round(n));
  data.warm_start_p95_ms = Math.round(p95(startups));
  data.input_to_next_frame_p95_ms = Number(p95(inputTimes).toFixed(2));
  data.input_samples = 50;
  data.ui_environment = "Electron 38.2.0, Linux x64, Xvfb, GPU disabled";
  fs.writeFileSync("docs/benchmark.json", JSON.stringify(data, null, 2) + "\n");
  console.log(JSON.stringify(data));
  if (data.warm_start_p95_ms >= 5000 || data.input_to_next_frame_p95_ms >= 50)
    process.exitCode = 1;
} finally {
  core.kill();
  fs.rmSync(root, { recursive: true, force: true });
}
