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

test("拡張UIを設定画面から適用し、配色・ナビ・左右配置を再起動後も維持し、本文のUndoを保つ", async () => {
  const f = await fixture();
  try {
    const input = () =>
      f.page.locator(".editor-pane textarea.inputarea").first();
    await input().focus();
    await f.page.keyboard.press("Control+End");
    await f.page.keyboard.insertText("表示変更前の追記。");
    const settings = f.page.locator(".dynamic-customization");
    await settings
      .getByText("自由なUI設定・拡張UIプロファイル", { exact: true })
      .click();
    await f.page
      .getByLabel("拡張UIプロファイル", { exact: true })
      .selectOption("novel.paper-ui/paper");
    await f.page
      .getByRole("button", { name: "拡張UIを適用", exact: true })
      .click();
    await expect(f.page.locator('[data-ui-panel="explorer"]')).toHaveAttribute(
      "aria-label",
      "原稿",
    );
    await expect(
      f.page.locator(".editor-pane .monaco-editor").first(),
    ).toHaveCSS("background-color", "rgb(41, 37, 31)");
    expect(
      await f.page
        .locator(".activity [data-ui-panel]")
        .evaluateAll((items) =>
          items.map((item) => item.getAttribute("data-ui-panel")),
        ),
    ).toEqual([
      "explorer",
      "research",
      "search",
      "snippets",
      "export",
      "plugins",
      "settings",
    ]);
    await expect
      .poll(() =>
        f.page.evaluate(() =>
          getComputedStyle(document.documentElement)
            .getPropertyValue("--accent")
            .trim(),
        ),
      )
      .toBe("#e2b76c");
    // Applying a UI contribution does not activate its WASM or grant manuscript access.
    expect(
      await f.page.evaluate(async () => {
        try {
          await (window as any).novel.system("plugins.run", {
            plugin_id: "novel.paper-ui",
          });
          return "unexpected activation";
        } catch (error) {
          return String(error);
        }
      }),
    ).toContain("有効化");
    await expect
      .poll(
        async () =>
          (await f.call("settings.get")).ui?.custom?.colors?.dark?.surface,
      )
      .toBe("#29251f");
    await f.page
      .getByLabel("サイドバーの配置", { exact: true })
      .selectOption("right");
    await settings
      .getByText("ナビゲーションの名前・順序・表示", { exact: true })
      .click();
    await f.page
      .getByLabel("作品のナビ名", { exact: true })
      .fill("私の原稿");
    await f.page.getByLabel("作品のナビ名", { exact: true }).press("Tab");
    await f.page.getByLabel("検索をナビに表示", { exact: true }).uncheck();
    await f.page
      .getByRole("button", { name: "作品を後へ", exact: true })
      .click();
    await expect(f.page.locator('[data-ui-panel="explorer"]')).toHaveAttribute(
      "aria-label",
      "私の原稿",
    );
    await expect(f.page.locator('[data-ui-panel="search"]')).toHaveCount(0);
    const sidebar = await f.page.locator(".sidebar").boundingBox();
    const editor = await f.page.locator(".center").boundingBox();
    expect(sidebar!.x).toBeGreaterThan(editor!.x);
    const resizer = f.page.getByRole("separator", {
      name: "サイドバーの幅",
      exact: true,
    });
    await resizer.focus();
    await f.page.keyboard.press("ArrowLeft");
    await expect(resizer).toHaveAttribute("aria-valuenow", "285");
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
    await expect
      .poll(
        async () => (await f.call("settings.get")).ui?.custom?.sidebarPosition,
      )
      .toBe("right");
    await f.restart();
    await expect(f.page.locator('[data-ui-panel="explorer"]')).toHaveAttribute(
      "aria-label",
      "私の原稿",
    );
    await expect(f.page.locator('[data-ui-panel="search"]')).toHaveCount(0);
    await expect(f.page.locator(".app")).toHaveAttribute(
      "data-sidebar-position",
      "right",
    );
    await expect(
      f.page.locator(".editor-pane .monaco-editor").first(),
    ).toHaveCSS("background-color", "rgb(41, 37, 31)");
    expect(f.errors).toEqual([]);
  } finally {
    await f.close();
  }
});

test("カスタムCSSとJSONを検証し、UIを隠すCSSからキー操作で復旧して未保存本文を保つ", async () => {
  const f = await fixture();
  try {
    const panel = f.page.locator(".dynamic-customization");
    await panel
      .getByText("自由なUI設定・拡張UIプロファイル", { exact: true })
      .click();
    await panel
      .getByText("上級者向けカスタムCSS・JSON", { exact: true })
      .click();
    await f.page
      .getByLabel("UIプロファイルJSON", { exact: true })
      .fill('{"version":2,"ui":{}}');
    await panel
      .getByRole("button", { name: "JSONを適用", exact: true })
      .click();
    await expect(panel.getByRole("status")).toContainText("version: 1");
    await panel
      .getByRole("button", { name: "現在のUI設定をJSONに表示", exact: true })
      .click();
    const text = await f.page
      .getByLabel("UIプロファイルJSON", { exact: true })
      .inputValue();
    const profile = JSON.parse(text);
    expect(profile.version).toBe(1);
    expect(Object.keys(profile)).toEqual(["version", "ui"]);
    profile.ui.custom.colors = {
      dark: { surface: "#112233" },
      light: { surface: "#fffaf0" },
    };
    profile.ui.custom.editorFontFamily = "monospace";
    profile.ui.custom.fontSize = 16;
    await f.page
      .getByLabel("UIプロファイルJSON", { exact: true })
      .fill(JSON.stringify(profile));
    await panel
      .getByRole("button", { name: "JSONを適用", exact: true })
      .click();
    await expect(f.page.getByLabel("UIの書体", { exact: true })).toHaveCSS("font-size", "16px");
    await expect(f.page.locator(".editor-pane .view-lines").first()).toHaveCSS(
      "font-family",
      /^monospace(?:,|$)/,
    );
    await expect(
      f.page.locator(".editor-pane .monaco-editor").first(),
    ).toHaveCSS("background-color", "rgb(17, 34, 51)");
    await f.page
      .getByRole("button", { name: "テーマを切替", exact: true })
      .click();
    await expect(
      f.page.locator(".editor-pane .monaco-editor").first(),
    ).toHaveCSS("background-color", "rgb(255, 250, 240)");
    await f.page
      .getByRole("button", { name: "テーマを切替", exact: true })
      .click();
    await f.page
      .getByLabel("カスタムCSS", { exact: true })
      .fill('[data-ui-region="titlebar"] { height:60px; }');
    await panel.getByRole("button", { name: "CSSを適用", exact: true }).click();
    await expect(f.page.locator(".titlebar")).toHaveCSS("height", "60px");
    // The native shortcut must work even when the navigation and settings disappear.
    await f.page
      .getByLabel("カスタムCSS", { exact: true })
      .fill(".sidebar, .activity { display:none !important; }");
    const editorInput = f.page
      .locator(".editor-pane textarea.inputarea")
      .first();
    await editorInput.focus();
    await f.page.keyboard.press("Control+End");
    await f.page.keyboard.insertText("復旧時にも保持する入力。");
    await panel.getByRole("button", { name: "CSSを適用", exact: true }).click();
    await expect(f.page.locator(".sidebar")).toBeHidden();
    await f.page.keyboard.press("Control+Alt+Shift+Backspace");
    await expect(f.page.locator(".sidebar")).toBeVisible();
    await expect(f.page.locator('[data-ui-panel="settings"]')).toBeVisible();
    await expect(
      f.page.locator(".editor-pane .view-lines").first(),
    ).toContainText("復旧時にも保持する入力。");
    await editorInput.focus();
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
    await expect
      .poll(async () => (await f.call("settings.get")).ui?.custom?.enabled)
      .toBe(false);
    expect((await f.call("settings.get")).ui.custom.css).toContain(
      "display:none",
    );
    // A declarative palette must not turn the disabled personal CSS back on.
    await f.page.getByLabel("拡張UIプロファイル", { exact: true }).selectOption("novel.paper-ui/paper");
    await panel.getByRole("button", { name: "拡張UIを適用", exact: true }).click();
    await expect(f.page.locator(".sidebar")).toBeVisible();
    await expect.poll(async () => (await f.call("settings.get")).ui?.custom?.enabled).toBe(false);
    expect((await f.call("settings.get")).ui.custom.css).toContain("display:none");
    await f.restart();
    await expect(f.page.locator(".sidebar")).toBeVisible();
    await expect(f.page.locator('[data-ui-panel="settings"]')).toBeVisible();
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

test("同梱拡張を検索・切替し、設定と同期して必要な画面だけ読み込む", async () => {
  const f = await fixture();
  try {
    await f.page.getByRole("button", { name: "拡張", exact: true }).click();
    const manager = () => f.page.getByRole("region", { name: "同梱拡張", exact: true });
    await expect(manager().getByRole("checkbox")).toHaveCount(9);
    await f.page.screenshot({ path: test.info().outputPath("builtin-extensions.png") });
    await manager().getByLabel("同梱拡張を検索").fill("novel.builtin.snippets");
    await expect(manager().getByRole("checkbox")).toHaveCount(1);
    await manager().getByRole("checkbox", { name: "スニペット", exact: true }).uncheck();
    await expect(f.page.getByRole("button", { name: "スニペット", exact: true })).toBeHidden();
    await expect.poll(async () => (await f.call("settings.get")).features.snippets).toBe(false);
    await f.restart();
    await manager().getByLabel("同梱拡張を検索").fill("スニペット");
    await expect(manager().getByRole("checkbox", { name: "スニペット", exact: true })).not.toBeChecked();
    // Vite emits separate view chunks. A disabled extension must not load its UI.
    const loadedSnippets = async () => {
      const session = await f.page.context().newCDPSession(f.page);
      const scripts: string[] = [];
      session.on("Debugger.scriptParsed", ({ url }) => scripts.push(url));
      await session.send("Debugger.enable");
      await session.detach();
      return scripts.some(url => /\/snippet-panel-[^/]+\.js/.test(url));
    };
    expect(await loadedSnippets()).toBe(false);
    await f.page.keyboard.press("Control+Alt+s");
    expect(await loadedSnippets()).toBe(false);
    await manager().getByRole("checkbox", { name: "スニペット", exact: true }).check();
    await f.page.getByRole("button", { name: "設定", exact: true }).click();
    await expect(f.page.getByRole("checkbox", { name: "スニペット", exact: true })).toBeChecked();
    await f.page.getByRole("button", { name: "スニペット", exact: true }).click();
    await expect(f.page.getByRole("region", { name: "スニペット管理", exact: true })).toBeVisible();
    expect(await loadedSnippets()).toBe(true);
    await f.page.getByRole("button", { name: "スニペットを作成", exact: true }).click();
    await expect(f.page.getByLabel("スニペット名", { exact: true })).toBeFocused();
    await f.page.getByRole("button", { name: "この入力を破棄", exact: true }).focus();
    await f.page.keyboard.press("Tab");
    await expect(f.page.getByLabel("スニペット名", { exact: true })).toBeFocused();
    await f.page.getByLabel("スニペット名", { exact: true }).fill("保持する定型文");
    await f.page.getByLabel("スニペット本文", { exact: true }).fill("未保存の入力を保つ。");
    await f.page.getByRole("button", { name: "閉じて入力を保持", exact: true }).click();
    await f.page.getByRole("button", { name: "拡張", exact: true }).click();
    await manager().getByRole("checkbox", { name: "スニペット", exact: true }).click();
    await expect(manager().getByRole("checkbox", { name: "スニペット", exact: true })).toBeChecked();
    await expect(f.page.locator(".notification")).toContainText("使用中です");
    await f.page.getByRole("button", { name: "スニペット", exact: true }).click();
    await f.page.getByRole("button", { name: "編集中の定義に戻る", exact: true }).click();
    await expect(f.page.getByLabel("スニペット本文", { exact: true })).toHaveValue("未保存の入力を保つ。");
    await f.page.getByRole("button", { name: "この入力を破棄", exact: true }).click();
    expect(f.errors).toEqual([]);
  } finally {
    await f.close();
  }
});

test("執筆管理の保持中の入力は同梱拡張のオフ・オンでも失わない", async () => {
  const f = await fixture();
  try {
    await f.page.getByRole("button", { name: "執筆管理", exact: true }).click();
    const writing = f.page.getByRole("complementary", { name: "執筆管理", exact: true });
    await writing.getByRole("button", { name: "執筆記憶", exact: true }).click();
    await writing.getByRole("textbox", { name: /執筆記憶/ }).fill("まだ保存していない創作メモ");
    await writing.getByRole("button", { name: "執筆管理を閉じる", exact: true }).click();
    await f.page.getByRole("checkbox", { name: "執筆管理・今日の執筆机", exact: true }).uncheck();
    await expect(f.page.locator(".writing-panel")).toBeHidden();
    await f.page.getByRole("checkbox", { name: "執筆管理・今日の執筆机", exact: true }).check();
    await f.page.getByRole("button", { name: "執筆管理", exact: true }).click();
    await expect(writing.getByRole("textbox", { name: /執筆記憶/ })).toHaveValue("まだ保存していない創作メモ");
    expect(f.errors).toEqual([]);
  } finally {
    await f.close();
  }
});

test("UI部品を組み合わせ、衝突の優先順・操作ガイド・再起動後の表示と本文Undoを保つ", async () => {
  const f = await fixture();
  try {
    const page = f.page;
    const input = page.locator(".editor-pane textarea.inputarea").first();
    await input.focus();
    await page.keyboard.press("Control+End");
    await page.keyboard.insertText("組み合わせ前の追記。");
    const composer = page.locator(".ui-composer");
    await composer.getByText("UIを組み合わせる", { exact: true }).click();
    for (const name of ["迷わない操作", "ゆったり読む", "一段落に集中", "大きな文字・控えめな動き"])
      await composer.getByRole("checkbox", { name: `UI部品: ${name}`, exact: true }).check();
    // Selection is a draft, with no change to the live workbench before Apply.
    await expect(page.locator(".app")).toHaveAttribute("data-navigation-labels", "false");
    await expect(composer.locator(".ui-pattern-conflicts")).toContainText("操作ガイド：迷わない操作 → 一段落に集中を優先");
    await composer.getByRole("button", { name: "迷わない操作の優先度を上げる", exact: true }).click();
    await composer.getByRole("button", { name: "迷わない操作の優先度を上げる", exact: true }).click();
    await expect(composer.locator(".ui-pattern-conflicts")).toContainText("一段落に集中 → 迷わない操作を優先");
    await composer.locator(".ui-pattern-changes summary").click();
    await expect(composer.locator(".ui-pattern-changes")).toContainText("本文幅");
    await composer.getByRole("button", { name: "組み合わせを適用", exact: true }).click();
    await expect(page.locator(".app")).toHaveAttribute("data-navigation-labels", "true");
    await expect(page.locator('[data-ui-panel="explorer"] .activity-label')).toHaveText("作品");
    await expect(page.locator('[data-ui-panel="settings"]')).toHaveAttribute("aria-current", "page");
    await expect(page.locator(".app")).toHaveAttribute("data-prose-width", "40");
    await expect(page.locator("html")).toHaveAttribute("data-reduce-motion", "true");
    await expect(page.getByLabel("本文内のフォーカス", { exact: true })).toHaveValue("paragraph");
    const hints = page.getByRole("group", { name: "操作ガイド", exact: true });
    await hints.getByRole("button", { name: /^操作を探す/ }).click();
    await expect(page.locator(".palette")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(hints).toBeVisible();
    await hints.getByRole("button", { name: /^集中モードで執筆/ }).click();
    await expect(hints).toBeHidden();
    await page.keyboard.press("Escape");
    await expect(hints).toBeVisible();
    // Changing the workbench's layout must retain the actual editor model/history.
    await input.focus();
    await page.keyboard.press("Control+z");
    await page.keyboard.press("Control+s");
    await expect.poll(async () => (await f.call("document.read", { project_id: f.project.id, node_id: f.node.id })).content).toBe(f.content);
    await expect.poll(async () => {
      const settings = await f.call("settings.get");
      return [settings.ui?.commandHints, settings.ui?.reduceMotion, settings.ui?.custom?.fontSize];
    }).toEqual([true, true, 14]);
    // Labeled navigation remains usable in a smaller window and with compact density.
    await page.setViewportSize({ width: 900, height: 640 });
    await page.getByLabel("表示密度", { exact: true }).selectOption("compact");
    await page.locator('[data-ui-panel="settings"]').scrollIntoViewIfNeeded();
    await expect(page.locator('[data-ui-panel="settings"] .activity-label')).toBeVisible();
    expect((await page.locator('.center').boundingBox())!.width).toBeGreaterThan(240);
    await page.screenshot({ path: test.info().outputPath("ui-patterns.png") });
    await f.restart();
    await expect(f.page.locator(".app")).toHaveAttribute("data-navigation-labels", "true");
    await expect(f.page.getByRole("group", { name: "操作ガイド", exact: true })).toBeVisible();
    await expect(f.page.locator("html")).toHaveAttribute("data-reduce-motion", "true");
    expect(f.errors).toEqual([]);
  } finally { await f.close(); }
});

test("UI部品を検索・分類し、取り消し時は後から行った個別設定を残す", async () => {
  const f = await fixture();
  try {
    const page = f.page, composer = page.locator(".ui-composer");
    await composer.getByText("UIを組み合わせる", { exact: true }).click();
    await composer.getByLabel("UI部品の分類", { exact: true }).selectOption("navigation");
    // Check the declared category, rather than a fixed bundled-profile count.
    const navigationProfiles = await page.evaluate(async () => {
      const plugins = await (window as any).novel.system("plugins.list");
      return plugins.flatMap((plugin: any) => (plugin.ui_profiles || [])
        .filter((profile: any) => profile.category === "navigation")
        .map((profile: any) => `UI部品: ${profile.title}`)).sort();
    });
    expect(navigationProfiles).toContain("UI部品: 迷わない操作");
    await expect.poll(() => composer.getByRole("checkbox").evaluateAll((inputs) =>
      inputs.map((input) => input.getAttribute("aria-label")).sort(),
    )).toEqual(navigationProfiles);
    await composer.getByLabel("UI部品を検索", { exact: true }).fill("ショートカット付き");
    await expect(composer.getByRole("checkbox")).toHaveCount(1);
    await composer.getByRole("checkbox", { name: "UI部品: 迷わない操作", exact: true }).focus();
    await page.keyboard.press("Space");
    await composer.getByLabel("UI部品を検索", { exact: true }).fill("");
    await composer.getByLabel("UI部品の分類", { exact: true }).selectOption("");
    await composer.getByRole("checkbox", { name: "UI部品: 輪郭のはっきりした配色", exact: true }).check();
    await composer.getByRole("button", { name: "組み合わせを適用", exact: true }).click();
    await expect(page.locator(".editor-pane .monaco-editor").first()).toHaveCSS("background-color", "rgb(24, 33, 43)");
    await page.getByLabel("本文の書体", { exact: true }).selectOption("mono");
    await page.getByRole("checkbox", { name: "ナビゲーションに名前を表示", exact: true }).uncheck();
    await composer.getByRole("button", { name: "直前の組み合わせを戻す", exact: true }).click();
    await expect(page.getByLabel("本文の書体", { exact: true })).toHaveValue("mono");
    await expect(page.locator(".app")).toHaveAttribute("data-navigation-labels", "false");
    await expect(page.getByRole("group", { name: "操作ガイド", exact: true })).toHaveCount(0);
    await expect.poll(async () => (await f.call("settings.get")).ui?.custom?.colors?.dark).toEqual({});
    await expect(composer.getByRole("button", { name: "直前の組み合わせを戻す", exact: true })).toBeDisabled();
    await composer.getByLabel("UI部品を検索", { exact: true }).fill("存在しない部品");
    await expect(composer.getByText(/該当するUI部品がありません/)).toBeVisible();
    expect(f.errors).toEqual([]);
  } finally { await f.close(); }
});

test("設定画面を往復してCSS・JSON・選択とUndoを保持し、JSONで部品の順序を再利用する", async () => {
  const f = await fixture();
  try {
    let composer = f.page.locator(".ui-composer");
    let advanced = f.page.locator(".dynamic-customization");
    await composer.getByText("UIを組み合わせる", { exact: true }).click();
    await composer.getByRole("checkbox", { name: "UI部品: 迷わない操作", exact: true }).check();
    await composer.getByRole("button", { name: "組み合わせを適用", exact: true }).click();
    await advanced.getByText("自由なUI設定・拡張UIプロファイル", { exact: true }).click();
    await advanced.getByText("上級者向けカスタムCSS・JSON", { exact: true }).click();
    const cssDraft = ".titlebar { height:61px; }";
    const jsonDraft = '{"編集中":';
    await advanced.getByLabel("カスタムCSS", { exact: true }).fill(cssDraft);
    await advanced.getByLabel("UIプロファイルJSON", { exact: true }).fill(jsonDraft);
    await f.page.locator('[data-ui-panel="explorer"]').click();
    await f.page.locator('[data-ui-panel="settings"]').click();
    await expect(advanced.getByLabel("カスタムCSS", { exact: true })).toHaveValue(cssDraft);
    await expect(advanced.getByLabel("UIプロファイルJSON", { exact: true })).toHaveValue(jsonDraft);
    await expect(composer.getByRole("checkbox", { name: "UI部品: 迷わない操作", exact: true })).toBeChecked();
    await composer.getByRole("button", { name: "直前の組み合わせを戻す", exact: true }).click();
    await expect(f.page.locator(".command-hints")).toHaveCount(0);
    await advanced.getByRole("button", { name: "現在のUI設定をJSONに表示", exact: true }).click();
    const exported = await advanced.getByLabel("UIプロファイルJSON", { exact: true }).inputValue();
    expect(JSON.parse(exported).composition.profiles).toEqual(["novel.ui-patterns/guided"]);
    const missing = JSON.parse(exported);
    missing.composition.profiles.push("missing.ui/paper");
    await advanced.getByLabel("UIプロファイルJSON", { exact: true }).fill(JSON.stringify(missing));
    await advanced.getByRole("button", { name: "JSONを適用", exact: true }).click();
    await expect(composer.getByRole("alert")).toContainText("利用できなくなった部品");
    await expect(composer.getByRole("button", { name: "組み合わせを適用", exact: true })).toBeDisabled();
    await expect.poll(async () => (await f.call("settings.get")).ui?.commandHints).toBe(false);
    await f.restart();
    composer = f.page.locator(".ui-composer");
    advanced = f.page.locator(".dynamic-customization");
    await expect(f.page.getByLabel("アクセントカラー", { exact: true })).toBeVisible();
    await advanced.getByText("自由なUI設定・拡張UIプロファイル", { exact: true }).click();
    await advanced.getByText("上級者向けカスタムCSS・JSON", { exact: true }).click();
    await advanced.getByLabel("UIプロファイルJSON", { exact: true }).fill(exported);
    await advanced.getByRole("button", { name: "JSONを適用", exact: true }).click();
    await expect(composer.getByRole("checkbox", { name: "UI部品: 迷わない操作", exact: true })).toBeChecked();
    await composer.getByRole("button", { name: "組み合わせを適用", exact: true }).click();
    await expect.poll(async () => (await f.call("settings.get")).ui?.commandHints).toBe(true);
    expect((await f.call("document.read", { project_id: f.project.id, node_id: f.node.id })).content).toBe(f.content);
    expect(f.errors).toEqual([]);
  } finally { await f.close(); }
});
