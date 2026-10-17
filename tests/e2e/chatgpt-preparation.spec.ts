import { waitForFirstWindow } from "./first-window";
import { test, expect, _electron as electron } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { waitForStartupSettings } from "./startup-settings";

test("ChatGPT接続部は操作前に認証・送信を開始せず、原稿編集と保存を維持する", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "novel-chatgpt-preparation-"));
  const app = await electron.launch({
    executablePath: process.env.NOVEL_TEST_EXECUTABLE,
    args: process.env.NOVEL_TEST_EXECUTABLE ? ["--disable-gpu"] : [".", "--disable-gpu"],
    env: { ...process.env, NOVEL_WORKSPACE: path.join(root, "workspace"), NOVEL_USER_DATA: path.join(root, "user") },
  });
  try {
    const page = await waitForFirstWindow(app);
    const errors: string[] = [], network: string[] = [];
    page.on("pageerror", e => errors.push(e.message));
    page.on("request", request => { if (/^https?:/.test(request.url())) network.push(request.url()); });
    const system = (action: string, params = {}) => page.evaluate(({ action, params }) => (window as any).novel.system(action, params), { action, params });
    const call = (method: string, params = {}) => page.evaluate(({ method, params }) => (window as any).novel.call(method, params), { method, params });
    await expect(page.getByRole("button", { name: "新しい作品をはじめる" })).toBeVisible();
    await waitForStartupSettings(page);
    const status = await system("auth.chatgpt.status");
    expect(status).toEqual({ prepared: true, connectorInstalled: true, busy: false, connected: false, planUsageEnabled: false, account: null });
    expect((await system("auth.status")).siwc).toBe("available");
    await expect(system("auth.chatgpt.signin", { access_token: "test-secret" })).rejects.toThrow();
    expect(await system("auth.chatgpt.cancel")).toEqual(status);
    expect(await system("auth.chatgpt.signout")).toEqual(status);
    const project = await call("project.create", { name: "ChatGPT準備の人工作品" });
    const node = await call("node.create", { project_id: project.id, kind: "scene", title: "保護する原稿", content: "保存成功した本文。\r\n" });
    await call("settings.set", { active_project: project.id, tabs: [{ id: node.id, project_id: project.id }], active: node.id, panel: "explorer", aiVisible: false });
    await page.reload();
    const editor = page.locator('.editor-pane[data-pane="main"] textarea.inputarea');
    await expect(editor).toBeAttached();
    await editor.focus();
    await page.keyboard.press("Control+End");
    await page.keyboard.insertText("準備後も編集できる。");
    await page.keyboard.press("Control+s");
    await expect.poll(async () => (await call("document.read", { project_id: project.id, node_id: node.id })).content).toBe("保存成功した本文。\r\n準備後も編集できる。");
    expect(await system("auth.chatgpt.status")).toEqual(status);
    expect(fs.existsSync(path.join(root, "user", "provider.enc"))).toBe(false);
    expect(network).toEqual([]);
    expect(errors).toEqual([]);
  } finally {
    await app.close();
    await fs.promises.rm(root, { recursive: true, force: true });
  }
});
