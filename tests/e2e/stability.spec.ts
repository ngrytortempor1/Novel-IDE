import { waitForFirstWindow } from "./first-window";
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
test.describe.configure({ mode: "serial" });
let desktop: ElectronApplication, page: Page, root: string, pid: string;
const errors: string[] = [];
const call = (method: string, params = {}) =>
  page.evaluate(
    ({ method, params }) => (window as any).novel.call(method, params),
    { method, params },
  );
async function scene(title: string) {
  await page.getByRole("button", { name: "シーンを追加", exact: true }).click();
  await page.getByLabel("タイトル", { exact: true }).fill(title);
  await page.getByRole("button", { name: "追加", exact: true }).click();
  await expect(page.getByRole("tab", { name: title })).toBeVisible();
  await expect(
    page.locator(".editor-pane textarea.inputarea").first(),
  ).toBeAttached();
  return (await call("project.structure", { project_id: pid })).nodes.find(
    (n: any) => n.title === title,
  );
}
async function type(text: string) {
  await page.locator(".editor-pane textarea.inputarea").first().focus();
  await page.keyboard.insertText(text);
}
test.beforeAll(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "novel-error-recovery-"));
  desktop = await electron.launch({
    args: process.env.NOVEL_TEST_EXECUTABLE
      ? ["--disable-gpu"]
      : [".", "--disable-gpu"],
    executablePath: process.env.NOVEL_TEST_EXECUTABLE,
    env: {
      ...process.env,
      NOVEL_WORKSPACE: path.join(root, "workspace"),
      NOVEL_USER_DATA: path.join(root, "user"),
    },
  });
  page = await waitForFirstWindow(desktop);
  page.on("pageerror", (e) => errors.push(e.message));
  await page.getByRole("button", { name: "新しい作品をはじめる" }).click();
  await page.getByLabel("作品名").fill("エラー回復検証");
  await page.getByRole("button", { name: "作品を作成", exact: true }).click();
  await expect(page.getByLabel("作品を切替")).toHaveValue(/.+/);
  pid = (await call("workspace.list"))[0].id;
});
test.afterAll(async () => {
  await desktop?.close();
  fs.rmSync(root, { recursive: true, force: true });
});
test("閉じたタブの本文を解放し、再度開くと外部の最新版を読む", async () => {
  const node = await scene("開閉の原稿");
  await type("保存した元の本文。");
  await page.keyboard.press("Control+s");
  await expect(page.locator(".saved-state")).toHaveText("✓ 保存済み");
  await page
    .getByRole("button", { name: "閉じる 開閉の原稿", exact: true })
    .click();
  fs.writeFileSync(
    path.join(root, "workspace/projects", pid, node.path),
    "外部で保存した最新版。",
    "utf8",
  );
  await page.locator(".tree-title").filter({ hasText: "開閉の原稿" }).click();
  await expect(page.locator(".view-lines").first()).toContainText(
    "外部で保存した最新版。",
  );
});
test("開いている別タブの未保存内容とUndoは切替後も維持", async () => {
  await page.locator(".editor-pane textarea.inputarea").first().focus();
  await page.keyboard.press("Control+End");
  await page.keyboard.insertText("切替前の未保存分。");
  await scene("別の原稿");
  await page.getByRole("tab", { name: "開閉の原稿" }).click();
  await expect(page.locator(".view-lines").first()).toContainText(
    "切替前の未保存分。",
  );
  await page.locator(".editor-pane textarea.inputarea").first().focus();
  await page.keyboard.press("Control+z");
  await expect(page.locator(".view-lines").first()).not.toContainText(
    "切替前の未保存分。",
  );
  await page.keyboard.press("Control+s");
  await expect(page.locator(".saved-state")).toHaveText("✓ 保存済み");
});
test("保存失敗で自動再試行を止め、本文を保持して手動復旧", async () => {
  const node = await scene("保存失敗の原稿");
  await type("保存済みの本文。");
  await page.keyboard.press("Control+s");
  await expect(page.locator(".saved-state")).toHaveText("✓ 保存済み");
  const file = path.join(root, "workspace/projects", pid, node.path),
    backup = file + ".test-backup";
  fs.renameSync(file, backup);
  fs.mkdirSync(file);
  try {
    await page.keyboard.press("Control+End");
    await page.keyboard.insertText("失敗しても保持する本文。");
    await page.keyboard.press("Control+s");
    await expect(page.locator(".conflict[role='alert']")).toContainText(
      "未保存の本文を保持",
    );
    await expect(page.locator(".saved-state")).toHaveText("保存失敗・未保存");
    const writes = (await call("diagnostics.list")).filter(
      (d: any) => d.operation === "document.write",
    ).length;
    await page.waitForTimeout(4700);
    expect(
      (await call("diagnostics.list")).filter(
        (d: any) => d.operation === "document.write",
      ).length,
    ).toBe(writes);
    await expect(page.locator(".view-lines").first()).toContainText(
      "失敗しても保持する本文。",
    );
    await page
      .getByRole("button", { name: "閉じる 保存失敗の原稿", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "未保存の文書があります" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "戻る", exact: true }).click();
    expect(fs.readFileSync(backup, "utf8")).toBe("保存済みの本文。");
  } finally {
    fs.rmSync(file, { recursive: true });
    fs.renameSync(backup, file);
  }
  await page.getByRole("button", { name: "保存を再試行", exact: true }).click();
  await expect(page.locator(".saved-state")).toHaveText("✓ 保存済み");
  expect(
    (await call("document.read", { project_id: pid, node_id: node.id }))
      .content,
  ).toContain("失敗しても保持する本文。");
  expect(errors).toEqual([]);
});
