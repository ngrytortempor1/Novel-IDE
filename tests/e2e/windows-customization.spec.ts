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
import { waitForFirstWindow } from "./first-window";
import { waitForStartupSettings } from "./startup-settings";

// Both windows-source and the unpacked Windows job discover this suite. Do not
// emulate win32 on Linux: drive paths, file URLs and key dispatch need real Windows.
test.skip(
  process.platform !== "win32",
  "実WindowsのパスとElectron入力で検証します",
);

const windows = test.extend<{
  desktop: {
    app: ElectronApplication;
    page: Page;
    root: string;
    user: string;
    errors: string[];
    project: any;
    node: any;
    content: string;
    call(method: string, params?: Record<string, unknown>): Promise<any>;
    restart(): Promise<void>;
  };
}>({
  desktop: async ({}, use) => {
    const root = fs.mkdtempSync(
      path.join(os.tmpdir(), "novel-win-ui-日本語 空白-"),
    );
    const user = path.join(root, "設定 #1");
    let app: ElectronApplication | undefined;
    let page!: Page;
    const errors: string[] = [];
    const launch = async () => {
      app = await electron.launch({
        executablePath: process.env.NOVEL_TEST_EXECUTABLE,
        args: process.env.NOVEL_TEST_EXECUTABLE
          ? ["--disable-gpu"]
          : [".", "--disable-gpu"],
        env: {
          ...process.env,
          NOVEL_USER_DATA: user,
          NOVEL_WORKSPACE: path.join(root, "原稿 & 資料"),
        },
      });
      page = await waitForFirstWindow(app);
      page.on("pageerror", (error) => errors.push(error.message));
    };
    const call = (method: string, params = {}) =>
      page.evaluate(
        ({ method, params }) => (window as any).novel.call(method, params),
        { method, params },
      );
    try {
      await launch();
      await waitForStartupSettings(page);
      const actual = await app!.evaluate(({ app }) => app.getPath("userData"));
      expect(fs.realpathSync.native(actual)).toBe(fs.realpathSync.native(user));
      expect(path.isAbsolute(actual)).toBe(true);
      expect(actual).toContain("\\");
      const project = await call("project.create", {
        name: "Windowsの自由な執筆机",
      });
      const content = "# 日本語の原稿\r\n𠮷と猫。é😀\r\n次の行。\r\n";
      const node = await call("node.create", {
        project_id: project.id,
        kind: "scene",
        title: "原稿",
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
      await use({
        get app() {
          return app!;
        },
        get page() {
          return page;
        },
        root,
        user,
        errors,
        project,
        node,
        content,
        call,
        async restart() {
          await app!.close();
          app = undefined;
          await launch();
        },
      });
    } finally {
      await app?.close();
      if (
        path.dirname(path.resolve(root)) !== path.resolve(os.tmpdir()) ||
        !path.basename(root).startsWith("novel-win-ui-")
      )
        throw Error("Unexpected fixture cleanup path");
      await fs.promises.rm(root, {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 100,
      });
    }
  },
});

windows(
  "Windowsの日本語・空白パスからUI拡張を導入し、再起動後も配色・書体・同梱拡張設定とCRLFを保つ",
  async ({ desktop: f }) => {
    const folder = path.join(f.root, "自作 UI #1");
    fs.mkdirSync(folder);
    const manifest = JSON.parse(
      fs.readFileSync("plugins/novel.paper-ui/manifest.json", "utf8"),
    );
    manifest.plugin_id = "test.windows-paper-ui";
    manifest.name = "Windowsパス検証UI";
    manifest.ui_profiles[0].title = "Windows用の紙とインク";
    manifest.ui_profiles[0].ui.custom.editorFontFamily =
      '"Yu Gothic", "Meiryo", sans-serif';
    fs.writeFileSync(
      path.join(folder, "manifest.json"),
      JSON.stringify(manifest),
    );
    fs.copyFileSync(
      "plugins/novel.paper-ui/plugin.wasm",
      path.join(folder, "plugin.wasm"),
    );
    // Supply only the native folder picker result; use the real install and schema checks.
    await f.app.evaluate(({ dialog }, selected) => {
      const original = dialog.showOpenDialog;
      dialog.showOpenDialog = (async () => {
        dialog.showOpenDialog = original;
        return { canceled: false, filePaths: [selected] };
      }) as typeof original;
    }, folder);
    await f.page.getByRole("button", { name: "拡張", exact: true }).click();
    await f.page
      .getByRole("button", { name: "フォルダから導入", exact: true })
      .click();
    await expect(
      f.page.getByText("Windowsパス検証UI", { exact: true }),
    ).toBeVisible();
    const installed = path.join(
      f.user,
      "plugins",
      manifest.plugin_id,
      "manifest.json",
    );
    expect(JSON.parse(fs.readFileSync(installed, "utf8")).ui_profiles).toEqual(
      manifest.ui_profiles,
    );
    await f.page.getByRole("button", { name: "設定", exact: true }).click();
    await f.page
      .getByText("自由なUI設定・拡張UIプロファイル", { exact: true })
      .click();
    await f.page
      .getByLabel("拡張UIプロファイル", { exact: true })
      .selectOption("test.windows-paper-ui/paper");
    await f.page
      .getByRole("button", { name: "拡張UIを適用", exact: true })
      .click();
    // Combine an imported profile from the Windows path with a bundled UI part.
    const composer = f.page.locator(".ui-composer");
    await composer.getByText("UIを組み合わせる", { exact: true }).click();
    await composer
      .getByRole("checkbox", { name: "UI部品: 迷わない操作", exact: true })
      .check();
    await composer
      .getByRole("checkbox", {
        name: "UI部品: Windows用の紙とインク",
        exact: true,
      })
      .check();
    await composer
      .getByRole("button", { name: "組み合わせを適用", exact: true })
      .click();
    await expect(f.page.locator(".app")).toHaveAttribute(
      "data-navigation-labels",
      "true",
    );
    await f.page
      .getByRole("checkbox", { name: "スニペット", exact: true })
      .uncheck();
    await expect
      .poll(async () => {
        const settings = await f.call("settings.get");
        return [
          settings.features?.snippets,
          settings.ui?.custom?.editorFontFamily,
        ];
      })
      .toEqual([false, '"Yu Gothic", "Meiryo", sans-serif']);
    await f.restart();
    await expect(f.page.locator(".app")).toHaveAttribute(
      "data-navigation-labels",
      "true",
    );
    await expect(
      f.page.getByRole("group", { name: "操作ガイド", exact: true }),
    ).toBeVisible();
    await expect(
      f.page.getByRole("checkbox", { name: "スニペット", exact: true }),
    ).not.toBeChecked();
    await expect(
      f.page.locator(".editor-pane .monaco-editor").first(),
    ).toHaveCSS("background-color", "rgb(41, 37, 31)");
    await expect(f.page.locator(".editor-pane .view-lines").first()).toHaveCSS(
      "font-family",
      /Yu Gothic/,
    );
    // Exercise a dynamically loaded view from a Windows file: URL after restart.
    await f.page
      .getByRole("checkbox", { name: "スニペット", exact: true })
      .check();
    await f.page.locator('[data-ui-panel="snippets"]').click();
    await expect(
      f.page.getByRole("region", { name: "スニペット管理", exact: true }),
    ).toBeVisible();
    expect(
      (
        await f.call("document.read", {
          project_id: f.project.id,
          node_id: f.node.id,
        })
      ).content,
    ).toBe(f.content);
    expect(f.errors).toEqual([]);
  },
);

windows(
  "Windowsの復旧ショートカットで非表示UIを戻し、Ctrl+ZとCtrl+SでCRLF原稿を維持する",
  async ({ desktop: f }) => {
    const input = () =>
      f.page.locator(".editor-pane textarea.inputarea").first();
    await f.page
      .getByText("自由なUI設定・拡張UIプロファイル", { exact: true })
      .click();
    await f.page
      .getByLabel("カスタムCSS", { exact: true })
      .fill(".sidebar, .activity { display:none !important; }");
    await input().focus();
    await f.page.keyboard.press("Control+End");
    await f.page.keyboard.insertText("Windowsでの未保存追記。");
    await f.page
      .getByRole("button", { name: "CSSを適用", exact: true })
      .click();
    await expect(f.page.locator(".sidebar")).toBeHidden();
    await f.page.keyboard.press("Control+Alt+Shift+Backspace");
    await expect(f.page.locator(".sidebar")).toBeVisible();
    await expect(
      f.page.locator(".editor-pane .view-lines").first(),
    ).toContainText("Windowsでの未保存追記。");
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
      .poll(async () => (await f.call("settings.get")).ui?.custom?.enabled)
      .toBe(false);
    await f.restart();
    await expect(f.page.locator(".sidebar")).toBeVisible();
    expect(
      (
        await f.call("document.read", {
          project_id: f.project.id,
          node_id: f.node.id,
        })
      ).content,
    ).toBe(f.content);
    expect(f.errors).toEqual([]);
  },
);
