import { waitForFirstWindow } from "./first-window";
import { test, expect, _electron as electron, type ElectronApplication } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

test("別の検証プロファイルの実セッション保存先と合成Cookieを分離する", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "novel-profile-isolation-"));
  let a: ElectronApplication | undefined, b: ElectronApplication | undefined;
  const launch = (name: string) => electron.launch({
    executablePath: process.env.NOVEL_TEST_EXECUTABLE,
    args: process.env.NOVEL_TEST_EXECUTABLE ? ["--disable-gpu"] : [".", "--disable-gpu"],
    env: { ...process.env, NOVEL_USER_DATA: path.join(root, name, "user"), NOVEL_WORKSPACE: path.join(root, name, "workspace") },
  });
  const physical = (file: string) => fs.realpathSync.native(file);
  const paths = (app: ElectronApplication) => app.evaluate(({ app, session }) => ({
    user: app.getPath("userData"), session: app.getPath("sessionData"), storage: session.defaultSession.storagePath,
  }));
  try {
    a = await launch("a");
    await (await waitForFirstWindow(a)).getByRole("button", { name: "新しい作品をはじめる" }).waitFor();
    const pa = await paths(a), expectedA = physical(path.join(root, "a", "user"));
    expect(physical(pa.user)).toBe(expectedA);
    expect(physical(pa.session)).toBe(expectedA);
    expect(pa.storage).not.toBeNull();
    expect(physical(pa.storage!)).toBe(expectedA);
    // Write only after proving that the actual storage is this owned fixture.
    await a.evaluate(async ({ session }) => {
      await session.defaultSession.cookies.set({ url: "http://127.0.0.1", name: "novel_profile_test", value: "synthetic-a" });
      await session.defaultSession.cookies.flushStore();
    });
    b = await launch("b");
    await (await waitForFirstWindow(b)).getByRole("button", { name: "新しい作品をはじめる" }).waitFor();
    const pb = await paths(b), expectedB = physical(path.join(root, "b", "user"));
    expect(physical(pb.user)).toBe(expectedB);
    expect(physical(pb.session)).toBe(expectedB);
    expect(physical(pb.storage!)).toBe(expectedB);
    expect(await b.evaluate(({ session }) => session.defaultSession.cookies.get({ url: "http://127.0.0.1", name: "novel_profile_test" }))).toEqual([]);
  } finally {
    await b?.close();
    await a?.close();
    if (path.dirname(path.resolve(root)) !== path.resolve(os.tmpdir()) || !path.basename(root).startsWith("novel-profile-isolation-")) throw Error("Unexpected fixture cleanup");
    await fs.promises.rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});
