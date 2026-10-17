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
import { spawn } from "node:child_process";
import { observeInput, captureFailure } from "./failure-evidence";

test.describe.configure({ mode: "serial" });
let desktop: ElectronApplication, page: Page, dir: string;
const errors: string[] = [];
const call = (method: string, params: object = {}) =>
  page.evaluate(
    ({ method, params }) => (window as any).novel.call(method, params),
    { method, params },
  );
const editor = () =>
  page.locator(
    '.editor-pane[data-pane="main"] .monaco-editor textarea.inputarea',
  );
async function launch() {
  desktop = await electron.launch({
    args: process.env.NOVEL_TEST_EXECUTABLE
      ? ["--disable-gpu"]
      : [".", "--disable-gpu"],
    executablePath: process.env.NOVEL_TEST_EXECUTABLE,
    env: {
      ...process.env,
      DISPLAY: process.env.DISPLAY || ":104",
      NOVEL_WORKSPACE: path.join(dir, "workspace"),
      NOVEL_USER_DATA: path.join(dir, "user"),
    } as any,
  });
  page = await waitForFirstWindow(desktop);
  await observeInput(desktop, page);
  page.on("pageerror", (error) => errors.push(error.message));
  await expect(page.locator(".saved-state")).toBeVisible();
}
async function create() {
  await page
    .getByRole("button", { name: "新しい作品をはじめる", exact: true })
    .click();
  await page
    .getByRole("textbox", { name: "作品名", exact: true })
    .fill("復旧テストの作品");
  await page.getByRole("button", { name: "作品を作成", exact: true }).click();
  await page.getByRole("button", { name: "シーンを追加", exact: true }).click();
  await page
    .getByRole("textbox", { name: "タイトル", exact: true })
    .fill("復旧する原稿");
  await page.getByRole("button", { name: "追加", exact: true }).click();
  await expect(editor()).toBeAttached();
  await editor().focus();
  await page.keyboard.insertText("保存済みの原稿。");
  await page.keyboard.press("Control+s");
  await expect(page.locator(".saved-state")).toHaveText("✓ 保存済み");
  const project = (await call("workspace.list"))[0];
  const structure = await call("project.structure", { project_id: project.id });
  const node = structure.nodes.find((n: any) => n.title === "復旧する原稿");
  return {
    project,
    node,
    args: { project_id: project.id, node_id: node.id },
    file: path.join(dir, "workspace/projects", project.id, node.path),
  };
}
async function crash() {
  const proc = desktop.process();
  const mainPid = await desktop.evaluate(() => process.pid);
  // A Windows process can emit exit while inherited pipes/handles are still
  // closing. Relaunch the same profile only after process resources close.
  const exited = new Promise((resolve) => proc.once("close", resolve));
  // Playwright uses a cmd.exe launcher on Windows. Killing that wrapper leaves
  // Electron alive and holding the profile lock; crash the real Main process.
  process.kill(mainPid, "SIGKILL");
  await exited;
}
async function review() {
  await page
    .getByRole("button", { name: "復旧用原稿を確認", exact: true })
    .click();
  await page
    .getByRole("dialog", { name: "復旧用原稿", exact: true })
    .getByRole("button")
    .filter({ hasText: "復旧する原稿" })
    .click();
  await expect(
    page.getByRole("dialog", { name: "未保存原稿を復旧", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".modal .monaco-diff-editor")).toBeVisible();
  await expect(
    page.locator(".modal .monaco-diff-editor .view-lines").last(),
  ).toContainText(/未保存/);
}
test.beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "novel-recovery-"));
  errors.length = 0;
});
test.afterEach(async ({}, info) => {
  await captureFailure(page, info);
  await desktop?.close().catch(() => {});
  fs.rmSync(dir, { recursive: true, force: true });
  expect(errors).toEqual([]);
});

test("壊れた設定から再試行でき、元の設定を退避して原稿を維持する", async () => {
  await launch();
  const { args } = await create();
  await desktop.close();
  const settings = path.join(dir, "workspace/settings.json");
  fs.writeFileSync(settings, "{壊れた設定", "utf8");
  await launch();
  await expect(
    page.getByRole("alert", { name: "起動エラー", exact: true }),
  ).toBeVisible();
  await desktop.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].setSize(1000, 680),
  );
  await page.getByRole("button", { name: "再試行", exact: true }).click();
  await expect(
    page.getByRole("alert", { name: "起動エラー", exact: true }),
  ).toContainText("SETTINGS");
  await page.evaluate(async () => {
    const state = await (window as any).novel.system("self-care.status");
    await (window as any).novel.system("self-care.configure", {
      ...state.config,
      enabled: false,
    });
  });
  await expect
    .poll(async () =>
      page.evaluate(() =>
        (window as any).novel
          .system("memory.status")
          .then(
            (state: any) =>
              state.sample?.processes.find((p: any) => p.role === "Core")?.pid,
          ),
      ),
    )
    .toBeTruthy();
  const corePid = await page.evaluate(() =>
    (window as any).novel
      .system("memory.status")
      .then(
        (state: any) =>
          state.sample.processes.find((p: any) => p.role === "Core").pid,
      ),
  );
  await desktop.evaluate((_, corePid) => {
    process.kill(corePid, "SIGKILL");
  }, corePid);
  await expect(page.locator(".core-alert")).toBeVisible();
  await page.getByRole("button", { name: "Coreに再接続", exact: true }).click();
  await expect(
    page.getByRole("alert", { name: "起動エラー", exact: true }),
  ).toContainText("SETTINGS");
  await page
    .getByRole("button", { name: "設定を退避して初期化", exact: true })
    .click();
  await expect(
    page.getByRole("alert", { name: "起動エラー", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "新しい作品をはじめる", exact: true }),
  ).toBeEnabled();
  const backup = fs
    .readdirSync(path.join(dir, "workspace"))
    .find((name) => name.startsWith("settings.recovered-"));
  expect(backup).toBeTruthy();
  expect(fs.readFileSync(path.join(dir, "workspace", backup!), "utf8")).toBe(
    "{壊れた設定",
  );
  expect((await call("document.read", args)).content).toBe("保存済みの原稿。");
  await page
    .getByRole("region", { name: "作品を再開", exact: true })
    .getByRole("button")
    .first()
    .click();
  await expect(page.locator(".core-alert")).toHaveCount(0);
  await editor().focus();
  await page.keyboard.press("Control+End");
  await page.keyboard.insertText("再接続して保存。");
  await page.keyboard.press("Control+s");
  await expect(page.locator(".saved-state")).toHaveText("✓ 保存済み");
  expect((await call("document.read", args)).content).toBe(
    "保存済みの原稿。再接続して保存。",
  );
  await page.screenshot({ path: "docs/quality/startup-recovered.png" });
});

test("作品情報が壊れた起動から別のワークスペースへ移り、元のデータを保持する", async () => {
  await launch();
  const { args, file } = await create();
  await desktop.close();
  const metadata = path.join(
    dir,
    "workspace/projects",
    args.project_id,
    "project.toml",
  );
  fs.writeFileSync(metadata, "broken = [", "utf8");
  const chosen = path.join(dir, "別のワークスペース");
  fs.mkdirSync(chosen);
  await launch();
  await expect(
    page.getByRole("alert", { name: "起動エラー", exact: true }),
  ).toBeVisible();
  // The OS chooser is stubbed; its result still follows the real Main/Core switch.
  await desktop.evaluate(({ dialog }, chosen) => {
    dialog.showOpenDialog = async () => ({
      canceled: false,
      filePaths: [chosen],
    });
  }, chosen);
  await page
    .getByRole("button", { name: "別のワークスペースを開く", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "新しい作品をはじめる", exact: true }),
  ).toBeEnabled();
  expect(fs.readFileSync(metadata, "utf8")).toBe("broken = [");
  expect(fs.readFileSync(file, "utf8")).toBe("保存済みの原稿。");
  expect(await call("workspace.list")).toEqual([]);
});

test("保存失敗後の強制終了から未保存のUnicode原稿を復旧し、Undoで元に戻せる", async () => {
  await launch();
  const { args, file } = await create();
  await expect
    .poll(async () => (await call("settings.get")).active)
    .toBe(args.node_id);
  fs.renameSync(file, file + ".held");
  fs.mkdirSync(file);
  await editor().focus();
  await page.keyboard.press("Control+End");
  await page.keyboard.insertText("\n　未保存の続き。𠮷・é・😀");
  await page.keyboard.press("Control+s");
  await expect(page.locator(".saved-state")).toHaveText("保存失敗・未保存");
  await expect
    .poll(async () => (await call("recovery.read", args)).content)
    .toBe("保存済みの原稿。\n　未保存の続き。𠮷・é・😀");
  await crash();
  fs.rmSync(file, { recursive: true });
  fs.renameSync(file + ".held", file);
  await launch();
  await review();
  expect((await call("document.read", args)).content).toBe("保存済みの原稿。");
  await page.screenshot({ path: "docs/quality/draft-recovery.png" });
  await page
    .getByRole("button", { name: "編集に戻して復旧", exact: true })
    .click();
  await expect(
    page.getByRole("dialog", { name: "未保存原稿を復旧", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.locator('.editor-pane[data-pane="main"] .view-lines'),
  ).toContainText("未保存の続き");
  await editor().focus();
  await page.keyboard.press("Control+z");
  await expect(
    page.locator('.editor-pane[data-pane="main"] .view-lines'),
  ).not.toContainText("未保存の続き");
  await page.keyboard.press("Control+s");
  await expect(page.locator(".saved-state")).toHaveText("✓ 保存済み");
  await expect
    .poll(async () => (await call("recovery.list")).entries.length)
    .toBe(0);
  expect((await call("document.read", args)).content).toBe("保存済みの原稿。");
});

test("外部で変わった原稿を上書きせず別文書へ復旧し、削除は確認を要求する", async () => {
  await launch();
  const { args } = await create();
  const disk = await call("document.read", args);
  await call("recovery.write", {
    ...args,
    base_revision: disk.revision,
    revision: "",
    content: "以前の未保存分。",
  });
  await call("document.write", {
    ...args,
    revision: disk.revision,
    content: "外部で変更した最新版。",
  });
  await desktop.close();
  await launch();
  await review();
  await expect(
    page.getByRole("button", { name: "編集に戻して復旧", exact: true }),
  ).toBeDisabled();
  await page
    .getByRole("button", { name: "復旧用原稿を削除", exact: true })
    .click();
  expect((await call("recovery.read", args)).content).toBe("以前の未保存分。");
  await page.getByRole("button", { name: "削除しない", exact: true }).click();
  await page
    .getByRole("button", { name: "別の原稿として保存", exact: true })
    .click();
  await expect(
    page.getByRole("dialog", { name: "未保存原稿を復旧", exact: true }),
  ).toHaveCount(0);
  const structure = await call("project.structure", {
    project_id: args.project_id,
  });
  const copy = structure.nodes.find(
    (n: any) => n.title === "復旧する原稿（復旧）",
  );
  expect(copy).toBeTruthy();
  expect(
    (await call("document.read", { ...args, node_id: copy.id })).content,
  ).toBe("以前の未保存分。");
  expect((await call("document.read", args)).content).toBe(
    "外部で変更した最新版。",
  );
  await expect
    .poll(async () => (await call("recovery.list")).entries.length)
    .toBe(0);
});

test("集中モードからパネル操作をすると、表示されたパネルで操作を続けられる", async () => {
  await launch();
  await create();
  for (const name of ["サイドバー", "ログ", "AI", "分割"]) {
    await page.getByRole("button", { name: "集中モード", exact: true }).click();
    await expect(page.locator(".app")).toHaveClass(/is-focused/);
    await page.getByRole("button", { name, exact: true }).click();
    await expect(page.locator(".app")).not.toHaveClass(/is-focused/);
  }
  await expect(editor()).toBeAttached();
  await expect
    .poll(async () => (await call("settings.get")).focusMode)
    .toBe(false);
});

test("同じ設定で二重起動すると既存のアプリを使い、開いた原稿を保持する", async () => {
  await launch();
  const { args } = await create();
  const child = spawn(
    desktop.process().spawnfile,
    process.env.NOVEL_TEST_EXECUTABLE
      ? ["--disable-gpu"]
      : [".", "--disable-gpu"],
    {
      env: {
        ...process.env,
        DISPLAY: process.env.DISPLAY || ":104",
        NOVEL_WORKSPACE: path.join(dir, "workspace"),
        NOVEL_USER_DATA: path.join(dir, "user"),
      },
      stdio: "ignore",
    },
  );
  const result = await new Promise<{
    code: number | null;
    signal: string | null;
  }>((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error("Second instance did not exit"));
    }, 10_000);
    child.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.once("exit", (code, signal) => {
      clearTimeout(timer);
      resolve({ code, signal });
    });
  });
  expect(result).toEqual({ code: 0, signal: null });
  await expect(editor()).toBeAttached();
  await editor().focus();
  await page.keyboard.press("Control+End");
  await page.keyboard.insertText("二重起動後も続ける。");
  await page.keyboard.press("Control+s");
  await expect(page.locator(".saved-state")).toHaveText("✓ 保存済み");
  expect((await call("document.read", args)).content).toBe(
    "保存済みの原稿。二重起動後も続ける。",
  );
});

test("連続入力中も復旧用原稿を記録し、IMEの未確定文字は記録しない", async () => {
  await launch();
  const { args } = await create();
  await expect
    .poll(async () => (await call("recovery.list")).entries.length)
    .toBe(0);
  await editor().focus();
  await page.keyboard.press("Control+End");
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send("Input.imeSetComposition", {
      text: "未確定",
      selectionStart: 3,
      selectionEnd: 3,
    });
    await page.waitForTimeout(1900);
    expect((await call("recovery.list")).entries).toEqual([]);
    expect((await call("document.read", args)).content).toBe(
      "保存済みの原稿。",
    );
    await cdp.send("Input.insertText", { text: "確定。" });
  } finally {
    await cdp.detach();
  }
  // Faster than the debounce, long enough to require the periodic journal.
  for (let index = 0; index < 12; index++) {
    await page.keyboard.insertText(`続き${index}。`);
    await page.waitForTimeout(200);
  }
  const entries = (await call("recovery.list")).entries;
  expect(entries).toHaveLength(1);
  const snapshot = await call("recovery.read", args);
  expect(snapshot.content).toContain("確定。");
  expect(snapshot.content).toContain("続き0。");
  expect(snapshot.content).not.toContain("未確定");
  await page.keyboard.press("Control+s");
  await expect(page.locator(".saved-state")).toHaveText("✓ 保存済み");
  await expect
    .poll(async () => (await call("recovery.list")).entries.length)
    .toBe(0);
});
