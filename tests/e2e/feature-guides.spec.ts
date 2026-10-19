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
import http from "node:http";
import axe from "axe-core";
import { allGuides } from "../../apps/desktop/src/guide-catalog";

test.describe.configure({ mode: "serial" });
let desktop: ElectronApplication, page: Page, dir: string;
const errors: string[] = [];
const help = () =>
  page.getByRole("dialog", { name: "使い方・ショートカット", exact: true });
const search = () =>
  help().getByRole("searchbox", { name: "機能名・困りごとで探す" });
const editor = () =>
  page.locator(
    '.editor-pane[data-pane="main"] .monaco-editor textarea.inputarea',
  );

test.beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "novel-feature-guides-"));
  desktop = await electron.launch({
    args: process.env.NOVEL_TEST_EXECUTABLE
      ? ["--disable-gpu"]
      : [".", "--disable-gpu"],
    executablePath: process.env.NOVEL_TEST_EXECUTABLE,
    env: {
      ...process.env,
      NOVEL_WORKSPACE: path.join(dir, "workspace"),
      NOVEL_USER_DATA: path.join(dir, "user"),
    },
  });
  page = await waitForFirstWindow(desktop);
  page.on("pageerror", (e) => errors.push(e.message));
  await expect(page.locator(".saved-state")).toBeVisible();
});
test.afterAll(async () => {
  await desktop?.close();
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
  expect(errors).toEqual([]);
});

test("チェックシート順の全掲載ガイドを検索し、用途から戻し方までアプリ内で読める", async () => {
  test.setTimeout(120_000);
  const invoker = page.getByRole("button", {
    name: "新しい作品をはじめる",
    exact: true,
  });
  // The saved-state status is visible while startup still disables this button.
  await expect(invoker).toBeEnabled();
  await invoker.focus();
  await expect(invoker).toBeFocused();
  await page.keyboard.press("F1");
  await expect(help()).toBeVisible();
  await expect(search()).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(
    help().getByRole("button", { name: "ダイアログを閉じる" }),
  ).toBeFocused();
  for (const guide of allGuides) {
    await search().fill(guide.title);
    await help()
      .locator(".guide-results > button")
      .filter({ hasText: guide.title })
      .first()
      .click();
    const article = help().getByRole("article", {
      name: guide.title,
      exact: true,
    });
    await expect(article).toBeVisible();
    await expect(article.getByRole("heading", { level: 4 })).toHaveCount(8);
    await expect(article.locator("ol > li")).toHaveCount(guide.steps.length);
    await expect(article).toContainText(guide.result);
    await expect(article).toContainText(
      guide.changes.replace(/\{\{save\}\}/g, "Ctrl+S"),
    );
  }
  await search().fill("存在しない機能の説明です");
  await expect(
    help().getByText("該当する説明がありません。", { exact: false }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(help()).toBeHidden();
  await expect(
    page.getByRole("button", { name: "新しい作品をはじめる", exact: true }),
  ).toBeFocused();
});

test("フォームから該当説明を重ねて開き、入力を保って呼び出し元へ戻る", async () => {
  await page
    .getByRole("button", { name: "新しい作品をはじめる", exact: true })
    .click();
  const name = page.getByRole("textbox", { name: "作品名", exact: true });
  await name.fill("ガイド確認の短編");
  await page
    .getByRole("button", { name: "作品作成の使い方", exact: true })
    .click();
  await expect(
    help().getByRole("article", { name: "新しい作品を作成する", exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(name).toHaveValue("ガイド確認の短編");
  await expect(
    page.getByRole("button", { name: "作品作成の使い方", exact: true }),
  ).toBeFocused();
  await name.focus();
  await page.keyboard.press("F1");
  await expect(help()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(name).toBeFocused();
  await page.getByRole("button", { name: "作品を作成", exact: true }).click();
  await page.getByRole("button", { name: "シーンを追加", exact: true }).click();
  await page
    .getByRole("textbox", { name: "タイトル", exact: true })
    .fill("最初の場面");
  await page.getByRole("button", { name: "追加", exact: true }).click();
  await expect(editor()).toBeAttached();
});

test("原稿の選択・Undoを保ち、現在のキー設定を表示する", async () => {
  await editor().focus();
  await page.keyboard.insertText("元の原稿。未保存の編集も残す。");
  await page.keyboard.press("Control+a");
  await page.keyboard.press("F1");
  await expect(help()).toBeVisible();
  await expect(page.locator(".quick-input-widget:visible")).toHaveCount(0);
  await help()
    .getByRole("button", { name: "現在のショートカット", exact: true })
    .click();
  await expect(help().locator(".shortcut-list")).toContainText("Ctrl+S");
  await page.keyboard.press("Escape");
  await expect(editor()).toBeFocused();
  await page.keyboard.insertText("選択範囲を置き換えた。");
  await expect(
    page.locator('.editor-pane[data-pane="main"] .view-lines'),
  ).toContainText("選択範囲を置き換えた。");
  await page.keyboard.press("Control+z");
  await expect(
    page.locator('.editor-pane[data-pane="main"] .view-lines'),
  ).toContainText("元の原稿。未保存の編集も残す。");
  await page.keyboard.press("Control+s");
  await page
    .getByRole("button", { name: "原稿編集の使い方", exact: true })
    .click();
  await expect(
    help().getByRole("heading", { name: "文章を書き、書式やリンクを付ける" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
});

test("保存履歴の一覧をガイドボタンと分け、本文比較の入口を保持する", async () => {
  await page.getByRole("button", { name: "履歴", exact: true }).first().click();
  await expect(page.locator(".history-list .feature-guide-button")).toHaveCount(
    0,
  );
  await page.locator(".history-list > button").first().click();
  await expect(page.locator(".monaco-diff-editor")).toBeAttached();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "履歴", exact: true }).first().click();
  await page
    .getByRole("button", { name: "保存履歴の使い方", exact: true })
    .click();
  await expect(
    help().getByRole("article", {
      name: "文書の保存履歴を開き、過去の版を比較・復元する",
      exact: true,
    }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("dialog", { name: "ローカル履歴", exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
});

test("定型文と構成ボードの未保存フォームから説明を開いて戻れる", async () => {
  await page.getByRole("button", { name: "スニペット", exact: true }).click();
  await page
    .getByRole("button", { name: "スニペットを作成", exact: true })
    .click();
  const snippetName = page.getByRole("textbox", {
    name: "スニペット名",
    exact: true,
  });
  await snippetName.fill("まだ保存していない定義");
  await page
    .getByRole("textbox", { name: "スニペット本文", exact: true })
    .fill("${1:人物名}の設定");
  await page
    .getByRole("button", { name: "定型文作成の使い方", exact: true })
    .click();
  await expect(
    help().getByRole("article", {
      name: "スニペットの名前・呼出語・説明・本文を登録・編集する",
      exact: true,
    }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(snippetName).toHaveValue("まだ保存していない定義");
  await expect(
    page.getByRole("textbox", { name: "スニペット本文", exact: true }),
  ).toHaveValue("${1:人物名}の設定");
  await page
    .getByRole("button", { name: "この入力を破棄", exact: true })
    .click();
  await page
    .getByRole("button", { name: "構成ボードを開く", exact: true })
    .click();
  const board = page.getByRole("region", { name: "構成ボード", exact: true });
  await board
    .getByRole("button", { name: "付箋・ノード", exact: true })
    .click();
  await board.getByRole("button", { name: "付箋を追加", exact: true }).click();
  await board
    .getByRole("textbox", { name: "カードのタイトル", exact: true })
    .fill("未保存の構想");
  await board
    .getByRole("button", { name: "構成と場面設計の使い方", exact: true })
    .click();
  await expect(
    help().getByRole("heading", {
      name: "場面の狙いを決め、並べ方を考える",
      exact: true,
    }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(
    board.getByRole("textbox", { name: "カードのタイトル", exact: true }),
  ).toHaveValue("未保存の構想");
  await board.getByRole("button", { name: "入力を破棄", exact: true }).click();
  await board.getByRole("button", { name: "原稿に戻る", exact: true }).click();
});

test("項目の編集中に分類ガイドを開き、逆リンクの画面から個別手順を開ける", async () => {
  await page.getByRole("button", { name: "執筆管理", exact: true }).click();
  const writing = page.getByRole("complementary", {
    name: "執筆管理",
    exact: true,
  });
  await writing
    .getByRole("button", { name: "項目と絞り込み", exact: true })
    .click();
  const fieldName = writing.getByRole("textbox", {
    name: "項目名",
    exact: true,
  });
  await fieldName.fill("副筋の仮項目");
  await writing
    .getByRole("button", { name: "項目と絞り込みの使い方", exact: true })
    .click();
  await expect(
    help().getByRole("heading", {
      name: "見直したい場面を集め、設定の分布を見る",
      exact: true,
    }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(fieldName).toHaveValue("副筋の仮項目");
  await writing
    .getByRole("button", { name: "逆リンクと別名", exact: true })
    .click();
  await writing
    .getByRole("button", { name: "逆リンクの使い方", exact: true })
    .click();
  await expect(
    help().getByRole("article", {
      name: "逆リンクから、その文書を参照している文書へ移動する",
      exact: true,
    }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await writing
    .getByRole("button", { name: "執筆管理を閉じる", exact: true })
    .click();
});

test("資料庫の入力を保ち、前提・調査の各画面から対応する説明を開く", async () => {
  await page.getByRole("button", { name: "執筆管理", exact: true }).click();
  const writing = page.getByRole("complementary", {
    name: "執筆管理",
    exact: true,
  });
  await writing
    .getByRole("button", { name: "資料庫と世界観", exact: true })
    .click();
  const library = writing.getByRole("region", {
    name: "資料庫と世界観",
    exact: true,
  });
  const name = library.getByRole("textbox", { name: "資料庫名", exact: true });
  await name.fill("ガイド確認の共有資料");
  await library
    .getByRole("button", { name: "資料庫のこの画面の使い方", exact: true })
    .click();
  await expect(
    help().getByRole("heading", {
      name: "共通の原資料を集め、根拠付きのノートに整理する",
      exact: true,
    }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(name).toHaveValue("ガイド確認の共有資料");
  await library
    .getByRole("button", { name: "資料庫を作成", exact: true })
    .click();
  await library
    .getByRole("button", { name: "この作品で使う", exact: true })
    .click();
  for (const [tab, purpose] of [
    ["この作品の前提", "同じ資料から、前提の違う短編を書く"],
    ["調査状況", "資料の収集・整理の進行と根拠を確かめる"],
  ]) {
    await library.getByRole("button", { name: tab, exact: true }).click();
    await library
      .getByRole("button", { name: "資料庫のこの画面の使い方", exact: true })
      .click();
    await expect(
      help().getByRole("heading", { name: purpose, exact: true }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
  }
  await writing
    .getByRole("button", { name: "執筆管理を閉じる", exact: true })
    .click();
});

test("影響点検と知識点検の説明を読み、入力中の事実を保持する", async () => {
  await page.getByRole("button", { name: "執筆管理", exact: true }).click();
  const writing = page.getByRole("complementary", {
    name: "執筆管理",
    exact: true,
  });
  await writing
    .getByRole("button", { name: "設定変更の影響", exact: true })
    .click();
  await writing
    .getByRole("button", { name: "影響点検の使い方", exact: true })
    .click();
  await expect(
    help().getByRole("heading", {
      name: "設定を変えた後、見直す原稿を探す",
      exact: true,
    }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await writing
    .getByRole("button", { name: "知識と開示順", exact: true })
    .click();
  const fact = writing.getByRole("textbox", {
    name: "事実の説明",
    exact: true,
  });
  await fact.fill("扉を開く暗号は0421");
  await writing
    .getByRole("button", { name: "知識と開示順の使い方", exact: true })
    .click();
  await expect(
    help().getByRole("heading", {
      name: "秘密を知る前に使っていないか確かめる",
      exact: true,
    }),
  ).toBeVisible();
  await search().fill("ネタバレ");
  await expect(help().locator(".guide-results > button")).not.toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(fact).toHaveValue("扉を開く暗号は0421");
  await writing
    .getByRole("button", { name: "執筆管理を閉じる", exact: true })
    .click();
});

test("注釈・固定版・記憶・目標の入力からガイドへ往復しても下書きを失わない", async () => {
  await page.getByRole("button", { name: "執筆管理", exact: true }).click();
  const writing = page.getByRole("complementary", {
    name: "執筆管理",
    exact: true,
  });
  for (const [tab, field, value, button, purpose] of [
    [
      "注釈",
      "注釈",
      "動機の説明を後で確認",
      "注釈と推敲の使い方",
      "気になる箇所を残し、改稿の判断を確かめる",
    ],
    [
      "固定版",
      "版の名前",
      "改稿前の下書き",
      "固定版と別案比較の使い方",
      "改稿前の本文を残し、比較して採用を決める",
    ],
    [
      "執筆記憶",
      "執筆記憶",
      "結末を先に明かさない",
      "執筆記憶の使い方",
      "創作の判断と、巻ごとに採用する設定を保つ",
    ],
  ]) {
    await writing.getByRole("button", { name: tab, exact: true }).click();
    const input = writing.getByRole("textbox", { name: field, exact: true });
    await input.fill(value);
    const trigger = writing.getByRole("button", { name: button, exact: true });
    await trigger.click();
    await expect(
      help().getByRole("heading", { name: purpose, exact: true }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(input).toHaveValue(value);
    await expect(trigger).toBeFocused();
  }
  await writing
    .getByRole("button", { name: "目標・進捗", exact: true })
    .click();
  const target = writing.getByRole("spinbutton", {
    name: "1日の目標",
    exact: true,
  });
  await target.fill("1250");
  await writing
    .getByRole("button", { name: "目標と進捗の使い方", exact: true })
    .click();
  await expect(
    help().getByRole("heading", {
      name: "今日の作業を決め、保存した進捗から再開する",
      exact: true,
    }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(target).toHaveValue("1250");
  const condition = writing.getByRole("textbox", {
    name: "今回の改稿の完了条件",
    exact: true,
  });
  await condition.fill("伏線の説明を一箇所確認する");
  await writing
    .getByRole("button", { name: "改稿記録の使い方", exact: true })
    .click();
  await expect(
    help().getByRole("article", {
      name: "改稿の完了条件・解決済み注釈・保留・完了工程を記録する",
      exact: true,
    }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(condition).toHaveValue("伏線の説明を一箇所確認する");
  await writing
    .getByRole("button", { name: "シリーズ共通設定", exact: true })
    .click();
  const seriesName = writing.getByRole("textbox", {
    name: "新しいシリーズ名",
    exact: true,
  });
  await seriesName.fill("未作成のシリーズ");
  await writing
    .getByRole("button", { name: "シリーズ共通設定の使い方", exact: true })
    .click();
  await expect(
    help().getByRole("article", {
      name: "シリーズを作成し、作品をシリーズに関連付ける",
      exact: true,
    }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(seriesName).toHaveValue("未作成のシリーズ");
  await writing
    .getByRole("button", { name: "執筆管理を閉じる", exact: true })
    .click();
});

test("AIの未送信依頼と作業の目的を保ち、読み上げの説明を実行なしで読める", async () => {
  const assistant = page.locator(".ai-sidebar");
  if (!(await assistant.isVisible()))
    await page.getByRole("button", { name: "AI", exact: true }).click();
  const prompt = page.getByRole("textbox", { name: "AIへの依頼", exact: true });
  await prompt.fill("まだ送信しない相談の下書き");
  for (const [button, purpose] of [
    ["AI接続と会話の使い方", "接続先を確かめ、相談の履歴から再開する"],
    [
      "AI相談と差分承認の使い方",
      "原文を根拠に相談し、採用する変更を作者が決める",
    ],
  ]) {
    await page.getByRole("button", { name: button, exact: true }).click();
    await expect(
      help().getByRole("heading", { name: purpose, exact: true }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(prompt).toHaveValue("まだ送信しない相談の下書き");
  }
  await page.getByRole("button", { name: "執筆管理", exact: true }).click();
  const writing = page.getByRole("complementary", {
    name: "執筆管理",
    exact: true,
  });
  await writing.getByRole("button", { name: "AI作業", exact: true }).click();
  const goal = writing.getByRole("textbox", {
    name: "作業の目的",
    exact: true,
  });
  await goal.fill("未保存の作業目的");
  await writing
    .getByRole("button", { name: "AI作業と工程の使い方", exact: true })
    .click();
  await expect(
    help().getByRole("heading", {
      name: "相談を作業として残し、根拠を確認して再開する",
      exact: true,
    }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(goal).toHaveValue("未保存の作業目的");
  await writing
    .getByRole("button", { name: "日本語読み上げ", exact: true })
    .click();
  await writing
    .getByRole("button", { name: "日本語読み上げの使い方", exact: true })
    .click();
  await expect(
    help().getByRole("heading", {
      name: "画面と音声で読み直し、気になる原文へ戻る",
      exact: true,
    }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await writing
    .getByRole("button", { name: "執筆管理を閉じる", exact: true })
    .click();
  await prompt.fill("");
});

test("出力設定と未保存の更新用入力を保ち、取込・復旧・拡張・端末・更新の説明を開く", async () => {
  test.setTimeout(60_000);
  await page.getByRole("button", { name: "出力", exact: true }).click();
  const presetName = page.getByRole("textbox", {
    name: "プリセット名",
    exact: true,
  });
  await presetName.fill("未保存の提出設定");
  await page
    .getByRole("button", { name: "出力と提出前確認の使い方", exact: true })
    .click();
  await expect(
    help().getByRole("heading", {
      name: "提出する範囲と見た目を決め、生成物を確認する",
      exact: true,
    }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(presetName).toHaveValue("未保存の提出設定");
  await page
    .getByRole("button", { name: "日本語点検の使い方", exact: true })
    .click();
  await expect(
    help().getByRole("article", {
      name: "日本語原稿の括弧・約物・会話末尾などの候補を点検する",
      exact: true,
    }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "設定", exact: true }).click();
  for (const [button, expected] of [
    ["原稿と資料の取込方法", "手元の原稿や資料を、内容を確認して作品へ加える"],
    [
      "バックアップと復元の使い方",
      "ワークスペース全体のバックアップをZIPで保存する",
    ],
    ["端末調整の使い方", "端末に合わせた自動計測・整理を切り替える"],
    [
      "自己点検とメモリ保護の使い方",
      "作業を守りながら状態を調べ、端末に合わせる",
    ],
  ]) {
    await page.getByRole("button", { name: button, exact: true }).click();
    await expect(
      help().getByRole("heading", { name: expected, exact: true }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
  }
  await page.getByText("非公開リポジトリへの接続", { exact: true }).click();
  const token = page.getByLabel("更新用GitHubトークン", { exact: true });
  await token.fill("guide-example-not-a-token");
  await page
    .getByRole("button", { name: "アプリ更新の使い方", exact: true })
    .click();
  await expect(
    help().getByRole("heading", {
      name: "正式版を確認し、検証済みの配布物で更新する",
      exact: true,
    }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(token).toHaveValue("guide-example-not-a-token");
  await token.fill("");
  await page.getByRole("button", { name: "拡張", exact: true }).click();
  await page
    .getByRole("button", { name: "拡張機能の使い方", exact: true })
    .click();
  await expect(
    help().getByRole("heading", {
      name: "共有範囲を決め、拡張からの結果や提案を使う",
      exact: true,
    }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "作品", exact: true }).click();
});

test("外部資料のネイティブ表示をガイドの間だけ隠し、同じページへ戻る", async () => {
  const server = http.createServer((_req, res) => {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(
      "<title>ガイド確認用の取材資料</title><p>図書館の開館時間は午前九時です。</p>",
    );
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${(server.address() as any).port}/source`;
  const visible = () =>
    desktop.evaluate(({ BrowserWindow, WebContentsView }) => {
      const window = BrowserWindow.getAllWindows()[0];
      return window.contentView.children.some(
        (view) =>
          view instanceof WebContentsView &&
          view.webContents !== window.webContents &&
          view.getVisible(),
      );
    });
  try {
    await page.getByRole("button", { name: "Web資料", exact: true }).click();
    const browser = page.getByRole("complementary", {
      name: "内蔵資料ブラウザー",
      exact: true,
    });
    await browser
      .getByRole("textbox", { name: "資料URL", exact: true })
      .fill(url);
    await browser.getByRole("button", { name: "開く", exact: true }).click();
    await expect.poll(visible).toBe(true);
    await browser
      .getByRole("button", { name: "Web資料の使い方", exact: true })
      .click();
    await expect(help()).toBeVisible();
    await expect.poll(visible).toBe(false);
    await page.keyboard.press("Escape");
    await expect.poll(visible).toBe(true);
    await expect(
      browser.getByRole("textbox", { name: "資料URL", exact: true }),
    ).toHaveValue(url);
    await browser
      .getByRole("button", { name: "資料ブラウザーを閉じる", exact: true })
      .click();
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("明暗両テーマでガイドの自動アクセシビリティ検査と狭い画面の表示を確認する", async () => {
  for (const theme of ["dark", "light"]) {
    if ((await page.locator("html").getAttribute("data-theme")) !== theme)
      await page
        .getByRole("button", { name: "テーマを切替", exact: true })
        .click();
    await page.keyboard.press("F1");
    await search().fill("文字の大きさ");
    await help().locator(".guide-results > button").first().click();
    await page.evaluate(axe.source);
    const violations = await page.evaluate(async () =>
      (window as any).axe
        .run(document, {
          runOnly: {
            type: "tag",
            values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"],
          },
        })
        .then((r: any) =>
          r.violations.map((v: any) => ({
            id: v.id,
            targets: v.nodes.map((n: any) => n.target),
          })),
        ),
    );
    expect(violations).toEqual([]);
    await page.screenshot({
      path: test.info().outputPath(`feature-guide-${theme}.png`),
    });
    await page.keyboard.press("Escape");
  }
  await page.setViewportSize({ width: 700, height: 780 });
  await page.keyboard.press("F1");
  await help()
    .getByRole("button", { name: "29 アプリの更新", exact: true })
    .click();
  await expect(
    help().getByRole("heading", {
      name: "正式版を確認し、検証済みの配布物で更新する",
      exact: true,
    }),
  ).toBeVisible();
  await search().fill("ショートカットを変更する");
  await help().locator(".guide-results > button").first().click();
  expect(
    await help().evaluate(
      (element) => element.scrollWidth <= element.clientWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: test.info().outputPath("feature-guide-narrow.png"),
  });
  await page.keyboard.press("Escape");
});
