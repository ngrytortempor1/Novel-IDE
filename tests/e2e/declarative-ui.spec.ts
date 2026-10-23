import { test, expect, _electron as electron } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { waitForFirstWindow } from "./first-window";
import { waitForStartupSettings } from "./startup-settings";

test("JSONだけのUI拡張を導入・適用・再起動・削除し、実行権限を与えない", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "novel-declarative-ui-"));
  const source = path.join(root, "自分の UI拡張");
  fs.mkdirSync(source);
  const manifest = {
    plugin_id: "user.declarative-ui", name: "私の宣言UI", publisher: "test", version: "1.0.0",
    api_version: "1.0.0", runtime: "ui", capabilities: [], dependencies: [],
    ui_profiles: [{ id: "named", title: "私の見やすい表示", ui: { navigationLabels: true, reduceMotion: true } }],
  };
  fs.writeFileSync(path.join(source, "manifest.json"), JSON.stringify(manifest));
  fs.writeFileSync(path.join(source, "ignored.js"), "throw Error('must never execute')");
  const launch = () => electron.launch({
    executablePath: process.env.NOVEL_TEST_EXECUTABLE,
    args: process.env.NOVEL_TEST_EXECUTABLE ? ["--disable-gpu"] : [".", "--disable-gpu"],
    env: { ...process.env, NOVEL_WORKSPACE: path.join(root, "workspace"), NOVEL_USER_DATA: path.join(root, "user") },
  });
  let app = await launch();
  let page = await waitForFirstWindow(app);
  const errors: string[] = [];
  const observe = () => page.on("pageerror", (error) => errors.push(error.message));
  const call = (method: string, params = {}) => page.evaluate(({ method, params }) => (window as any).novel.call(method, params), { method, params });
  const system = (action: string, params = {}) => page.evaluate(({ action, params }) => (window as any).novel.system(action, params), { action, params });
  const installed = path.join(root, "user/plugins", manifest.plugin_id);
  try {
    observe();
    await waitForStartupSettings(page);
    const project = await call("project.create", { name: "宣言UI検証" });
    await call("settings.set", { active_project: project.id, panel: "plugins", aiVisible: false, bottom: false });
    await page.reload();
    await app.evaluate(({ dialog }, source) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [source] }); }, source);
    await page.getByRole("button", { name: "フォルダから導入", exact: true }).click();
    const card = () => page.locator(".plugin-card").filter({ hasText: manifest.name });
    await expect(card()).toBeVisible();
    expect(fs.readdirSync(installed)).toEqual(["manifest.json"]);
    await expect(card().getByRole("button", { name: "権限を確認して有効化", exact: true })).toHaveCount(0);
    await expect(card().getByRole("button", { name: "実行", exact: true })).toHaveCount(0);
    await expect(system("plugins.activate", { plugin_id: manifest.plugin_id })).rejects.toThrow(/UI専用/);
    await expect(system("plugins.run", { plugin_id: manifest.plugin_id })).rejects.toThrow(/UI専用/);
    await expect(system("plugins.uninstall", { plugin_id: "novel.declarative-ui" })).rejects.toThrow(/同梱/);
    await card().getByRole("button", { name: "UI設定を開く" }).click();
    await page.getByText("自由なUI設定・拡張UIプロファイル", { exact: true }).click();
    await page.getByLabel("拡張UIプロファイル", { exact: true }).selectOption(`${manifest.plugin_id}/named`);
    await page.getByRole("button", { name: "拡張UIを適用", exact: true }).click();
    await expect.poll(async () => (await call("settings.get")).ui?.navigationLabels).toBe(true);
    await app.close();
    app = await launch();
    page = await waitForFirstWindow(app);
    observe();
    await waitForStartupSettings(page);
    expect((await system("plugins.list")).some((item: any) => item.plugin_id === manifest.plugin_id)).toBe(true);
    await expect(page.locator("html")).toHaveAttribute("data-reduce-motion", "true");
    await page.locator('[data-ui-panel="plugins"]').click();
    await card().getByRole("button", { name: "アンインストール", exact: true }).click();
    await expect(card()).toHaveCount(0);
    expect(fs.existsSync(installed)).toBe(false);
    expect((await call("settings.get")).ui.navigationLabels).toBe(true);
    fs.writeFileSync(path.join(source, "manifest.json"), JSON.stringify({ ...manifest, entry: "plugin.wasm", capabilities: ["document.read"] }));
    await app.evaluate(({ dialog }, source) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [source] }); }, source);
    await expect(system("plugins.install")).rejects.toThrow();
    expect(fs.existsSync(installed)).toBe(false);
    expect(errors).toEqual([]);
  } finally {
    await app.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
