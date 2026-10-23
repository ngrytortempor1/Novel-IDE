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
import { randomUUID } from "node:crypto";

let app: ElectronApplication, page: Page, root: string, project: string;
const errors: string[] = [];
const call = (method: string, params = {}) =>
  page.evaluate(
    ({ method, params }) => (window as any).novel.call(method, params),
    { method, params },
  );
const system = (action: string, params = {}) =>
  page.evaluate(
    ({ action, params }) => (window as any).novel.system(action, params),
    { action, params },
  );
const editor = () => page.locator(".editor-pane textarea.inputarea").first();
async function events() {
  await page.evaluate(() => {
    (window as any).__piEvents = [];
    (window as any).novel.onEvent((event: any) => {
      if (event.event === "ai") (window as any).__piEvents.push(event.data);
    });
  });
}
const recorded = () => page.evaluate(() => (window as any).__piEvents as any[]);
async function endpoint(
  handle: (body: any, response: http.ServerResponse) => void,
) {
  const server = http.createServer((request, response) => {
    let body = "";
    request.setEncoding("utf8");
    request.on("data", (chunk) => {
      body += chunk;
    });
    request.on("end", () => handle(JSON.parse(body), response));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as any).port}/v1`,
    close: async () => {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
function reply(response: http.ServerResponse, delta: any, finish = "stop") {
  response.writeHead(200, { "Content-Type": "text/event-stream" });
  response.write(
    `data: ${JSON.stringify({ id: "local-test", object: "chat.completion.chunk", created: 1, model: "test-model", choices: [{ index: 0, delta: { role: "assistant", ...delta }, finish_reason: null }] })}\n\n`,
  );
  response.end(
    `data: ${JSON.stringify({ id: "local-test", object: "chat.completion.chunk", created: 1, model: "test-model", choices: [{ index: 0, delta: {}, finish_reason: finish }] })}\n\ndata: [DONE]\n\n`,
  );
}
async function launch() {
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
}
async function scene(content: string) {
  await page.getByRole("button", { name: "シーンを追加", exact: true }).click();
  await page.getByLabel("タイトル", { exact: true }).fill("送信範囲の原稿");
  await page.getByRole("button", { name: "追加", exact: true }).click();
  await expect(page.getByRole("tab", { name: "送信範囲の原稿" })).toBeVisible();
  await editor().focus();
  await page.keyboard.insertText(content);
  await page.keyboard.press("Control+s");
  await expect(page.locator(".saved-state")).toHaveText("✓ 保存済み");
  return (await call("project.structure", { project_id: project })).nodes.find(
    (n: any) => n.title === "送信範囲の原稿",
  );
}
async function send(prompt: string, turn: number) {
  await page.getByLabel("AIへの依頼").fill(prompt);
  await page.getByRole("button", { name: "送信", exact: true }).click();
  await page.getByRole("button", { name: "この範囲を承認して送信" }).click();
  await expect(page.locator(".chat")).toContainText(`会話${turn}回目`, {
    timeout: 30_000,
  });
  await expect(
    page.getByRole("button", { name: "新しい会話", exact: true }),
  ).toBeEnabled();
}
test.beforeEach(async () => {
  errors.length = 0;
  root = fs.mkdtempSync(path.join(os.tmpdir(), "novel-pi-harness-"));
  await launch();
  await page.getByRole("button", { name: "新しい作品をはじめる" }).click();
  await page.getByLabel("作品名").fill("Piハーネス検証");
  await page.getByRole("button", { name: "作品を作成", exact: true }).click();
  await expect(page.getByLabel("作品を切替")).toHaveValue(/.+/);
  project = (await call("workspace.list"))[0].id;
  const care = await system("self-care.status");
  await system("self-care.configure", { ...care.config, enabled: false });
});
test.afterEach(async () => {
  await app?.close();
  fs.rmSync(root, { recursive: true, force: true });
  expect(errors).toEqual([]);
});

test("会話のチェックポイントを再起動後に復元し、旧ツールを再実行しない", async () => {
  const node = await scene("機密の原稿・復元検証。");
  await send("継続相談の一回目", 1);
  const progress = page.getByRole("region", { name: "Piの実行状況" });
  await expect(progress).toContainText("処理完了");
  await expect(progress).toContainText("ツール 3/32回");
  await expect(progress).toContainText("モデル 4/10回");
  await progress
    .getByText("読み取った原稿と版（1件）", { exact: true })
    .click();
  await expect(progress).toContainText("送信範囲の原稿");
  await expect(progress).toContainText("全文");
  await expect(progress).not.toContainText("機密の原稿・復元検証。");
  await page.getByRole("button", { name: "却下", exact: true }).click();
  await send("継続相談の二回目", 2);
  await page.getByRole("button", { name: "却下", exact: true }).click();
  await expect
    .poll(
      async () => (await call("session.list", { project_id: project })).length,
    )
    .toBe(1);
  await expect
    .poll(
      async () =>
        (
          await call("session.read", {
            project_id: project,
            session_id: (await call("session.list", { project_id: project }))[0]
              .id,
          })
        ).messages.length,
    )
    .toBe(4);
  const checkpoints = path.join(
    root,
    "workspace",
    "projects",
    project,
    ".novel",
    "sessions",
    "checkpoints",
  );
  expect(
    fs.readdirSync(checkpoints).filter((f) => f.endsWith(".json")),
  ).toHaveLength(1);
  await app.close();
  await launch();
  await expect(page.getByRole("tab", { name: "送信範囲の原稿" })).toBeVisible();
  await page
    .locator(".ai-session-controls")
    .getByRole("button", { name: "履歴", exact: true })
    .click();
  await page
    .getByRole("button", { name: "継続相談の一回目", exact: true })
    .click();
  await expect(page.locator(".chat")).toContainText("会話2回目");
  expect(await call("ai.proposals")).toEqual([]);
  await send("継続相談の三回目", 3);
  expect(await call("ai.proposals")).toHaveLength(1);
  expect(
    (await call("document.read", { project_id: project, node_id: node.id }))
      .content,
  ).toBe("機密の原稿・復元検証。");
});

test("大きな原稿は読んだ抜粋にだけ提案し、未読部分とUndoを保持する", async () => {
  const original =
    "　𠮷とé・場面の本文。\n".repeat(900) + "未読の最後の文章。😀";
  const node = await scene(original);
  const before = await call("document.read", {
    project_id: project,
    node_id: node.id,
  });
  await send("抜粋だけを校正", 1);
  const proposals = await call("ai.proposals");
  expect(proposals).toHaveLength(1);
  const proposal = proposals[0];
  expect(proposal.before).toBe(before.content);
  expect(proposal.after.endsWith("未読の最後の文章。😀")).toBe(true);
  expect(proposal.after.replace("\n<!-- 模擬修正提案 -->", "")).toBe(
    before.content,
  );
  expect(
    (await call("document.read", { project_id: project, node_id: node.id }))
      .content,
  ).toBe(before.content);
  await page.getByRole("button", { name: "差分をレビュー" }).click();
  await page.getByRole("button", { name: "承認して適用" }).click();
  await expect
    .poll(
      async () =>
        (await call("document.read", { project_id: project, node_id: node.id }))
          .content,
    )
    .toBe(proposal.after);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await editor().focus();
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+s");
  await expect
    .poll(
      async () =>
        (await call("document.read", { project_id: project, node_id: node.id }))
          .content,
    )
    .toBe(before.content);
});

test("保守の分析は原稿・執筆会話と分離し、承認後だけ既存の点検を実行する", async () => {
  const secret = "原稿秘密・保守に渡さない本文";
  const node = await scene(secret);
  await send("相談秘密・保守に渡さない依頼", 1);
  await page.getByRole("button", { name: "却下", exact: true }).click();
  const history = (await system("self-care.status")).history.length;
  await page.getByTitle("設定", { exact: true }).click();
  const panel = page.getByRole("region", { name: "自己改善ループ" });
  await panel.getByText("Piで点検数値を分析", { exact: true }).click();
  await panel.getByRole("button", { name: "送信内容を確認して分析" }).click();
  await expect(page.getByRole("dialog")).toContainText(
    "原稿本文、原稿名、執筆会話、パス、認証情報は渡しません",
  );
  await page
    .getByRole("button", { name: "点検数値だけを送信して分析" })
    .click();
  await expect(panel).toContainText("対処案はまだ実行していません", {
    timeout: 30_000,
  });
  await expect(
    panel.getByRole("button", { name: "現在の状態で点検・改善" }),
  ).toBeEnabled();
  expect((await system("self-care.status")).history.length).toBe(history);
  const checkpoint = fs.readFileSync(
    path.join(root, "user", "maintenance-checkpoint.json"),
    "utf8",
  );
  expect(checkpoint).not.toContain(secret);
  expect(checkpoint).not.toContain("相談秘密");
  expect(checkpoint).not.toContain(root);
  expect(checkpoint).not.toContain(node.id);
  await panel.getByRole("button", { name: "現在の状態で点検・改善" }).click();
  await expect
    .poll(async () => (await system("self-care.status")).history.length)
    .toBe(history + 1);
  expect((await system("self-care.status")).config.enabled).toBe(false);
  expect(
    (await call("document.read", { project_id: project, node_id: node.id }))
      .content,
  ).toBe(secret);
});

test("接続失敗・大量出力は一度だけ失敗にし、次の相談と保存を継続する", async () => {
  const node = await scene("障害後も保存できる原稿。");
  await events();
  let requests = 0;
  const local = await endpoint((_body, response) => {
    if (++requests === 1) {
      response.writeHead(503, { "Content-Type": "application/json" });
      response.end(
        JSON.stringify({ error: { message: "temporary local test failure" } }),
      );
    } else reply(response, { content: "大".repeat(100_000) });
  });
  try {
    for (const expected of ["MODEL", "BUDGET"]) {
      const session = randomUUID();
      await system("ai.send", {
        project_id: project,
        session_id: session,
        node_ids: [node.id],
        prompt: "障害を検証",
        mode: "critique",
        provider: "local",
        model: "test-model",
        endpoint: local.url,
        consented: true,
      });
      await expect
        .poll(
          async () =>
            (await recorded()).filter(
              (e) =>
                e.session_id === session && ["done", "error"].includes(e.type),
            ).length,
          { timeout: 20_000 },
        )
        .toBe(1);
      const terminal = (await recorded()).find(
        (e) => e.session_id === session && ["done", "error"].includes(e.type),
      );
      expect(terminal.type).toBe("error");
      expect(terminal.message).toContain(expected);
      const next = randomUUID();
      await system("ai.send", {
        project_id: project,
        session_id: next,
        node_ids: [node.id],
        prompt: "次の相談",
        mode: "critique",
        provider: "mock",
        model: "mock",
        consented: true,
      });
      await expect
        .poll(
          async () =>
            (await recorded()).filter(
              (e) => e.session_id === next && e.type === "done",
            ).length,
        )
        .toBe(1);
    }
    expect(requests).toBe(2);
    await editor().focus();
    await page.keyboard.press("Control+End");
    await page.keyboard.insertText("障害後に編集。");
    await page.keyboard.press("Control+s");
    await expect
      .poll(
        async () =>
          (
            await call("document.read", {
              project_id: project,
              node_id: node.id,
            })
          ).content,
      )
      .toContain("障害後に編集。");
  } finally {
    await local.close();
  }
});

test("実SDKへの保守モデルが執筆ツールを要求しても本文を取得できない", async () => {
  const secret = "原稿秘密・悪意のある保守モデルに渡さない";
  const node = await scene(secret);
  const requests: any[] = [];
  const history = (await system("self-care.status")).history.length;
  const local = await endpoint((body, response) => {
    requests.push(body);
    if (requests.length === 1)
      reply(
        response,
        {
          tool_calls: [
            {
              index: 0,
              id: "forbidden-read",
              type: "function",
              function: {
                name: "read_scene",
                arguments: JSON.stringify({ node_id: node.id }),
              },
            },
          ],
        },
        "tool_calls",
      );
    else reply(response, { content: "取得できませんでした。" });
  });
  try {
    await system("self-care.ai-analyze", {
      provider: "local",
      model: "test-model",
      endpoint: local.url,
      consented: true,
    });
    await expect
      .poll(async () => (await system("self-care.ai-status")).busy, {
        timeout: 20_000,
      })
      .toBe(false);
    expect(requests).toHaveLength(2);
    expect(requests[0].tools.map((t: any) => t.function.name).sort()).toEqual([
      "get_runtime_health",
      "list_maintenance_actions",
      "propose_maintenance_action",
    ]);
    expect(JSON.stringify(requests)).not.toContain(secret);
    expect(JSON.stringify(requests)).not.toContain(root);
    expect(
      JSON.stringify(
        requests[1].messages.filter((m: any) => m.role === "tool"),
      ),
    ).toMatch(/not found|not available|Unknown tool/i);
    expect((await system("self-care.ai-status")).error).toContain("SCHEMA");
    expect((await system("self-care.status")).history.length).toBe(history);
    expect(
      (await call("document.read", { project_id: project, node_id: node.id }))
        .content,
    ).toBe(secret);
  } finally {
    await local.close();
  }
});

test("許可範囲・接続先を変更すると旧原稿を再送せず会話の文脈を作り直す", async () => {
  const secret = "旧範囲の機密本文・接続先切替後に再送禁止";
  const first = await scene(secret);
  const second = await call("node.create", {
    project_id: project,
    kind: "scene",
    title: "新しい範囲",
    content: "新しい原稿",
  });
  const session = randomUUID();
  await events();
  await system("ai.send", {
    project_id: project,
    session_id: session,
    node_ids: [first.id],
    prompt: "旧範囲の相談",
    mode: "critique",
    provider: "mock",
    model: "mock",
    consented: true,
  });
  await expect
    .poll(
      async () => (await recorded()).filter((e) => e.type === "done").length,
    )
    .toBe(1);
  const requests: any[] = [];
  const local = await endpoint((body, response) => {
    requests.push(body);
    reply(response, { content: "新しい範囲だけの相談です。" });
  });
  try {
    await system("ai.send", {
      project_id: project,
      session_id: session,
      node_ids: [second.id],
      prompt: "新範囲の相談",
      mode: "critique",
      provider: "local",
      model: "test-model",
      endpoint: local.url,
      consented: true,
    });
    await expect
      .poll(
        async () => (await recorded()).filter((e) => e.type === "done").length,
      )
      .toBe(2);
    expect(requests).toHaveLength(1);
    expect(JSON.stringify(requests)).not.toContain(secret);
    expect(JSON.stringify(requests)).not.toContain("旧範囲の相談");
    expect(JSON.stringify(requests)).not.toContain(first.id);
    expect(
      (await recorded()).filter((e) => e.type === "context-reset"),
    ).toHaveLength(1);
  } finally {
    await local.close();
  }
});

test("応答待ちを中止した後の旧テキスト・完了を次のrunへ混ぜない", async () => {
  const node = await scene("中止後も保持する本文。");
  await events();
  let pending: http.ServerResponse | undefined;
  const local = await endpoint((_body, response) => {
    pending = response;
  });
  try {
    const old = randomUUID(),
      next = randomUUID();
    await system("ai.send", {
      project_id: project,
      session_id: old,
      node_ids: [node.id],
      prompt: "応答を待つ",
      mode: "critique",
      provider: "local",
      model: "test-model",
      endpoint: local.url,
      consented: true,
    });
    await expect.poll(() => !!pending).toBe(true);
    await expect(
      system("ai.send", {
        project_id: project,
        session_id: next,
        node_ids: [node.id],
        prompt: "重複開始",
        mode: "critique",
        provider: "mock",
        model: "mock",
        consented: true,
      }),
    ).rejects.toThrow("BUSY");
    await system("ai.cancel");
    await system("ai.send", {
      project_id: project,
      session_id: next,
      node_ids: [node.id],
      prompt: "次の相談",
      mode: "critique",
      provider: "mock",
      model: "mock",
      consented: true,
    });
    reply(pending!, { content: "中止した旧応答" });
    await expect
      .poll(
        async () =>
          (await recorded()).filter(
            (e) => e.session_id === next && e.type === "done",
          ).length,
      )
      .toBe(1);
    await page.waitForTimeout(250);
    const records = await recorded();
    expect(
      records.filter(
        (e) => e.session_id === old && ["done", "error"].includes(e.type),
      ),
    ).toHaveLength(1);
    expect(
      records.find((e) => e.session_id === old && e.type === "done").cancelled,
    ).toBe(true);
    expect(JSON.stringify(records)).not.toContain("中止した旧応答");
    expect(
      (await call("document.read", { project_id: project, node_id: node.id }))
        .content,
    ).toBe("中止後も保持する本文。");
  } finally {
    await local.close();
  }
});

test("未表示の選択文書への提案を適用し、正しいエディタにUndoを残す", async () => {
  const current = await scene("現在表示中の原稿は変えない。");
  const target = await call("node.create", {
    project_id: project,
    kind: "scene",
    title: "まだ開いていない対象",
    content: "別文書の本文。𠮷😀",
  });
  await page.reload();
  await expect(page.getByRole("tab", { name: "送信範囲の原稿" })).toBeVisible();
  await expect(page.getByRole("tab", { name: target.title })).toHaveCount(0);
  await page.getByText("読取対象を選択", { exact: false }).click();
  await page
    .locator(".ai-scope")
    .getByLabel(target.title, { exact: true })
    .check();
  await send("別文書の提案", 1);
  await page.getByRole("button", { name: "差分をレビュー" }).click();
  await page.getByRole("button", { name: "承認して適用" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("tab", { name: target.title })).toBeVisible();
  await expect
    .poll(
      async () =>
        (
          await call("document.read", {
            project_id: project,
            node_id: target.id,
          })
        ).content,
    )
    .toContain("模擬修正提案");
  await editor().focus();
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+s");
  await expect
    .poll(
      async () =>
        (
          await call("document.read", {
            project_id: project,
            node_id: target.id,
          })
        ).content,
    )
    .toBe("別文書の本文。𠮷😀");
  expect(
    (await call("document.read", { project_id: project, node_id: current.id }))
      .content,
  ).toBe("現在表示中の原稿は変えない。");
});

test("壊れた保守チェックポイントを上書きせず、通常点検を継続する", async () => {
  await scene("記録が壊れても保持する原稿。");
  const file = path.join(root, "user", "maintenance-checkpoint.json");
  for (const original of ["{incomplete", "x".repeat(1024 * 1024 + 1)]) {
    fs.writeFileSync(file, original);
    await expect(
      system("self-care.ai-analyze", {
        provider: "mock",
        model: "mock",
        consented: true,
      }),
    ).rejects.toThrow(/SCHEMA|JSON|Unexpected|Expected/);
    expect(fs.readFileSync(file, "utf8")).toBe(original);
    expect((await system("self-care.ai-status")).busy).toBe(false);
  }
  const before = (await system("self-care.status")).history.length;
  await system("self-care.run");
  expect((await system("self-care.status")).history.length).toBe(before + 1);
});

test("会話を100回切り替えて実行枠を解放し、待機Hostも終了する", async () => {
  test.setTimeout(90_000);
  const node = await scene("100回切替でも書き換えない本文。");
  const outcome = await page.evaluate(
    async ({ project, node }) => {
      const api = (window as any).novel;
      let done = 0;
      const failures: string[] = [];
      for (let i = 0; i < 100; i++) {
        const session = crypto.randomUUID();
        let off: (() => void) | undefined;
        const finished = new Promise<void>((resolve, reject) => {
          const timer = setTimeout(() => {
            off?.();
            reject(new Error("Pi turn timeout"));
          }, 10_000);
          off = api.onEvent((event: any) => {
            const e = event.data;
            if (
              event.event !== "ai" ||
              e.session_id !== session ||
              !["done", "error"].includes(e.type)
            )
              return;
            clearTimeout(timer);
            off?.();
            if (e.type === "done") done++;
            else failures.push(e.message);
            resolve();
          });
        });
        await api.system("ai.send", {
          project_id: project,
          session_id: session,
          node_ids: [node],
          prompt: "小さい相談",
          mode: "critique",
          provider: "mock",
          model: "mock",
          consented: true,
        });
        await finished;
      }
      return { done, failures };
    },
    { project, node: node.id },
  );
  expect(outcome).toEqual({ done: 100, failures: [] });
  const hostCount = () =>
    app.evaluate(({ app }) => {
      const process = (globalThis as any).process;
      const harness = process
        .getBuiltinModule("module")
        .createRequire(app.getAppPath() + "/package.json")(
        app.getAppPath() + "/dist/main.cjs",
      ).piHarness;
      if (harness.current()) throw new Error("Pi run retained");
      return process
        ._getActiveHandles()
        .filter(
          (h: any) =>
            (h.spawnargs || []).some((a: string) =>
              a.endsWith("pi-host.mjs"),
            ) && h.exitCode == null,
        ).length;
    });
  expect(await hostCount()).toBe(1);
  await expect.poll(hostCount, { timeout: 20_000 }).toBe(0);
  expect(
    (await call("document.read", { project_id: project, node_id: node.id }))
      .content,
  ).toBe("100回切替でも書き換えない本文。");
  expect(
    fs
      .readdirSync(
        path.join(
          root,
          "workspace",
          "projects",
          project,
          ".novel",
          "sessions",
          "checkpoints",
        ),
      )
      .filter((f) => f.endsWith(".json")),
  ).toHaveLength(100);
});

test("非表示の推論とツール引数が生成上限を超えたら一度停止し、本文を保持する", async () => {
  const node = await scene("推論・引数の大量生成でも本文を保持。");
  await events();
  let requests = 0;
  const local = await endpoint((_body, response) => {
    requests++;
    reply(
      response,
      requests === 1
        ? { reasoning_content: "考".repeat(100000) }
        : {
            tool_calls: [
              {
                index: 0,
                id: "large-args",
                type: "function",
                function: {
                  name: "read_scene",
                  arguments: JSON.stringify({
                    node_id: node.id,
                    extra: "大".repeat(100000),
                  }),
                },
              },
            ],
          },
      requests === 1 ? "stop" : "tool_calls",
    );
  });
  try {
    for (let i = 0; i < 2; i++) {
      const session = randomUUID();
      await system("ai.send", {
        project_id: project,
        session_id: session,
        node_ids: [node.id],
        prompt: "容量検査",
        mode: "critique",
        provider: "local",
        model: "test-model",
        endpoint: local.url,
        consented: true,
      });
      await expect
        .poll(
          async () =>
            (await recorded()).filter(
              (e) =>
                e.session_id === session && ["error", "done"].includes(e.type),
            ).length,
          { timeout: 20000 },
        )
        .toBe(1);
      const terminal = (await recorded()).find(
        (e) => e.session_id === session && ["error", "done"].includes(e.type),
      );
      expect(terminal.type).toBe("error");
      expect(terminal.message).toContain("BUDGET");
      expect(
        (await recorded()).filter(
          (e) => e.session_id === session && e.type === "tool-log",
        ),
      ).toHaveLength(0);
    }
    expect(requests).toBe(2);
    expect(
      (await call("document.read", { project_id: project, node_id: node.id }))
        .content,
    ).toBe("推論・引数の大量生成でも本文を保持。");
    expect(await call("ai.proposals")).toEqual([]);
  } finally {
    await local.close();
  }
});

test("見出し移動はコードを除き、検索・Escape・原稿切替後も正しい本文へ移動する", async () => {
  const node = await scene(`# 第一章
\`\`\`md
# 偽の見出し
\`\`\`
第二章
===
本文
### 最終節 𠮷😀
最後。`);
  const outline = page.locator(".document-outline").first();
  await outline.locator("summary").click();
  const nav = page.getByRole("navigation", { name: "本文の見出し" });
  await expect(nav.getByRole("button")).toHaveCount(3);
  await expect(nav).not.toContainText("偽の見出し");
  await nav.getByLabel("見出しを絞り込む").fill("最終");
  await expect(nav.getByRole("button")).toHaveCount(1);
  await nav.getByRole("button", { name: "最終節 𠮷😀 8行" }).click();
  await expect(nav).toHaveCount(0);
  await page.keyboard.insertText("移動確認");
  await page.keyboard.press("Control+s");
  await expect
    .poll(
      async () =>
        (
          await call("document.read", { project_id: project, node_id: node.id })
        ).content.split("\n")[7],
    )
    .toBe("移動確認### 最終節 𠮷😀");
  await outline.locator("summary").click();
  await outline.getByLabel("見出しを絞り込む").focus();
  await page.keyboard.press("Escape");
  await expect(outline.locator("summary")).toBeFocused();
  await page.getByRole("button", { name: "テーマを切替", exact: true }).click();
  await app
    .browserWindow(page)
    .then((win) => win.evaluate((window) => window.setSize(1000, 680)));
  await outline.locator("summary").click();
  await expect(nav).toBeVisible();
  const box = await nav.boundingBox();
  const viewport = await page.evaluate(() => ({
    width: innerWidth,
    height: innerHeight,
  }));
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width);
  expect(box!.y + box!.height).toBeLessThanOrEqual(viewport.height);
  const second = await call("node.create", {
    project_id: project,
    kind: "scene",
    title: "切替後の文書",
    content: "# 切替後の節\n本文。",
  });
  await page.reload();
  await page.locator(".tree-title").filter({ hasText: second.title }).click();
  await expect(
    page.getByRole("navigation", { name: "本文の見出し" }),
  ).toHaveCount(0);
  await page.locator(".document-outline").first().locator("summary").click();
  await expect(
    page.getByRole("navigation", { name: "本文の見出し" }).getByRole("button"),
  ).toHaveText("切替後の節1行");
});

test("会話の題名とモードで読み込んだ履歴を絞り、次の50件で検索を継続する", async () => {
  await scene("履歴の検索中も原稿を保持。");
  for (let i = 0; i < 61; i++) {
    const id = randomUUID();
    await call("session.save", {
      project_id: project,
      session_id: id,
      data: {
        id,
        mode: i % 2 ? "critique" : "proofread",
        provider: "mock",
        messages: [
          { role: "user", text: `履歴検索${String(i).padStart(3, "0")}` },
          { role: "assistant", text: `履歴本文${i}` },
        ],
      },
    });
  }
  const rest = await call("session.list", { project_id: project, cursor: 50 });
  const target = rest[0];
  await page
    .locator(".ai-session-controls")
    .getByRole("button", { name: "履歴", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.locator(".session-history-row")).toHaveCount(50);
  await dialog.getByLabel("読み込んだ会話履歴を検索").fill(target.title);
  await expect(dialog).toContainText(
    "読み込んだ履歴に該当する会話はありません。",
  );
  await dialog.getByRole("button", { name: "次の会話履歴を50件表示" }).click();
  await expect(dialog.locator(".session-history-row")).toHaveCount(1);
  await expect(dialog.locator(".session-history-row")).toContainText(
    "2メッセージ",
  );
  await dialog
    .getByLabel("会話履歴のモード")
    .selectOption(target.mode === "critique" ? "proofread" : "critique");
  await expect(dialog.locator(".session-history-row")).toHaveCount(0);
  await dialog.getByLabel("会話履歴のモード").selectOption(target.mode);
  await dialog.getByRole("button", { name: target.title, exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".chat")).toContainText(
    "履歴本文" + Number(target.title.replace("履歴検索", "")),
  );
});

test("Reasoning Effortを設定・保存し、次のAIリクエストに反映する", async () => {
  await scene("推論設定の検証原稿。");
  const requests: any[] = [];
  const server = await endpoint((body, response) => {
    requests.push(body);
    reply(response, { content: `会話${requests.length}回目` });
  });
  try {
    const effort = () => page.locator(".ai-sidebar").getByLabel("Reasoning Effort", { exact: true });
    await page.getByLabel("AI接続").selectOption("local");
    await page.getByLabel("モデル名", { exact: true }).fill("test-model");
    await page.getByLabel("ローカル接続先").fill(server.url);
    await expect(effort()).toBeEnabled();
    await effort().selectOption("high");
    await send("推論を高にして点検", 1);
    expect(requests[0].reasoning_effort).toBe("high");
    await expect.poll(async () => (await call("settings.get")).reasoningEffort).toBe("high");
    await page.locator('[data-ui-panel="settings"]').click();
    const settings = page.getByRole("region", { name: "AIの推論設定", exact: true });
    await expect(settings.getByLabel("Reasoning Effort", { exact: true })).toHaveValue("high");
    await settings.getByLabel("Reasoning Effort", { exact: true }).selectOption("low");
    await expect(effort()).toHaveValue("low");
    await send("推論を低にして点検", 2);
    expect(requests[1].reasoning_effort).toBe("low");
    expect(JSON.stringify(requests[1].messages)).toContain("推論を高にして点検");
    await effort().selectOption("default");
    await send("標準で点検", 3);
    expect(requests[2].reasoning_effort).toBeUndefined();
    await effort().selectOption("high");
    await expect.poll(async () => (await call("settings.get")).reasoningEffort).toBe("high");
    await app.close();
    await launch();
    await expect(effort()).toHaveValue("high");
    await expect(page.getByLabel("AI接続")).toHaveValue("local");
    await expect(page.getByLabel("モデル名", { exact: true })).toHaveValue("test-model");
    await expect(page.getByLabel("ローカル接続先")).toHaveValue(server.url);
    expect(requests).toHaveLength(3); // Restoring preferences must not send a request.
    await send("再起動後も同じ接続で点検", 4);
    expect(requests[3].model).toBe("test-model");
    expect(requests[3].reasoning_effort).toBe("high");
    await page.getByLabel("AI接続").selectOption("mock");
    await expect(effort()).toBeDisabled();
    await page.getByLabel("AI接続").selectOption("openai");
    await page.getByLabel("モデル名", { exact: true }).selectOption("gpt-6.1-sol");
    await expect(effort()).toBeEnabled();
    await effort().selectOption("max");
    await page.getByLabel("AI接続").selectOption("local");
    await expect(page.getByLabel("モデル名", { exact: true })).toHaveValue("test-model");
    await page.getByLabel("AI接続").selectOption("openai");
    await expect(page.getByLabel("モデル名", { exact: true })).toHaveValue("gpt-6.1-sol");
    await page.getByLabel("モデル名", { exact: true }).selectOption("gpt-4.1-mini");
    await expect(effort()).toBeDisabled();
    await expect(effort()).toHaveValue("max");
  } finally { await server.close(); }
});
