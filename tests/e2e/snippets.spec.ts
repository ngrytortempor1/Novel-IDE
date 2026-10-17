import { waitForFirstWindow } from "./first-window";
import {
  test,
  expect,
  _electron as electron,
  type ElectronApplication,
  type Page,
} from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
test.describe.configure({ mode: "serial" });
let desktop: ElectronApplication,
  page: Page,
  root: string,
  pid: string,
  node: any;
const errors: string[] = [];
const call = (method: string, params = {}) =>
  page.evaluate(
    ({ method, params }) => (window as any).novel.call(method, params),
    { method, params },
  );
async function openLibrary() {
  if (!(await page.getByLabel("スニペットを検索").isVisible()))
    await page.getByRole("button", { name: "スニペット", exact: true }).click();
}
const input = () => page.locator(".editor-pane textarea.inputarea").first();
const content = async () =>
  (await call("document.read", { project_id: pid, node_id: node.id })).content;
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
test.beforeAll(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "novel-snippets-"));
  await launch();
  await page.getByRole("button", { name: "新しい作品をはじめる" }).click();
  await page.getByLabel("作品名").fill("便利な定型文");
  await page.getByRole("button", { name: "作品を作成", exact: true }).click();
  await expect(page.getByLabel("作品を切替")).toHaveValue(/.+/);
  pid = (await call("workspace.list"))[0].id;
  await page.getByRole("button", { name: "シーンを追加", exact: true }).click();
  await page.getByLabel("タイトル", { exact: true }).fill("本文");
  await page.getByRole("button", { name: "追加", exact: true }).click();
  await expect(input()).toBeAttached();
  node = (await call("project.structure", { project_id: pid })).nodes[0];
});
test.afterAll(async () => {
  await page
    ?.evaluate(() => (window as any).novel.system("close"))
    .catch(() => {});
  await desktop?.close();
  fs.rmSync(root, { recursive: true, force: true });
});
test("フォーム作成・お気に入り・検索挿入とプレースホルダーを保存して再起動できる", async () => {
  await openLibrary();
  await page
    .getByRole("button", { name: "スニペットを作成", exact: true })
    .click();
  await page.getByLabel("スニペット名", { exact: true }).fill("連動する呼び名");
  await page.getByLabel("呼出語", { exact: true }).fill("name\nalias");
  await page.getByLabel("スニペットの説明").fill("登場人物の呼称");
  await page
    .getByLabel("スニペット本文", { exact: true })
    .fill("${1:人物}は${1}と呼ばれた。${0}");
  await page.getByRole("checkbox", { name: "お気に入り", exact: true }).check();
  await page
    .getByRole("button", { name: "スニペットを保存", exact: true })
    .click();
  await expect(
    page.getByRole("dialog", { name: "スニペットを編集" }),
  ).toHaveCount(0);
  await input().focus();
  await page.keyboard.press("Control+Alt+s");
  await expect(page.locator(".palette-results button").nth(1)).toBeAttached();
  await page.getByLabel("コマンドパレット").press("ArrowDown");
  await expect(page.locator(".palette-results button").nth(1)).toHaveAttribute(
    "data-active",
    "true",
  );
  await page.getByLabel("コマンドパレット").fill("呼称");
  await page.getByLabel("コマンドパレット").press("Enter");
  await page.keyboard.insertText("灯");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Control+s");
  await expect.poll(content).toBe("灯は灯と呼ばれた。");
  await desktop.close();
  await launch();
  await expect(input()).toBeAttached();
  await openLibrary();
  await page.getByLabel("スニペットを検索").fill("alias");
  await expect(page.locator(".snippet-entry")).toHaveCount(1);
  await expect(
    page.getByRole("button", {
      name: "お気に入り 連動する呼び名",
      exact: true,
    }),
  ).toHaveAttribute("aria-pressed", "true");
});
test("選択文の記号をそのまま定型文に登録し、書式と挿入をUndoできる", async () => {
  await input().focus();
  await page.keyboard.press("Control+a");
  await page.keyboard.insertText("費用$5と${1:文字}、}、\\、𠮷");
  await page.keyboard.press("Control+a");
  await page
    .getByRole("button", { name: "選択文を定型文に", exact: true })
    .click();
  await page.getByLabel("スニペット名", { exact: true }).fill("記号を保持");
  await page.getByLabel("呼出語", { exact: true }).fill("literal");
  await page
    .getByRole("button", { name: "スニペットを保存", exact: true })
    .click();
  await input().focus();
  await page.keyboard.press("Control+a");
  await page.getByRole("button", { name: "太字", exact: true }).click();
  await page.keyboard.press("Control+s");
  await expect.poll(content).toBe("**費用$5と${1:文字}、}、\\、𠮷**");
  await input().focus();
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+s");
  await expect.poll(content).toBe("費用$5と${1:文字}、}、\\、𠮷");
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Control+Alt+s");
  await page.getByLabel("コマンドパレット").fill("literal");
  await page.getByLabel("コマンドパレット").press("Enter");
  await page.keyboard.press("Control+s");
  await expect.poll(content).toBe("費用$5と${1:文字}、}、\\、𠮷");
});
test("おすすめ定型文・外部競合・未保存入力を閉じても保ち、最新版へ保存できる", async () => {
  await openLibrary();
  await page
    .getByRole("button", { name: "おすすめ定型文", exact: true })
    .click();
  await page
    .getByRole("button", { name: "作品に追加 場面の設計", exact: true })
    .click();
  await expect(page.getByLabel("スニペット名", { exact: true })).toHaveValue(
    "場面の設計",
  );
  await page.getByLabel("スニペットの説明").fill("編集中の設計");
  await page
    .getByRole("button", { name: "閉じて入力を保持", exact: true })
    .click();
  const old = await call("snippets.get", { project_id: pid });
  old["外部の定型文"] = { prefix: "external", body: "別の定義" };
  await call("snippets.set", { project_id: pid, data: old });
  await page
    .getByRole("button", { name: "編集中の定義に戻る", exact: true })
    .click();
  await page
    .getByRole("button", { name: "スニペットを保存", exact: true })
    .click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText(
    "更新",
  );
  await expect(page.getByLabel("スニペットの説明")).toHaveValue("編集中の設計");
  await page
    .getByRole("button", { name: "閉じて入力を保持", exact: true })
    .click();
  await page
    .getByRole("button", { name: "最新版を読み込む（入力保持）", exact: true })
    .click();
  await page
    .getByRole("button", { name: "編集中の定義に戻る", exact: true })
    .click();
  await page
    .getByRole("button", { name: "スニペットを保存", exact: true })
    .click();
  await expect
    .poll(
      async () =>
        (await call("snippets.get", { project_id: pid }))["場面の設計"]
          ?.description,
    )
    .toBe("編集中の設計");
  expect(
    (await call("snippets.get", { project_id: pid }))["外部の定型文"].body,
  ).toBe("別の定義");
});
test("4GiB保護でも未保存定義を解放せず、診断に本文を含めない", async () => {
  await page.getByRole("button", { name: "作品の定型文", exact: true }).click();
  await page.getByLabel("スニペットを検索").fill("記号を保持");
  await page
    .getByRole("button", { name: "編集 記号を保持", exact: true })
    .click();
  const body = page.getByLabel("スニペット本文", { exact: true });
  await body.fill("保護中の秘密の定型文");
  await expect
    .poll(async () =>
      page.evaluate(() =>
        (window as any).novel
          .system("memory.status")
          .then((v: any) => v.sample?.complete),
      ),
    )
    .toBe(true);
  try {
    await desktop.evaluate(({ app }) => {
      const proc = (globalThis as any).process;
      const guard = proc
        .getBuiltinModule("module")
        .createRequire(app.getAppPath() + "/package.json")(
        app.getAppPath() + "/dist/main.cjs",
      ).memoryGuard;
      (globalThis as any).__snippetAccept = guard.accept.bind(guard);
      guard.accept = () => {};
      const sample = structuredClone(guard.getState().sample);
      sample.time = Date.now();
      sample.totalBytes = 4 * 1024 ** 3 + 1;
      sample.processes[0].residentBytes = sample.totalBytes;
      (globalThis as any).__snippetAccept(sample);
    });
    await expect(page.locator(".memory-protection")).toBeVisible();
    await expect
      .poll(async () =>
        page.evaluate(() =>
          (window as any).novel
            .system("memory.status")
            .then((v: any) => v.phase),
        ),
      )
      .toBe("blocked");
    await expect(body).toHaveValue("保護中の秘密の定型文");
    await expect(
      call("snippets.write", { project_id: pid, revision: "", data: {} }),
    ).rejects.toThrow(/MEMORY_LIMIT/);
    const state = await page.evaluate(() =>
      (window as any).novel.system("memory.status"),
    );
    const log = fs.readFileSync(
      path.join(root, "user/memory-diagnostics", state.logFile),
      "utf8",
    );
    expect(log).not.toContain("保護中の秘密の定型文");
    expect(
      JSON.parse(log).diagnostics.renderer.unsavedDocuments,
    ).toBeGreaterThan(0);
  } finally {
    await desktop.evaluate(({ app }) => {
      const proc = (globalThis as any).process;
      const guard = proc
        .getBuiltinModule("module")
        .createRequire(app.getAppPath() + "/package.json")(
        app.getAppPath() + "/dist/main.cjs",
      ).memoryGuard;
      guard.accept = (globalThis as any).__snippetAccept || guard.accept;
    });
  }
  await expect(page.locator(".memory-protection")).toHaveCount(0, {
    timeout: 15000,
  });
  await expect(body).toHaveValue("保護中の秘密の定型文");
  await page
    .getByRole("button", { name: "この入力を破棄", exact: true })
    .click();
});

test("IME中の保存を延期し、通常終了で未保存の定義を保存する", async () => {
  await page.getByRole("button", { name: "作品の定型文", exact: true }).click();
  await page.getByLabel("スニペットを検索").fill("記号を保持");
  await page
    .getByRole("button", { name: "編集 記号を保持", exact: true })
    .click();
  const body = page.getByLabel("スニペット本文", { exact: true });
  await body.fill("終了時にも保持");
  await body.focus();
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.imeSetComposition", {
    text: "追記",
    selectionStart: 2,
    selectionEnd: 2,
  });
  await page.keyboard.press("Control+s");
  expect(
    (await call("snippets.get", { project_id: pid }))["記号を保持"].body,
  ).not.toBe("終了時にも保持");
  await cdp.send("Input.insertText", { text: "確定" });
  await cdp.detach();
  await expect(body).toHaveValue("終了時にも保持確定");
  await page
    .getByRole("button", { name: "閉じて入力を保持", exact: true })
    .click();
  const proc = desktop.process();
  await desktop.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].close(),
  );
  await expect.poll(() => proc.exitCode, { timeout: 10000 }).not.toBeNull();
  await launch();
  await expect(input()).toBeAttached();
  expect(
    (await call("snippets.get", { project_id: pid }))["記号を保持"].body,
  ).toBe("終了時にも保持確定");
  expect(errors).toEqual([]);
});
