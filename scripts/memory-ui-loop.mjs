import { _electron as electron, expect } from "@playwright/test";
import { spawn, execFileSync } from "node:child_process";
import { createInterface } from "node:readline";
import { randomUUID, createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Temporary authoring data only. Sample the application's native process tree,
// not the test runner; GC checkpoints distinguish retained memory from churn.
const root = fs.mkdtempSync(path.join(os.tmpdir(), "novel-memory-ui-"));
const workspace = path.join(root, "workspace");
const output = process.argv[2] || "docs/memory-ui-after.json";
const inputSamples = Number(process.env.NOVEL_BENCHMARK_INPUT_SAMPLES || 120);
if (
  !Number.isSafeInteger(inputSamples) ||
  inputSamples < 12 ||
  inputSamples > 500
)
  throw new Error("Input samples must be an integer from 12 to 500");
const binary = path.resolve(
  "target/release",
  process.platform === "win32" ? "novel-core.exe" : "novel-core",
);
let desktop, cdp;
const core = spawn(
  binary,
  [
    workspace,
    path.resolve(
      process.platform === "win32"
        ? "resources/platforms/win32-x64"
        : "resources",
    ),
  ],
  {
    env: { ...process.env, NOVEL_RPC_TOKEN: "memory-ui" },
    stdio: ["pipe", "pipe", "ignore"],
  },
);
let sequence = 0;
const waiting = new Map();
createInterface({ input: core.stdout }).on("line", (line) => {
  const result = JSON.parse(line),
    entry = waiting.get(result.id);
  if (!entry) return;
  waiting.delete(result.id);
  clearTimeout(entry.timer);
  result.error
    ? entry.reject(new Error(result.error.message))
    : entry.resolve(result.result);
});
core.on("exit", () => {
  for (const e of waiting.values()) {
    clearTimeout(e.timer);
    e.reject(new Error("Core exited"));
  }
  waiting.clear();
});
function seed(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = String(++sequence),
      timer = setTimeout(() => {
        waiting.delete(id);
        reject(new Error(`Timeout ${method}`));
      }, 30000);
    waiting.set(id, { resolve, reject, timer });
    core.stdin.write(
      JSON.stringify({
        id,
        actor: "ui",
        token: "memory-ui",
        api_version: "1.0",
        method,
        params,
      }) + "\n",
    );
  });
}
try {
  const project = await seed("project.create", { name: "UIメモリ反復計測" });
  const content = Array.from(
    { length: 3000 },
    (_, i) => `## 段落 ${i}\n\n${"日本語の文章と物語の流れ。".repeat(24)}\n\n`,
  ).join("");
  const document = await seed("node.create", {
    project_id: project.id,
    kind: "scene",
    title: "長い原稿",
    content,
  });
  const board = await seed("research.get", { project_id: project.id });
  board.cards = Array.from({ length: 1000 }, (_, i) => ({
    id: randomUUID(),
    kind: "note",
    title: `付箋${i}`,
    text: `独立した思いつき${i}。${"物語の断片".repeat(140)}`,
    color: "yellow",
    node_id: document.id,
    x: (i % 20) * 190,
    y: Math.floor(i / 20) * 76,
  }));
  board.links = Array.from({ length: 2000 }, (_, i) => ({
    id: randomUUID(),
    from: board.cards[i % 1000].id,
    to: board.cards[(i + (i < 1000 ? 1 : 7)) % 1000].id,
    label: "つながり",
  }));
  board.events = Array.from({ length: 300 }, (_, i) => ({
    id: randomUUID(),
    title: `出来事${i}`,
    date: `${i}日目`,
    order: String(i),
    lane: i % 2 ? "主人公" : "相手",
    memo: "年表の内容。".repeat(20),
    node_id: document.id,
  }));
  await seed("research.set", {
    project_id: project.id,
    revision: board._revision,
    data: board,
  });
  await seed("settings.set", {
    active_project: project.id,
    aiVisible: false,
    bottom: false,
  });
  core.stdin.end();
  await new Promise((resolve) => core.once("exit", resolve));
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
  const page = await desktop.firstWindow(),
    errors = [],
    samples = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const system = (action, params = {}) =>
    page.evaluate(({ action, params }) => window.novel.system(action, params), {
      action,
      params,
    });
  await expect(page.getByLabel("作品を切替")).toHaveValue(project.id);
  await system("self-care.configure", {
    enabled: false,
    intervalSeconds: 60,
    memoryThresholdMiB: 768,
  });
  cdp = await page.context().newCDPSession(page);
  async function sample(phase) {
    await page.waitForTimeout(300);
    await cdp.send("HeapProfiler.collectGarbage");
    const heap = await cdp.send("Runtime.getHeapUsage"),
      dom = await cdp.send("Memory.getDOMCounters");
    const native = [];
    for (let i = 0; i < 3; i++) {
      await expect
        .poll(async () => (await system("memory.status")).sample?.complete)
        .toBe(true);
      native.push((await system("memory.status")).sample);
      if (i < 2) await page.waitForTimeout(1050);
    }
    native.sort((a, b) => a.totalBytes - b.totalBytes);
    const result = {
      phase,
      js_heap_bytes: heap.usedSize,
      backing_storage_bytes: heap.backingStorageSize || 0,
      dom_nodes: dom.nodes,
      dom_documents: dom.documents,
      event_listeners: dom.jsEventListeners,
      app_resident_bytes: native[1].totalBytes,
      renderer_resident_bytes: native[1].processes
        .filter((p) => p.role === "Tab")
        .reduce((n, p) => n + p.residentBytes, 0),
      process_count: native[1].processes.length,
      processes: native[1].processes.map((p) => ({
        role: p.role,
        resident_bytes: p.residentBytes,
      })),
      dom_elements: await page.evaluate(
        () => document.getElementsByTagName("*").length,
      ),
      board_card_elements: await page.locator(".planning-card").count(),
      board_edge_elements: await page.locator(".planning-edges line").count(),
    };
    samples.push(result);
    console.log(JSON.stringify(result));
  }
  await sample("idle");
  await page.locator(".tree-title").filter({ hasText: "長い原稿" }).click();
  await expect(page.locator(".editor-pane textarea.inputarea")).toBeAttached();
  const inputTimes = [];
  await page.locator(".editor-pane textarea.inputarea").focus();
  await page.keyboard.press("Control+End");
  for (let i = 0; i < inputSamples; i++) {
    const start = performance.now();
    await cdp.send("Input.insertText", { text: "字" });
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(resolve)),
    );
    inputTimes.push(performance.now() - start);
  }
  await expect(page.locator(".saved-state")).toHaveText("✓ 保存済み", {
    timeout: 10000,
  });
  await sample("editor_preview_off");
  const outline = page.locator(".document-outline").first();
  await outline.locator("summary").click();
  await expect(outline.locator(".document-outline-items button")).toHaveCount(
    256,
  );
  await sample("outline_capped_256");
  await outline.getByLabel("見出しを絞り込む").fill("段落 2999");
  await expect(outline.locator(".document-outline-items button")).toHaveCount(
    1,
  );
  await expect(outline).toContainText("段落 2999");
  await outline.getByLabel("見出しを絞り込む").focus();
  await page.keyboard.press("Escape");
  await expect(outline.locator("nav")).toHaveCount(0);
  await sample("outline_closed");
  await page.getByRole("button", { name: "プレビュー", exact: true }).click();
  await expect(page.locator(".markdown-preview h2")).toHaveCount(3000);
  await sample("preview_on");
  await page.locator(".markdown-preview h2").last().scrollIntoViewIfNeeded();
  await expect(page.locator(".markdown-preview h2").last()).toBeInViewport();
  await sample("preview_bottom");
  await page.getByRole("button", { name: "プレビュー", exact: true }).click();
  await expect(page.locator(".markdown-preview")).toHaveCount(0);
  await sample("preview_closed");
  await page.getByRole("button", { name: "構成ボードを開く" }).click();
  await expect(page.locator(".planning-index button")).toHaveCount(50);
  await sample("board_on");
  await page.getByRole("button", { name: "時系列管理", exact: true }).click();
  await expect(page.locator(".timeline-event")).toHaveCount(50);
  await sample("timeline_on");
  await page.getByRole("button", { name: "原稿に戻る", exact: true }).click();
  await sample("board_closed");
  for (let i = 0; i < 3; i++) {
    await page.getByRole("button", { name: "構成ボードを開く" }).click();
    await page
      .getByRole("button", { name: "付箋・ノード", exact: true })
      .click();
    await expect(page.locator(".planning-index button")).toHaveCount(50);
    await page.getByRole("button", { name: "原稿に戻る", exact: true }).click();
  }
  await sample("board_closed_after_3_cycles");
  await page
    .getByRole("button", { name: "閉じる 長い原稿", exact: true })
    .click();
  await expect(page.getByRole("tab", { name: "長い原稿" })).toHaveCount(0);
  await sample("all_closed");
  const data = {
    date: new Date().toISOString().slice(0, 10),
    environment: `${process.platform} ${process.arch}; Electron ${await desktop.evaluate(() => process.versions.electron)}; ${process.platform === "linux" ? "Xvfb" : "native display"}; GPU disabled`,
    executable:
      process.env.NOVEL_TEST_EXECUTABLE || "source production bundles",
    source_commit: execFileSync("git", ["rev-parse", "HEAD"], {
      encoding: "utf8",
    }).trim(),
    source_state: execFileSync("git", ["status", "--porcelain"], {
      encoding: "utf8",
    }).trim()
      ? "working tree; build identified by recorded hashes"
      : "clean commit",
    source_main_sha256: createHash("sha256")
      .update(fs.readFileSync("dist/main.cjs"))
      .digest("hex"),
    packaged_app_asar_sha256: process.env.NOVEL_TEST_EXECUTABLE
      ? createHash("sha256")
          .update(
            fs.readFileSync(
              path.join(
                path.dirname(process.env.NOVEL_TEST_EXECUTABLE),
                "resources/app.asar",
              ),
            ),
          )
          .digest("hex")
      : undefined,
    ui_html_sha256: createHash("sha256")
      .update(fs.readFileSync("dist/renderer/index.html"))
      .digest("hex"),
    scenario: {
      document_utf16_units: content.length,
      cards: 1000,
      connections: 2000,
      events: 300,
      board_reopen_cycles: 3,
    },
    sampling:
      "GC once per checkpoint, median of three fresh native process-tree RSS samples; shared pages can be double counted",
    samples,
    input_to_next_frame_ms: inputTimes,
    cold_input_to_next_frame_ms: inputTimes[0],
    input_p95_ms: [...inputTimes].sort((a, b) => a - b)[
      Math.ceil(inputTimes.length * 0.95) - 1
    ],
    renderer_errors: errors,
  };
  fs.writeFileSync(output, JSON.stringify(data, null, 2) + "\n");
  if (errors.length) throw new Error(`Renderer errors: ${errors.length}`);
  console.log(JSON.stringify({ output, renderer_errors: errors.length }));
} finally {
  await cdp?.detach().catch(() => {});
  if (desktop) await desktop.close();
  if (core.exitCode === null && core.signalCode === null) core.kill();
  const resolved = path.resolve(root);
  if (path.dirname(resolved) !== path.resolve(os.tmpdir()) || !path.basename(resolved).startsWith("novel-memory-ui-"))
    throw Error("Unsafe memory fixture cleanup");
  fs.rmSync(resolved, { recursive: true, force: true });
}
