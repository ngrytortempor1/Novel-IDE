import { waitForFirstWindow } from "./first-window";
import { test, expect, _electron as electron } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { waitForStartupSettings } from "./startup-settings";

async function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "novel-editor-controls-"));
  const launch = () => electron.launch({
    executablePath: process.env.NOVEL_TEST_EXECUTABLE,
    args: process.env.NOVEL_TEST_EXECUTABLE ? ["--disable-gpu"] : [".", "--disable-gpu"],
    env: { ...process.env, NOVEL_WORKSPACE: path.join(root, "workspace"), NOVEL_USER_DATA: path.join(root, "user") },
  });
  let desktop = await launch();
  let page = await waitForFirstWindow(desktop);
  const errors: string[] = [];
  const observe = () => page.on("pageerror", e => errors.push(e.stack || e.message));
  observe();
  const call = (method: string, params = {}) => page.evaluate(
    ({ method, params }) => (window as any).novel.call(method, params), { method, params },
  );
  await expect(page.getByRole("button", { name: "新しい作品をはじめる" })).toBeVisible();
  await waitForStartupSettings(page);
  return {
    get app() { return desktop; },
    get page() { return page; }, root, errors, call,
    async restart() { await desktop.close(); desktop = await launch(); page = await waitForFirstWindow(desktop); observe(); },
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

test("人物・世界観・用語・メモを画面で作り、並列編集とAI停止後の検索・出力・成果物操作を保持する", async () => {
  const f = await fixture();
  try {
    const project = await f.call("project.create", { name: "資料と本文の受け入れ" });
    const scene = await f.call("node.create", { project_id: project.id, kind: "scene", title: "本文の場面", content: "本文の保存版。\r\n" });
    await f.call("settings.set", { active_project: project.id, tabs: [{ id: scene.id, project_id: project.id }], active: scene.id, panel: "explorer", bottom: false, aiVisible: true });
    await f.page.reload();
    const pane = (name: string) => f.page.locator(`.editor-pane[data-pane="${name}"]`);
    const input = (name: string) => pane(name).locator("textarea.inputarea");
    await expect(input("main")).toBeAttached();
    await f.page.getByRole("button", { name: "AIを停止", exact: true }).click();
    const documents: any[] = [];
    for (const [kind, title, content] of [
      ["character", "人物の資料", "司書の人物設定。\r\n"],
      ["world", "世界観の資料", "海辺の図書館。\r\n"],
      ["term", "用語の資料", "夜灯：図書館の合言葉。\r\n"],
      ["note", "参考メモ", "引用元を確認する。\r\n"],
    ]) {
      await f.page.getByRole("button", { name: "シーンを追加", exact: true }).click();
      const modal = f.page.getByRole("dialog");
      await modal.getByLabel("タイトル", { exact: true }).fill(title);
      await modal.getByRole("combobox", { name: /^種類/ }).selectOption(kind);
      await modal.getByRole("button", { name: "追加", exact: true }).click();
      await expect(pane("main").locator(".breadcrumbs")).toContainText(title);
      await input("main").focus();
      await f.page.keyboard.insertText(content);
      await f.page.keyboard.press("Control+s");
      const node = (await f.call("project.structure", { project_id: project.id })).nodes.find((n: any) => n.title === title);
      expect(node.kind).toBe(kind);
      await expect.poll(async () => (await f.call("document.read", { project_id: project.id, node_id: node.id })).content).toBe(content.replace(/\r\n/g, "\n"));
      documents.push({ ...node, content: content.replace(/\r\n/g, "\n") });
    }
    await f.page.getByRole("tab", { name: "本文の場面", exact: true }).click();
    await f.page.getByRole("button", { name: "人物の資料", exact: true }).click({ modifiers: ["Shift"] });
    await expect(pane("reference")).toBeVisible();
    await expect(pane("main").locator(".breadcrumbs")).toContainText("本文の場面");
    await expect(pane("reference").locator(".breadcrumbs")).toContainText("人物の資料");
    await input("main").focus();
    await f.page.keyboard.press("Control+End");
    await f.page.keyboard.insertText("本文への追記。");
    await f.page.keyboard.press("Control+s");
    await input("reference").focus();
    await f.page.keyboard.press("Control+End");
    await f.page.keyboard.insertText("人物への追記。");
    await f.page.keyboard.press("Control+s");
    await expect.poll(async () => (await f.call("document.read", { project_id: project.id, node_id: scene.id })).content).toBe("本文の保存版。\r\n本文への追記。");
    await expect.poll(async () => (await f.call("document.read", { project_id: project.id, node_id: documents[0].id })).content).toBe(documents[0].content + "人物への追記。");
    for (const node of documents.slice(1)) expect((await f.call("document.read", { project_id: project.id, node_id: node.id })).content).toBe(node.content);
    await input("main").focus();
    await f.page.keyboard.press("Control+Shift+f");
    await f.page.getByLabel("全文検索", { exact: true }).fill("夜灯");
    await expect(f.page.locator(".search-hit")).toHaveCount(1);
    await expect(f.page.locator(".search-hit")).toContainText("用語の資料");
    await f.page.getByRole("button", { name: "出力", exact: true }).click();
    await f.page.getByRole("button", { name: "原稿を書き出す", exact: true }).click();
    await expect(f.page.locator(".job-state").first()).toHaveText("生成完了", { timeout: 30_000 });
    await expect(f.page.getByTitle("PDFプレビュー")).toBeVisible();
    // Observe the native shell boundary without launching another application.
    await f.app.evaluate(({ shell }) => {
      (globalThis as any).__openedArtifact = "";
      shell.openPath = async (file: string) => { (globalThis as any).__openedArtifact = file; return ""; };
    });
    await f.page.locator(".job").first().getByRole("button", { name: "開く", exact: true }).click();
    await expect.poll(async () => {
      const opened = await f.app.evaluate(() => (globalThis as any).__openedArtifact as string);
      const errors = await f.page.locator(".notification.error").allTextContents();
      return opened || (errors.length ? `Broker error: ${errors.join(" ")}` : "");
    }).toMatch(/\.pdf$/);
    const opened = await f.app.evaluate(() => (globalThis as any).__openedArtifact as string);
    expect(path.extname(opened)).toBe(".pdf");
    // Compare the physical paths: Windows TEMP may use a DOS 8.3 alias while
    // the shell receives the expanded path from the workspace boundary.
    const workspacePath = fs.realpathSync.native(path.join(f.root, "workspace"));
    const openedPath = fs.realpathSync.native(opened);
    expect(path.relative(workspacePath, openedPath)).not.toMatch(/^\.\.|^[A-Za-z]:/);
    expect(fs.readFileSync(opened).subarray(0, 5).toString()).toBe("%PDF-");
    expect((await f.call("document.read", { project_id: project.id, node_id: scene.id })).content).toBe("本文の保存版。\r\n本文への追記。");
    expect(f.errors).toEqual([]);
  } finally { await f.close(); }
});

test("自動保存は入力停止後2秒で開始し、開始前の原稿と保存成功表示を区別する", async () => {
  const f = await fixture();
  try {
    const project = await f.call("project.create", { name: "自動保存の時計検証" });
    const scene = await f.call("node.create", { project_id: project.id, kind: "scene", title: "保存時刻の原稿", content: "保存成功版。\r\n" });
    await f.call("settings.set", { active_project: project.id, tabs: [{ id: scene.id, project_id: project.id }], active: scene.id, panel: "explorer", aiVisible: false });
    await f.page.reload();
    const editor = f.page.locator('.editor-pane[data-pane="main"] textarea.inputarea');
    await expect(editor).toBeAttached();
    await editor.focus();
    await f.page.keyboard.press("Control+End");
    // Playwright1.56 stubs Performance entries to [], but Monaco needs its
    // native marks/measures. Control scheduling while retaining that timeline.
    await f.page.evaluate(() => { (window as any).__nativePerformance = window.performance; });
    await f.page.clock.install();
    await f.page.evaluate(() => { Object.defineProperty(window, "performance", { value: (window as any).__nativePerformance, configurable: true }); });
    await f.page.clock.pauseAt(new Date(await f.page.evaluate(() => Date.now()) + 100));
    await f.page.keyboard.insertText("自動保存の追記。");
    await expect(f.page.locator(".saved-state")).toContainText("未保存");
    await f.page.clock.runFor(1999);
    expect((await f.call("document.read", { project_id: project.id, node_id: scene.id })).content).toBe("保存成功版。\r\n");
    await expect(f.page.locator(".saved-state")).not.toContainText("保存済み");
    await f.page.clock.runFor(1);
    await expect.poll(async () => (await f.call("document.read", { project_id: project.id, node_id: scene.id })).content).toBe("保存成功版。\r\n自動保存の追記。");
    await expect(f.page.locator(".saved-state")).toHaveText("✓ 保存済み");
    expect(f.errors).toEqual([]);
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

test("背景タブの取込差分を承認すると対象を開いて適用し、Undoも維持する", async () => {
  const f = await fixture();
  try {
    const project = await f.call("project.create", { name: "背景タブの差分承認" });
    const original = "差分対象の保存本文。\n";
    const first = await f.call("node.create", { project_id: project.id, kind: "scene", title: "差分対象A", content: original });
    const second = await f.call("node.create", { project_id: project.id, kind: "scene", title: "表示中B", content: "表示中の別原稿。\n" });
    const read = (id: string) => f.call("document.read", { project_id: project.id, node_id: id });
    const before = await read(first.id);
    await f.call("document.propose", { project_id: project.id, node_id: first.id, revision: before.revision, after: "承認した追記。\n" + original });
    await f.call("settings.set", { active_project: project.id, tabs: [first, second].map((n) => ({ id: n.id, project_id: project.id })), active: second.id, panel: "explorer", aiVisible: false, bottom: false });
    await f.page.reload();
    const pane = f.page.locator('.editor-pane[data-pane="main"]');
    await expect(pane.locator(".breadcrumbs")).toContainText("表示中B");
    await expect(pane.locator("textarea.inputarea")).toBeAttached();
    await f.page.getByRole("group", { name: "作業に合わせた配置" }).getByRole("button", { name: "推敲", exact: true }).click();
    const review = f.page.getByRole("complementary", { name: "統合推敲", exact: true });
    await review.getByRole("button", { name: "AI・取込差分", exact: true }).click();
    await review.locator(".revision-candidate-list > button").first().click();
    await review.getByRole("button", { name: "既存の差分画面で確認", exact: true }).click();
    await f.page.getByRole("button", { name: "承認して適用", exact: true }).click();
    await expect.poll(async () => (await read(first.id)).content).toBe("承認した追記。\n" + original);
    await expect(f.page.getByRole("dialog")).toBeHidden();
    await expect(pane.locator(".breadcrumbs")).toContainText("差分対象A");
    expect((await read(second.id)).content).toBe("表示中の別原稿。\n");
    await pane.locator("textarea.inputarea").focus();
    await f.page.keyboard.press("Control+z");
    await f.page.keyboard.press("Control+s");
    await expect.poll(async () => (await read(first.id)).content).toBe(original);
    expect(f.errors).toEqual([]);
  } finally { await f.close(); }
});

test("注釈はdirty原稿のタブ往復で位置を保ち、複数タブの同時保存でも追従する", async () => {
  const f = await fixture();
  try {
    const project = await f.call("project.create", { name: "文書モデルごとの注釈追従" });
    const original = "はじめ。\n引用𠮷。\nおわり。";
    const prefix = "追加𠮷\n";
    const secondOriginal = "別の注釈対象。", secondPrefix = "追記𠮷\n";
    const first = await f.call("node.create", { project_id: project.id, kind: "scene", title: "注釈原稿A", content: original });
    const second = await f.call("node.create", { project_id: project.id, kind: "scene", title: "注釈原稿B", content: secondOriginal });
    const read = (id: string) => f.call("document.read", { project_id: project.id, node_id: id });
    let revision = "";
    for (const [node, start, end, exact] of [[first, 5, 8, "引用𠮷"], [second, 0, 2, "別の"]] as const) {
      const doc = await read(node.id);
      const saved = await f.call("annotations.upsert", {
        project_id: project.id, revision,
        annotation: { id: crypto.randomUUID(), node_id: node.id, body_revision: doc.revision, range_unit: "codepoint", start, end, exact, note: "タブを移動しても引用位置を保持する" },
      });
      revision = saved.revision;
    }
    await f.call("settings.set", { active_project: project.id, tabs: [first, second].map((n) => ({ id: n.id, project_id: project.id })), active: first.id, panel: "explorer", aiVisible: false, bottom: false });
    await f.page.reload();
    const pane = f.page.locator('.editor-pane[data-pane="main"]');
    const editor = pane.locator("textarea.inputarea");
    await expect(editor).toBeAttached();
    await expect(pane.locator(".annotation-mark").first()).toHaveText("引用𠮷");
    await f.page.evaluate(() => { (window as any).__nativePerformance = window.performance; });
    await f.page.clock.install();
    await f.page.evaluate(() => { Object.defineProperty(window, "performance", { value: (window as any).__nativePerformance, configurable: true }); });
    await f.page.clock.pauseAt(new Date(await f.page.evaluate(() => Date.now()) + 100));
    await editor.focus();
    await f.page.keyboard.press("Control+Home");
    await f.page.keyboard.insertText(prefix);
    await expect(f.page.locator(".saved-state")).toContainText("未保存");
    await f.page.getByRole("tab", { name: "注釈原稿B", exact: true }).click();
    await f.page.clock.runFor(50);
    await expect(pane.locator(".annotation-mark").first()).toHaveText("別の");
    await editor.focus();
    await f.page.keyboard.press("Control+Home");
    await f.page.keyboard.insertText(secondPrefix);
    await f.page.getByRole("tab", { name: "注釈原稿A", exact: true }).click();
    await f.page.clock.runFor(50);
    await expect(f.page.locator(".saved-state")).toContainText("未保存");
    await expect(pane.locator(".annotation-mark").first()).toHaveText("引用𠮷");
    // Both captures start at the same project revision. A has no visible
    // engine, and its successful track must not conflict with B's pending save.
    await f.page.getByRole("tab", { name: "注釈原稿B", exact: true }).click();
    await f.page.clock.runFor(50);
    await editor.focus();
    await f.page.keyboard.press("Control+s");
    await expect.poll(async () => (await read(first.id)).content).toBe(prefix + original);
    await expect.poll(async () => (await read(second.id)).content).toBe(secondPrefix + secondOriginal);
    const body = await read(first.id), secondBody = await read(second.id);
    await expect.poll(async () => {
      const rows = await f.call("annotations.list", { project_id: project.id });
      return [first.id, second.id].map((id) => {
        const a = rows.data.items.find((item: any) => item.node_id === id);
        return { start: a.start, end: a.end, exact: a.exact, revision: a.body_revision, status: a.status };
      });
    }).toEqual([
      { start: 5 + Array.from(prefix).length, end: 8 + Array.from(prefix).length, exact: "引用𠮷", revision: body.revision, status: "open" },
      { start: Array.from(secondPrefix).length, end: 2 + Array.from(secondPrefix).length, exact: "別の", revision: secondBody.revision, status: "open" },
    ]);
    await f.page.getByRole("tab", { name: "注釈原稿A", exact: true }).click();
    await f.page.clock.runFor(50);
    await expect(pane.locator(".annotation-mark").first()).toHaveText("引用𠮷");
    expect(f.errors).toEqual([]);
  } finally { await f.close(); }
});
