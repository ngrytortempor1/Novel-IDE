import { _electron as electron, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "novel-stability-"));
const workspace = path.join(root, "workspace");
const output = process.argv[2] || "docs/stability-after.json";
const core = spawn(
  path.resolve(
    "target/release",
    process.platform === "win32" ? "novel-core.exe" : "novel-core",
  ),
  [
    workspace,
    path.resolve(
      process.platform === "win32"
        ? "resources/platforms/win32-x64"
        : "resources",
    ),
  ],
  {
    env: { ...process.env, NOVEL_RPC_TOKEN: "stability" },
    stdio: ["pipe", "pipe", "ignore"],
  },
);
const pending = new Map();
let seq = 0,
  desktop;
createInterface({ input: core.stdout }).on("line", (line) => {
  const r = JSON.parse(line),
    p = pending.get(r.id);
  if (!p) return;
  pending.delete(r.id);
  clearTimeout(p.timer);
  r.error ? p.reject(new Error(r.error.message)) : p.resolve(r.result);
});
core.on("exit", () => {
  for (const p of pending.values()) {
    clearTimeout(p.timer);
    p.reject(new Error("Core exited"));
  }
  pending.clear();
});
function rpc(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = String(++seq);
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`Timeout: ${method}`));
    }, 30_000);
    pending.set(id, { resolve, reject, timer });
    core.stdin.write(
      JSON.stringify({
        id,
        api_version: "1.0",
        actor: "ui",
        token: "stability",
        method,
        params,
      }) + "\n",
    );
  });
}
try {
  const project = await rpc("project.create", { name: "繰り返し開閉の検証" });
  const documents = [];
  for (let i = 0; i < 40; i++) {
    const label = `負荷原稿${String(i).padStart(3, "0")}`;
    const line = `${label}　日本語と𠮷、結合文字éを含む本文。${"あいうえおかきくけこ".repeat(20)}\n`;
    const content = line
      .repeat(Math.ceil(131072 / line.length))
      .slice(0, 131072);
    documents.push(
      await rpc("node.create", {
        project_id: project.id,
        title: label,
        kind: "scene",
        content,
      }),
    );
  }
  await rpc("settings.set", {
    active_project: project.id,
    aiVisible: false,
    bottom: false,
  });
  await new Promise((resolve) => {
    core.once("exit", resolve);
    core.kill();
  });
  desktop = await electron.launch({
    args: process.env.NOVEL_TEST_EXECUTABLE
      ? ["--disable-gpu"]
      : [".", "--disable-gpu"],
    executablePath: process.env.NOVEL_TEST_EXECUTABLE,
    env: {
      ...process.env,
      NOVEL_WORKSPACE: workspace,
      NOVEL_USER_DATA: path.join(root, "user"),
    },
  });
  const page = await desktop.firstWindow();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await expect(page.getByLabel("作品を切替")).toHaveValue(project.id);
  const cdp = await page.context().newCDPSession(page);
  async function sample(step) {
    await page.waitForTimeout(250);
    await cdp.send("HeapProfiler.collectGarbage");
    const heap = await cdp.send("Runtime.getHeapUsage");
    const processes = await desktop.evaluate(({ app }) =>
      app.getAppMetrics().map((p) => ({
        type: p.type,
        working_set_kib: p.memory.workingSetSize,
      })),
    );
    return {
      step,
      js_heap_bytes: heap.usedSize,
      backing_storage_bytes: heap.backingStorageSize || 0,
      processes,
    };
  }
  async function open(document) {
    await page.keyboard.press("Control+p");
    await page.getByLabel("コマンドパレット").fill(document.title);
    await page.getByLabel("コマンドパレット").press("Enter");
    await expect(page.getByRole("tab", { name: document.title })).toBeVisible();
    await expect(
      page.locator(".editor-pane .monaco-editor textarea.inputarea"),
    ).toBeAttached();
    await page
      .getByRole("button", { name: `閉じる ${document.title}`, exact: true })
      .click();
    await expect(page.getByRole("tab", { name: document.title })).toHaveCount(
      0,
    );
  }
  // Warm Monaco first so its one-time initialization is excluded from growth.
  await open(documents[0]);
  const samples = [await sample(0)];
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < documents.length; i++) {
      await open(documents[i]);
      const step = pass * documents.length + i + 1;
      if (step % 10 === 0) {
        const s = await sample(step);
        samples.push(s);
        console.log(`sample ${step}: ${s.js_heap_bytes}`);
      }
    }
  }
  await cdp.detach();
  const data = {
    date: "2026-10-10",
    environment: `${process.platform} ${process.arch}, Electron 38.2.0, GPU disabled`,
    executable:
      process.env.NOVEL_TEST_EXECUTABLE || "source production bundles",
    scenario:
      "40 distinct 131072-UTF16-unit manuscripts, 2 complete open/close passes; forced GC before samples",
    samples,
    retained_growth_bytes:
      samples.at(-1).js_heap_bytes - samples[0].js_heap_bytes,
    second_pass_growth_bytes:
      samples.at(-1).js_heap_bytes - samples[4].js_heap_bytes,
    renderer_errors: errors,
  };
  fs.writeFileSync(output, JSON.stringify(data, null, 2) + "\n");
  console.log(
    JSON.stringify({
      output,
      retained_growth_bytes: data.retained_growth_bytes,
      second_pass_growth_bytes: data.second_pass_growth_bytes,
      renderer_errors: errors,
    }),
  );
  if (
    !process.argv.includes("--baseline") &&
    (errors.length ||
      data.retained_growth_bytes > 8 * 1024 * 1024 ||
      data.second_pass_growth_bytes > 1024 * 1024)
  )
    process.exitCode = 1;
} finally {
  if (desktop) await desktop.close();
  if (core.exitCode === null && core.signalCode === null) core.kill();
  fs.rmSync(root, { recursive: true, force: true });
}
