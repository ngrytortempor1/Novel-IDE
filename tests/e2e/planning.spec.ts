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
import { observeInput, captureFailure } from "./failure-evidence";
test.describe.configure({ mode: "serial" });
let desktop: ElectronApplication,
  page: Page,
  root: string,
  pid: string,
  scene: any;
const errors: string[] = [];
const call = (method: string, params = {}) =>
  page.evaluate(
    ({ method, params }) => (window as any).novel.call(method, params),
    { method, params },
  );
const data = () => call("research.get", { project_id: pid });
const save = async () => {
  await page.getByRole("button", { name: "変更を保存", exact: true }).click();
  await expect(page.locator(".planning-status")).toHaveText("保存済み");
};
async function launch() {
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
  await observeInput(desktop, page);
  page.on("pageerror", (e) => errors.push(e.message));
}
test.beforeAll(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "novel-planning-"));
  await launch();
  await page.getByRole("button", { name: "新しい作品をはじめる" }).click();
  await page.getByLabel("作品名").fill("構成ボードの作品");
  await page.getByRole("button", { name: "作品を作成", exact: true }).click();
  await expect(page.getByLabel("作品を切替")).toHaveValue(/.+/);
  pid = (await call("workspace.list"))[0].id;
  await page.getByRole("button", { name: "シーンを追加", exact: true }).click();
  await page.getByLabel("タイトル", { exact: true }).fill("再会の場面");
  await page.getByRole("button", { name: "追加", exact: true }).click();
  await expect(page.getByRole("tab", { name: "再会の場面" })).toBeVisible();
  scene = (await call("project.structure", { project_id: pid })).nodes[0];
  await expect(
    page.locator(".tree-row").filter({ hasText: "再会の場面" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "構成ボードを開く" }).click();
  await expect(
    page.getByRole("button", { name: "付箋を追加", exact: true }),
  ).toBeVisible();
});
test.afterAll(async () => {
  await page
    ?.evaluate(() => (window as any).novel.system("close"))
    .catch(() => {});
  await desktop?.close();
  fs.rmSync(root, { recursive: true, force: true });
});
test.afterEach(async ({}, info) => captureFailure(page, info));
test("色付き付箋と文書ノードを作成し、接続・ドラッグ位置を保存できる", async () => {
  await page.getByRole("button", { name: "付箋を追加", exact: true }).click();
  await page.getByLabel("カードのタイトル").fill("灯台のアイデア");
  await page
    .getByLabel("メモ本文", { exact: true })
    .fill("朝焼けと手紙。\nまだ見せないメモ");
  await page.getByLabel("付箋の色").selectOption("pink");
  await save();
  await expect(page.locator(".planning-card.color-pink")).toContainText(
    "朝焼けと手紙。",
  );
  await page.getByRole("button", { name: "ノードを追加", exact: true }).click();
  await page.getByLabel("カードのタイトル").fill("再会ノード");
  await page.getByLabel("横位置").fill("380");
  await page.getByLabel("関連文書", { exact: true }).selectOption(scene.id);
  await save();
  await page.getByRole("button", { name: "ノードを接続", exact: true }).click();
  await page.getByLabel("接続ラベル").fill("手紙が導く");
  await save();
  await expect(page.locator(".planning-edges line")).toHaveCount(1);
  await expect(page.locator(".planning-edges text")).toHaveText("手紙が導く");
  const handle = page.getByRole("button", {
      name: "移動 灯台のアイデア",
      exact: true,
    }),
    box = (await handle.boundingBox())!;
  await page.mouse.move(box.x + 50, box.y + 10);
  await page.mouse.down();
  await page.mouse.move(box.x + 100, box.y + 100, { steps: 6 });
  await page.mouse.up();
  await expect(page.locator(".planning-status")).toHaveText("保存済み");
  await page.screenshot({ path: "docs/planning-demo.png" });
  const saved = await data();
  expect(saved.cards[0].x).toBe(80);
  expect(saved.cards[0].y).toBe(120);
  expect(saved.links[0].label).toBe("手紙が導く");
  // Bring a virtualized node into view on narrow screens and click its actual
  // document link, rather than an identically named Explorer button.
  await page
    .locator(".planning-index")
    .getByRole("button", { name: "再会ノード", exact: true })
    .click();
  await page
    .locator(".planning-panel")
    .getByRole("button", { name: "再会の場面", exact: true })
    .click();
  await expect(page.getByRole("tab", { name: "再会の場面" })).toBeVisible();
  await expect(page.locator(".planning-panel")).toBeHidden();
  await page.getByRole("button", { name: "構成ボードを開く" }).click();
  await expect(page.locator(".planning-edges line")).toHaveCount(1);
});
test("既存時系列を読み込み、自然順・数値順・レーン・編集・削除を管理できる", async () => {
  await page.getByRole("button", { name: "原稿に戻る", exact: true }).click();
  const old = await data();
  old.events = [
    { id: "legacy2", title: "2日目の出会い", date: "2日目", node_id: scene.id },
    {
      id: "legacy10",
      title: "10日目の別れ",
      date: "10日目",
      node_id: scene.id,
    },
  ];
  await call("research.set", {
    project_id: pid,
    revision: old._revision,
    data: old,
  });
  await page.getByRole("button", { name: "構成ボードを開く" }).click();
  await page.getByRole("button", { name: "時系列管理", exact: true }).click();
  await expect(page.locator(".timeline-event strong")).toHaveText([
    "2日目の出会い",
    "10日目の別れ",
  ]);
  await page.getByRole("button", { name: "出来事を追加", exact: true }).click();
  await page.getByLabel("出来事のタイトル").fill("過去の約束");
  await page.getByLabel("物語上の日付", { exact: true }).fill("十年前");
  await page.getByLabel("時系列の順序").fill("-1");
  await page.getByLabel("出来事のレーン").fill("主人公");
  await page.getByLabel("出来事のメモ").fill("忘れている約束");
  await save();
  await expect(page.locator(".timeline-event strong")).toHaveText([
    "過去の約束",
    "2日目の出会い",
    "10日目の別れ",
  ]);
  await page.getByLabel("時系列レーン").selectOption("主人公");
  await expect(page.locator(".timeline-event")).toHaveCount(1);
  await page.getByRole("button", { name: "過去の約束", exact: true }).click();
  await page.getByLabel("出来事のメモ").fill("思い出した約束");
  await save();
  expect((await data()).events[2].memo).toBe("思い出した約束");
  await page.getByRole("button", { name: "過去の約束", exact: true }).click();
  await page
    .getByRole("button", { name: "選択項目を削除", exact: true })
    .click();
  await page.getByRole("button", { name: "削除を確定", exact: true }).click();
  await expect(page.locator(".planning-status")).toHaveText("保存済み");
  expect((await data()).events).toHaveLength(2);
  await page.getByLabel("時系列レーン").selectOption("");
});
test("競合時に入力を保ち、Ctrl+S・作品切替でも失われない", async () => {
  await page.getByRole("button", { name: "付箋・ノード", exact: true }).click();
  await page
    .getByRole("button", { name: "編集 灯台のアイデア", exact: true })
    .click();
  await page.getByLabel("メモ本文", { exact: true }).fill("保持する入力");
  const external = await data();
  external.events[0].title = "外部で更新した出来事";
  await call("research.set", {
    project_id: pid,
    revision: external._revision,
    data: external,
  });
  await page.getByRole("button", { name: "変更を保存", exact: true }).click();
  await expect(page.locator(".planning-status[role=alert]")).toContainText(
    "更新",
  );
  await expect(page.getByLabel("メモ本文", { exact: true })).toHaveValue(
    "保持する入力",
  );
  await page
    .getByRole("button", { name: "最新版を読み込む（入力保持）", exact: true })
    .click();
  await expect(page.locator(".planning-status")).toContainText("最新版");
  await save();
  expect((await data()).events[0].title).toBe("外部で更新した出来事");
  await page
    .getByRole("button", { name: "編集 灯台のアイデア", exact: true })
    .click();
  await page.getByLabel("メモ本文", { exact: true }).fill("Ctrl+Sでも保存");
  await page.keyboard.press("Control+s");
  await expect(page.locator(".planning-status")).toHaveText("保存済み");
  await page
    .getByRole("button", { name: "編集 灯台のアイデア", exact: true })
    .click();
  await page.getByLabel("メモ本文", { exact: true }).fill("作品切替の前に保存");
  const second = await call("project.create", { name: "別作品のボード" });
  await page.getByRole("button", { name: "原稿に戻る", exact: true }).click();
  await page.getByRole("button", { name: "新しい作品", exact: true }).click();
  await page.getByLabel("作品名").fill("切替先");
  await page.getByRole("button", { name: "作品を作成", exact: true }).click();
  await expect(page.getByLabel("作品を切替")).not.toHaveValue(pid);
  await page.getByLabel("作品を切替").selectOption(pid);
  await page.getByRole("button", { name: "構成ボードを開く" }).click();
  await expect(
    page.locator(".planning-card").filter({ hasText: "灯台のアイデア" }),
  ).toContainText("作品切替の前に保存");
  expect(
    (await call("research.get", { project_id: second.id })).cards,
  ).toHaveLength(0);
});
test("大量のカードを保存しても画面外は描画せず、一覧を50件ずつ辿れる", async () => {
  await page.getByRole("button", { name: "原稿に戻る", exact: true }).click();
  // Give both seed cards room on the hosted Windows display; the far cards
  // must still be culled. This is layout setup, not a relaxed card-count check.
  await page.getByRole("button", { name: "AI", exact: true }).click();
  const old = await data();
  for (let i = 0; i < 150; i++)
    old.cards.push({
      id: crypto.randomUUID(),
      kind: "note",
      title: `遠い付箋${i}`,
      text: "非表示の本文",
      color: "green",
      node_id: "",
      x: 3000,
      y: 3000,
    });
  await call("research.set", {
    project_id: pid,
    revision: old._revision,
    data: old,
  });
  await page.getByRole("button", { name: "構成ボードを開く" }).click();
  await page
    .locator(".planning-canvas-scroll")
    .evaluate((element) => element.scrollTo(0, 0));
  await expect(page.locator(".planning-index button")).toHaveCount(50);
  await expect(page.locator(".planning-card")).toHaveCount(2);
  await page.getByRole("button", { name: "次の50件", exact: true }).click();
  await expect(page.locator(".planning-index button")).toHaveCount(50);
  await page.getByLabel("構成を検索").fill("遠い付箋149");
  await expect(page.locator(".planning-index button")).toHaveCount(1);
  await page.locator(".planning-index button").click();
  await expect(page.locator(".planning-card")).toHaveCount(1);
  await page.getByLabel("カードのタイトル").fill("遠い付箋149改");
  await save();
  await page.getByLabel("構成を検索").fill("");
  await page.getByRole("button", { name: "AI", exact: true }).click();
});
test("4GB保護中の未保存メモと終了時保存を維持し、再起動して再現できる", async () => {
  await page.getByRole("button", { name: "付箋を追加", exact: true }).click();
  await page.getByLabel("カードのタイトル").fill("眠る前のメモ");
  await page
    .getByLabel("メモ本文", { exact: true })
    .fill("保護中も失わない入力");
  const memo = page.getByLabel("メモ本文", { exact: true });
  await memo.focus();
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.imeSetComposition", {
    text: "追記",
    selectionStart: 2,
    selectionEnd: 2,
  });
  await expect
    .poll(async () =>
      page.evaluate(() =>
        (window as any).novel
          .system("memory.status")
          .then((s: any) => s.sample?.complete),
      ),
    )
    .toBe(true);
  await desktop.evaluate(({ app }) => {
    const proc = (globalThis as any).process;
    const guard = proc
      .getBuiltinModule("module")
      .createRequire(app.getAppPath() + "/package.json")(
      app.getAppPath() + "/dist/main.cjs",
    ).memoryGuard;
    (globalThis as any).__planningOriginalAccept = guard.accept.bind(guard);
    guard.accept = () => {};
    const sample = guard.getState().sample;
    sample.time = Date.now();
    sample.totalBytes = 4 * 1024 ** 3 + 1;
    sample.processes[0].residentBytes = sample.totalBytes;
    (globalThis as any).__planningOriginalAccept(sample);
  });
  await expect(page.locator(".memory-protection")).toBeVisible();
  await expect(memo).not.toBeDisabled();
  await cdp.send("Input.insertText", { text: "追記確定" });
  await cdp.detach();
  await expect(page.getByLabel("メモ本文", { exact: true })).toHaveValue(
    "保護中も失わない入力追記確定",
  );
  await expect(
    page.getByRole("button", { name: "変更を保存", exact: true }),
  ).toBeDisabled();
  await page.evaluate(() => (window as any).novel.system("memory.retry"));
  await desktop.evaluate(({ app }) => {
    const proc = (globalThis as any).process;
    const guard = proc
      .getBuiltinModule("module")
      .createRequire(app.getAppPath() + "/package.json")(
      app.getAppPath() + "/dist/main.cjs",
    ).memoryGuard;
    guard.accept = (globalThis as any).__planningOriginalAccept;
  });
  await expect(page.locator(".memory-protection")).toBeHidden({
    timeout: 15000,
  });
  await expect(page.getByLabel("メモ本文", { exact: true })).toHaveValue(
    "保護中も失わない入力追記確定",
  );
  const closingProcess = desktop.process();
  // Close through the app's actual unsaved-input handler, rather than bypassing it.
  await desktop.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].close(),
  );
  await expect
    .poll(() => closingProcess.exitCode, { timeout: 10000 })
    .not.toBeNull();
  await launch();
  await page.getByRole("button", { name: "構成ボードを開く" }).click();
  await page.getByLabel("構成を検索").fill("眠る前のメモ");
  await page.locator(".planning-index button").click();
  await expect(page.getByLabel("メモ本文", { exact: true })).toHaveValue(
    "保護中も失わない入力追記確定",
  );
  expect((await data()).links).toHaveLength(1);
  expect(errors).toEqual([]);
});
