import { waitForFirstWindow } from "./first-window";
import { test, expect, _electron as electron } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
test("壊れた端末設定でも起動し、明示した初期化は作品設定と4 GiB保護を保持する", async () => {
  const root = fs.mkdtempSync(
    path.join(os.tmpdir(), "novel-hardware-recovery-"),
  );
  const user = path.join(root, "user");
  fs.mkdirSync(user);
  const file = path.join(user, "hardware-profile-v1.json");
  const invalid = '{"body":{"schema_version":999},"checksum":"bad"}';
  fs.writeFileSync(file, invalid);
  const app = await electron.launch({
    executablePath: process.env.NOVEL_TEST_EXECUTABLE,
    args: process.env.NOVEL_TEST_EXECUTABLE ? [] : ["."],
    env: {
      ...process.env,
      NOVEL_WORKSPACE: path.join(root, "workspace"),
      NOVEL_USER_DATA: user,
    },
  });
  try {
    const page = await waitForFirstWindow(app);
    await expect(
      page.getByRole("button", { name: "新しい作品をはじめる" }),
    ).toBeVisible();
    const system = (action: string, p: object = {}) =>
      page.evaluate(
        ({ action, p }) => (window as any).novel.system(action, p),
        { action, p },
      );
    const call = (method: string, p: object = {}) =>
      page.evaluate(({ method, p }) => (window as any).novel.call(method, p), {
        method,
        p,
      });
    const initial = await system("hardware.status");
    expect(initial.profile.state).toBe("provisional");
    expect(initial.notices.length).toBeGreaterThan(0);
    expect(fs.readFileSync(file, "utf8")).toBe(invalid);
    const authorSettings = await call("settings.get");
    await system("hardware.reset", {
      expected_profile_revision: initial.profile.profile_revision,
    });
    expect(await call("settings.get")).toEqual(authorSettings);
    expect(await call("workspace.list")).toEqual([]);
    const memory = await system("memory.status");
    expect(memory.limitBytes).toBe(4 * 1024 ** 3);
    expect(memory.resumeBytes).toBe(3.5 * 1024 ** 3);
    const envelope = JSON.parse(fs.readFileSync(file, "utf8"));
    expect(envelope.body.schema_version).toBe(1);
    expect(envelope.body.profile_revision).toBe(1);
  } finally {
    await app.close();
    const resolved = path.resolve(root);
    if (
      path.dirname(resolved) !== path.resolve(os.tmpdir()) ||
      !path.basename(resolved).startsWith("novel-hardware-recovery-")
    )
      throw Error("Unexpected cleanup");
    fs.rmSync(resolved, {
      recursive: true,
      force: true,
      maxRetries: 8,
      retryDelay: 200,
    });
  }
});
