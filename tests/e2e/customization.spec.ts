import { waitForFirstWindow } from "./first-window";
import { test, expect, _electron as electron } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { waitForStartupSettings } from "./startup-settings";

async function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "novel-customization-"));
  const launch = () =>
    electron.launch({
      executablePath: process.env.NOVEL_TEST_EXECUTABLE,
      args: process.env.NOVEL_TEST_EXECUTABLE
        ? ["--disable-gpu"]
        : [".", "--disable-gpu"],
      env: {
        ...process.env,
        NOVEL_WORKSPACE: path.join(root, "workspace"),
        NOVEL_USER_DATA: path.join(root, "user"),
      },
    });
  let app = await launch();
  let page = await waitForFirstWindow(app);
  const errors: string[] = [];
  const observe = () => page.on("pageerror", (e) => errors.push(e.message));
  observe();
  const call = (method: string, params = {}) =>
    page.evaluate(
      ({ method, params }) => (window as any).novel.call(method, params),
      { method, params },
    );
  await waitForStartupSettings(page);
  const project = await call("project.create", { name: "カスタマイズ検証" });
  const content = "# 表示設定の原稿\n本文とUndoを保つ。𠮷🐈\n";
  const node = await call("node.create", {
    project_id: project.id,
    kind: "scene",
    title: "検査用原稿",
    content,
  });
  await call("settings.set", {
    active_project: project.id,
    active: node.id,
    tabs: [{ id: node.id, project_id: project.id }],
    panel: "settings",
    bottom: false,
  });
  await page.reload();
  await expect(page.getByLabel("アクセントカラー")).toBeVisible();
  await expect(
    page.locator(".editor-pane textarea.inputarea").first(),
  ).toBeAttached();
  return {
    get page() {
      return page;
    },
    errors,
    call,
    project,
    node,
    content,
    async restart() {
      await app.close();
      app = await launch();
      page = await waitForFirstWindow(app);
      observe();
    },
    async close() {
      await app.close();
      const resolved = path.resolve(root);
      if (
        path.dirname(resolved) !== path.resolve(os.tmpdir()) ||
        !path.basename(resolved).startsWith("novel-customization-")
      )
        throw Error("Unexpected cleanup path");
      await fs.promises.rm(resolved, {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 100,
      });
    },
  };
}

test("UIの配色・密度・書体・行間・パネルを即時反映し、再起動と初期化でも本文・Undo・機能設定を保つ", async () => {
  const f = await fixture();
  try {
    const input = () =>
      f.page.locator(".editor-pane textarea.inputarea").first();
    const lines = () => f.page.locator(".editor-pane .view-lines").first();
    await input().focus();
    await f.page.keyboard.press("Control+End");
    await f.page.keyboard.insertText("追記。");
    await f.page.getByLabel("アクセントカラー").selectOption("blue");
    await f.page.getByLabel("表示密度").selectOption("compact");
    await f.page.getByLabel("本文の書体").selectOption("sans");
    await f.page.getByLabel("本文の行間", { exact: true }).focus();
    await f.page.keyboard.press("Home");
    await f.page.keyboard.press("ArrowRight");
    await f.page.keyboard.press("ArrowRight");
    await f.page.getByLabel("AIパネルの配置").selectOption("left");
    await f.page.getByLabel("サイドバー幅", { exact: true }).focus();
    await f.page.keyboard.press("Home");
    for (let i = 0; i < 8; i++) await f.page.keyboard.press("ArrowRight");
    await f.page.getByLabel("AIパネル幅", { exact: true }).focus();
    await f.page.keyboard.press("Home");
    for (let i = 0; i < 4; i++) await f.page.keyboard.press("ArrowRight");
    await f.page.getByLabel("執筆補助ツールバーを表示").uncheck();
    await expect(f.page.locator("html")).toHaveAttribute("data-accent", "blue");
    await expect(f.page.locator("html")).toHaveAttribute(
      "data-density",
      "compact",
    );
    await expect(lines()).toHaveCSS("font-family", /Yu Gothic/);
    await expect(lines()).toHaveCSS("line-height", "26px");
    await expect(
      f.page.getByRole("toolbar", { name: "執筆補助" }),
    ).toBeHidden();
    await expect(f.page.locator(".ai-sidebar")).toHaveCSS("order", "3");
    const size = f.page.getByRole("separator", {
      name: "アシスタントの幅",
      exact: true,
    });
    await size.focus();
    await f.page.keyboard.press("ArrowRight");
    await expect(size).toHaveAttribute("aria-valuenow", "290");
    await f.page.getByLabel("アクセントカラー").scrollIntoViewIfNeeded();
    await f.page.screenshot({
      path: test.info().outputPath("customization.png"),
    });
    // Appearance changes must not replace the model or destroy its undo stack.
    await input().focus();
    await f.page.keyboard.press("Control+z");
    await f.page.keyboard.press("Control+s");
    await expect
      .poll(
        async () =>
          (
            await f.call("document.read", {
              project_id: f.project.id,
              node_id: f.node.id,
            })
          ).content,
      )
      .toBe(f.content);
    await f.page.getByLabel("Markdownプレビュー", { exact: true }).uncheck();
    await expect
      .poll(async () => {
        const s = await f.call("settings.get");
        return [
          s.ui?.accent,
          s.ui?.lineHeight,
          s.sidebarWidth,
          s.assistantWidth,
          s.features?.preview,
        ];
      })
      .toEqual(["blue", 1.6, 320, 290, false]);
    await f.restart();
    await expect(f.page.getByLabel("本文の書体")).toHaveValue("sans");
    await expect(lines()).toHaveCSS("line-height", "26px");
    await expect(f.page.locator(".ai-sidebar")).toHaveCSS("order", "3");
    await expect(
      f.page.getByLabel("執筆補助ツールバーを表示"),
    ).not.toBeChecked();
    await f.page.getByRole("button", { name: "UI設定を初期値に戻す" }).click();
    await expect(f.page.getByLabel("本文の書体")).toHaveValue("serif");
    await expect(f.page.locator("html")).toHaveAttribute(
      "data-accent",
      "violet",
    );
    await expect(lines()).toHaveCSS("line-height", "32px");
    await expect(
      f.page.getByLabel("Markdownプレビュー", { exact: true }),
    ).not.toBeChecked();
    expect(f.errors).toEqual([]);
  } finally {
    await f.close();
  }
});

test("9機能をオフにしてボタン・コマンド・キー起動を止め、再起動後に再びオンにできる", async () => {
  const f = await fixture();
  const labels = [
    "AIアシスタント",
    "構成ボード",
    "資料・構成とWeb資料",
    "執筆管理・今日の執筆机",
    "通し原稿",
    "スニペット",
    "DOCX / PDF出力",
    "エディタの分割・資料ペイン",
    "Markdownプレビュー",
  ];
  try {
    for (const label of labels)
      await f.page
        .getByRole("checkbox", { name: label, exact: true })
        .uncheck();
    for (const name of [
      "AI",
      "構成ボードを開く",
      "分割",
      "Web資料",
      "執筆管理",
      "通し原稿",
      "プレビュー",
      "スニペット",
      "出力",
      "資料・構成",
    ])
      await expect(
        f.page.getByRole("button", { name, exact: true }),
      ).toBeHidden();
    await expect(f.page.locator(".ai-sidebar")).toBeHidden();
    await f.page.keyboard.press("Control+Alt+a");
    await f.page.keyboard.press("Control+Alt+e");
    await f.page.keyboard.press("Control+Alt+s");
    await f.page.keyboard.press("Control+Backslash");
    await expect(f.page.locator(".ai-sidebar")).toBeHidden();
    await expect(
      f.page.locator(".editor-pane[data-pane=secondary]"),
    ).toBeHidden();
    await expect(f.page.getByLabel("アクセントカラー")).toBeVisible();
    await f.page.keyboard.press("Control+Shift+p");
    await expect(
      f.page.getByRole("button", {
        name: /AIパネルを表示|スニペットを検索|DOCX \/ PDFを書き出す|エディタを分割|今日の執筆机を開く/,
      }),
    ).toBeHidden();
    await f.page.keyboard.press("Escape");
    await expect
      .poll(
        async () =>
          Object.values((await f.call("settings.get")).features || {}).filter(
            (v) => v === false,
          ).length,
      )
      .toBe(9);
    await f.restart();
    await expect(
      f.page.getByLabel("AIアシスタント", { exact: true }),
    ).not.toBeChecked();
    for (const label of labels)
      await f.page.getByRole("checkbox", { name: label, exact: true }).check();
    await f.page.getByLabel("AIパネルを表示", { exact: true }).check();
    for (const name of [
      "AI",
      "構成ボードを開く",
      "分割",
      "Web資料",
      "執筆管理",
      "通し原稿",
      "プレビュー",
      "スニペット",
      "出力",
      "資料・構成",
    ])
      await expect(
        f.page.getByRole("button", { name, exact: true }),
      ).toBeVisible();
    await expect(f.page.locator(".ai-sidebar")).toBeVisible();
    expect(
      (
        await f.call("document.read", {
          project_id: f.project.id,
          node_id: f.node.id,
        })
      ).content,
    ).toBe(f.content);
    expect(f.errors).toEqual([]);
  } finally {
    await f.close();
  }
});

test("使用中の機能は入力を保持し、画面を閉じた後でオフにできる", async () => {
  const f = await fixture();
  try {
    await f.page.getByRole("button", { name: "通し原稿", exact: true }).click();
    await f.page
      .getByRole("checkbox", { name: "通し原稿", exact: true })
      .click();
    await expect(
      f.page.getByRole("checkbox", { name: "通し原稿", exact: true }),
    ).toBeChecked();
    await expect(f.page.locator(".notification")).toContainText("使用中です");
    await f.page.getByRole("button", { name: "通し原稿", exact: true }).click();
    await f.page
      .getByRole("checkbox", { name: "通し原稿", exact: true })
      .uncheck();
    await expect(
      f.page.getByRole("checkbox", { name: "通し原稿", exact: true }),
    ).not.toBeChecked();
    await f.page.getByRole("button", { name: "Web資料", exact: true }).click();
    await expect(f.page.getByLabel("内蔵資料ブラウザー")).toBeVisible();
    await f.page
      .getByRole("checkbox", { name: "資料・構成とWeb資料", exact: true })
      .click();
    await expect(
      f.page.getByRole("checkbox", {
        name: "資料・構成とWeb資料",
        exact: true,
      }),
    ).toBeChecked();
    await f.page
      .getByRole("button", { name: "資料ブラウザーを閉じる", exact: true })
      .click();
    await f.page
      .getByRole("checkbox", { name: "資料・構成とWeb資料", exact: true })
      .uncheck();
    await expect(
      f.page.getByRole("button", { name: "Web資料", exact: true }),
    ).toBeHidden();
    await f.page.getByRole("button", { name: "執筆管理", exact: true }).click();
    await f.page
      .getByRole("checkbox", { name: "執筆管理・今日の執筆机", exact: true })
      .click();
    await expect(
      f.page.getByRole("checkbox", {
        name: "執筆管理・今日の執筆机",
        exact: true,
      }),
    ).toBeChecked();
    await f.page
      .getByRole("button", { name: "執筆管理を閉じる", exact: true })
      .click();
    await f.page
      .getByRole("checkbox", { name: "執筆管理・今日の執筆机", exact: true })
      .uncheck();
    expect(f.errors).toEqual([]);
  } finally {
    await f.close();
  }
});

test("ツリーを再描画しない設定変更後も最新の分割ポリシーでShiftクリックを処理する", async () => {
  const f = await fixture();
  try {
    const reference = await f.call("node.create", {
      project_id: f.project.id,
      title: "参照用資料",
      kind: "note",
      content: "参照する内容。",
    });
    await f.page.reload();
    await expect(
      f.page.getByRole("checkbox", {
        name: "エディタの分割・資料ペイン",
        exact: true,
      }),
    ).toBeVisible();
    await f.page
      .getByRole("checkbox", {
        name: "エディタの分割・資料ペイン",
        exact: true,
      })
      .uncheck();
    await f.page.getByRole("button", { name: "作品", exact: true }).click();
    await f.page
      .getByRole("button", { name: "参照用資料", exact: true })
      .click({ modifiers: ["Shift"] });
    await expect(f.page.locator(".reference-pane")).toBeHidden();
    await expect(f.page.locator(".notification")).toContainText("設定でオフ");
    await f.page.getByRole("button", { name: "設定", exact: true }).click();
    await f.page
      .getByRole("checkbox", {
        name: "エディタの分割・資料ペイン",
        exact: true,
      })
      .check();
    await f.page.getByRole("button", { name: "作品", exact: true }).click();
    await f.page
      .getByRole("button", { name: "参照用資料", exact: true })
      .click({ modifiers: ["Shift"] });
    await expect(f.page.locator(".reference-pane")).toBeVisible();
    expect(
      (
        await f.call("document.read", {
          project_id: f.project.id,
          node_id: reference.id,
        })
      ).content,
    ).toBe("参照する内容。");
    expect(f.errors).toEqual([]);
  } finally {
    await f.close();
  }
});
