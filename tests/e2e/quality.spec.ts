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
import axe from "axe-core";
import { qualityImage } from "./quality-image";

test.describe.configure({ mode: "serial" });
let desktop: ElectronApplication, page: Page, dir: string;
const errors: string[] = [];
const call = (method: string, params: object = {}) =>
  page.evaluate(
    ({ method, params }) => (window as any).novel.call(method, params),
    { method, params },
  );
async function launch() {
  desktop = await electron.launch({
    args: process.env.NOVEL_TEST_EXECUTABLE
      ? ["--disable-gpu"]
      : [".", "--disable-gpu"],
    executablePath: process.env.NOVEL_TEST_EXECUTABLE,
    env: {
      ...process.env,
      DISPLAY: process.env.DISPLAY || ":102",
      NOVEL_WORKSPACE: path.join(dir, "workspace"),
      NOVEL_USER_DATA: path.join(dir, "user"),
    } as any,
  });
  page = await waitForFirstWindow(desktop);
  page.on("pageerror", (error) => errors.push(error.message));
  await expect(page.locator(".saved-state")).toBeVisible();
}
const editor = () =>
  page.locator(
    '.editor-pane[data-pane="main"] .monaco-editor textarea.inputarea',
  );
async function scene(name: string) {
  await page.getByRole("button", { name: "シーンを追加", exact: true }).click();
  await page.getByRole("textbox", { name: "タイトル", exact: true }).fill(name);
  await page.getByRole("button", { name: "追加", exact: true }).click();
  await expect(editor()).toBeAttached();
}
async function audit(name: string) {
  await page.evaluate(axe.source);
  const result = await page.evaluate(async () =>
    (window as any).axe.run(document, {
      runOnly: {
        type: "tag",
        values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"],
      },
    }),
  );
  fs.mkdirSync("docs/quality", { recursive: true });
  fs.writeFileSync(
    `docs/quality/accessibility-${name}.json`,
    JSON.stringify(
      {
        checked_at: new Date().toISOString(),
        engine: result.testEngine,
        violations: result.violations,
        passes: result.passes.length,
        incomplete: result.incomplete.map((r: any) => ({
          id: r.id,
          nodes: r.nodes.map((n: any) => n.target),
        })),
        scope:
          "Automated Chromium WCAG checks; not a screen-reader acceptance test",
      },
      null,
      2,
    ),
  );
  expect(
    result.violations.map((r: any) => ({
      id: r.id,
      nodes: r.nodes.map((n: any) => n.target),
    })),
  ).toEqual([]);
}
test.beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "novel-quality-"));
  await launch();
});
test.afterAll(async () => {
  await desktop?.close();
  fs.rmSync(dir, { recursive: true, force: true });
  expect(errors).toEqual([]);
});

test("初回画面の両テーマにWCAG違反がなく、ヘルプをキーボードで閉じて戻れる", async () => {
  const start = page.getByRole("button", {
    name: "新しい作品をはじめる",
    exact: true,
  });
  await expect(start).toBeEnabled();
  await audit("welcome-dark");
  await qualityImage(page, "docs/quality/welcome-dark.png");
  await page.getByRole("button", { name: "テーマを切替", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await audit("welcome-light");
  await qualityImage(page, "docs/quality/welcome-light.png");
  await start.focus();
  await page.keyboard.press("F1");
  await expect(
    page.getByRole("dialog", { name: "使い方・ショートカット" }),
  ).toBeVisible();
  await page.keyboard.press("Shift+Tab");
  await expect(
    page.getByRole("button", { name: "ダイアログを閉じる" }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(start).toBeFocused();
  await page.getByRole("button", { name: "テーマを切替", exact: true }).click();
});

test("集中モードは分割・資料・パネルを保持し、切替後も編集とUndoが続く", async () => {
  await page
    .getByRole("button", { name: "新しい作品をはじめる", exact: true })
    .click();
  await page
    .getByRole("textbox", { name: "作品名", exact: true })
    .fill("品質点検の物語");
  await page.getByRole("button", { name: "作品を作成", exact: true }).click();
  await scene("集中する原稿");
  await editor().focus();
  await page.keyboard.insertText("　眠っている間にも、物語は続く。");
  await page.keyboard.press("Control+s");
  await expect(page.locator(".saved-state")).toHaveText("✓ 保存済み");
  await scene("並べて見る原稿");
  await page
    .getByRole("button", { name: "右側で開く", exact: true })
    .first()
    .click();
  await page.getByRole("tab", { name: "集中する原稿", exact: true }).click();
  await editor().focus();
  await page.keyboard.press("Control+End");
  await page.keyboard.press("Control+Alt+Enter");
  await expect(page.locator(".app")).toHaveClass(/is-focused/);
  await expect(page.locator(".sidebar")).toBeHidden();
  await expect(page.locator(".ai-sidebar")).toBeHidden();
  await expect(
    page.locator('.editor-pane[data-pane="secondary"]'),
  ).toBeHidden();
  await qualityImage(page, "docs/quality/focus-mode.png");
  await page.keyboard.insertText(" 集中して一行。");
  await page.keyboard.press("Escape");
  await expect(page.locator(".app")).not.toHaveClass(/is-focused/);
  await expect(page.locator(".sidebar")).toBeVisible();
  await expect(
    page.locator('.editor-pane[data-pane="secondary"]'),
  ).toBeVisible();
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+s");
  const project = (await call("workspace.list"))[0];
  const structure = await call("project.structure", { project_id: project.id });
  const node = structure.nodes.find((n: any) => n.title === "集中する原稿");
  await expect
    .poll(
      async () =>
        (
          await call("document.read", {
            project_id: project.id,
            node_id: node.id,
          })
        ).content,
    )
    .toBe("　眠っている間にも、物語は続く。");
  await qualityImage(page, "docs/quality/workbench-dark.png");
});

test("ダイアログはTabを閉じ込め、保存せず閉じたスニペットを失わない", async () => {
  await page.getByRole("button", { name: "スニペット", exact: true }).click();
  await page
    .getByRole("button", { name: "スニペットを作成", exact: true })
    .click();
  await page
    .getByRole("textbox", { name: "スニペット名", exact: true })
    .fill("保持される入力");
  await page.getByRole("textbox", { name: "呼出語", exact: true }).fill("keep");
  await page
    .getByRole("textbox", { name: "スニペット本文", exact: true })
    .fill("保持される本文");
  const dialog = page.getByRole("dialog", {
    name: "スニペットを編集",
    exact: true,
  });
  const buttons = dialog.getByRole("button");
  await buttons.last().focus();
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("textbox", { name: "スニペット名", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await page
    .getByRole("button", { name: "編集中の定義に戻る", exact: true })
    .click();
  await expect(
    page.getByRole("textbox", { name: "スニペット名", exact: true }),
  ).toHaveValue("保持される入力");
  await page.keyboard.press("Escape");
});

test("パネル幅のキーボード調整を記憶し、最小ウィンドウでも中央に領域が残る", async () => {
  const left = page.getByRole("separator", {
    name: "サイドバーの幅",
    exact: true,
  });
  await left.focus();
  await page.keyboard.press("End");
  const right = page.getByRole("separator", {
    name: "アシスタントの幅",
    exact: true,
  });
  await right.focus();
  await page.keyboard.press("End");
  await expect
    .poll(async () => (await call("settings.get")).sidebarWidth)
    .toBe(460);
  await expect
    .poll(async () => (await call("settings.get")).assistantWidth)
    .toBe(460);
  await desktop.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].setSize(1000, 720),
  );
  await expect
    .poll(async () => (await page.locator(".center").boundingBox())!.width)
    .toBeGreaterThanOrEqual(350);
  await desktop.close();
  await launch();
  const restoredLeft = page.getByRole("separator", {
    name: "サイドバーの幅",
    exact: true,
  });
  await expect(restoredLeft).toHaveAttribute("aria-valuenow", "460");
  await expect(
    page.getByRole("separator", { name: "アシスタントの幅", exact: true }),
  ).toHaveAttribute("aria-valuenow", "460");
  await restoredLeft.focus();
  await page.keyboard.press("Home");
  await expect(restoredLeft).toHaveAttribute("aria-valuenow", "240");
});

test("タブを矢印で移動でき、原稿がないときは既存作品から再開できる", async () => {
  const tabs = page.getByRole("tab");
  await tabs.first().focus();
  await page.keyboard.press("End");
  await expect(tabs.last()).toBeFocused();
  await page.keyboard.press("Home");
  await expect(tabs.first()).toBeFocused();
  const closeButtons = page.locator('.tab > button[aria-label^="閉じる"]');
  while (await closeButtons.count()) await closeButtons.first().click();
  await expect(
    page.getByRole("region", { name: "作品を再開", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("region", { name: "作品を再開", exact: true })
    .getByRole("button")
    .first()
    .click();
  await expect(editor()).toBeAttached();
  await audit("workbench-dark");
});

test("スニペットのIME変換中にメモリ保護が入ってもフォーカスを奪わず確定文を保持する", async () => {
  if (!(await page.locator(".snippet-library").isVisible()))
    await page.getByRole("button", { name: "スニペット", exact: true }).click();
  await page
    .getByRole("textbox", { name: "スニペットを検索", exact: true })
    .fill("保持される入力");
  await page
    .getByRole("button", { name: "編集 保持される入力", exact: true })
    .click();
  const body = page.getByRole("textbox", {
    name: "スニペット本文",
    exact: true,
  });
  await body.fill("変換前の原稿");
  await body.focus();
  const cdp = await page.context().newCDPSession(page);
  let committed = false;
  try {
    await cdp.send("Input.imeSetComposition", {
      text: "未完",
      selectionStart: 2,
      selectionEnd: 2,
    });
    await expect
      .poll(async () =>
        page.evaluate(() =>
          (window as any).novel
            .system("memory.status")
            .then((state: any) => state.sample?.complete),
        ),
      )
      .toBe(true);
    await desktop.evaluate(({ app }) => {
      const proc = (globalThis as any).process;
      const guard = proc
        .getBuiltinModule("module")
        .createRequire(app.getAppPath() + "/package.json")(
        app.getAppPath() + "/dist/main.cjs",
      ).memoryGuard;
      (globalThis as any).__qualityMemoryAccept = guard.accept.bind(guard);
      guard.accept = () => {};
      const sample = structuredClone(guard.getState().sample);
      sample.time = Date.now();
      sample.totalBytes = 4 * 1024 ** 3 + 1;
      sample.processes[0].residentBytes = sample.totalBytes;
      (globalThis as any).__qualityMemoryAccept(sample);
    });
    await expect(page.locator(".memory-protection")).toBeVisible();
    await expect
      .poll(async () =>
        page.evaluate(() =>
          (window as any).novel
            .system("memory.status")
            .then((state: any) => state.phase),
        ),
      )
      .toBe("blocked");
    await expect(body).toBeFocused();
    await cdp.send("Input.insertText", { text: "確定" });
    committed = true;
    await expect(body).toHaveValue("変換前の原稿確定");
  } finally {
    if (!committed)
      await cdp.send("Input.insertText", { text: "" }).catch(() => {});
    await cdp.detach();
    await desktop.evaluate(({ app }) => {
      const proc = (globalThis as any).process;
      const guard = proc
        .getBuiltinModule("module")
        .createRequire(app.getAppPath() + "/package.json")(
        app.getAppPath() + "/dist/main.cjs",
      ).memoryGuard;
      guard.accept = (globalThis as any).__qualityMemoryAccept || guard.accept;
    });
  }
  await expect(page.locator(".memory-protection")).toHaveCount(0, {
    timeout: 15000,
  });
  await expect(body).toHaveValue("変換前の原稿確定");
  await page
    .getByRole("button", { name: "この入力を破棄", exact: true })
    .click();
});
