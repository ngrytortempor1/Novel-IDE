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
let desktop: ElectronApplication,
  page: Page,
  root: string,
  pid: string,
  node: any;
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
// Fault injection in trusted Main only. Never allocate 4GiB on the test host.
async function pressure(mode: "high" | "low" | "partial" | "restore") {
  await desktop.evaluate(({ app }, mode) => {
    const proc = (globalThis as any).process;
    const guard = proc
      .getBuiltinModule("module")
      .createRequire(app.getAppPath() + "/package.json")(
      app.getAppPath() + "/dist/main.cjs",
    ).memoryGuard;
    const ctx = ((globalThis as any).__memoryFixture ||= {
      original: guard.accept.bind(guard),
    });
    if (mode === "restore") {
      guard.accept = ctx.original;
      return;
    }
    guard.accept = (frame: any) => {
      const sample = structuredClone(frame);
      if (mode === "high") {
        const bytes = 4 * 1024 ** 3 + 128 * 1024 ** 2;
        sample.processes[0].residentBytes += bytes - sample.totalBytes;
        sample.totalBytes = bytes;
      } else if (mode === "partial") sample.complete = false;
      ctx.original(sample);
    };
    const latest = guard.getState().sample;
    guard.accept({ ...latest, time: Date.now() });
  }, mode);
}
test.beforeAll(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "novel-memory-e2e-"));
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
  await page.getByRole("button", { name: "新しい作品をはじめる" }).click();
  await page.getByLabel("作品名").fill("4GBメモリ保護の検証");
  await page.getByRole("button", { name: "作品を作成", exact: true }).click();
  pid = (await call("workspace.list"))[0].id;
  await page.getByRole("button", { name: "シーンを追加", exact: true }).click();
  await page
    .getByLabel("タイトル", { exact: true })
    .fill("入力を止めても残る原稿");
  await page.getByRole("button", { name: "追加", exact: true }).click();
  await expect(
    page.getByRole("tab", { name: "入力を止めても残る原稿" }),
  ).toBeVisible();
  node = (await call("project.structure", { project_id: pid })).nodes.find(
    (n: any) => n.kind === "scene",
  );
  await page.locator(".editor-pane textarea.inputarea").first().focus();
  await page.keyboard.insertText("保存した原稿。");
  await page.keyboard.press("Control+s");
  await expect(page.locator(".saved-state")).toHaveText("✓ 保存済み");
});
test.afterAll(async () => {
  if (desktop) {
    await pressure("restore").catch(() => {});
    await desktop.close();
  }
  fs.rmSync(root, { recursive: true, force: true });
});
test("アプリ全体の独立監視はMain・Core・画面・監視自身を含み、上限設定を変更できない", async () => {
  await expect
    .poll(async () => (await sys("memory.status")).monitorAvailable)
    .toBe(true);
  const state = await sys("memory.status");
  expect(state.limitBytes).toBe(4294967296);
  for (const role of ["Main", "Core", "Memory monitor", "Tab"])
    expect(state.sample.processes.some((p: any) => p.role === role)).toBe(true);
  await expect(sys("memory.configure", { limitBytes: 1 })).rejects.toThrow();
});
test("自己改善OFFでも上限時に入力を止め、本文を含まない原因ログを先に保存し整理・保存・再開・Undoできる", async () => {
  const care = await sys("self-care.status");
  await sys("self-care.configure", { ...care.config, enabled: false });
  await page.locator(".editor-pane textarea.inputarea").first().focus();
  await page.keyboard.press("Control+End");
  await page.keyboard.insertText("機密の未保存文章。");
  await pressure("high");
  const panel = page.getByRole("alertdialog", {
    name: "メモリ上限による入力停止",
  });
  await expect(panel).toBeVisible();
  await expect
    .poll(async () => (await sys("memory.status")).phase)
    .toBe("blocked");
  const state = await sys("memory.status");
  expect(state.locked).toBe(true);
  expect(state.actions).toContain("未使用キャッシュとプレビューを解放");
  const log = fs.readFileSync(
    path.join(root, "user/memory-diagnostics", state.logFile),
    "utf8",
  );
  expect(JSON.parse(log).before.totalBytes).toBeGreaterThanOrEqual(4294967296);
  expect(
    JSON.parse(log).diagnostics.renderer.documentBufferBytes,
  ).toBeGreaterThan(0);
  for (const text of [
    "保存した原稿",
    "機密の未保存文章",
    "4GBメモリ保護の検証",
    root,
  ])
    expect(log).not.toContain(text);
  expect(
    fs.readFileSync(
      path.join(root, "workspace/projects", pid, node.path),
      "utf8",
    ),
  ).toBe("保存した原稿。");
  const before = await page.locator(".view-lines").first().innerText();
  await page.keyboard.insertText("入力されてはいけない文章");
  expect(await page.locator(".view-lines").first().innerText()).toBe(before);
  await expect(
    call("project.create", { name: "拒否する作成" }),
  ).rejects.toThrow(/MEMORY_LIMIT/);
  await expect(sys("core.restart")).rejects.toThrow(/MEMORY_LIMIT/);
  await panel.screenshot({ path: "docs/memory-protection.png" });
  await panel.getByRole("button", { name: "未保存本文を保存" }).click();
  await expect
    .poll(() =>
      fs.readFileSync(
        path.join(root, "workspace/projects", pid, node.path),
        "utf8",
      ),
    )
    .toContain("機密の未保存文章。");
  await pressure("partial");
  await page.waitForTimeout(2300);
  expect((await sys("memory.status")).locked).toBe(true);
  await pressure("low");
  await expect(panel).toHaveCount(0, { timeout: 10000 });
  await page.locator(".editor-pane textarea.inputarea").first().focus();
  await page.keyboard.press("Control+z");
  await expect(page.locator(".view-lines").first()).not.toContainText(
    "機密の未保存文章。",
  );
  await pressure("restore");
});
test("ログ保存に失敗すると整理せず入力停止を維持し、原因解決後の手動再点検で復旧する", async () => {
  const logs = path.join(root, "user/memory-diagnostics"),
    backup = logs + ".backup";
  fs.renameSync(logs, backup);
  fs.writeFileSync(logs, "blocked directory");
  try {
    await pressure("high");
    await expect
      .poll(async () => (await sys("memory.status")).phase)
      .toBe("log-error");
    expect((await sys("memory.status")).actions).toEqual([]);
    await pressure("low");
    await page.waitForTimeout(2300);
    expect((await sys("memory.status")).locked).toBe(true);
    fs.unlinkSync(logs);
    fs.renameSync(backup, logs);
    await page.getByRole("button", { name: "整理・再点検" }).click();
    await expect(
      page.getByRole("alertdialog", { name: "メモリ上限による入力停止" }),
    ).toHaveCount(0, { timeout: 10000 });
  } finally {
    if (fs.existsSync(backup)) {
      fs.rmSync(logs, { force: true, recursive: true });
      fs.renameSync(backup, logs);
    }
    await pressure("restore");
  }
  expect(errors).toEqual([]);
});

test("上限到達時のIMEは既存の変換完了を待ち、整理は確定後に行う", async () => {
  await page.evaluate(() =>
    document.dispatchEvent(
      new CompositionEvent("compositionstart", { bubbles: true }),
    ),
  );
  await pressure("high");
  await expect
    .poll(async () => (await sys("memory.status")).phase)
    .toBe("blocked");
  const state = await sys("memory.status");
  expect(state.actions).toContain("IME・保存処理の完了まで画面の整理を延期");
  expect(
    JSON.parse(
      fs.readFileSync(
        path.join(root, "user/memory-diagnostics", state.logFile),
        "utf8",
      ),
    ).diagnostics.renderer.composing,
  ).toBe(true);
  await page.evaluate(() =>
    document.dispatchEvent(
      new CompositionEvent("compositionend", { bubbles: true }),
    ),
  );
  await sys("memory.retry");
  expect((await sys("memory.status")).actions).toContain(
    "未使用キャッシュとプレビューを解放",
  );
  await pressure("low");
  await expect(
    page.getByRole("alertdialog", { name: "メモリ上限による入力停止" }),
  ).toHaveCount(0, { timeout: 10000 });
  await pressure("restore");
  expect(errors).toEqual([]);
});
