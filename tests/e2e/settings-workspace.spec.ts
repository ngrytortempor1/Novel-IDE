import { test, expect, _electron as electron, type Page } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { waitForFirstWindow } from "./first-window";
import { waitForStartupSettings } from "./startup-settings";

function seed(root: string, model: string) {
  fs.mkdirSync(root, { recursive: true });
  fs.writeFileSync(path.join(root, "settings.json"), JSON.stringify({
    panel: "settings", aiVisible: true, reasoningEffort: "low",
    aiConnection: { provider: "local", models: { local: model }, endpoint: "http://127.0.0.1:11434/v1" },
  }));
}
async function pauseSettingsClock(page: Page) {
  await page.evaluate(() => { (window as any).__nativePerformance = window.performance; });
  await page.clock.install();
  await page.evaluate(() => { Object.defineProperty(window, "performance", { value: (window as any).__nativePerformance, configurable: true }); });
  await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now()) + 100));
}
const launch = (root: string) => electron.launch({
  executablePath: process.env.NOVEL_TEST_EXECUTABLE,
  args: process.env.NOVEL_TEST_EXECUTABLE ? ["--disable-gpu"] : [".", "--disable-gpu"],
  env: { ...process.env, NOVEL_WORKSPACE: path.join(root, "first"), NOVEL_USER_DATA: path.join(root, "user") },
});
const saved = (root: string) => JSON.parse(fs.readFileSync(path.join(root, "settings.json"), "utf8"));
const effort = (page: Page) => page.locator(".ai-sidebar").getByLabel("Reasoning Effort", { exact: true });

test("workspace切替のMain応答が遅れてもAI接続・推論設定を別フォルダーへ書き込まない", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "novel-settings-boundary-"));
  const first = path.join(root, "first"), second = path.join(root, "second");
  seed(first, "first-model");
  seed(second, "second-model");
  const app = await launch(root);
  try {
    const page = await waitForFirstWindow(app);
    await waitForStartupSettings(page);
    await expect(effort(page)).toBeEnabled();
    await pauseSettingsClock(page);
    await effort(page).selectOption("high");
    await app.evaluate(({ dialog, ipcMain }, second) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [second] });
      const original = (ipcMain as any)._invokeHandlers.get("novel:system");
      ipcMain.removeHandler("novel:system");
      ipcMain.handle("novel:system", async (event, action, params) => {
        const result = await original(event, action, params);
        if (action === "workspace.choose" && result) {
          (globalThis as any).__settingsWorkspaceSwitched = true;
          await new Promise<void>((resolve) => { (globalThis as any).__settingsReleaseReply = resolve; });
        }
        return result;
      });
    }, second);
    await page.getByRole("main").getByRole("button", { name: "ワークスペースを開く", exact: true }).click();
    await expect.poll(() => app.evaluate(() => !!(globalThis as any).__settingsWorkspaceSwitched)).toBe(true);
    // Main now addresses the second workspace while Renderer still displays
    // the first. Force the old autosave deadline inside that exact interval.
    await page.clock.runFor(400);
    expect(saved(first).reasoningEffort).toBe("high");
    expect(saved(second).aiConnection.models.local).toBe("second-model");
    expect(saved(second).reasoningEffort).toBe("low");
    await app.evaluate(() => (globalThis as any).__settingsReleaseReply());
    await expect(page.getByLabel("モデル名", { exact: true })).toHaveValue("second-model");
    await expect(effort(page)).toHaveValue("low");

    await app.evaluate(({ dialog }) => {
      dialog.showOpenDialog = async () => ({ canceled: true, filePaths: [] });
    });
    await page.getByRole("main").getByRole("button", { name: "ワークスペースを開く", exact: true }).click();
    await effort(page).selectOption("medium");
    await page.clock.runFor(400);
    await expect.poll(() => saved(second).reasoningEffort).toBe("medium");
    expect(saved(first).reasoningEffort).toBe("high");
  } finally {
    await app.evaluate(() => (globalThis as any).__settingsReleaseReply?.()).catch(() => {});
    await app.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("Reasoning Effort変更直後に通常終了しても再起動で最後の選択を復元する", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "novel-settings-close-"));
  const first = path.join(root, "first");
  seed(first, "closing-model");
  let app = await launch(root);
  try {
    let page = await waitForFirstWindow(app);
    await waitForStartupSettings(page);
    await expect(effort(page)).toBeEnabled();
    await pauseSettingsClock(page);
    await effort(page).selectOption("high");
    // No settings timer is advanced after the selection. Exercise the real
    // window-close -> before-close -> Renderer flush -> Main close path.
    const closed = app.waitForEvent("close");
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
    await closed;
    expect(saved(first).reasoningEffort).toBe("high");
    app = await launch(root);
    page = await waitForFirstWindow(app);
    await waitForStartupSettings(page);
    await expect(effort(page)).toHaveValue("high");
    await expect(page.getByLabel("モデル名", { exact: true })).toHaveValue("closing-model");
  } finally {
    await app.close().catch(() => {});
    fs.rmSync(root, { recursive: true, force: true });
  }
});
