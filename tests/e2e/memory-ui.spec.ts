import { waitForFirstWindow } from "./first-window";
import {
  test,
  expect,
  _electron as electron,
  type ElectronApplication,
  type Page,
} from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";

test.describe.configure({ mode: "serial" });
let desktop: ElectronApplication, page: Page, root: string, pid: string;
const errors: string[] = [];
const loadedRuntimeResources = new Set<string>();
const call = (method: string, params = {}) =>
  page.evaluate(
    ({ method, params }) => (window as any).novel.call(method, params),
    { method, params },
  );
const system = (action: string, params = {}) =>
  page.evaluate(
    ({ action, params }) => (window as any).novel.system(action, params),
    { action, params },
  );
const runtimeResources = async () => loadedRuntimeResources.size;
test.beforeAll(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "novel-memory-ui-test-"));
  desktop = await electron.launch({
    args: process.env.NOVEL_TEST_EXECUTABLE
      ? ["--disable-gpu"]
      : [".", "--disable-gpu"],
    executablePath: process.env.NOVEL_TEST_EXECUTABLE,
    env: {
      ...process.env,
      NOVEL_WORKSPACE: path.join(root, "workspace"),
      NOVEL_USER_DATA: path.join(root, "user"),
    },
  });
  page = await waitForFirstWindow(desktop);
  page.on("pageerror", (e) => errors.push(e.message));
  // Resource Timing omits local-file module loads; observe Chromium requests.
  const network = await page.context().newCDPSession(page);
  await network.send("Network.enable");
  network.on("Network.requestWillBeSent", ({ request }) => {
    if (/editor-runtime-[^/?]+\.js(?:[?#]|$)/.test(request.url))
      loadedRuntimeResources.add(request.url);
  });
  await page.getByRole("button", { name: "新しい作品をはじめる" }).click();
  await page.getByLabel("作品名").fill("画面と入力を守るメモリ整理");
  await page.getByRole("button", { name: "作品を作成", exact: true }).click();
  await expect(page.getByLabel("作品を切替")).toHaveValue(/.+/);
  pid = (await call("workspace.list"))[0].id;
  const content =
    Array.from(
      { length: 600 },
      (_, i) => `## 見出し${i}\n\n${"日本語の文章。".repeat(80)}\n\n`,
    ).join("") +
    '<script>window.previewUnsafe=true</script><img src="https://example.invalid/image.png" onerror="window.previewUnsafe=true"><a href="javascript:alert(1)">危険なリンク</a>';
  await call("node.create", {
    project_id: pid,
    kind: "scene",
    title: "長いプレビュー",
    content,
  });
  const board = await call("research.get", { project_id: pid });
  board.cards = [
    {
      id: randomUUID(),
      kind: "note",
      title: "起点",
      text: "保存済みメモ",
      color: "yellow",
      node_id: "",
      x: 0,
      y: 0,
    },
    {
      id: randomUUID(),
      kind: "note",
      title: "終点",
      text: "遠い端",
      color: "blue",
      node_id: "",
      x: 3800,
      y: 0,
    },
    {
      id: randomUUID(),
      kind: "note",
      title: "遠方1",
      text: "画面外",
      color: "green",
      node_id: "",
      x: 3000,
      y: 3000,
    },
    {
      id: randomUUID(),
      kind: "note",
      title: "遠方2",
      text: "画面外",
      color: "green",
      node_id: "",
      x: 3200,
      y: 3000,
    },
  ];
  board.links = [
    {
      id: randomUUID(),
      from: board.cards[0].id,
      to: board.cards[1].id,
      label: "横断する線",
    },
    {
      id: randomUUID(),
      from: board.cards[2].id,
      to: board.cards[3].id,
      label: "画面外の線",
    },
  ];
  await call("research.set", {
    project_id: pid,
    revision: board._revision,
    data: board,
  });
  await expect
    .poll(async () => (await call("settings.get")).active_project)
    .toBe(pid);
  await page.reload();
  await expect(
    page.locator(".tree-title").filter({ hasText: "長いプレビュー" }),
  ).toBeVisible();
  await system("self-care.configure", {
    enabled: false,
    intervalSeconds: 60,
    memoryThresholdMiB: 128,
  });
});
test.afterAll(async () => {
  await page
    ?.evaluate(() => (window as any).novel.system("close"))
    .catch(() => {});
  await desktop?.close();
  fs.rmSync(root, { recursive: true, force: true });
});

test("ボードのみではエディタを読み込まず、画面を横断する接続と再表示の位置を保つ", async () => {
  expect(await runtimeResources()).toBe(0);
  await page.getByRole("button", { name: "構成ボードを開く" }).click();
  await expect(page.locator(".planning-edges line")).toHaveCount(1);
  expect(await runtimeResources()).toBe(0);
  await page.locator(".planning-canvas-scroll").evaluate((e) => {
    e.scrollLeft = 1500;
  });
  await expect(page.locator(".planning-card")).toHaveCount(0);
  await expect(page.locator(".planning-edges line")).toHaveCount(1);
  await expect(page.locator(".planning-edges text")).toHaveText("横断する線");
  await page.getByRole("button", { name: "原稿に戻る", exact: true }).click();
  await expect(page.locator(".planning-canvas")).toHaveCount(0);
  await page.getByRole("button", { name: "構成ボードを開く" }).click();
  await expect
    .poll(() =>
      page.locator(".planning-canvas-scroll").evaluate((e) => e.scrollLeft),
    )
    .toBe(1500);
  await expect(page.locator(".planning-edges line")).toHaveCount(1);
});

test("閉じたボードの点検でも未保存メモとネイティブUndoを保持し、保存後は解放する", async () => {
  await page.getByLabel("構成を検索").fill("起点");
  await page.locator(".planning-index button").click();
  const memo = page.getByLabel("メモ本文", { exact: true });
  await memo.focus();
  await page.keyboard.press("Control+End");
  await page.keyboard.insertText("未保存の追記");
  await page.getByRole("button", { name: "原稿に戻る", exact: true }).click();
  await expect(page.locator(".planning-canvas")).toHaveCount(0);
  await page.waitForTimeout(1600);
  const record = (await system("self-care.run")).history[0];
  expect(record.after.renderer.unsavedDocuments).toBe(1);
  expect(record.after.renderer.documentBufferBytes).toBeGreaterThan(0);
  await page.getByRole("button", { name: "構成ボードを開く" }).click();
  await expect(memo).toHaveValue("保存済みメモ未保存の追記");
  await memo.focus();
  await page.keyboard.press("Control+z");
  await expect(memo).toHaveValue("保存済みメモ");
  await page.getByRole("button", { name: "変更を保存", exact: true }).click();
  await expect(page.locator(".planning-status")).toHaveText("保存済み");
  await page.getByRole("button", { name: "原稿に戻る", exact: true }).click();
  await page.waitForTimeout(1600);
  const clean = (await system("self-care.run")).history[0];
  expect(clean.after.renderer.unsavedDocuments).toBe(0);
  expect(clean.after.renderer.documentBufferBytes).toBe(0);
  expect((await call("research.get", { project_id: pid })).cards[0].text).toBe(
    "保存済みメモ",
  );
});

test("4GB診断ログが失敗したらボードを整理せず、保存後の修復要求でだけ解放する", async () => {
  await page.getByRole("button", { name: "構成ボードを開く" }).click();
  await expect(page.locator(".planning-index button")).toHaveCount(1);
  await expect
    .poll(async () => (await system("memory.status")).sample?.complete)
    .toBe(true);
  const logs = path.join(root, "user/memory-diagnostics");
  fs.writeFileSync(logs, "blocked directory");
  try {
    await desktop.evaluate(({ app }) => {
      const proc = (globalThis as any).process;
      const guard = proc
        .getBuiltinModule("module")
        .createRequire(app.getAppPath() + "/package.json")(
        app.getAppPath() + "/dist/main.cjs",
      ).memoryGuard;
      (globalThis as any).__uiMemoryAccept = guard.accept.bind(guard);
      guard.accept = () => {};
      const sample = structuredClone(guard.getState().sample);
      sample.time = Date.now();
      sample.totalBytes = 4 * 1024 ** 3 + 1;
      sample.processes[0].residentBytes = sample.totalBytes;
      (globalThis as any).__uiMemoryAccept(sample);
    });
    await expect
      .poll(async () => (await system("memory.status")).phase)
      .toBe("log-error");
    await expect(page.locator(".planning-index button")).toHaveCount(1);
    await expect(page.locator(".planning-canvas")).toHaveCount(1);
    expect((await system("memory.status")).actions).toEqual([]);
    fs.unlinkSync(logs);
    await system("memory.retry");
    await expect(page.locator(".planning-canvas")).toHaveCount(0);
    const state = await system("memory.status");
    const log = JSON.parse(
      fs.readFileSync(path.join(logs, state.logFile), "utf8"),
    );
    expect(log.diagnostics.renderer.documentBufferBytes).toBeGreaterThan(0);
  } finally {
    if (fs.existsSync(logs) && fs.statSync(logs).isFile()) fs.unlinkSync(logs);
    await desktop.evaluate(({ app }) => {
      const proc = (globalThis as any).process;
      const guard = proc
        .getBuiltinModule("module")
        .createRequire(app.getAppPath() + "/package.json")(
        app.getAppPath() + "/dist/main.cjs",
      ).memoryGuard;
      guard.accept = (globalThis as any).__uiMemoryAccept || guard.accept;
    });
  }
  await expect(page.locator(".memory-protection")).toHaveCount(0, {
    timeout: 15000,
  });
  await expect(page.locator(".planning-index button")).toHaveCount(1);
  await page.getByRole("button", { name: "原稿に戻る", exact: true }).click();
});

test("遅延エディタと長いプレビューで末尾・サニタイズ・ボードからの復帰を保つ", async () => {
  // Reproduce the small Windows desktop where the resume notice previously
  // consumed all editor height. Keep every existing panel open for this check.
  await desktop.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].setSize(1024, 768),
  );
  await page
    .locator(".tree-title")
    .filter({ hasText: "長いプレビュー" })
    .click();
  await expect(page.locator(".editor-pane textarea.inputarea")).toBeAttached();
  expect(await runtimeResources()).toBe(1);
  await page.getByRole("button", { name: "プレビュー", exact: true }).click();
  await expect(page.locator(".markdown-preview h2")).toHaveCount(600);
  await page.evaluate(() => {
    (window as any).__previewLast = document.querySelector(
      ".markdown-preview h2:last-of-type",
    );
  });
  await page.waitForTimeout(2200);
  expect(
    await page.evaluate(
      () =>
        (window as any).__previewLast ===
          document.querySelector(".markdown-preview h2:last-of-type") &&
        (window as any).__previewLast.isConnected,
    ),
  ).toBe(true);
  await page.evaluate(() => {
    delete (window as any).__previewLast;
  });
  const last = page.locator(".markdown-preview h2").last();
  try {
    await last.scrollIntoViewIfNeeded();
    await expect(last).toBeInViewport();
  } finally {
    const geometry = await last.evaluate((element) => {
      const ancestors = [];
      for (let node: Element | null = element; node; node = node.parentElement) {
        const style = getComputedStyle(node);
        ancestors.push({
          tag: node.tagName, className: node.className,
          rect: node.getBoundingClientRect().toJSON(),
          scrollTop: node.scrollTop, scrollHeight: node.scrollHeight,
          clientHeight: node.clientHeight, scrollLeft: node.scrollLeft,
          scrollWidth: node.scrollWidth, clientWidth: node.clientWidth,
          overflow: style.overflow, contentVisibility: style.contentVisibility,
          display: style.display, position: style.position,
        });
      }
      return {width: innerWidth, height: innerHeight, devicePixelRatio, ancestors};
    });
    await test.info().attach("preview-tail-geometry", {
      body: Buffer.from(JSON.stringify(geometry, null, 2)),
      contentType: "application/json",
    });
    await test.info().attach("preview-tail-screen", {
      body: await page.screenshot(), contentType: "image/png",
    });
  }
  expect(
    await last.evaluate((e) => getComputedStyle(e).contentVisibility),
  ).toBe("auto");
  expect(
    await page.evaluate(() => (window as any).previewUnsafe),
  ).toBeUndefined();
  await expect(
    page.locator(
      ".markdown-preview script, .markdown-preview img, .markdown-preview a[href^='javascript:']",
    ),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "構成ボードを開く" }).click();
  await expect(page.locator(".markdown-preview")).toHaveCount(0);
  await page.getByRole("button", { name: "原稿に戻る", exact: true }).click();
  await expect(page.locator(".markdown-preview h2")).toHaveCount(600);
  expect(errors).toEqual([]);
});
