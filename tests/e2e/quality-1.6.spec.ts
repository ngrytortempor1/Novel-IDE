import { waitForFirstWindow } from "./first-window";
import { test, expect, _electron as electron } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { waitForStartupSettings } from "./startup-settings";

async function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "novel-quality16-extra-"));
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
  const page = await waitForFirstWindow(app);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await waitForStartupSettings(page);
  const call = (method: string, params: object = {}): Promise<any> =>
    page.evaluate(
      ({ method, params }) => (window as any).novel.call(method, params),
      { method, params },
    );
  const project = await call("project.create", {
    name: "1.6の画面品質・人工原稿",
  });
  const rpc = (method: string, params: object = {}) =>
    call(method, { project_id: project.id, ...params });
  const seed = async (id: string) => {
    await call("settings.set", {
      active_project: project.id,
      active: id,
      tabs: [{ id, project_id: project.id }],
      panel: "explorer",
      bottom: false,
      aiVisible: false,
    });
    await page.reload();
    await expect(
      page.locator(".editor-pane textarea.inputarea").first(),
    ).toBeAttached();
  };
  return {
    app,
    page,
    call,
    rpc,
    project,
    root,
    errors,
    seed,
    async close() {
      await app.close();
      const resolved = path.resolve(root);
      if (
        path.dirname(resolved) !== path.resolve(os.tmpdir()) ||
        !path.basename(resolved).startsWith("novel-quality16-extra-")
      )
        throw Error("Unsafe cleanup");
      await fs.promises.rm(resolved, {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 100,
      });
    },
  };
}

test("I13: nullの未使用欄を含むモデルの範囲・全文提案をCoreで検証し承認前の本文を保持する", async () => {
  const f = await fixture();
  let turn = 0;
  let node: any;
  let revision = "";
  const requests: any[] = [];
  const server = http.createServer((req, res) => {
    let text = "";
    req.setEncoding("utf8");
    req.on("data", (chunk) => (text += chunk));
    req.on("end", () => {
      requests.push(JSON.parse(text));
      turn++;
      const call =
        turn === 1
          ? { name: "read_scene", arguments: { node_id: node.id } }
          : turn === 2
            ? {
                name: "propose_edit",
                arguments: {
                  node_id: node.id,
                  base_revision: revision,
                  after: null,
                  patches: [
                    { start: 0, end: 2, before: "別の文字", text: "本文" },
                  ],
                  reason: "人工の範囲提案",
                  claims: [],
                },
              }
            : turn === 3
              ? {
                  name: "propose_edit",
                  arguments: {
                    node_id: node.id,
                    base_revision: revision,
                    after: null,
                    patches: [
                      { start: 0, end: 2, before: "原稿", text: "本文" },
                    ],
                    reason: "現在版の原文を照合した範囲提案",
                    claims: [],
                  },
                }
              : turn === 4
                ? {
                    name: "propose_edit",
                    arguments: {
                      node_id: node.id,
                      base_revision: revision,
                      after: "全文の別案𠮷😀。",
                      patches: null,
                      reason: "人工の全文提案",
                      claims: [],
                    },
                  }
                : null;
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      const frame = (delta: any, finish: any = null) =>
        `data: ${JSON.stringify({ id: "quality16", object: "chat.completion.chunk", created: 1, model: "test-model", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
      res.write(
        frame({
          role: "assistant",
          ...(call
            ? {
                tool_calls: [
                  {
                    index: 0,
                    id: `quality16-call-${turn}`,
                    type: "function",
                    function: {
                      name: call.name,
                      arguments: JSON.stringify(call.arguments),
                    },
                  },
                ],
              }
            : {
                content:
                  "二つの差分を提示しました。承認まで原稿を変更しません。",
              }),
        }),
      );
      res.end(frame({}, call ? "tool_calls" : "stop") + "data: [DONE]\n\n");
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    node = await f.rpc("node.create", {
      kind: "scene",
      title: "null欄の人工原稿",
      content: "原稿𠮷😀。",
    });
    await f.seed(node.id);
    revision = (await f.rpc("document.read", { node_id: node.id })).revision;
    const session = crypto.randomUUID();
    await f.page.evaluate(() => {
      (window as any).__quality16ProposalFrames = [];
      (window as any).novel.onEvent((e: any) => {
        if (e.event === "ai")
          (window as any).__quality16ProposalFrames.push(e.data);
      });
    });
    await f.page.evaluate(
      ({ pid, id, session, endpoint }) =>
        (window as any).novel.system("ai.send", {
          project_id: pid,
          node_ids: [id],
          focus_node_id: id,
          session_id: session,
          mode: "generate",
          provider: "local",
          model: "test-model",
          endpoint,
          prompt: "現在版の範囲提案と全文提案を承認前の差分として示す。",
          consented: true,
        }),
      {
        pid: f.project.id,
        id: node.id,
        session,
        endpoint: `http://127.0.0.1:${(server.address() as any).port}/v1`,
      },
    );
    await expect
      .poll(
        () =>
          f.page.evaluate(() =>
            (window as any).__quality16ProposalFrames.some((e: any) =>
              ["done", "error", "stopped"].includes(e.type),
            ),
          ),
        { timeout: 30000 },
      )
      .toBe(true);
    const frames = await f.page.evaluate(
      () => (window as any).__quality16ProposalFrames,
    );
    expect(frames.filter((e: any) => e.type === "error")).toEqual([]);
    const proposals = await f.call("ai.proposals", { session_id: session });
    expect(proposals).toHaveLength(2);
    expect(proposals.map((p: any) => p.after).sort()).toEqual(
      ["本文𠮷😀。", "全文の別案𠮷😀。"].sort(),
    );
    expect(JSON.stringify(requests[2])).toContain("変更前本文が一致しません");
    expect((await f.rpc("document.read", { node_id: node.id })).content).toBe(
      "原稿𠮷😀。",
    );
    const schema = requests[0].tools.find(
      (t: any) => t.function?.name === "propose_edit",
    ).function.parameters.properties;
    expect(JSON.stringify(schema.after)).toContain('"type":"null"');
    expect(JSON.stringify(schema.patches)).toContain('"type":"null"');
    expect(f.errors).toEqual([]);
  } finally {
    await f.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("I03: 起動中のQuick Openを初期読込後に開き、空の一覧で本文検索へ誤移動しない", async () => {
  const f = await fixture();
  try {
    const node = await f.rpc("node.create", {
      kind: "scene",
      title: "起動後に開く場面",
      content: "起動時の人工原稿。",
    });
    await f.seed(node.id);
    await f.page
      .getByRole("button", { name: "閉じる 起動後に開く場面", exact: true })
      .click();
    await expect
      .poll(async () => (await f.call("settings.get")).tabs.length)
      .toBe(0);
    await f.app.evaluate(({ ipcMain }) => {
      const original = (ipcMain as any)._invokeHandlers.get("novel:call");
      ipcMain.removeHandler("novel:call");
      ipcMain.handle("novel:call", async (event, method, params) => {
        const state = globalThis as any;
        if (method === "settings.get" && !state.__quality16StartupHeld) {
          state.__quality16StartupHeld = true;
          await new Promise((resolve) => {
            state.__quality16ReleaseStartup = resolve;
          });
        }
        return original(event, method, params);
      });
    });
    await f.page.reload();
    await expect
      .poll(() =>
        f.app.evaluate(() => !!(globalThis as any).__quality16ReleaseStartup),
      )
      .toBe(true);
    await f.page
      .getByRole("button", { name: /^コマンドを検索、文書を開く/ })
      .focus();
    await f.page.keyboard.press("Control+p");
    await expect(
      f.page.getByLabel("コマンドパレット", { exact: true }),
    ).toHaveCount(0);
    await f.app.evaluate(() => (globalThis as any).__quality16ReleaseStartup());
    const palette = f.page.getByLabel("コマンドパレット", { exact: true });
    await expect(palette).toBeFocused();
    await palette.fill(node.title);
    await f.page.keyboard.press("Enter");
    await expect(
      f.page.locator('.editor-pane[data-pane="main"] textarea.inputarea'),
    ).toBeFocused();
    await expect(
      f.page.locator('.editor-pane[data-pane="main"] .breadcrumbs'),
    ).toContainText(node.title);
    expect((await f.rpc("document.read", { node_id: node.id })).content).toBe(
      "起動時の人工原稿。",
    );
    expect(f.errors).toEqual([]);
  } finally {
    await f.close();
  }
});

test("I04: 111場面を50件ずつ正しく表示し、言及検索を列間で共有する", async () => {
  test.setTimeout(120000);
  const f = await fixture();
  try {
    const heroes = [];
    for (let i = 0; i < 4; i++) {
      const hero = await f.rpc("node.create", {
        kind: "character",
        title: `人物${i}`,
        content: "人物設定",
      });
      heroes.push(hero);
      const aliases = await f.rpc("aliases.get");
      await f.rpc("aliases.update", {
        node_id: hero.id,
        revision: aliases.revision,
        names: [`固有の呼称${i}`],
      });
    }
    const scenes = [];
    for (let i = 0; i < 111; i++)
      scenes.push(
        await f.rpc("node.create", {
          kind: "scene",
          title: `場面${String(i).padStart(3, "0")}`,
          content: "固有の呼称0が登場する。",
        }),
      );
    await f.seed(scenes[0].id);
    await f.app.evaluate(({ ipcMain }) => {
      const state = globalThis as any;
      state.__quality16Queries = { mentions: 0, backlinks: 0 };
      const original = (ipcMain as any)._invokeHandlers.get("novel:call");
      ipcMain.removeHandler("novel:call");
      ipcMain.handle("novel:call", async (event, method, params) => {
        if (method === "mentions.query") state.__quality16Queries.mentions++;
        if (method === "links.backlinks") state.__quality16Queries.backlinks++;
        return original(event, method, params);
      });
    });
    const menu = f.page.locator(".story-tools-menu");
    await menu.locator("summary").click();
    await menu
      .getByRole("button", { name: "構成マトリクス", exact: true })
      .click();
    const table = f.page.locator(".story-matrix");
    await expect(table.locator("tbody tr")).toHaveCount(50);
    await expect(table.locator("tbody tr").first()).toContainText("言及候補");
    expect(
      await f.app.evaluate(
        () => (globalThis as any).__quality16Queries.mentions,
      ),
    ).toBe(2);
    const nav = f.page.getByRole("navigation", { name: "マトリクスのページ" });
    await nav.getByRole("button", { name: "次へ", exact: true }).click();
    await expect(table.locator("tbody tr").first()).toContainText("場面050");
    await nav.getByRole("button", { name: "次へ", exact: true }).click();
    await expect(table.locator("tbody tr")).toHaveCount(11);
    await expect(table.locator("tbody tr").first()).toContainText("場面100");
    expect(
      await f.app.evaluate(
        () => (globalThis as any).__quality16Queries.mentions,
      ),
    ).toBe(2);
    const panel = f.page.locator('section[aria-label="場面と人物・副筋の表"]');
    await panel
      .locator("summary")
      .filter({ hasText: "表示する列を選ぶ" })
      .click();
    for (let i = 0; i < 4; i++)
      await panel.getByLabel(`人物${i}`, { exact: true }).uncheck();
    await expect(table.locator("thead th")).toHaveCount(1);
    expect(f.errors).toEqual([]);
  } finally {
    await f.close();
  }
});

test("I01/I03/I14: ガイドと通読への各100回の往復で原稿・位置・Undoを保持する", async () => {
  test.setTimeout(300000);
  const f = await fixture();
  try {
    const content = "𠮷😀｜港《みなと》の人工原稿。\n\n次の段落。";
    const scene = await f.rpc("node.create", {
      kind: "scene",
      title: "往復する場面",
      content,
    });
    await f.seed(scene.id);
    const input = f.page.locator(
      '.editor-pane[data-pane="main"] textarea.inputarea',
    );
    await input.focus();
    await f.page.keyboard.press("Control+End");
    await f.page.keyboard.insertText("保持する追記");
    await f.page.keyboard.press("Control+a");
    for (let i = 0; i < 100; i++) {
      await f.page.keyboard.press("F1");
      await expect(
        f.page.getByRole("dialog", { name: "使い方・ショートカット" }),
      ).toBeVisible();
      await f.page.keyboard.press("Escape");
      await expect(input).toBeFocused();
    }
    await f.page.keyboard.insertText("ガイド往復後の全選択置換。");
    await f.page.keyboard.press("Control+s");
    await expect
      .poll(
        async () =>
          (await f.rpc("document.read", { node_id: scene.id })).content,
      )
      .toBe("ガイド往復後の全選択置換。");
    await f.page.keyboard.press("Control+z");
    await f.page.keyboard.press("Control+s");
    await expect
      .poll(
        async () =>
          (await f.rpc("document.read", { node_id: scene.id })).content,
      )
      .toBe(content + "保持する追記");
    await f.page.keyboard.press("Control+s");
    await expect(f.page.locator(".saved-state")).toHaveText("✓ 保存済み");
    await f.page.getByRole("button", { name: "通し原稿", exact: true }).click();
    const reading = f.page.getByRole("region", {
      name: "通し原稿",
      exact: true,
    });
    await f.page.getByLabel("通し原稿の表示").selectOption("reading");
    for (let i = 0; i < 100; i++) {
      await expect(reading).toBeVisible();
      await reading
        .getByRole("button", { name: "この段落を編集", exact: true })
        .last()
        .click();
      await expect(input).toBeFocused();
      await f.page
        .getByRole("button", { name: "通読位置へ戻る", exact: true })
        .click();
      await expect(
        reading.locator(".reading-paragraphs section").last(),
      ).toBeInViewport();
    }
    await reading
      .getByRole("button", { name: "この段落を編集", exact: true })
      .last()
      .click();
    await input.focus();
    await f.page.keyboard.press("Control+z");
    await f.page.keyboard.press("Control+s");
    await expect
      .poll(
        async () =>
          (await f.rpc("document.read", { node_id: scene.id })).content,
      )
      .toBe(content);
    expect(f.errors).toEqual([]);
  } finally {
    await f.close();
  }
});

test("I03: 分割と資料ペインを各100回開閉して選択範囲とUndoを保持する", async () => {
  test.setTimeout(300000);
  const f = await fixture();
  try {
    const content = "分割と参照でも保持する𠮷😀の原稿。";
    const scene = await f.rpc("node.create", {
      kind: "scene",
      title: "選択を保持する場面",
      content,
    });
    await f.seed(scene.id);
    // Populate the existing secondary editor before toggling its visibility.
    await f.page
      .getByRole("button", { name: "右側で開く", exact: true })
      .first()
      .click();
    await expect(
      f.page.locator('.editor-pane[data-pane="secondary"]'),
    ).toBeVisible();
    await f.page.getByRole("button", { name: "分割", exact: true }).click();
    const input = f.page.locator(
      '.editor-pane[data-pane="main"] textarea.inputarea',
    );
    await input.focus();
    await f.page.keyboard.press("Control+a");
    for (let i = 0; i < 100; i++) {
      await f.page.getByRole("button", { name: "分割", exact: true }).click();
      await expect(
        f.page.locator('.editor-pane[data-pane="secondary"]'),
      ).toBeVisible();
      await f.page.getByRole("button", { name: "分割", exact: true }).click();
      await expect(
        f.page.locator('.editor-pane[data-pane="secondary"]'),
      ).toHaveCount(0);
      await input.focus();
      await f.page.keyboard.press("Control+Shift+p");
      await f.page
        .getByLabel("コマンドパレット", { exact: true })
        .fill("現在の文書を資料ペインに開く");
      await f.page.keyboard.press("Enter");
      await expect(
        f.page.locator(".reference-pane .editor-pane"),
      ).toBeVisible();
      await f.page.locator(".reference-pane .panel-heading > button").click();
      await expect(f.page.locator(".reference-pane")).toHaveCount(0);
    }
    await input.focus();
    await f.page.keyboard.insertText("選択が残っていれば全文を置換する。");
    await f.page.keyboard.press("Control+s");
    await expect
      .poll(
        async () =>
          (await f.rpc("document.read", { node_id: scene.id })).content,
      )
      .toBe("選択が残っていれば全文を置換する。");
    await f.page.keyboard.press("Control+z");
    await f.page.keyboard.press("Control+s");
    await expect
      .poll(
        async () =>
          (await f.rpc("document.read", { node_id: scene.id })).content,
      )
      .toBe(content);
    expect(f.errors).toEqual([]);
  } finally {
    await f.close();
  }
});

test("I09: 点検応答を待つ間の追加入力を失効させ、保存後の再探索は受け付ける", async () => {
  const f = await fixture();
  try {
    const setting = await f.rpc("node.create", {
      kind: "character",
      title: "点検する設定",
      content: "左利き",
    });
    await f.rpc("node.create", {
      kind: "scene",
      title: "依存する場面",
      content: `[人物](novel:${setting.id})`,
    });
    await f.seed(setting.id);
    await f.page.getByRole("button", { name: "執筆管理", exact: true }).click();
    await f.page
      .getByRole("button", { name: "設定変更の影響", exact: true })
      .click();
    const impact = f.page.getByRole("region", {
      name: "設定変更の影響点検",
      exact: true,
    });
    await impact.getByLabel("変更する設定").selectOption(setting.id);
    await impact
      .getByRole("button", { name: "変更前を記録", exact: true })
      .click();
    await expect(impact.getByRole("list", { name: "影響先" })).toContainText(
      "依存する場面",
    );
    await f.app.evaluate(({ ipcMain }) => {
      const original = (ipcMain as any)._invokeHandlers.get("novel:call");
      ipcMain.removeHandler("novel:call");
      ipcMain.handle("novel:call", async (event, method, params) => {
        const result = await original(event, method, params);
        const state = globalThis as any;
        if (method === "impact.scan" && !state.__quality16ScanHeld) {
          state.__quality16ScanHeld = true;
          await new Promise((resolve) => {
            state.__quality16ReleaseScan = resolve;
          });
        }
        return result;
      });
    });
    await impact
      .getByRole("button", { name: "保存して影響先を再探索", exact: true })
      .click();
    await expect
      .poll(() =>
        f.app.evaluate(() => !!(globalThis as any).__quality16ReleaseScan),
      )
      .toBe(true);
    const input = f.page.locator(
      '.editor-pane[data-pane="main"] textarea.inputarea',
    );
    await input.focus();
    await f.page.keyboard.press("Control+a");
    await f.page.keyboard.insertText("右利き");
    await f.app.evaluate(() => (globalThis as any).__quality16ReleaseScan());
    await expect(impact.getByRole("alert")).toContainText("STALE:");
    await impact
      .getByRole("button", { name: "保存して影響先を再探索", exact: true })
      .click();
    await expect(impact).toContainText("変更前と現在の設定が異なります");
    expect(
      (await f.rpc("document.read", { node_id: setting.id })).content,
    ).toBe("右利き");
    expect(f.errors).toEqual([]);
  } finally {
    await f.close();
  }
});

test("I12: 保存した執筆机と工程を100回再開し同じ原稿・参照・工程を保持する", async () => {
  test.setTimeout(300000);
  const f = await fixture();
  try {
    const scene = await f.rpc("node.create", {
      kind: "scene",
      title: "机の原稿",
      content: "机の本文𠮷😀。",
    });
    const ref = await f.rpc("node.create", {
      kind: "character",
      title: "机の参照",
      content: "人物の現在設定。",
    });
    const task = await f.rpc("writing_task.plan", {
      task_id: crypto.randomUUID(),
      scope: [scene.id, ref.id],
      goal: "机で同じ文書を点検",
      steps: ["作者が確認する"],
    });
    await f.seed(scene.id);
    const candidates = await f.rpc("desk.candidates");
    const saved = await f.rpc("desk.saved");
    const profile = {
      node_id: scene.id,
      reference_ids: [ref.id],
      task_id: task.data.id,
      focus: false,
      show_task: true,
      theme: "dark",
      font_size: 18,
      wrap: true,
      line_numbers: false,
    };
    await f.rpc("desk.save", {
      revision: saved.revision,
      operation_id: crypto.randomUUID(),
      data_revision: candidates.data_revision,
      profile,
    });
    for (let i = 0; i < 100; i++) {
      await f.page
        .getByRole("button", { name: "今日の執筆机を開く", exact: true })
        .click();
      const dialog = f.page.getByRole("dialog", {
        name: "今日の執筆机",
        exact: true,
      });
      await dialog
        .locator("summary")
        .filter({ hasText: "保存した机：" })
        .click();
      await dialog
        .getByRole("button", { name: "保存した机を開く", exact: true })
        .click();
      await expect(dialog).toBeHidden();
      await expect(
        f.page.getByRole("tab", { name: "机の原稿", exact: true }),
      ).toHaveAttribute("aria-selected", "true");
      await expect(f.page.locator(".reference-pane")).toContainText("机の参照");
      await expect(f.page.locator(".writing-panel")).toContainText(
        "机で同じ文書を点検",
      );
    }
    expect((await f.rpc("document.read", { node_id: scene.id })).content).toBe(
      "机の本文𠮷😀。",
    );
    expect((await f.rpc("document.read", { node_id: ref.id })).content).toBe(
      "人物の現在設定。",
    );
    expect(await f.rpc("writing_task.get", { task_id: task.data.id })).toEqual(
      task,
    );
    expect(f.errors).toEqual([]);
  } finally {
    await f.close();
  }
});

test("I02/I03: 保存成功の応答を30回失っても再試行と追加入力・Undoを保持する", async () => {
  test.setTimeout(240000);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "novel-quality16-ui-"));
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
  try {
    const page = await waitForFirstWindow(app);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await waitForStartupSettings(page);
    const call = (method: string, params: object = {}): Promise<any> =>
      page.evaluate(
        ({ method, params }) => (window as any).novel.call(method, params),
        { method, params },
      );
    const project = await call("project.create", {
      name: "保存応答損失の人工検査",
    });
    const node = await call("node.create", {
      project_id: project.id,
      kind: "scene",
      title: "本文を保持",
      content: "原稿𠮷😀。",
    });
    await call("settings.set", {
      active_project: project.id,
      active: node.id,
      tabs: [{ id: node.id, project_id: project.id }],
      panel: "explorer",
      bottom: false,
      aiVisible: false,
    });
    await page.reload();
    const input = page.locator(
      '.editor-pane[data-pane="main"] textarea.inputarea',
    );
    await expect(input).toBeAttached();
    // Test-only transport fault: execute the real validated handler and Core
    // commit, then lose its reply. No production IPC or permissions are added.
    await app.evaluate(({ ipcMain }) => {
      const original = (ipcMain as any)._invokeHandlers.get("novel:call");
      if (typeof original !== "function")
        throw Error("Missing original IPC handler");
      ipcMain.removeHandler("novel:call");
      ipcMain.handle("novel:call", async (event, method, params) => {
        const result = await original(event, method, params);
        const state = globalThis as any;
        if (method === "document.write" && state.__quality16LoseReply) {
          state.__quality16LoseReply = false;
          throw Error("TIMEOUT: 人工検査で保存済み応答を破棄");
        }
        return result;
      });
    });
    let expected = "原稿𠮷😀。";
    for (let i = 0; i < 30; i++) {
      await app.evaluate(() => {
        (globalThis as any).__quality16LoseReply = true;
      });
      await input.focus();
      await page.keyboard.press("Control+End");
      const addition = `\n第${i}回・｜猫《ねこ》`;
      await page.keyboard.insertText(addition);
      await page.keyboard.press("Control+s");
      await expect(
        page.getByRole("button", { name: "保存を再試行", exact: true }),
      ).toBeVisible();
      expected += addition;
      expect(
        (
          await call("document.read", {
            project_id: project.id,
            node_id: node.id,
          })
        ).content,
      ).toBe(expected);
      await input.focus();
      await page.keyboard.press("Control+End");
      const later = `・追加入力${i}😀`;
      await page.keyboard.insertText(later);
      await page.keyboard.press("Control+s");
      expected += later;
      await expect
        .poll(
          async () =>
            (
              await call("document.read", {
                project_id: project.id,
                node_id: node.id,
              })
            ).content,
        )
        .toBe(expected);
      await expect(page.locator(".saved-state")).toHaveText("✓ 保存済み");
    }
    expect(
      (await call("writing.progress.query", { project_id: project.id }))
        .recorded_operations,
    ).toBe(60);
    await input.focus();
    await page.keyboard.press("Control+End");
    await page.keyboard.insertText("Undoで消す人工追記");
    await page.keyboard.press("Control+z");
    await page.keyboard.press("Control+s");
    await expect
      .poll(
        async () =>
          (
            await call("document.read", {
              project_id: project.id,
              node_id: node.id,
            })
          ).content,
      )
      .toBe(expected);
    expect(errors).toEqual([]);
  } finally {
    await app.close();
    const resolved = path.resolve(root);
    if (
      path.dirname(resolved) !== path.resolve(os.tmpdir()) ||
      !path.basename(resolved).startsWith("novel-quality16-ui-")
    )
      throw Error("Unsafe cleanup");
    await fs.promises.rm(resolved, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 100,
    });
  }
});
