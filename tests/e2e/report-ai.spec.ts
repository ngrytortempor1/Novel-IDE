import { waitForFirstWindow } from "./first-window";
import { test, expect, _electron as electron } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { randomUUID } from "node:crypto";
test("根拠検査・質問待ち・予算を引き継ぐ再開・完了会話の分岐", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "novel-report-ai-"));
  let count = 0,
    answered = false,
    source: any;
  const requests: any[] = [];
  function reply(res: http.ServerResponse, delta: any, finish = "stop") {
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.write(
      `data: ${JSON.stringify({ id: "report", object: "chat.completion.chunk", created: 1, model: "test-model", choices: [{ index: 0, delta: { role: "assistant", ...delta }, finish_reason: null }] })}\n\n`,
    );
    res.end(
      `data: ${JSON.stringify({ id: "report", object: "chat.completion.chunk", created: 1, model: "test-model", choices: [{ index: 0, delta: {}, finish_reason: finish }] })}\n\ndata: [DONE]\n\n`,
    );
  }
  let nid = "";
  const server = http.createServer((req, res) => {
    let text = "";
    req.setEncoding("utf8");
    req.on("data", (chunk) => (text += chunk));
    req.on("end", () => {
      const body = JSON.parse(text);
      requests.push(body);
      count++;
      if (answered) {
        reply(res, {
          content: "著者の回答を確認しました。読者の知識を人物に混ぜません。",
        });
        return;
      }
      const tools = body.messages.filter((m: any) => m.role === "tool");
      if (tools.length && !source) {
        try {
          source = JSON.parse(tools[0].content);
        } catch {}
      }
      const tool =
        count === 1
          ? { name: "read_scene", args: { node_id: nid } }
          : count === 2
            ? {
                name: "submit_findings",
                args: {
                  findings: [
                    {
                      category: "quote",
                      claim: "猫は眠る。",
                      evidence_ids: ["00000000-0000-4000-8000-000000000000"],
                      uncertainty: "",
                      suggested_action: "確認",
                    },
                  ],
                },
              }
            : count === 3
              ? {
                  name: "submit_findings",
                  args: {
                    findings: [
                      {
                        category: "quote",
                        claim: "猫は眠る。",
                        evidence_ids: [source.evidence_id],
                        uncertainty: "解釈の保証ではありません",
                        suggested_action: "確認",
                      },
                    ],
                  },
                }
              : {
                  name: "ask_author",
                  args: {
                    question: "この秘密を知っているのは誰ですか？",
                    options: ["読者だけ", "人物も知っている"],
                    reason: "視点の確認が必要です",
                  },
                };
      reply(
        res,
        {
          tool_calls: [
            {
              index: 0,
              id: "tool-" + count,
              type: "function",
              function: {
                name: tool.name,
                arguments: JSON.stringify(tool.args),
              },
            },
          ],
        },
        "tool_calls",
      );
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const endpoint = `http://127.0.0.1:${(server.address() as any).port}/v1`;
  const app = await electron.launch({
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
  try {
    const page = await waitForFirstWindow(app);
    const call = (method: string, params: any = {}) =>
        page.evaluate(
          ({ method, params }) => (window as any).novel.call(method, params),
          { method, params },
        ),
      system = (action: string, params: any = {}) =>
        page.evaluate(
          ({ action, params }) => (window as any).novel.system(action, params),
          { action, params },
        );
    await page.getByRole("button", { name: "新しい作品をはじめる" }).click();
    await page.getByLabel("作品名").fill("AIの文脈と待機");
    await page.getByRole("button", { name: "作品を作成", exact: true }).click();
    const pid = (await call("workspace.list"))[0].id;
    const node = await call("node.create", {
      project_id: pid,
      kind: "scene",
      title: "公有の検証文",
      content: "猫は眠る。𠮷😀\r\n",
    });
    nid = node.id;
    await page.evaluate(() => {
      (window as any).__reportEvents = [];
      (window as any).novel.onEvent((m: any) => {
        if (m.event === "ai") (window as any).__reportEvents.push(m.data);
      });
    });
    const events = () =>
      page.evaluate(() => (window as any).__reportEvents as any[]);
    const sid = randomUUID();
    const input = {
      project_id: pid,
      node_ids: [nid],
      focus_node_id: nid,
      session_id: sid,
      prompt: "根拠を取得し重要な視点の不明点を確認する",
      mode: "critique",
      provider: "local",
      model: "test-model",
      endpoint,
      consented: true,
    };
    await system("ai.send", input);
    await expect
      .poll(
        async () =>
          (await events()).some((e) => e.type === "done" && e.waiting),
        { timeout: 30000 },
      )
      .toBe(true);
    expect(requests).toHaveLength(4);
    expect(JSON.stringify(requests[2])).toMatch(/PERMISSION|根拠ID/);
    const question = (await events()).find((e) => e.type === "question");
    expect(question).toBeTruthy();
    let task = await call("writing_task.get", {
      project_id: pid,
      task_id: question.task_id,
    });
    expect(task.data.state).toBe("waiting");
    expect(task.data.budget.turns).toBeGreaterThan(0);
    expect(task.data.budget.turns).toBeLessThan(10);
    const spent = task.data.budget.turns;
    const artifacts = fs.readdirSync(
      path.join(root, "workspace", "projects", pid, ".novel", "task-artifacts"),
    );
    expect(artifacts).toHaveLength(1);
    expect(
      (await call("document.read", { project_id: pid, node_id: nid })).content,
    ).toBe("猫は眠る。𠮷😀\r\n");
    const answerId = randomUUID();
    const answer = {
      project_id: pid,
      task_id: task.data.id,
      revision: task.revision,
      question_id: question.question.id,
      answer_id: answerId,
      answer: "読者だけ",
    };
    task = await call("writing_task.answer", answer);
    const replay = await call("writing_task.answer", answer);
    expect(replay.data.answers).toHaveLength(1);
    answered = true;
    await system("ai.send", {
      ...input,
      task_id: task.data.id,
      prompt: "著者の回答：読者だけ",
    });
    await expect
      .poll(
        async () => (await events()).filter((e) => e.type === "done").length,
        { timeout: 30000 },
      )
      .toBe(2);
    task = await call("writing_task.get", {
      project_id: pid,
      task_id: task.data.id,
    });
    expect(task.data.budget.turns).toBeGreaterThan(spent);
    expect(task.data.budget.turns).toBeLessThanOrEqual(10);
    await call("session.save", {
      project_id: pid,
      session_id: sid,
      data: {
        id: sid,
        mode: "critique",
        provider: "local",
        messages: [
          { role: "user", text: input.prompt },
          { role: "assistant", text: "著者の回答を確認" },
        ],
      },
    });
    const status = await system("ai.checkpoint.status", {
      project_id: pid,
      session_id: sid,
    });
    const branch = await system("ai.branch", {
      project_id: pid,
      parent_id: sid,
      checkpoint_revision: status.revision,
      label: "別の視点",
    });
    expect(branch.session_id).not.toBe(sid);
    const branches = await call("session.list", { project_id: pid });
    expect(branches.find((b: any) => b.id === branch.session_id).title).toBe(
      "別の視点",
    );
    expect(
      await call("ai.proposals", { session_id: branch.session_id }),
    ).toEqual([]);
    expect(
      (await call("document.read", { project_id: pid, node_id: nid })).content,
    ).toBe("猫は眠る。𠮷😀\r\n");
  } finally {
    server.closeAllConnections();
    server.close();
    await app.close();
    const resolved = path.resolve(root);
    if (
      path.dirname(resolved) !== path.resolve(os.tmpdir()) ||
      !path.basename(resolved).startsWith("novel-report-ai-")
    )
      throw new Error("Unexpected cleanup path");
    fs.rmSync(resolved, { recursive: true, force: true });
  }
});
