import { test, expect, _electron as electron, type ElectronApplication, type Page } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { waitForFirstWindow } from "./first-window";
import { waitForStartupSettings } from "./startup-settings";

// Linux CI has no OS keyring. This process-only fixture uses authenticated
// encryption; Windows runs the same round trip with the real DPAPI backend.
async function prepareStorage(app: ElectronApplication, encryptionKey: string) {
  await app.evaluate(({ safeStorage }, secret) => {
    if (process.platform !== "linux") return;
    const crypto = process.getBuiltinModule("crypto") as typeof import("node:crypto");
    const key = Buffer.from(secret, "hex");
    safeStorage.isEncryptionAvailable = () => true;
    safeStorage.getSelectedStorageBackend = () => "gnome_libsecret";
    safeStorage.encryptString = (text) => {
      const nonce = crypto.randomBytes(12);
      const cipher = crypto.createCipheriv("aes-256-gcm", key, nonce);
      const ciphertext = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
      return Buffer.concat([nonce, cipher.getAuthTag(), ciphertext]);
    };
    safeStorage.decryptString = (bytes) => {
      const decipher = crypto.createDecipheriv("aes-256-gcm", key, bytes.subarray(0, 12));
      decipher.setAuthTag(bytes.subarray(12, 28));
      return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString("utf8");
    };
  }, encryptionKey);
}

async function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "novel-search-key-"));
  const encryptionKey = randomBytes(32).toString("hex");
  const credential = path.join(root, "user", "research-search.enc");
  let app: ElectronApplication;
  let page: Page;
  const errors: string[] = [];
  const launch = async () => {
    app = await electron.launch({
      executablePath: process.env.NOVEL_TEST_EXECUTABLE,
      args: process.env.NOVEL_TEST_EXECUTABLE ? ["--disable-gpu"] : [".", "--disable-gpu"],
      env: { ...process.env, NOVEL_WORKSPACE: path.join(root, "workspace"), NOVEL_USER_DATA: path.join(root, "user") },
    });
    await prepareStorage(app, encryptionKey);
    page = await waitForFirstWindow(app);
    page.on("pageerror", (error) => errors.push(error.message));
  };
  await launch();
  await waitForStartupSettings(page!);
  await page!.evaluate(async () => {
    const api = (window as any).novel;
    const project = await api.call("project.create", { name: "検索接続設定の検証" });
    const scene = await api.call("node.create", { project_id: project.id, kind: "scene", title: "原稿", content: "検索設定で変えてはいけない本文。" });
    await api.call("library.create", { name: "設定検証の資料庫", theme: "検索接続" });
    await api.call("settings.set", { active_project: project.id, active: scene.id, tabs: [{ id: scene.id, project_id: project.id }], bottom: false, aiVisible: false });
  });
  await page!.reload();
  return {
    get app() { return app!; },
    get page() { return page!; },
    credential,
    errors,
    async open() {
      await expect(page.locator(".editor-pane textarea.inputarea").first()).toBeAttached();
      if (!(await page.getByRole("button", { name: "資料庫と世界観", exact: true }).isVisible()))
        await page.getByRole("button", { name: "執筆管理", exact: true }).click();
      await page.getByRole("button", { name: "資料庫と世界観", exact: true }).click();
      const library = page.getByRole("region", { name: "資料庫と世界観", exact: true });
      await library.getByRole("button", { name: "調査状況", exact: true }).click();
      await library.getByText("Web検索の接続", { exact: true }).click();
      const panel = library.getByRole("region", { name: "Brave Search APIキーの設定", exact: true });
      await expect(panel).toBeVisible();
      await panel.getByRole("button", { name: "状態を再確認", exact: true }).click();
      await expect(panel).toHaveAttribute("aria-busy", "false");
      return panel;
    },
    async restart() { await app!.close(); await launch(); },
    async close() {
      await app!.close();
      if (path.dirname(path.resolve(root)) !== path.resolve(os.tmpdir()) || !path.basename(root).startsWith("novel-search-key-"))
        throw Error("Unexpected fixture cleanup path");
      await fs.promises.rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    },
  };
}

test("Brave検索キーを暗号保存・置換し、再起動後も状態を確認して明示的に削除できる", async () => {
  const f = await fixture();
  const first = "synthetic-brave-first";
  const replacement = "synthetic-brave-replacement";
  try {
    let panel = await f.open();
    const input = () => panel.getByLabel("検索APIキー", { exact: true });
    await expect(panel).toContainText("検索APIキーは未設定です。");
    await expect(panel.getByRole("button", { name: "検索APIキーを保存", exact: true })).toBeDisabled();
    await input().fill(first);
    await panel.getByRole("button", { name: "検索APIキーを保存", exact: true }).click();
    await expect(panel).toContainText("検索APIキーを保存済みです。");
    await expect(input()).toHaveValue("");
    const previous = fs.readFileSync(f.credential);
    expect(previous.includes(Buffer.from(first))).toBe(false);
    const emptyRejected = await f.page.evaluate(async () => {
      try { await (window as any).novel.system("research.search_key.set", { key: " " }); return false; }
      catch { return true; }
    });
    expect(emptyRejected).toBe(true);
    expect(fs.readFileSync(f.credential).equals(previous)).toBe(true);
    await input().fill(replacement);
    await panel.getByRole("button", { name: "検索APIキーを置き換える", exact: true }).click();
    await expect(input()).toHaveValue("");
    await expect.poll(() => fs.readFileSync(f.credential).equals(previous)).toBe(false);
    await f.restart();
    panel = await f.open();
    await expect(panel).toContainText("検索APIキーを保存済みです。");
    expect(await f.app.evaluate(({ safeStorage, app }, expected) => {
      const fs = process.getBuiltinModule("fs") as typeof import("node:fs");
      const path = process.getBuiltinModule("path") as typeof import("node:path");
      return safeStorage.decryptString(fs.readFileSync(path.join(app.getPath("userData"), "research-search.enc"))) === expected;
    }, replacement)).toBe(true);
    const saved = await f.page.evaluate(async () => ({
      status: await (window as any).novel.system("research.search_key.status"),
      settings: await (window as any).novel.call("settings.get"),
    }));
    expect(saved.status).toEqual({ configured: true, secure: true });
    expect(JSON.stringify(saved)).not.toContain(first);
    expect(JSON.stringify(saved)).not.toContain(replacement);
    await panel.getByRole("button", { name: "検索APIキーを削除", exact: true }).click();
    await expect(panel).toContainText("検索APIキーは未設定です。");
    expect(fs.existsSync(f.credential)).toBe(false);
    expect(f.errors).toEqual([]);
  } finally { await f.close(); }
});

test("検索キーの置換失敗で旧キーと秘密を保護し、安全な保存領域が使えなくても削除できる", async () => {
  const f = await fixture();
  const secret = "synthetic-search-key-failed-secret";
  try {
    const panel = await f.open();
    const input = panel.getByLabel("検索APIキー", { exact: true });
    await input.fill("synthetic-search-key-old");
    await panel.getByRole("button", { name: "検索APIキーを保存", exact: true }).click();
    await expect(panel).toContainText("検索APIキーを保存済みです。");
    const previous = fs.readFileSync(f.credential);
    await f.app.evaluate(({ safeStorage }, value) => {
      safeStorage.encryptString = () => { throw Error(`synthetic failure: ${value}`); };
    }, secret);
    await input.fill(secret);
    await panel.getByRole("button", { name: "検索APIキーを置き換える", exact: true }).click();
    await expect(panel).toContainText("検索APIキーを保存できませんでした。");
    await expect(input).toHaveValue("");
    await expect(panel).not.toContainText(secret);
    expect(fs.readFileSync(f.credential).equals(previous)).toBe(true);
    await f.app.evaluate(({ safeStorage }) => { safeStorage.isEncryptionAvailable = () => false; });
    await panel.getByRole("button", { name: "状態を再確認", exact: true }).click();
    await expect(panel).toContainText("OSの安全な保存領域を利用できないため");
    await expect(input).toBeDisabled();
    await panel.getByRole("button", { name: "検索APIキーを削除", exact: true }).click();
    await expect(panel).toContainText("検索APIキーは未設定です。");
    expect(fs.existsSync(f.credential)).toBe(false);
    expect(f.errors).toEqual([]);
  } finally { await f.close(); }
});
