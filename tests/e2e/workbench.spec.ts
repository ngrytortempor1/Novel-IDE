import { waitForFirstWindow } from "./first-window";
import {
  test,
  expect,
  _electron as electron,
  ElectronApplication,
  Page,
} from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { observeInput, captureFailure } from "./failure-evidence";
test.describe.configure({ mode: "serial" });
let desktop: ElectronApplication, page: Page, dir: string, pid: string;
const pageErrors: string[] = [];
async function call(method: string, params: any = {}) {
  return page.evaluate(
    ({ method, params }) => (window as any).novel.call(method, params),
    { method, params },
  );
}
async function sys(action: string, params: any = {}) {
  return page.evaluate(
    ({ action, params }) => (window as any).novel.system(action, params),
    { action, params },
  );
}
async function text() {
  return page.locator(".editor-pane .monaco-editor textarea.inputarea").first();
}
async function newScene(title: string) {
  await page.getByRole("button", { name: "シーンを追加", exact: true }).click();
  await page
    .getByRole("textbox", { name: "タイトル", exact: true })
    .fill(title);
  await page.getByRole("button", { name: "追加", exact: true }).click();
  await expect(page.getByRole("tab", { name: title })).toBeVisible();
  await expect(await text()).toBeAttached();
}
test.beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "novel-e2e-"));
  desktop = await electron.launch({
    args: process.env.NOVEL_TEST_EXECUTABLE
      ? ["--disable-gpu"]
      : [".", "--disable-gpu"],
    executablePath: process.env.NOVEL_TEST_EXECUTABLE,
    env: {
      ...process.env,
      DISPLAY: process.env.DISPLAY || ":99",
      NOVEL_WORKSPACE: path.join(dir, "workspace"),
      NOVEL_USER_DATA: path.join(dir, "user"),
    } as any,
  });
  page = await waitForFirstWindow(desktop);
  await observeInput(desktop, page);
  page.on("pageerror", (e) => pageErrors.push(e.stack || e.message));
  await expect(
    page.getByRole("button", { name: "新しい作品をはじめる" }),
  ).toBeVisible();
});
test.afterAll(async () => {
  await desktop?.close();
  fs.rmSync(dir, { recursive: true, force: true });
});
test.afterEach(async ({}, info) => captureFailure(page, info));
test("作品作成、日本語編集、自動保存、分割、スニペット、検索", async () => {
  await page.getByRole("button", { name: "新しい作品をはじめる" }).click();
  await page.getByRole("textbox", { name: "作品名" }).fill("夜明けの物語");
  await page.getByRole("button", { name: "作品を作成", exact: true }).click();
  await expect(page.getByLabel("作品を切替")).toHaveValue(/.+/);
  pid = (await call("workspace.list"))[0].id;
  await newScene("第一場面");
  await (await text()).focus();
  await page.keyboard.insertText(
    "　「まだ、ここにいるの？」\n彼女は言った。――長い沈黙……。",
  );
  await expect(page.locator(".saved-state")).toHaveText("✓ 保存済み", {
    timeout: 10000,
  });
  const s = (await call("project.structure", { project_id: pid })).nodes.find(
    (n: any) => n.title === "第一場面",
  );
  expect(
    (await call("document.read", { project_id: pid, node_id: s.id })).content,
  ).toContain("まだ、ここにいるの？");
  await newScene("第二場面");
  await (await text()).focus();
  await page.keyboard.insertText("二つ目の場面。");
  await page.keyboard.press("Control+s");
  await expect(page.locator(".saved-state")).toHaveText("✓ 保存済み");
  await page
    .getByRole("button", { name: "右側で開く", exact: true })
    .first()
    .click();
  await expect(page.locator(".editor-pane")).toHaveCount(2);
  await page.getByRole("tab", { name: "第一場面" }).click();
  await expect(page.locator(".editor-pane .breadcrumbs").first()).toContainText(
    "第一場面",
  );
  await expect(page.locator(".editor-pane .breadcrumbs").nth(1)).toContainText(
    "第二場面",
  );
  await page.getByRole("button", { name: "スニペット", exact: true }).click();
  await page.getByRole("button", { name: "挿入 会話", exact: true }).click();
  await (await text()).focus();
  await page.keyboard.insertText("挿入した会話");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Control+s");
  await expect
    .poll(
      async () =>
        (await call("document.read", { project_id: pid, node_id: s.id }))
          .content,
    )
    .toContain("挿入した会話");
  await page.getByRole("button", { name: "検索", exact: true }).click();
  await page.getByRole("textbox", { name: "全文検索" }).fill("まだ");
  await expect(page.locator(".search-hit")).toHaveCount(1);
  await page.locator(".search-hit").click();
  await page.screenshot({ path: "docs/workbench.png" });
});
test("日本語PDFとDOCXをオフライン出力してプレビュー", async () => {
  await page.getByRole("button", { name: "出力", exact: true }).click();
  await page
    .getByRole("button", { name: "原稿を書き出す", exact: true })
    .click();
  await expect(page.locator(".job-state").first()).toHaveText("生成完了", {
    timeout: 30000,
  });
  await expect(page.getByTitle("PDFプレビュー")).toBeVisible();
  const jobs = page.locator(".job");
  await expect(jobs).toHaveCount(1);
  await page
    .getByTitle("閉じる")
    .filter({ has: page.locator("svg") })
    .last()
    .click()
    .catch(() => {});
  await page.locator(".export-form select").first().selectOption("docx");
  await page
    .getByRole("button", { name: "原稿を書き出す", exact: true })
    .click();
  await expect(page.locator(".job-state").first()).toHaveText("生成完了", {
    timeout: 30000,
  });
  await expect(jobs).toHaveCount(2);
});
test("Pi SDK模擬プロバイダー、承認前不変、差分適用とUndo", async () => {
  await page.getByRole("tab", { name: "第一場面" }).click();
  const s = (await call("project.structure", { project_id: pid })).nodes.find(
    (n: any) => n.title === "第一場面",
  );
  const before = await call("document.read", {
    project_id: pid,
    node_id: s.id,
  });
  await page.getByRole("textbox", { name: "AIへの依頼" }).fill("校正して");
  await page.getByRole("button", { name: "送信", exact: true }).click();
  await expect(page.getByText("デモ（外部送信なし）")).toBeVisible();
  await page.getByRole("button", { name: "この範囲を承認して送信" }).click();
  await expect(
    page.getByRole("button", { name: "差分をレビュー" }),
  ).toBeVisible({ timeout: 30000 });
  expect(
    (await call("document.read", { project_id: pid, node_id: s.id })).content,
  ).toBe(before.content);
  await page.getByRole("button", { name: "差分をレビュー" }).click();
  await page.getByRole("button", { name: "承認して適用" }).click();
  await expect
    .poll(
      async () =>
        (await call("document.read", { project_id: pid, node_id: s.id }))
          .content,
    )
    .toContain("模擬修正提案");
  // Core persistence can precede the renderer/model update on a busy runner.
  // Wait until the approved edit is actually visible before sending Undo.
  // A hosted Windows desktop can be short enough that the appended comment
  // is outside Monaco's virtual viewport even after the model is updated.
  await (await text()).focus();
  await page.keyboard.press("Control+End");
  await expect(
    page.locator('.editor-pane[data-pane="main"] .view-lines'),
  ).toContainText("模擬修正提案");
  await (await text()).focus();
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+s");
  await expect
    .poll(
      async () =>
        (await call("document.read", { project_id: pid, node_id: s.id }))
          .content,
    )
    .toBe(before.content);
  await page.getByRole("button", { name: "AIを停止" }).click();
  await (await text()).focus();
  await page.keyboard.press("Control+End");
  await page.keyboard.insertText("\nAI停止後も編集");
  await page.keyboard.press("Control+s");
  await expect
    .poll(
      async () =>
        (await call("document.read", { project_id: pid, node_id: s.id }))
          .content,
    )
    .toContain("AI停止後も編集");
});
test("WASMクラッシュを隔離してCore保存を継続", async () => {
  await page.getByRole("button", { name: "拡張", exact: true }).click();
  const card = page
    .locator(".plugin-card")
    .filter({ hasText: "クラッシュ隔離テスト" });
  await card.getByRole("button", { name: "権限を確認して有効化" }).click();
  await card.getByRole("button", { name: "実行", exact: true }).click();
  await expect(page.locator(".status-message")).toContainText("PLUGIN_CRASH");
  await expect
    .poll(async () =>
      (await call("diagnostics.list")).some(
        (item: any) =>
          item.operation === "plugin.failure" && item.code === "PLUGIN_CRASH",
      ),
    )
    .toBe(true);
  const s = (await call("project.structure", { project_id: pid })).nodes.find(
    (n: any) => n.title === "第一場面",
  );
  await (await text()).focus();
  await page.keyboard.press("Control+End");
  await page.keyboard.insertText("\n拡張停止後も保存");
  await page.keyboard.press("Control+s");
  await expect
    .poll(
      async () =>
        (await call("document.read", { project_id: pid, node_id: s.id }))
          .content,
    )
    .toContain("拡張停止後も保存");
});
test("IPC制約とCore再接続で未保存バッファを保持", async () => {
  await expect(
    page.evaluate(() =>
      (window as any).novel.call("document.read", {
        project_id: "not-a-uuid",
        node_id: "bad",
      }),
    ),
  ).rejects.toThrow();
  await expect(
    page.evaluate(() => (window as any).novel.call("asset.import", {})),
  ).rejects.toThrow("METHOD");
  await expect(
    page.evaluate(() =>
      (window as any).novel.call("asset.import_file", {
        file_path: "/etc/passwd",
      }),
    ),
  ).rejects.toThrow("METHOD");
  expect(await page.evaluate(() => typeof (window as any).require)).toBe(
    "undefined",
  );
  const s = (await call("project.structure", { project_id: pid })).nodes.find(
    (n: any) => n.title === "第一場面",
  );
  await (await text()).focus();
  await page.keyboard.press("Control+End");
  await page.keyboard.insertText("\n再接続前の編集");
  await sys("core.restart");
  await page.keyboard.press("Control+s");
  await expect
    .poll(
      async () =>
        (await call("document.read", { project_id: pid, node_id: s.id }))
          .content,
    )
    .toContain("再接続前の編集");
});

test("IME変換中に保存・ショートカットを発火せず、確定後に保存", async () => {
  await page.getByRole("tab", { name: "第一場面" }).click();
  await (await text()).focus();
  await page.keyboard.press("Control+End");
  const s = (await call("project.structure", { project_id: pid })).nodes.find(
    (n: any) => n.title === "第一場面",
  );
  const before = await call("document.read", {
    project_id: pid,
    node_id: s.id,
  });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.imeSetComposition", {
    text: "日本語変換中",
    selectionStart: 0,
    selectionEnd: 6,
  });
  await page.keyboard.press("Control+s");
  await page.waitForTimeout(2200);
  expect(
    (await call("document.read", { project_id: pid, node_id: s.id })).content,
  ).toBe(before.content);
  await cdp.send("Input.insertText", { text: "日本語変換確定" });
  await expect
    .poll(
      async () =>
        (await call("document.read", { project_id: pid, node_id: s.id }))
          .content,
      { timeout: 10000 },
    )
    .toContain("日本語変換確定");
  await cdp.detach();
});

test("2文書と資料を同時表示し、設定とタブを再起動で復元", async () => {
  await page.getByRole("button", { name: "作品", exact: true }).click();
  const n = await call("node.create", {
    project_id: pid,
    title: "人物設定",
    kind: "character",
    content: "主人公は図書館の司書。",
  });
  await page.waitForTimeout(600);
  await page.reload();
  await expect(
    page.getByRole("button", { name: "人物設定", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "人物設定", exact: true })
    .click({ modifiers: ["Shift"] });
  await expect(page.locator(".editor-pane")).toHaveCount(3);
  await page.getByRole("button", { name: "設定", exact: true }).click();
  await page.getByRole("combobox", { name: /^テーマ/ }).selectOption("light");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.waitForTimeout(600);
  await desktop.close();
  desktop = await electron.launch({
    args: process.env.NOVEL_TEST_EXECUTABLE
      ? ["--disable-gpu"]
      : [".", "--disable-gpu"],
    executablePath: process.env.NOVEL_TEST_EXECUTABLE,
    env: {
      ...process.env,
      DISPLAY: process.env.DISPLAY || ":99",
      NOVEL_WORKSPACE: path.join(dir, "workspace"),
      NOVEL_USER_DATA: path.join(dir, "user"),
    } as any,
  });
  page = await waitForFirstWindow(desktop);
  page.on("pageerror", (e) => pageErrors.push(e.stack || e.message));
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await expect(page.getByRole("tab", { name: "第一場面" })).toBeVisible();
  await expect(page.locator(".editor-pane")).toHaveCount(3);
  await expect(page.locator(".editor-pane textarea.inputarea")).toHaveCount(3);
  await page.screenshot({ path: "docs/workbench-light.png" });
});

test("資料の時系列・PDF注釈・要約を保存して再読込", async () => {
  const nodes = (await call("project.structure", { project_id: pid })).nodes;
  const scene = nodes.find((n: any) => n.title === "第一場面");
  await page.getByRole("button", { name: "資料・構成", exact: true }).click();
  await page
    .getByRole("textbox", { name: "出来事", exact: true })
    .fill("図書館で出会う");
  await page
    .getByRole("textbox", { name: "物語上の日付・順序", exact: true })
    .fill("01");
  await page
    .getByRole("combobox", { name: "関連シーン", exact: true })
    .selectOption(scene.id);
  await page
    .getByRole("button", { name: "資料項目を追加", exact: true })
    .click();
  await expect(page.locator(".research-card")).toContainText("図書館で出会う");
  await page
    .getByRole("combobox", { name: "資料ビュー" })
    .selectOption("sources");
  await page
    .getByRole("textbox", { name: "資料名", exact: true })
    .fill("引用資料");
  await page
    .getByRole("textbox", { name: "Web資料URL", exact: true })
    .fill("https://example.com");
  await page
    .getByRole("button", { name: "資料項目を追加", exact: true })
    .click();
  await page
    .getByRole("textbox", { name: "注釈の引用" })
    .fill("資料からの引用");
  await page.getByRole("textbox", { name: "注釈メモ" }).fill("執筆用メモ");
  await page.getByRole("button", { name: "注釈を保存", exact: true }).click();
  await expect(page.locator(".research-card blockquote")).toContainText(
    "執筆用メモ",
  );
  await page
    .getByRole("combobox", { name: "資料ビュー" })
    .selectOption("summaries");
  await page
    .getByRole("combobox", { name: "要約する文書" })
    .selectOption(scene.id);
  await page
    .getByRole("textbox", { name: "要約", exact: true })
    .fill("登場人物が図書館へ向かう。");
  await page
    .getByRole("button", { name: "資料項目を追加", exact: true })
    .click();
  await expect(page.locator(".research-card")).toContainText("図書館へ向かう");
  const research = await call("research.get", { project_id: pid });
  expect(research.events).toHaveLength(1);
  expect(research.sources[0].annotations).toHaveLength(1);
  expect(research.summaries[0].revision).toBe(
    (await call("document.read", { project_id: pid, node_id: scene.id }))
      .revision,
  );
  await page.reload();
  await page
    .getByRole("combobox", { name: "資料ビュー" })
    .selectOption("sources");
  await expect(page.locator(".research-card blockquote")).toContainText(
    "執筆用メモ",
  );
});

test("SDKプラグインの文書・検索・出力とWASM JSON処理", async () => {
  await page.getByRole("button", { name: "拡張", exact: true }).click();
  const card = page
    .locator(".plugin-card")
    .filter({ hasText: "SDK構成資料サンプル" });
  await card
    .getByRole("button", { name: "権限を確認して有効化", exact: true })
    .click();
  await card.getByRole("button", { name: "実行", exact: true }).click();
  await expect(card.locator("pre").first()).toContainText("api_version");
  const result = await sys("plugins.search", {
    plugin_id: "novel.outline",
    query: "日本語",
  });
  expect(Array.isArray(result.data)).toBe(true);
  const exported = await sys("plugins.export", {
    plugin_id: "novel.outline",
    provider_id: "outline.export",
  });
  expect(exported.data.job_id).toMatch(/^[a-f0-9-]+$/);
  await expect
    .poll(
      async () =>
        (await call("export.status", { job_id: exported.data.job_id })).state,
    )
    .toBe("succeeded");
  const structure = await call("project.structure", { project_id: pid });
  const scene = structure.nodes.find((n: any) => n.title === "第一場面");
  await page.getByRole("tab", { name: "第一場面" }).click();
  await sys("plugins.deactivate", { plugin_id: "novel.outline" });
  await sys("plugins.activate", {
    plugin_id: "novel.outline",
    project_id: pid,
    node_ids: [scene.id],
  });
  const events: any[] = [];
  await page.evaluate(() => {
    (window as any).__toolEvents = [];
    (window as any).novel.onEvent((msg: any) => {
      if (msg.event === "ai") (window as any).__toolEvents.push(msg.data);
    });
  });
  await sys("ai.send", {
    project_id: pid,
    node_ids: [scene.id],
    prompt: "SDKカスタムツール検証",
    mode: "critique",
    provider: "mock",
    model: "mock",
    consented: true,
  });
  await expect
    .poll(() =>
      page.evaluate(() =>
        (window as any).__toolEvents.some((e: any) => e.type === "done"),
      ),
    )
    .toBe(true);
  expect(
    await page.evaluate(() =>
      (window as any).__toolEvents.some((e: any) => e.type === "error"),
    ),
  ).toBe(false);
  await sys("ai.stop");
  await card.getByRole("button", { name: "無効化", exact: true }).click();
  await expect(
    sys("plugins.run", { plugin_id: "novel.outline" }),
  ).rejects.toThrow("PERMISSION");
});

test("Web資料は隔離されNode・作品APIへアクセスできない", async () => {
  const server = http.createServer((_req, res) => {
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.end("<!doctype html><title>資料検証</title><h1>公開資料</h1>");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as any).port;
  try {
    const opened = desktop.waitForEvent("window");
    await sys("research.browse", { url: `http://127.0.0.1:${port}` });
    await opened;
    const browser = desktop
      .windows()
      .find((p) => p.url().startsWith(`http://127.0.0.1:${port}/`))!;
    expect(browser).toBeDefined();
    await expect(browser).toHaveURL(`http://127.0.0.1:${port}/`);
    await expect(
      browser.getByRole("heading", { name: "公開資料" }),
    ).toBeVisible();
    expect(await browser.evaluate(() => typeof (window as any).require)).toBe(
      "undefined",
    );
    expect(await browser.evaluate(() => typeof (window as any).novel)).toBe(
      "undefined",
    );
    await browser.evaluate(() => window.open("https://example.com"));
    expect(desktop.windows()).toHaveLength(2);
    await browser.close();
    await expect(
      sys("research.browse", { url: "file:///etc/passwd" }),
    ).rejects.toThrow("NETWORK");
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("内部リンクの診断が日本語本文の保存を妨げない", async () => {
  await page.getByRole("tab", { name: "第一場面" }).click();
  await (await text()).focus();
  await page.keyboard.press("Control+End");
  await page.keyboard.insertText("\n[壊れた参照](novel:missing-node)");
  await expect(page.locator(".squiggly-warning").first()).toBeVisible();
  await page.keyboard.press("Control+s");
  const n = (await call("project.structure", { project_id: pid })).nodes.find(
    (n: any) => n.title === "第一場面",
  );
  await expect
    .poll(
      async () =>
        (await call("document.read", { project_id: pid, node_id: n.id }))
          .content,
    )
    .toContain("novel:missing-node");
  await page.getByRole("button", { name: "設定", exact: true }).click();
  const tools = page.getByRole("checkbox", {
    name: "内部リンク補完・簡易診断",
  });
  await tools.uncheck();
  await expect(page.locator(".squiggly-warning")).toHaveCount(0);
  await expect
    .poll(async () => (await call("settings.get")).markdownTools)
    .toBe(false);
  await tools.check();
  await expect(page.locator(".squiggly-warning").first()).toBeVisible();
});

test("アプリ終了でも未保存の競合を警告し、コピーで解決できる", async () => {
  await page.getByRole("tab", { name: "第一場面" }).click();
  const node = (
    await call("project.structure", { project_id: pid })
  ).nodes.find((n: any) => n.title === "第一場面");
  const before = await call("document.read", {
    project_id: pid,
    node_id: node.id,
  });
  await (await text()).focus();
  await page.keyboard.press("Control+End");
  await page.keyboard.insertText("\n手元の未保存分。");
  // Establish an unsaved buffer before the external change. A clean buffer may
  // legitimately reload before typing, which would no longer be a conflict.
  fs.writeFileSync(
    path.join(dir, "workspace", "projects", pid, node.path),
    before.content + "\n外部の変更。",
  );
  await desktop.evaluate(({ app }) => {
    app.quit();
  });
  await expect(
    page.getByRole("heading", { name: "未保存の文書があります" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "編集に戻る", exact: true }).click();
  await page
    .locator(".editor-pane")
    .first()
    .getByRole("button", { name: "変更を確認", exact: true })
    .click();
  await page
    .getByRole("button", { name: "未保存分を別文書へ保存", exact: true })
    .click();
  await expect(
    page.getByRole("tab", { name: "第一場面（競合コピー）" }),
  ).toBeVisible();
  const structure = await call("project.structure", { project_id: pid });
  const copy = structure.nodes.find(
    (n: any) => n.title === "第一場面（競合コピー）",
  );
  expect(
    (await call("document.read", { project_id: pid, node_id: copy.id }))
      .content,
  ).toContain("手元の未保存分。");
  expect(
    (await call("document.read", { project_id: pid, node_id: node.id }))
      .content,
  ).toContain("外部の変更。");
  await expect(page.locator(".conflict")).toHaveCount(0);
});

test("Renderer例外がなく全操作を完了", async () => {
  expect(pageErrors).toEqual([]);
});

test("保存に成功した未保存文書は正常終了で失われない", async () => {
  const active = (
    await call("project.structure", { project_id: pid })
  ).nodes.find((n: any) => n.title === "第一場面（競合コピー）");
  await page.getByRole("tab", { name: "第一場面（競合コピー）" }).click();
  await (await text()).focus();
  await page.keyboard.press("Control+End");
  await page.keyboard.insertText("\n正常終了で保存する本文。");
  const closed = desktop.waitForEvent("close", { timeout: 10000 });
  await desktop
    .evaluate(({ app }) => {
      app.quit();
    })
    .catch(() => {});
  await closed;
  expect(
    fs.readFileSync(
      path.join(dir, "workspace", "projects", pid, active.path),
      "utf8",
    ),
  ).toContain("正常終了で保存する本文。");
});
