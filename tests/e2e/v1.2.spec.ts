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
let app: ElectronApplication, page: Page, root: string, pid: string;
const errors: string[] = [];
const call = (method: string, params = {}) =>
  page.evaluate(
    ({ method, params }) => (window as any).novel.call(method, params),
    { method, params },
  );
test.beforeEach(async () => {
  errors.length = 0;
  root = fs.mkdtempSync(path.join(os.tmpdir(), "novel-v1.2-"));
  app = await electron.launch({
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
  page = await waitForFirstWindow(app);
  page.on("pageerror", (e) => errors.push(e.message));
  await page.getByRole("button", { name: "新しい作品をはじめる" }).click();
  await page.getByLabel("作品名").fill("Ver1.2の長編検証");
  await page.getByRole("button", { name: "作品を作成", exact: true }).click();
  await expect(page.getByLabel("作品を切替")).toHaveValue(/.+/);
  pid = (await call("workspace.list"))[0].id;
  await page.getByRole("button", { name: "シーンを追加", exact: true }).click();
  await page.getByLabel("タイトル", { exact: true }).fill("図書館の場面");
  await page.getByRole("button", { name: "追加", exact: true }).click();
  await expect(
    page.locator(".editor-pane textarea.inputarea").first(),
  ).toBeAttached();
  await page.locator(".editor-pane textarea.inputarea").first().focus();
  await page.keyboard.insertText(
    "　｜図書館《としょかん》の夜。\n\n「まだ終わらない…",
  );
  await page.keyboard.press("Control+s");
  await expect(page.locator(".saved-state")).toHaveText("✓ 保存済み");
});
test.afterEach(async () => {
  await app.close();
  fs.rmSync(root, { recursive: true, force: true });
  expect(errors).toEqual([]);
});
test("ルビプレビュー・日本語点検・組版設定・更新の導線", async () => {
  await page.getByRole("button", { name: "プレビュー", exact: true }).click();
  await expect(page.locator(".markdown-preview ruby")).toHaveText(
    "図書館としょかん",
  );
  await page.getByRole("button", { name: "出力", exact: true }).click();
  await page.getByRole("button", { name: "開いている原稿を点検" }).click();
  await expect(page.locator(".japanese-panel")).toContainText("閉じていません");
  await expect(page.locator(".japanese-panel")).toContainText("400字詰め換算");
  await page.getByLabel("組方向").selectOption("vertical");
  await expect(page.locator(".export-form")).toContainText("縦書きPDFは");
  await page.getByRole("button", { name: "設定", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "更新を確認", exact: true }),
  ).toBeVisible();
  const status = await page.evaluate(() =>
    (window as any).novel.system("update.status"),
  );
  expect(status.current).toBe(
    JSON.parse(fs.readFileSync("package.json", "utf8")).version,
  );
  if (process.platform === "win32") {
    await page.getByText("非公開リポジトリへの接続", { exact: true }).click();
    await page
      .getByLabel("更新用GitHubトークン")
      .fill("fixture_only_never_send");
    await page
      .getByRole("button", { name: "更新用の接続を保存", exact: true })
      .click();
    await expect(page.locator(".update-panel")).toContainText(
      "更新用の接続を保存済み",
    );
    const secret = fs.readFileSync(
      path.join(root, "user", "update-github.enc"),
    );
    expect(secret.includes(Buffer.from("fixture_only_never_send"))).toBe(false);
    await page
      .getByRole("button", { name: "更新用の接続を削除", exact: true })
      .click();
    await expect(page.locator(".update-panel")).toContainText(
      "更新用の接続は未設定",
    );
  }
  fs.mkdirSync("docs/quality/v1.2", { recursive: true });
  await page.screenshot({ path: "docs/quality/v1.2/update-settings.png" });
});
test("場面カード・人物知識のフォームを保存し更新できる", async () => {
  await page.getByRole("button", { name: "資料・構成", exact: true }).click();
  await page.getByLabel("資料ビュー").selectOption("scene_cards");
  const scene = (await call("project.structure", { project_id: pid })).nodes[0];
  await page.getByLabel("カードのシーン").selectOption(scene.id);
  await page.getByLabel("場面の目的").fill("失われた本を見つける");
  await page.getByLabel("次の場面への結果").fill("新しい手掛かり");
  await page
    .getByRole("button", { name: "資料項目を追加", exact: true })
    .click();
  await expect(page.locator(".research-card")).toContainText(
    "失われた本を見つける",
  );
  await page
    .getByRole("button", { name: "資料項目を編集", exact: true })
    .click();
  await page.getByLabel("場面の目的").fill("本の持ち主を見つける");
  await page
    .getByRole("button", { name: "資料項目を更新", exact: true })
    .click();
  await expect(page.locator(".research-card")).toContainText(
    "本の持ち主を見つける",
  );
  await page.getByLabel("資料ビュー").selectOption("knowledge");
  await page.getByLabel("知識の分類").selectOption("reader");
  await page.getByLabel("知識の出典・開示シーン").selectOption(scene.id);
  await page.getByLabel("知識の名前").fill("夜も開いている図書館");
  await page
    .getByLabel("知識と本文の根拠")
    .fill("図書館の夜、と本文で開示している");
  await page
    .getByRole("button", { name: "資料項目を追加", exact: true })
    .click();
  await expect(page.locator(".research-card")).toContainText(
    "夜も開いている図書館",
  );
  const data = await call("research.get", { project_id: pid });
  expect(data.scene_cards).toHaveLength(1);
  expect(data.knowledge[0].revision).toHaveLength(64);
  expect(data.scene_cards[0].title).toBe("本の持ち主を見つける");
});
test("長編文脈のツール連携と圧縮後の会話継続で原稿を保持する", async () => {
  await page.evaluate(() => {
    (window as any).__events = [];
    (window as any).novel.onEvent((e: any) => {
      if (e.event === "ai") (window as any).__events.push(e.data);
    });
  });
  await page.locator(".ai-config details summary").click();
  await page.getByRole("button", { name: "長編の文脈を選択" }).click();
  const send = async (prompt: string) => {
    await page.getByLabel("AIへの依頼").fill(prompt);
    await page.getByRole("button", { name: "送信", exact: true }).click();
    await page.getByRole("button", { name: "この範囲を承認して送信" }).click();
    await expect(
      page.getByRole("button", { name: "新しい会話", exact: true }),
    ).toBeEnabled({ timeout: 30000 });
  };
  await send("この場面の整合性を確認して");
  const events = await page.evaluate(() => (window as any).__events);
  expect(
    events.some(
      (e: any) => e.type === "tool-log" && e.name === "query_context",
    ),
  ).toBe(true);
  expect(events.some((e: any) => e.type === "proposal")).toBe(true);
  const directory = path.join(
    root,
    "workspace",
    "projects",
    pid,
    ".novel",
    "sessions",
    "checkpoints",
  );
  const file = path.join(
    directory,
    fs.readdirSync(directory).find((f) => f.endsWith(".json"))!,
  );
  const checkpoint = JSON.parse(fs.readFileSync(file, "utf8"));
  const template = checkpoint.messages.find((m: any) => m.role === "assistant");
  checkpoint.messages = Array.from({ length: 35 }, (_, i) => [
    {
      role: "user",
      content: `過去の相談${i}:` + "長編の構成について。".repeat(80),
      timestamp: 1,
    },
    {
      ...template,
      content: [{ type: "text", text: "過去の提案。".repeat(80) }],
      stopReason: "stop",
    },
  ]).flat();
  fs.writeFileSync(file, JSON.stringify(checkpoint));
  await send("今の場面を読み直して続けて");
  const next = await page.evaluate(() => (window as any).__events);
  expect(next.some((e: any) => e.type === "context-compressed")).toBe(true);
  expect(next.filter((e: any) => e.type === "error")).toEqual([]);
  const saved = JSON.parse(fs.readFileSync(file, "utf8"));
  expect(saved.messages.length).toBeLessThan(20);
  const scene = (await call("project.structure", { project_id: pid })).nodes[0];
  expect(
    (await call("document.read", { project_id: pid, node_id: scene.id }))
      .content,
  ).toContain("まだ終わらない…");
});
