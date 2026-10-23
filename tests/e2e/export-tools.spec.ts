import {
  test,
  expect,
  _electron as electron,
  type ElectronApplication,
} from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { waitForFirstWindow } from "./first-window";
import { waitForStartupSettings } from "./startup-settings";

test("端末専用のLibreOfficeを画面から選択・再起動復元・解除し、失敗や取消では元の設定を保持する", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "novel-export-tools-ui-"));
  const user = path.join(root, "user");
  const directory = path.join(root, "日本語 空白 # 導入先");
  fs.mkdirSync(directory);
  const selected = path.join(
    directory,
    process.platform === "win32" ? "soffice.exe" : "soffice",
  );
  // This fixture checks native path selection and persistence, without executing
  // a selected program. Core integration separately verifies real LibreOffice.
  fs.writeFileSync(selected, "selected executable fixture", { mode: 0o700 });
  const file = path.join(user, "export-tools.json");
  const errors: string[] = [];
  let app: ElectronApplication | undefined;
  const launch = async () => {
    app = await electron.launch({
      executablePath: process.env.NOVEL_TEST_EXECUTABLE,
      args: process.env.NOVEL_TEST_EXECUTABLE
        ? ["--disable-gpu"]
        : [".", "--disable-gpu"],
      env: {
        ...process.env,
        NOVEL_WORKSPACE: path.join(root, "workspace"),
        NOVEL_USER_DATA: user,
      },
    });
    const page = await waitForFirstWindow(app);
    page.on("pageerror", (error) => errors.push(error.message));
    return page;
  };
  try {
    let page = await launch();
    await waitForStartupSettings(page);
    await page.evaluate(async () => {
      const api = (window as any).novel;
      const project = await api.call("project.create", {
        name: "変換ツール設定",
      });
      await api.call("node.create", {
        project_id: project.id,
        kind: "scene",
        title: "原稿",
        content: "保持する本文。",
      });
      await api.call("settings.set", {
        active_project: project.id,
        panel: "settings",
        sidebar: true,
      });
    });
    await page.reload();
    const panel = () =>
      page.getByRole("region", { name: "LibreOfficeの設定", exact: true });
    const choose = async (value: string | null) => {
      await app!.evaluate(({ dialog }, chosen) => {
        dialog.showOpenDialog = async () => ({
          canceled: chosen === null,
          filePaths: chosen ? [chosen] : [],
        });
      }, value);
      await panel()
        .getByRole("button", { name: "LibreOfficeを選択", exact: true })
        .click();
      await expect(
        panel().getByRole("button", { name: "LibreOfficeを選択", exact: true }),
      ).toBeEnabled();
    };
    await expect(panel()).toContainText("自動検出を使用します");
    await choose(selected);
    await expect(panel().locator("code")).toHaveText(fs.realpathSync(selected));
    const saved = fs.readFileSync(file, "utf8");
    expect(JSON.parse(saved).libreoffice).toBe(fs.realpathSync(selected));
    const workspaceSettings = await page.evaluate(() =>
      (window as any).novel.call("settings.get"),
    );
    expect(JSON.stringify(workspaceSettings)).not.toContain(selected);

    await choose(null);
    expect(fs.readFileSync(file, "utf8")).toBe(saved);
    expect(
      await page.evaluate(async (injected) => {
        try {
          await (window as any).novel.system("export.tools.choose", {
            libreoffice: injected,
          });
          return false;
        } catch {
          return true;
        }
      }, selected),
    ).toBe(true);
    expect(fs.readFileSync(file, "utf8")).toBe(saved);
    await choose(path.join(directory, "missing.exe"));
    await expect(panel().getByRole("alert")).toContainText(
      "設定できませんでした",
    );
    expect(fs.readFileSync(file, "utf8")).toBe(saved);
    expect(
      await page.evaluate(async () => {
        try {
          await (window as any).novel.call("export.configure", {
            libreoffice: null,
          });
          return false;
        } catch {
          return true;
        }
      }),
    ).toBe(true);

    await app!.close();
    app = undefined;
    page = await launch();
    await expect(panel().locator("code")).toHaveText(fs.realpathSync(selected));
    await panel()
      .getByRole("button", { name: "自動検出に戻す", exact: true })
      .click();
    await expect(panel()).toContainText("自動検出を使用します");
    expect(JSON.parse(fs.readFileSync(file, "utf8")).libreoffice).toBeNull();
    expect(errors).toEqual([]);
  } finally {
    await app?.close();
    fs.rmSync(root, {
      recursive: true,
      force: true,
      maxRetries: 8,
      retryDelay: 200,
    });
  }
});
