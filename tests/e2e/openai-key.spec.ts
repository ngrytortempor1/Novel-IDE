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
import { randomBytes } from "node:crypto";
import { waitForFirstWindow } from "./first-window";
import { waitForStartupSettings } from "./startup-settings";

// Only the test's Linux process replaces the unavailable OS keyring boundary.
// The Windows runs use real safeStorage/DPAPI for the same round-trip checks.
async function prepareStorage(app: ElectronApplication, encryptionKey: string) {
  await app.evaluate(({ safeStorage }, secret) => {
    if (process.platform !== "linux") return;
    const crypto = process.getBuiltinModule(
      "crypto",
    ) as typeof import("node:crypto");
    const key = Buffer.from(secret, "hex");
    safeStorage.isEncryptionAvailable = () => true;
    safeStorage.getSelectedStorageBackend = () => "gnome_libsecret";
    safeStorage.encryptString = (text) => {
      const nonce = crypto.randomBytes(12);
      const cipher = crypto.createCipheriv("aes-256-gcm", key, nonce);
      const ciphertext = Buffer.concat([
        cipher.update(text, "utf8"),
        cipher.final(),
      ]);
      return Buffer.concat([nonce, cipher.getAuthTag(), ciphertext]);
    };
    safeStorage.decryptString = (bytes) => {
      const decipher = crypto.createDecipheriv(
        "aes-256-gcm",
        key,
        bytes.subarray(0, 12),
      );
      decipher.setAuthTag(bytes.subarray(12, 28));
      return Buffer.concat([
        decipher.update(bytes.subarray(28)),
        decipher.final(),
      ]).toString("utf8");
    };
  }, encryptionKey);
}

async function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "novel-openai-key-"));
  const encryptionKey = randomBytes(32).toString("hex");
  const credential = path.join(root, "user", "provider.enc");
  let app: ElectronApplication;
  let page: Page;
  const errors: string[] = [];
  const launch = async () => {
    app = await electron.launch({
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
    await prepareStorage(app, encryptionKey);
    page = await waitForFirstWindow(app);
    page.on("pageerror", (error) => errors.push(error.message));
  };
  await launch();
  await waitForStartupSettings(page!);
  const project = await page!.evaluate(() =>
    (window as any).novel.call("project.create", { name: "APIキー設定検証" }),
  );
  await page!.evaluate(
    (id) =>
      (window as any).novel.call("settings.set", {
        active_project: id,
        panel: "explorer",
        aiVisible: true,
      }),
    project.id,
  );
  await page!.reload();
  const open = async () => {
    await page.getByLabel("AI接続", { exact: true }).selectOption("openai");
    const panel = page
      .locator(".ai-sidebar")
      .getByRole("region", { name: "OpenAI APIキーの設定", exact: true });
    await expect(panel).toBeVisible();
    await panel
      .getByRole("button", { name: "状態を再確認", exact: true })
      .click();
    await expect(
      panel.getByRole("button", { name: "状態を再確認", exact: true }),
    ).toBeEnabled();
    return panel;
  };
  return {
    get app() {
      return app!;
    },
    get page() {
      return page!;
    },
    credential,
    errors,
    open,
    async restart() {
      await app!.close();
      await launch();
    },
    async close() {
      await app!.close();
      if (
        path.dirname(path.resolve(root)) !== path.resolve(os.tmpdir()) ||
        !path.basename(root).startsWith("novel-openai-key-")
      )
        throw Error("Unexpected fixture cleanup path");
      await fs.promises.rm(root, {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 100,
      });
    },
  };
}

test("OpenAI APIキーを暗号保存・置換し、再起動後の状態確認と削除を画面から行う", async () => {
  const f = await fixture();
  const first = "sk-synthetic-key-first-do-not-use";
  const replacement = "sk-synthetic-key-replacement-do-not-use";
  try {
    let panel = await f.open();
    await expect(panel).toContainText("APIキーは未設定です。");
    await panel.getByLabel("OpenAI APIキー", { exact: true }).fill(first);
    await expect(
      panel.getByLabel("OpenAI APIキー", { exact: true }),
    ).toHaveAttribute("type", "password");
    await panel
      .getByRole("button", { name: "APIキーを保存", exact: true })
      .click();
    await expect(panel).toContainText("APIキーを保存済みです。");
    await expect(
      panel.getByLabel("OpenAI APIキー", { exact: true }),
    ).toHaveValue("");
    const originalBytes = fs.readFileSync(f.credential);
    expect(originalBytes.includes(Buffer.from(first))).toBe(false);
    // Validate actual decryption only inside Main, without returning the secret.
    expect(
      await f.app.evaluate(({ safeStorage, app }, expected) => {
        const fs = process.getBuiltinModule("fs") as typeof import("node:fs");
        const path = process.getBuiltinModule(
          "path",
        ) as typeof import("node:path");
        return (
          safeStorage.decryptString(
            fs.readFileSync(path.join(app.getPath("userData"), "provider.enc")),
          ) === expected
        );
      }, first),
    ).toBe(true);
    await panel.getByLabel("OpenAI APIキー", { exact: true }).fill(replacement);
    await panel
      .getByRole("button", { name: "APIキーを置き換える", exact: true })
      .click();
    await expect(
      panel.getByLabel("OpenAI APIキー", { exact: true }),
    ).toHaveValue("");
    await expect
      .poll(() => fs.readFileSync(f.credential).equals(originalBytes))
      .toBe(false);
    await f.restart();
    panel = await f.open();
    await expect(panel).toContainText("APIキーを保存済みです。");
    await expect(
      panel.getByLabel("OpenAI APIキー", { exact: true }),
    ).toHaveValue("");
    const saved = await f.page.evaluate(async () => ({
      status: await (window as any).novel.system("auth.status"),
      settings: await (window as any).novel.call("settings.get"),
    }));
    expect(JSON.stringify(saved)).not.toContain(first);
    expect(JSON.stringify(saved)).not.toContain(replacement);
    expect(
      await f.app.evaluate(({ safeStorage, app }, expected) => {
        const fs = process.getBuiltinModule("fs") as typeof import("node:fs");
        const path = process.getBuiltinModule(
          "path",
        ) as typeof import("node:path");
        return (
          safeStorage.decryptString(
            fs.readFileSync(path.join(app.getPath("userData"), "provider.enc")),
          ) === expected
        );
      }, replacement),
    ).toBe(true);
    await panel
      .getByRole("button", { name: "APIキーを削除", exact: true })
      .click();
    await expect(panel).toContainText("APIキーは未設定です。");
    expect(fs.existsSync(f.credential)).toBe(false);
    expect(f.errors).toEqual([]);
  } finally {
    await f.close();
  }
});

test("OSの安全な保存領域が使えない場合は保存を止め、保存済みキーの削除を許可する", async () => {
  const f = await fixture();
  try {
    let panel = await f.open();
    await panel
      .getByLabel("OpenAI APIキー", { exact: true })
      .fill("sk-synthetic-existing-key");
    await panel
      .getByRole("button", { name: "APIキーを保存", exact: true })
      .click();
    await expect(panel).toContainText("APIキーを保存済みです。");
    await f.app.evaluate(({ safeStorage }) => {
      safeStorage.isEncryptionAvailable = () => false;
    });
    await panel
      .getByRole("button", { name: "状態を再確認", exact: true })
      .click();
    await expect(panel).toContainText("OSの安全な保存領域を利用できないため");
    await expect(
      panel.getByLabel("OpenAI APIキー", { exact: true }),
    ).toBeDisabled();
    await expect(
      panel.getByRole("button", { name: "APIキーを置き換える", exact: true }),
    ).toBeDisabled();
    await panel
      .getByRole("button", { name: "APIキーを削除", exact: true })
      .click();
    await expect(panel).toContainText("APIキーは未設定です。");
    expect(fs.existsSync(f.credential)).toBe(false);
    expect(f.errors).toEqual([]);
  } finally {
    await f.close();
  }
});

test("保存失敗時にも入力したキーを消し、秘密を含む例外を表示しない", async () => {
  const f = await fixture();
  const secret = "sk-synthetic-failing-secret";
  try {
    const panel = await f.open();
    await panel
      .getByLabel("OpenAI APIキー", { exact: true })
      .fill("sk-synthetic-old-key");
    await panel
      .getByRole("button", { name: "APIキーを保存", exact: true })
      .click();
    await expect(panel).toContainText("APIキーを保存済みです。");
    const previous = fs.readFileSync(f.credential);
    await f.app.evaluate(({ safeStorage }, value) => {
      safeStorage.encryptString = () => {
        throw new Error(`synthetic failure: ${value}`);
      };
    }, secret);
    await panel.getByLabel("OpenAI APIキー", { exact: true }).fill(secret);
    await panel
      .getByRole("button", { name: "APIキーを置き換える", exact: true })
      .click();
    await expect(panel).toContainText("APIキーを保存できませんでした。");
    await expect(
      panel.getByLabel("OpenAI APIキー", { exact: true }),
    ).toHaveValue("");
    await expect(panel).not.toContainText(secret);
    expect(fs.readFileSync(f.credential).equals(previous)).toBe(true);
    expect(f.errors).toEqual([]);
  } finally {
    await f.close();
  }
});
