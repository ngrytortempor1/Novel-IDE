import { test, expect, _electron as electron } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

async function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "novel-editor-controls-"));
  const launch = () => electron.launch({
    executablePath: process.env.NOVEL_TEST_EXECUTABLE,
    args: process.env.NOVEL_TEST_EXECUTABLE ? ["--disable-gpu"] : [".", "--disable-gpu"],
    env: { ...process.env, NOVEL_WORKSPACE: path.join(root, "workspace"), NOVEL_USER_DATA: path.join(root, "user") },
  });
  let desktop = await launch();
  let page = await desktop.firstWindow();
  const errors: string[] = [];
  const observe = () => page.on("pageerror", e => errors.push(e.stack || e.message));
  observe();
  const call = (method: string, params = {}) => page.evaluate(
    ({ method, params }) => (window as any).novel.call(method, params), { method, params },
  );
  await expect(page.getByRole("button", { name: "新しい作品をはじめる" })).toBeVisible();
  return {
    get page() { return page; }, root, errors, call,
    async restart() { await desktop.close(); desktop = await launch(); page = await desktop.firstWindow(); observe(); },
    async close() { await desktop.close(); await fs.promises.rm(root, { recursive: true, force: true }); },
  };
}

test("表示設定を即時反映して再起動し、検索置換・Unicode文字数・Undoを保持する", async () => {
  const f = await fixture();
  const baseline = "長い原稿の折り返しを確認する。".repeat(15) + "\r\n検索語alpha・𠮷🐈é\r\n検索語alpha・終わり。\r\n";
  try {
    const project = await f.call("project.create", { name: "表示と置換の人工検査" });
    const node = await f.call("node.create", { project_id: project.id, kind: "scene", title: "表示設定の原稿", content: baseline });
    await f.call("settings.set", { active_project: project.id, tabs: [{ id: node.id, project_id: project.id }], active: node.id, aiVisible: false, bottom: false, panel: "explorer", theme: "dark", fontSize: 16, wrap: true, lineNumbers: true });
    await f.page.reload();
    const editor = () => f.page.locator(".editor-pane textarea.inputarea").first();
    const lines = () => f.page.locator(".editor-pane .view-lines").first();
    const rows = () => lines().locator(".view-line");
    const read = () => f.call("document.read", { project_id: project.id, node_id: node.id });
    await expect(editor()).toBeAttached();
    await expect.poll(() => rows().count()).toBeGreaterThan(4);
    await f.page.getByRole("button", { name: "設定", exact: true }).click();
    const size = f.page.getByLabel("本文の文字サイズ");
    await size.focus();
    await f.page.keyboard.press("Home");
    for (let i = 0; i < 12; i++) await f.page.keyboard.press("ArrowRight");
    await expect(size).toHaveValue("22");
    await expect(lines()).toHaveCSS("font-size", "22px");
    await f.page.getByLabel("折り返し", { exact: true }).uncheck();
    await expect(rows()).toHaveCount(4);
    await f.page.getByLabel("行番号", { exact: true }).uncheck();
    await expect(f.page.locator(".line-numbers").filter({ hasText: /\d/ })).toHaveCount(0);
    await f.page.getByRole("combobox", { name: /^テーマ/ }).selectOption("light");
    await f.page.getByLabel("save", { exact: true }).fill("Ctrl+Alt+q");
    await expect.poll(async () => {
      const s = await f.call("settings.get");
      return [s.fontSize, s.wrap, s.lineNumbers, s.theme, s.keybindings.save];
    }).toEqual([22, false, false, "light", "Ctrl+Alt+q"]);
    expect((await read()).content).toBe(baseline);
    await f.restart();
    await expect(f.page.locator("html")).toHaveAttribute("data-theme", "light");
    await expect(f.page.getByLabel("本文の文字サイズ")).toHaveValue("22");
    await expect(f.page.getByLabel("折り返し", { exact: true })).not.toBeChecked();
    await expect(f.page.getByLabel("行番号", { exact: true })).not.toBeChecked();
    await expect(f.page.getByLabel("save", { exact: true })).toHaveValue("Ctrl+Alt+q");
    await expect(lines()).toHaveCSS("font-size", "22px");
    await expect(rows()).toHaveCount(4);
    await expect(f.page.locator(".line-numbers").filter({ hasText: /\d/ })).toHaveCount(0);
    const count = (text: string) => Array.from(text.replace(/\s/g, "")).length;
    await expect(f.page.locator(".statusbar")).toContainText(`${count(baseline).toLocaleString()} 文字`);
    await editor().focus();
    await f.page.keyboard.press("Control+h");
    const find = f.page.getByRole("dialog", { name: "Find / Replace", exact: true });
    await expect(find).toBeVisible();
    await find.getByLabel("Find", { exact: true }).fill("検索語alpha");
    await find.getByLabel("Replace", { exact: true }).fill("置換語𠮷");
    await find.getByRole("button", { name: /^Replace All/ }).click();
    await f.page.keyboard.press("Escape");
    await expect(find).toBeHidden();
    await expect(editor()).toBeFocused();
    await f.page.keyboard.press("Control+Alt+q");
    const replaced = baseline.replaceAll("検索語alpha", "置換語𠮷");
    await expect.poll(async () => (await read()).content).toBe(replaced);
    await expect(f.page.locator(".statusbar")).toContainText(`${count(replaced).toLocaleString()} 文字`);
    await f.page.keyboard.press("Control+z");
    await f.page.keyboard.press("Control+Alt+q");
    await expect.poll(async () => (await read()).content).toBe(baseline);
    await f.page.getByRole("button", { name: "設定", exact: true }).click();
    await f.page.getByLabel("行番号", { exact: true }).check();
    await expect(f.page.locator(".line-numbers").filter({ hasText: "1" }).first()).toBeVisible();
    await f.page.getByLabel("折り返し", { exact: true }).check();
    await expect.poll(() => rows().count()).toBeGreaterThan(4);
    expect(f.errors).toEqual([]);
  } catch (e) {
    await f.page.screenshot({ path: test.info().outputPath("failure.png") }).catch(() => {});
    throw e;
  } finally { await f.close(); }
});

test("全作品の検索から別作品の原稿へ移動し、対象だけを編集・Undoしてタブを復元する", async () => {
  const f = await fixture();
  try {
    const morning = await f.call("project.create", { name: "朝の検索作品" });
    const night = await f.call("project.create", { name: "夜の検索作品" });
    const morningText = "共通の検索語。\r\n朝の保存済み本文。\r\n";
    const nightText = "共通の検索語。\r\n夜の保存済み本文。\r\n";
    const first = await f.call("node.create", { project_id: morning.id, kind: "scene", title: "朝の場面", content: morningText });
    const second = await f.call("node.create", { project_id: night.id, kind: "scene", title: "夜の場面", content: nightText });
    const read = (project_id: string, node_id: string) => f.call("document.read", { project_id, node_id });
    await f.call("settings.set", { active_project: morning.id, tabs: [{ id: first.id, project_id: morning.id }], active: first.id, panel: "explorer", bottom: false, aiVisible: false });
    await f.page.reload();
    const editor = () => f.page.locator(".editor-pane textarea.inputarea").first();
    await expect(editor()).toBeAttached();
    await editor().focus();
    await f.page.keyboard.press("Control+Shift+f");
    await f.page.getByLabel("全文検索", { exact: true }).fill("共通の検索語");
    await expect(f.page.locator(".search-hit")).toHaveCount(1);
    await expect(f.page.locator(".search-hit")).toContainText("朝の場面");
    await f.page.getByLabel("全作品を検索").check();
    await expect(f.page.locator(".search-hit")).toHaveCount(2);
    await f.page.locator(".search-hit").filter({ hasText: "夜の場面" }).focus();
    await f.page.keyboard.press("Enter");
    await expect(f.page.locator(".editor-pane .breadcrumbs").first()).toContainText("夜の検索作品");
    await expect(editor()).toBeFocused();
    await f.page.keyboard.press("Control+End");
    await f.page.keyboard.insertText("別作品の対象だけへの追記。");
    await f.page.keyboard.press("Control+s");
    await expect.poll(async () => (await read(night.id, second.id)).content).toBe(nightText + "別作品の対象だけへの追記。");
    expect((await read(morning.id, first.id)).content).toBe(morningText);
    await f.page.keyboard.press("Control+z");
    await f.page.keyboard.press("Control+s");
    await expect.poll(async () => (await read(night.id, second.id)).content).toBe(nightText);
    await f.page.getByRole("tab", { name: "朝の場面", exact: true }).click();
    await expect.poll(async () => (await f.call("settings.get")).active).toBe(first.id);
    await expect.poll(async () => (await f.call("settings.get")).tabs.map((t: any) => t.project_id)).toEqual([morning.id, night.id]);
    await f.restart();
    await expect(f.page.getByRole("tab", { name: "朝の場面", exact: true })).toBeVisible();
    await expect(f.page.getByRole("tab", { name: "夜の場面", exact: true })).toBeVisible();
    expect((await read(morning.id, first.id)).content).toBe(morningText);
    expect((await read(night.id, second.id)).content).toBe(nightText);
    expect(f.errors).toEqual([]);
  } catch (e) {
    await f.page.screenshot({ path: test.info().outputPath("failure.png") }).catch(() => {});
    throw e;
  } finally { await f.close(); }
});
