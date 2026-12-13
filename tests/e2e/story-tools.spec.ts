import { waitForFirstWindow } from "./first-window";
import { test, expect, _electron as electron } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { waitForStartupSettings } from "./startup-settings";

async function capture(page: any, name: string) {
  const dir = path.resolve("docs/quality/proposal01");
  fs.mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: path.join(dir, name + ".png") });
}

async function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "novel-story-tools-"));
  const app = await electron.launch({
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
  const page = await waitForFirstWindow(app),
    errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await waitForStartupSettings(page);
  const call = (method: string, params: object = {}): Promise<any> =>
    page.evaluate(
      ({ method, params }) => (window as any).novel.call(method, params),
      { method, params },
    );
  const project = await call("project.create", { name: "提案01の検証" });
  const pid = project.id,
    rpc = (method: string, params: object = {}) =>
      call(method, { project_id: pid, ...params });
  const chapter = await rpc("node.create", {
    kind: "chapter",
    title: "第一章",
  });
  const a = await rpc("node.create", {
    parent: chapter.id,
    kind: "scene",
    title: "到着",
    content: "｜港《みなと》へ来た。\n\n後半🐈の本文。",
  });
  const b = await rpc("node.create", {
    parent: chapter.id,
    kind: "scene",
    title: "再会",
    content: "再会した。",
  });
  const hero = await rpc("node.create", {
    kind: "character",
    title: "主人公",
    content: "人物の設定",
  });
  const research = await rpc("research.get");
  research.scene_cards.push({
    id: crypto.randomUUID(),
    node_id: a.id,
    pov_id: hero.id,
    title: "手紙を届ける",
    conflict: "門が閉まっている",
    turn: "相棒を見つける",
    consequence: "協力を求める",
    text: "風景を短く",
  });
  const { _revision, ...data } = research;
  await rpc("research.set", { revision: _revision, data });
  await call("settings.set", {
    active_project: pid,
    active: a.id,
    tabs: [
      { id: a.id, project_id: pid },
      { id: b.id, project_id: pid },
    ],
    panel: "explorer",
    bottom: false,
    aiVisible: false,
  });
  await page.reload();
  const input = () => page.locator(".editor-pane textarea.inputarea").first();
  await expect(input()).toBeAttached();
  const launch = async (name: string) => {
    const menu = page.locator(".story-tools-menu");
    if ((await menu.getAttribute("open")) === null)
      await menu.locator("summary").click();
    await menu.getByRole("button", { name, exact: true }).click();
  };
  return {
    app,
    page,
    call,
    rpc,
    pid,
    a,
    b,
    hero,
    errors,
    input,
    launch,
    root,
    async close() {
      await app.close();
      const resolved = path.resolve(root);
      if (
        path.dirname(resolved) !== path.resolve(os.tmpdir()) ||
        !path.basename(resolved).startsWith("novel-story-tools-")
      )
        throw Error("cleanup path");
      await fs.promises.rm(resolved, {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 100,
      });
    },
  };
}

test("場面の追従・固定・カード編集から戻って本文とUndoを保持する", async () => {
  const f = await fixture();
  try {
    await f.input().focus();
    await f.page.keyboard.press("Control+End");
    await f.page.keyboard.insertText("追記");
    await f.launch("場面インスペクター");
    const panel = f.page.getByRole("complementary", {
      name: "場面インスペクター",
      exact: true,
    });
    await expect(
      panel.getByText("手紙を届ける", { exact: true }),
    ).toBeVisible();
    await panel.getByText("葛藤・転換・結果・注意", { exact: true }).click();
    await expect(
      panel.getByText("門が閉まっている", { exact: true }),
    ).toBeVisible();
    await capture(f.page, "scene-inspector");
    await panel
      .getByRole("button", { name: "この場面に固定", exact: true })
      .click();
    await f.page.getByRole("tab", { name: "再会", exact: true }).click();
    await expect(
      panel.getByText("固定中：到着", { exact: true }),
    ).toBeVisible();
    await panel
      .getByRole("button", { name: "場面の固定を解除", exact: true })
      .click();
    await expect(
      panel.getByText("追従中：再会", { exact: true }),
    ).toBeVisible();
    await f.page.getByRole("tab", { name: "到着", exact: true }).click();
    await panel
      .getByRole("button", { name: "執筆補助を閉じる", exact: true })
      .click();
    await f.input().focus();
    await f.page.keyboard.press("Control+z");
    await f.page.keyboard.press("Control+s");
    await expect
      .poll(
        async () => (await f.rpc("document.read", { node_id: f.a.id })).content,
      )
      .not.toContain("追記");
    expect(f.errors).toEqual([]);
  } finally {
    await f.close();
  }
});

test("保存ビューを固定し再起動後も構成と通読から共用する", async () => {
  const f = await fixture();
  try {
    let meta = await f.rpc("metadata.schema.get");
    const field = crypto.randomUUID();
    meta = await f.rpc("metadata.schema.set", {
      revision: meta.revision,
      fields: [{ id: field, name: "副筋", type: "text" }],
    });
    meta = await f.rpc("metadata.update", {
      revision: meta.revision,
      node_id: f.a.id,
      values: { [field]: "手紙" },
    });
    await f.rpc("collections.save", {
      revision: meta.revision,
      collection: {
        id: crypto.randomUUID(),
        name: "手紙の筋",
        predicate: { op: "eq", field, value: "手紙" },
      },
    });
    await f.launch("保存ビュー");
    const panel = f.page.getByRole("complementary", {
      name: "保存ビュー",
      exact: true,
    });
    await panel
      .getByRole("button", { name: "手紙の筋を固定", exact: true })
      .click();
    await f.page.reload();
    await expect(f.input()).toBeAttached();
    const sidebar = f.page.locator(".sidebar .saved-views");
    await sidebar.getByRole("button", { name: /^手紙の筋（/ }).click();
    await expect(
      sidebar.getByText("手紙の筋：1件", { exact: true }),
    ).toBeVisible();
    await sidebar
      .getByRole("button", { name: "このビューを構成で見る", exact: true })
      .click();
    const matrix = f.page.getByRole("table", { name: "場面と登録情報の分布" });
    await expect(
      matrix.getByRole("button", { name: "到着", exact: true }),
    ).toBeVisible();
    await expect(
      matrix.getByRole("button", { name: "再会", exact: true }),
    ).toHaveCount(0);
    await expect(matrix.getByText("視点", { exact: true })).toBeVisible();
    await capture(f.page, "matrix");
    expect(f.errors).toEqual([]);
  } finally {
    await f.close();
  }
});

test("目的別AI操作は送信せず依頼を準備し、本文変更後は送信を拒否する", async () => {
  const f = await fixture();
  try {
    await f.input().focus();
    await f.page.keyboard.press("Control+Home");
    await f.page.keyboard.press("Control+Shift+ArrowRight");
    await f.launch("選択範囲を短くする");
    const dialog = f.page.getByRole("dialog");
    await expect(dialog.getByLabel("維持する条件")).toBeVisible();
    await dialog
      .getByRole("button", { name: "依頼欄に準備", exact: true })
      .click();
    await expect(
      f.page.getByRole("button", { name: "送信", exact: true }),
    ).toBeVisible();
    await expect(f.page.locator(".chat-message")).toHaveCount(0);
    await expect(f.page.getByLabel("AIモード", { exact: true })).toHaveValue(
      "generate",
    );
    await f.input().focus();
    await f.page.keyboard.press("Control+End");
    await f.page.keyboard.insertText("改変");
    await f.page.getByRole("button", { name: "送信", exact: true }).click();
    await expect(
      f.page
        .getByRole("button", { name: "状態メッセージを閉じる" })
        .filter({ hasText: "選択範囲または許可範囲が変わりました" }),
    ).toBeVisible();
    await expect(f.page.getByRole("dialog")).toHaveCount(0);
    expect(f.errors).toEqual([]);
  } finally {
    await f.close();
  }
});

test("資料テンプレートは通常資料として作成し、由来を明示記録する", async () => {
  const f = await fixture();
  try {
    await f.launch("資料テンプレート");
    const panel = f.page.getByRole("complementary", {
      name: "資料テンプレート",
      exact: true,
    });
    await panel.getByLabel("資料名", { exact: true }).fill("新しい人物");
    await panel
      .getByRole("button", { name: "この内容で資料を追加", exact: true })
      .click();
    await expect
      .poll(async () =>
        (await f.rpc("project.structure")).nodes.some(
          (n: any) => n.kind === "character" && n.title === "新しい人物",
        ),
      )
      .toBe(true);
    await f.page.getByRole("tab", { name: "到着", exact: true }).click();
    await f.input().focus();
    await f.page.keyboard.press("Control+Home");
    await f.page.keyboard.press("Control+Shift+ArrowRight");
    await f.launch("文章の由来");
    const origins = f.page.getByRole("complementary", {
      name: "文章の由来",
      exact: true,
    });
    await origins.getByLabel("選択範囲の由来（手動指定）").fill("著者メモ");
    await origins
      .getByRole("button", { name: "選択範囲の由来を記録", exact: true })
      .click();
    await origins.getByLabel("由来を表示", { exact: true }).check();
    await expect(origins.getByText("著者メモ", { exact: true })).toBeVisible();
    await expect(origins.getByText(/手動指定 ·/)).toBeVisible();
    expect(f.errors).toEqual([]);
  } finally {
    await f.close();
  }
});

test("別案比較から既存の固定版・差分・改稿理由へ到達する", async () => {
  const f = await fixture();
  try {
    await f.launch("別案比較");
    await f.page
      .getByRole("button", { name: "固定版から別案を比較", exact: true })
      .click();
    const writing = f.page.getByRole("complementary", {
      name: "執筆管理",
      exact: true,
    });
    await writing
      .getByLabel("版の名前", { exact: true })
      .fill("A案：手紙を渡す");
    await writing
      .getByLabel("改稿メモ", { exact: true })
      .fill("対立を早く見せる");
    await writing
      .getByRole("button", { name: "候補として残す", exact: true })
      .click();
    await expect(
      writing.getByText("A案：手紙を渡す", { exact: true }),
    ).toBeVisible();
    await writing
      .getByRole("button", { name: "この別案と現在の本文を比較", exact: true })
      .click();
    await expect(
      writing.getByRole("heading", {
        name: "A案：手紙を渡すと現在版",
        exact: true,
      }),
    ).toBeVisible();
    expect(f.errors).toEqual([]);
  } finally {
    await f.close();
  }
});

test("出力対象の簡易確認はルビ・設定・保存範囲を共有する", async () => {
  const f = await fixture();
  try {
    await f.page.getByRole("button", { name: "出力", exact: true }).click();
    await f.page
      .getByRole("button", { name: "出力対象をすぐ読み返す", exact: true })
      .click();
    const preview = f.page.getByRole("complementary", {
      name: "出力対象の簡易確認",
      exact: true,
    });
    await expect(preview.locator("ruby")).toBeVisible();
    await expect(preview.locator("rt")).toHaveText("みなと");
    await capture(f.page, "export-reading");
    await expect(
      preview.getByText(/保存済み本文を4096文字ずつ確認/),
    ).toBeVisible();
    await f.input().focus();
    await f.page.keyboard.press("Control+End");
    await f.page.keyboard.insertText("未保存");
    await expect(preview.getByText(/未保存の編集があります/)).toBeVisible();
    expect(f.errors).toEqual([]);
  } finally {
    await f.close();
  }
});

test("分割・結合を確認して実行し、再読込後に構造編集を復元できる", async () => {
  const f = await fixture();
  try {
    const original = await f.rpc("document.read", { node_id: f.a.id });
    const annotationState = await f.rpc("annotations.list");
    const point = Array.from(original.content as string).indexOf("🐈");
    await f.rpc("annotations.upsert", {
      revision: annotationState.revision,
      annotation: {
        id: crypto.randomUUID(),
        node_id: f.a.id,
        body_revision: original.revision,
        range_unit: "codepoint",
        start: point,
        end: point + 1,
        exact: "🐈",
        note: "分割で移す注釈",
      },
    });
    await expect(
      f.page.locator(".editor-pane .annotation-mark").first(),
    ).toBeAttached();
    await f.input().focus();
    await f.page.keyboard.press("Control+Home");
    for (let i = 0; i < 11; i++) await f.page.keyboard.press("ArrowRight");
    await f.launch("場面の分割・結合");
    const panel = f.page.getByRole("complementary", {
      name: "場面の分割・結合",
      exact: true,
    });
    await panel.getByLabel("新しい場面名", { exact: true }).fill("分割先");
    await panel
      .getByRole("button", { name: "影響を確認", exact: true })
      .click();
    await expect(panel.getByText(/11文字目で分割/)).toBeVisible();
    await panel
      .getByRole("button", { name: "確認した分割・結合を実行", exact: true })
      .click();
    await expect
      .poll(async () =>
        (await f.rpc("project.structure")).nodes.some(
          (n: any) => n.title === "分割先",
        ),
      )
      .toBe(true);
    await expect
      .poll(async () => (await f.rpc("annotations.list")).data.items[0].node_id)
      .not.toBe(f.a.id);
    expect((await f.rpc("annotations.list")).data.items[0].exact).toBe("🐈");
    await f.page.reload();
    await expect(f.input()).toBeAttached();
    await f.launch("場面の分割・結合");
    await panel.getByText("保存した構造編集の復元", { exact: true }).click();
    await panel
      .getByRole("button", { name: "この記録から元に戻す", exact: true })
      .click();
    await expect
      .poll(async () =>
        (await f.rpc("project.structure")).nodes.some(
          (n: any) => n.title === "分割先",
        ),
      )
      .toBe(false);
    expect((await f.rpc("annotations.list")).data.items[0].node_id).toBe(
      f.a.id,
    );
    await expect
      .poll(
        async () => (await f.rpc("document.read", { node_id: f.a.id })).content,
      )
      .toBe(f.a.content || "｜港《みなと》へ来た。\n\n後半🐈の本文。");
    expect(f.errors).toEqual([]);
  } finally {
    await f.close();
  }
});

test("作品テンプレートの予定を確認して三部構成を作成できる", async () => {
  const f = await fixture();
  try {
    await f.page
      .getByRole("button", { name: "新しい作品", exact: true })
      .click();
    const dialog = f.page.getByRole("dialog");
    await dialog.getByLabel("作品名", { exact: true }).fill("三部構成の作品");
    await dialog.getByLabel("作品の型", { exact: true }).selectOption("long");
    await expect(
      dialog.getByText(/追加予定：第一部、序盤、始まり/),
    ).toBeVisible();
    await dialog
      .getByRole("button", { name: "作品を作成", exact: true })
      .click();
    await expect
      .poll(
        async () =>
          (await f.call("workspace.list")).find(
            (p: any) => p.name === "三部構成の作品",
          )?.id,
      )
      .toBeTruthy();
    const pid = (await f.call("workspace.list")).find(
      (p: any) => p.name === "三部構成の作品",
    ).id;
    await expect
      .poll(
        async () =>
          (await f.call("project.structure", { project_id: pid })).nodes.length,
      )
      .toBe(9);
    const nodes = (await f.call("project.structure", { project_id: pid }))
      .nodes;
    expect(nodes.filter((n: any) => n.kind === "part")).toHaveLength(3);
    expect(nodes.filter((n: any) => n.kind === "scene")).toHaveLength(3);
    expect(f.errors).toEqual([]);
  } finally {
    await f.close();
  }
});

test("AI文脈は実際のデモ処理の候補と取得根拠を分け、抜粋を開く", async () => {
  const f = await fixture();
  try {
    await f.input().focus();
    await f.page.keyboard.press("Control+Home");
    await f.page.keyboard.press("Control+Shift+ArrowRight");
    await f.launch("選択範囲を短くする");
    await f.page
      .getByRole("dialog")
      .getByRole("button", { name: "依頼欄に準備", exact: true })
      .click();
    await f.page.getByRole("button", { name: "送信", exact: true }).click();
    await f.page
      .getByRole("button", { name: "この範囲を承認して送信", exact: true })
      .click();
    const context = f.page.locator(".ai-context");
    await context.locator(":scope > summary").click();
    await expect(
      context.getByText(/候補は本文を取得した根拠ではありません/),
    ).toBeVisible();
    await expect(context.getByText(/実行ID：/)).toBeVisible();
    await context.getByText(/実際に取得した本文（[1-9]/).click();
    await context
      .getByRole("button", { name: "取得した抜粋を開く", exact: true })
      .first()
      .click();
    await expect(
      f.page.getByRole("dialog").getByText("取得した出典", { exact: true }),
    ).toBeVisible();
    await expect(f.page.getByRole("dialog").locator("pre")).toContainText("港");
    await capture(f.page, "context-evidence");
    expect(f.errors).toEqual([]);
  } finally {
    await f.close();
  }
});

test("マトリクスは狭い画面でもページを区切り、本文へ戻れる", async () => {
  const f = await fixture();
  try {
    for (let i = 0; i < 51; i++)
      await f.rpc("node.create", {
        parent: f.a.parent,
        kind: "scene",
        title: `追加${i}`,
        content: "本文",
      });
    await f.page.setViewportSize({ width: 850, height: 650 });
    await f.launch("構成マトリクス");
    const table = f.page.getByRole("table", { name: "場面と登録情報の分布" });
    await expect(table.locator("tbody tr")).toHaveCount(50);
    const panel = f.page.getByRole("complementary", {
      name: "構成マトリクス",
      exact: true,
    });
    await panel
      .getByRole("navigation", { name: "マトリクスのページ" })
      .getByRole("button", { name: "次へ", exact: true })
      .click();
    await expect(table.locator("tbody tr")).toHaveCount(3);
    await capture(f.page, "matrix-narrow");
    await panel
      .getByRole("button", { name: "執筆補助を閉じる", exact: true })
      .click();
    await expect(f.input()).toBeVisible();
    expect(f.errors).toEqual([]);
  } finally {
    await f.close();
  }
});

test("生成PDFには対象と版を表示し、編集後に古い生成物と示す", async () => {
  const f = await fixture();
  try {
    await f.page.getByRole("button", { name: "出力", exact: true }).click();
    await f.page
      .getByRole("button", { name: "PDFを生成して確認", exact: true })
      .click();
    await expect(f.page.locator('iframe[title="PDFプレビュー"]')).toBeVisible({
      timeout: 30000,
    });
    const section = f.page.locator('section[aria-label="生成物の対象と版"]');
    await expect(section.getByText(/生成時の本文版を記録/)).toBeVisible();
    await f.input().focus();
    await f.page.keyboard.press("Control+End");
    await f.page.keyboard.insertText("生成後の編集");
    await expect(
      section.getByText(/生成後に原稿が変更されています/),
    ).toBeVisible();
    expect(f.errors).toEqual([]);
  } finally {
    await f.close();
  }
});

test("変換イベント中は補助画面へ切り替えず、確定後に開いて閉じられる", async () => {
  const f = await fixture();
  try {
    await f.input().evaluate((el) =>
      el.dispatchEvent(
        new CompositionEvent("compositionstart", {
          bubbles: true,
          data: "日本語",
        }),
      ),
    );
    await f.launch("場面インスペクター");
    await expect(
      f.page.getByRole("complementary", {
        name: "場面インスペクター",
        exact: true,
      }),
    ).toHaveCount(0);
    await f.input().evaluate((el) =>
      el.dispatchEvent(
        new CompositionEvent("compositionend", {
          bubbles: true,
          data: "日本語",
        }),
      ),
    );
    await f.launch("場面インスペクター");
    const panel = f.page.getByRole("complementary", {
      name: "場面インスペクター",
      exact: true,
    });
    await expect(panel).toBeVisible();
    await panel
      .getByRole("button", { name: "執筆補助を閉じる", exact: true })
      .focus();
    await f.page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
    await expect(f.input()).toBeFocused();
    expect(f.errors).toEqual([]);
  } finally {
    await f.close();
  }
});

test("マトリクス使用中の無効化を拒否し、閉じた後は構成拡張をオフにできる", async () => {
  const f = await fixture();
  try {
    await f.launch("構成マトリクス");
    await expect(f.page.locator(".editors")).toHaveClass(/matrix-alone/);
    await f.page.getByRole("button", { name: "設定", exact: true }).click();
    await f.page
      .getByRole("checkbox", { name: "構成ボード", exact: true })
      .click();
    await expect(
      f.page.getByRole("checkbox", { name: "構成ボード", exact: true }),
    ).toBeChecked();
    await expect(f.page.locator(".notification")).toContainText("使用中です");
    await f.page.getByRole("button", { name: "執筆補助を閉じる", exact: true }).click();
    await f.page.getByRole("checkbox", { name: "構成ボード", exact: true }).uncheck();
    await expect(
      f.page.getByRole("complementary", {
        name: "構成マトリクス",
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(f.input()).toBeVisible();
    expect(f.errors).toEqual([]);
  } finally {
    await f.close();
  }
});

test("短編目標はEnter・Tabで整数を確定し、再読込後も保持する", async () => {
  const f = await fixture();
  try {
    const { page } = f;
    await page.getByRole("button", { name: "短編モード", exact: true }).click();
    const target = page.locator(".short-story-target-btn");
    const input = page.getByLabel("短編目標文字数");
    await target.click();
    await expect(input).toHaveValue("8000");
    await input.press("Enter");
    await expect(target).toBeFocused();

    await target.click();
    await input.fill("12000");
    await input.press("Enter");
    await expect(target).toContainText(/12,?000/);
    await target.click();
    await expect(input).toHaveValue("12000");
    await input.fill("12345");
    await input.press("Tab");
    await expect(target).toContainText(/12,?345/);
    await expect
      .poll(async () => (await f.call("settings.get")).shortStoryTargetChars)
      .toBe(12345);

    await page.reload();
    await target.click();
    await expect(input).toHaveValue("12345");
    expect(f.errors).toEqual([]);
  } finally {
    await f.close();
  }
});

test("短編目標はIME変換中のキーを無視し、取り消しや無効な入力で上書きしない", async () => {
  const f = await fixture();
  try {
    const { page } = f;
    await page.getByRole("button", { name: "短編モード", exact: true }).click();
    const target = page.locator(".short-story-target-btn");
    const input = page.getByLabel("短編目標文字数");
    await target.click();
    await input.fill("12345");
    for (const key of ["Enter", "Escape"]) {
      await input.dispatchEvent("keydown", { key, isComposing: true });
      await expect(input).toBeFocused();
      await expect(input).toHaveValue("12345");
    }
    await input.dispatchEvent("keydown", { key: "Enter", keyCode: 229 });
    await expect(input).toBeFocused();
    await input.press("Escape");
    await expect(target).toBeFocused();
    await expect(target).toContainText(/8,?000/);

    for (const invalid of ["", "199", "200001", "8000.5", "8000.00000001"]) {
      await target.click();
      await input.fill(invalid);
      await input.press("Enter");
      await expect(input).toBeFocused();
      await input.blur();
      await expect(target).toContainText(/8,?000/);
    }
    for (const limit of ["200", "200000"]) {
      await target.click();
      await input.fill(limit);
      await page.locator(".short-story-count").click();
      await target.click();
      await expect(input).toHaveValue(limit);
      await input.press("Escape");
    }
    expect(f.errors).toEqual([]);
  } finally {
    await f.close();
  }
});
