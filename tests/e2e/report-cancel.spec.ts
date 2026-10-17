import { waitForFirstWindow } from "./first-window";
import { test, expect, _electron as electron } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import http from "node:http";
import { randomUUID } from "node:crypto";
test("指摘の保存後に中止し実測予算と成果物を保持して同じ作業を再開", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "novel-task-cancel-"));
  let nid = "",
    count = 0,
    continuing = false;
  const server = http.createServer((req, res) => {
    let input = "";
    req.setEncoding("utf8");
    req.on("data", (x) => (input += x));
    req.on("end", () => {
      const body = JSON.parse(input);
      count++;
      if (!continuing && count > 2) return;
      let tool;
      if (!continuing) {
        const source = body.messages.find((m: any) => m.role === "tool");
        tool =
          count === 1
            ? { name: "read_scene", args: { node_id: nid } }
            : {
                name: "submit_findings",
                args: {
                  findings: [
                    {
                      category: "quote",
                      claim: "猫は眠る。",
                      evidence_ids: [JSON.parse(source.content).evidence_id],
                      uncertainty: "比較待ち",
                      suggested_action: "原文を保持",
                    },
                  ],
                },
              };
      }
      const delta = tool
        ? {
            tool_calls: [
              {
                index: 0,
                id: randomUUID(),
                type: "function",
                function: {
                  name: tool.name,
                  arguments: JSON.stringify(tool.args),
                },
              },
            ],
          }
        : { content: "保存した作業を再開しました。" };
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      for (const [d, f] of [
        [{ role: "assistant", ...delta }, null],
        [{}, tool ? "tool_calls" : "stop"],
      ])
        res.write(
          `data: ${JSON.stringify({ id: "cancel", object: "chat.completion.chunk", created: 1, model: "test-model", choices: [{ index: 0, delta: d, finish_reason: f }] })}\n\n`,
        );
      res.end("data: [DONE]\n\n");
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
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
    const call = (m: string, p: any = {}) =>
        page.evaluate(({ m, p }) => (window as any).novel.call(m, p), { m, p }),
      system = (m: string, p: any = {}) =>
        page.evaluate(({ m, p }) => (window as any).novel.system(m, p), {
          m,
          p,
        });
    await page.getByRole("button", { name: "新しい作品をはじめる" }).click();
    await page.getByLabel("作品名").fill("中止と再開");
    await page.getByRole("button", { name: "作品を作成", exact: true }).click();
    const pid = (await call("workspace.list"))[0].id;
    nid = (
      await call("node.create", {
        project_id: pid,
        title: "原文",
        kind: "scene",
        content: "猫は眠る。",
      })
    ).id;
    await page.evaluate(() => {
      (window as any).__events = [];
      (window as any).novel.onEvent((e: any) => {
        if (e.event === "ai") (window as any).__events.push(e.data);
      });
    });
    const events = () => page.evaluate(() => (window as any).__events);
    const input = {
      project_id: pid,
      node_ids: [nid],
      focus_node_id: nid,
      session_id: randomUUID(),
      prompt: "指摘を記録する",
      provider: "local",
      model: "test-model",
      endpoint: `http://127.0.0.1:${(server.address() as any).port}/v1`,
      mode: "critique",
      consented: true,
    };
    await system("ai.send", input);
    await expect.poll(() => count, { timeout: 10000 }).toBe(3);
    const tid = (await events()).find((e: any) => e.type === "task").task_id;
    await system("ai.cancel");
    await expect
      .poll(async () =>
        (await events()).some((e: any) => e.type === "done" && e.cancelled),
      )
      .toBe(true);
    let task = await call("writing_task.get", {
      project_id: pid,
      task_id: tid,
    });
    expect(task.data.state).toBe("interrupted");
    expect(task.data.budget.turns).toBe(3);
    expect(task.data.budget.tools).toBe(2);
    expect(task.data.steps.at(-1).state).toBe("pending");
    expect(
      (
        await call("artifact.list", {
          project_id: pid,
          task_id: tid,
          node_ids: [nid],
        })
      ).items,
    ).toHaveLength(1);
    continuing = true;
    await system("ai.send", {
      ...input,
      task_id: tid,
      prompt: "中止前の結果を確認して続ける",
    });
    await expect
      .poll(
        async () =>
          (await events()).filter((e: any) => e.type === "done").length,
        { timeout: 10000 },
      )
      .toBe(2);
    task = await call("writing_task.get", { project_id: pid, task_id: tid });
    expect(task.data.budget.turns).toBe(4);
    expect(task.data.budget.tools).toBe(2);
    expect(
      (await call("document.read", { project_id: pid, node_id: nid })).content,
    ).toBe("猫は眠る。");
  } finally {
    server.closeAllConnections();
    server.close();
    await app.close();
    const resolved = path.resolve(root);
    if (
      path.dirname(resolved) !== path.resolve(os.tmpdir()) ||
      !path.basename(resolved).startsWith("novel-task-cancel-")
    )
      throw Error("Unexpected cleanup path");
    fs.rmSync(resolved, {
      recursive: true,
      force: true,
      maxRetries: 8,
      retryDelay: 200,
    });
  }
});
