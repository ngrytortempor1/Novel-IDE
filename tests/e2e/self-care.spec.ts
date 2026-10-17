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
test.describe.configure({ mode: "serial" });
let desktop: ElectronApplication, page: Page, root: string, pid: string;
const errors: string[] = [];
const sys = (action: string, params = {}) =>
  page.evaluate(
    ({ action, params }) => (window as any).novel.system(action, params),
    { action, params },
  );
const call = (method: string, params = {}) =>
  page.evaluate(
    ({ method, params }) => (window as any).novel.call(method, params),
    { method, params },
  );
const input = () => page.locator(".editor-pane textarea.inputarea").first();
async function launch() {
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
}
async function scene(title: string) {
  if (
    !(await page
      .getByRole("button", { name: "シーンを追加", exact: true })
      .isVisible())
  )
    await page.getByTitle("作品", { exact: true }).click();
  await page.getByRole("button", { name: "シーンを追加", exact: true }).click();
  await page.getByLabel("タイトル", { exact: true }).fill(title);
  await page.getByRole("button", { name: "追加", exact: true }).click();
  await expect(page.getByRole("tab", { name: title })).toBeVisible();
  await input().focus();
  await page.keyboard.insertText("保存した本文。");
  await page.keyboard.press("Control+s");
  await expect(page.locator(".saved-state")).toHaveText("✓ 保存済み");
  return (await call("project.structure", { project_id: pid })).nodes.find(
    (n: any) => n.title === title,
  );
}
test.beforeAll(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "novel-inapp-care-"));
  await launch();
  await page.getByRole("button", { name: "新しい作品をはじめる" }).click();
  await page.getByLabel("作品名").fill("常駐自己改善の検証");
  await page.getByRole("button", { name: "作品を作成", exact: true }).click();
  await expect(page.getByLabel("作品を切替")).toHaveValue(/.+/);
  pid = (await call("workspace.list"))[0].id;
});
test.afterAll(async () => {
  await desktop?.close();
  fs.rmSync(root, { recursive: true, force: true });
});
test("設定画面から手動点検でき、OFF設定と対処履歴が再起動後も残る", async () => {
  await page.getByTitle("設定", { exact: true }).click();
  const panel = page.getByRole("region", { name: "自己改善ループ" });
  await expect(panel).toBeVisible();
  await panel.getByLabel("自己改善を自動実行").uncheck();
  await panel.getByLabel("自己点検の間隔").selectOption("10");
  // The debounced settings write is real Core work and deliberately defers
  // self-care. Wait for that write before testing an idle manual inspection.
  await expect
    .poll(async () => (await call("settings.get")).panel)
    .toBe("settings");
  // A later debounced Core write can legitimately defer inspection even after
  // the panel setting was persisted. Retry only that documented outcome; an
  // actual error/failed verification must reach the assertions unchanged.
  let state = await sys("self-care.status");
  const deadline = Date.now() + 5000;
  for (;;) {
    const previousId = state.history[0]?.id;
    await panel.getByRole("button", { name: "今すぐ点検・改善" }).click();
    await expect.poll(async () => (await sys("self-care.status")).history[0]?.id)
      .not.toBe(previousId);
    state = await sys("self-care.status");
    if (state.history[0].status !== "deferred") break;
    expect([state.history[0].before, state.history[0].after].filter(Boolean).some(
      health => health.busy || health.renderer.busy || health.renderer.composing || !health.renderer.ready,
    )).toBe(true);
    expect(Date.now(), "manual inspection did not reach idle").toBeLessThan(deadline);
    await page.waitForTimeout(200);
  }
  expect(state.running).toBe(false);
  expect(state.config.enabled).toBe(false);
  expect(state.history[0].before.coreAlive).toBe(true);
  expect(state.history[0].after.coreResponsive).toBe(true);
  expect(JSON.stringify(state)).not.toContain("常駐自己改善の検証");
  await expect(
    sys("self-care.configure", { ...state.config, intervalSeconds: 1 }),
  ).rejects.toThrow();
  await expect(
    sys("self-care.renderer-report", { id: "forged", health: {} }),
  ).rejects.toThrow();
  await page.waitForTimeout(450);
  await desktop.close();
  await launch();
  await expect(
    page.getByRole("region", { name: "自己改善ループ" }),
  ).toBeVisible();
  await page.getByTitle("作品", { exact: true }).click();
  await expect(page.getByLabel("作品を切替")).toHaveValue(pid);
  const restored = await sys("self-care.status");
  expect(restored.config.enabled).toBe(false);
  expect(restored.config.intervalSeconds).toBe(10);
  expect(restored.history[0].id).toBe(state.history[0].id);
});
test("IME中は対処せず、保存失敗の本文とUndoをメモリ整理後も維持", async () => {
  const node = await scene("整理しても保持する原稿");
  const file = path.join(root, "workspace/projects", pid, node.path),
    backup = file + ".backup";
  fs.renameSync(file, backup);
  fs.mkdirSync(file);
  try {
    await input().focus();
    await page.keyboard.press("Control+End");
    await page.keyboard.insertText("未保存分。");
    await page.keyboard.press("Control+s");
    await expect(page.locator(".conflict[role='alert']")).toContainText(
      "未保存の本文を保持",
    );
    await page.evaluate(() =>
      document.dispatchEvent(
        new CompositionEvent("compositionstart", { bubbles: true }),
      ),
    );
    expect((await sys("self-care.run")).status).toBe("deferred");
    await page.evaluate(() =>
      document.dispatchEvent(
        new CompositionEvent("compositionend", { bubbles: true }),
      ),
    );
    await page.waitForTimeout(1600);
    const state = await sys("self-care.status");
    await sys("self-care.configure", {
      ...state.config,
      memoryThresholdMiB: 128,
    });
    const result = await sys("self-care.run");
    const record = result.history[0];
    expect(record.before.renderer.unsavedDocuments).toBe(1);
    expect(record.after.renderer.unsavedDocuments).toBe(1);
    expect(record.after.renderer.failedSaves).toBe(1);
    expect(record.status).toBe("attention");
    expect(record.before.rendererWorkingSetMiB).toBeGreaterThanOrEqual(128);
    expect(record.actions).toContain("memory-cache");
    await expect(page.locator(".view-lines").first()).toContainText(
      "未保存分。",
    );
    expect(fs.readFileSync(backup, "utf8")).toBe("保存した本文。");
    await page.getByTitle("設定", { exact: true }).click();
    await page
      .getByRole("region", { name: "自己改善ループ" })
      .screenshot({ path: "docs/self-care.png" });
  } finally {
    fs.rmdirSync(file);
    fs.renameSync(backup, file);
  }
  await input().focus();
  await page.keyboard.press("Control+z");
  await expect(page.locator(".view-lines").first()).not.toContainText(
    "未保存分。",
  );
  await page.keyboard.press("Control+s");
  await expect(page.locator(".saved-state")).toHaveText("✓ 保存済み");
});
test("常駐ループがCore強制終了を自動復旧し、未保存本文を手動で保存できる", async () => {
  const node = await scene("停止しても保持する原稿");
  const state = await sys("self-care.status");
  await sys("self-care.configure", {
    ...state.config,
    enabled: true,
    intervalSeconds: 10,
    memoryThresholdMiB: 768,
  });
  await input().focus();
  await page.keyboard.press("Control+End");
  await page.keyboard.insertText("停止直前の編集。");
  await desktop.evaluate(() => {
    const proc = (globalThis as any).process;
    const child = proc
      ._getActiveHandles()
      .find((handle: any) =>
        /novel-core(?:\.exe)?$/.test(handle.spawnfile || ""),
      );
    if (!child?.pid) throw new Error("Core child was not found");
    proc.kill(child.pid, "SIGKILL");
  });
  await expect(page.locator(".core-alert")).toBeVisible();
  await expect
    .poll(
      async () =>
        (await sys("self-care.status")).history.some((r: any) =>
          r.actions.includes("core-restarted"),
        ),
      { timeout: 30_000 },
    )
    .toBe(true);
  await expect(page.locator(".core-alert")).toHaveCount(0);
  await expect(page.locator(".view-lines").first()).toContainText(
    "停止直前の編集。",
  );
  expect(
    (await call("document.read", { project_id: pid, node_id: node.id }))
      .content,
  ).toBe("保存した本文。");
  await input().focus();
  await page.keyboard.press("Control+s");
  await expect(page.locator(".saved-state")).toHaveText("✓ 保存済み");
  expect(
    (await call("document.read", { project_id: pid, node_id: node.id }))
      .content,
  ).toContain("停止直前の編集。");
  const result = await sys("self-care.status");
  await sys("self-care.configure", { ...result.config, enabled: false });
  expect(errors).toEqual([]);
});
