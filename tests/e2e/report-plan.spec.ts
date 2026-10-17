import { waitForFirstWindow } from "./first-window";
import { test, expect, _electron as electron } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import http from "node:http";
import { randomUUID } from "node:crypto";
test("構成モードのAI計画を保存し本文の根拠で進捗を更新・著者確認の自動完了を拒否", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "novel-plan-"));
  let nid = "",
    count = 0;
  const requests: any[] = [];
  const server = http.createServer((req, res) => {
    let input = "";
    req.setEncoding("utf8");
    req.on("data", (b) => (input += b));
    req.on("end", () => {
      const body = JSON.parse(input);
      requests.push(body);
      count++;
      const results = body.messages
        .filter((m: any) => m.role === "tool")
        .map((m: any) => {
          try {
            return JSON.parse(m.content);
          } catch {
            return {};
          }
        });
      const plan = results.find((r: any) => r.steps),
        source = results.find((r: any) => r.evidence_id);
      const tool =
        count === 1
          ? {
              name: "declare_plan",
              args: {
                steps: [
                  { title: "焦点の表現を確認", kind: "read", node_ids: [nid] },
                ],
              },
            }
          : count === 2
            ? { name: "read_scene", args: { node_id: nid } }
            : count === 3
              ? {
                  name: "update_task_step",
                  args: {
                    step_id: plan.steps.at(-1).id,
                    state: "done",
                    evidence_ids: [source.evidence_id],
                  },
                }
              : count === 4
                ? {
                    name: "update_task_step",
                    args: {
                      step_id: plan.steps[0].id,
                      state: "done",
                      evidence_ids: [source.evidence_id],
                    },
                  }
                : null;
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
        : { content: "計画の取得手順を完了し著者の確認を残しました。" };
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      for (const [d, f] of [
        [{ role: "assistant", ...delta }, null],
        [{}, tool ? "tool_calls" : "stop"],
      ])
        res.write(
          `data: ${JSON.stringify({ id: "plan", object: "chat.completion.chunk", created: 1, model: "test-model", choices: [{ index: 0, delta: d, finish_reason: f }] })}\n\n`,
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
    const page = await waitForFirstWindow(app),
      call = (m: string, p: any = {}) =>
        page.evaluate(({ m, p }) => (window as any).novel.call(m, p), { m, p }),
      system = (m: string, p: any = {}) =>
        page.evaluate(({ m, p }) => (window as any).novel.system(m, p), {
          m,
          p,
        });
    await page.getByRole("button", { name: "新しい作品をはじめる" }).click();
    await page.getByLabel("作品名").fill("保存した計画");
    await page.getByRole("button", { name: "作品を作成", exact: true }).click();
    const pid = (await call("workspace.list"))[0].id;
    nid = (
      await call("node.create", {
        project_id: pid,
        kind: "scene",
        title: "場面",
        content: "猫は眠る。",
      })
    ).id;
    await page.evaluate(() => {
      (window as any).__plan = [];
      (window as any).novel.onEvent((e: any) => {
        if (e.event === "ai") (window as any).__plan.push(e.data);
      });
    });
    await system("ai.send", {
      project_id: pid,
      node_ids: [nid],
      focus_node_id: nid,
      session_id: randomUUID(),
      prompt: "計画を保存して原文を確認",
      mode: "structure",
      provider: "local",
      model: "test-model",
      endpoint: `http://127.0.0.1:${(server.address() as any).port}/v1`,
      consented: true,
    });
    await expect
      .poll(
        () =>
          page.evaluate(() =>
            (window as any).__plan.some((e: any) => e.type === "done"),
          ),
        { timeout: 15000 },
      )
      .toBe(true);
    const events = await page.evaluate(() => (window as any).__plan),
      tid = events.find((e: any) => e.type === "task").task_id;
    expect(JSON.stringify(requests[3])).toContain("PERMISSION");
    const task = await call("writing_task.get", {
      project_id: pid,
      task_id: tid,
    });
    expect(task.data.plan_declared).toBe(true);
    expect(task.data.steps).toHaveLength(2);
    expect(task.data.steps[0].state).toBe("done");
    expect(task.data.steps.at(-1).kind).toBe("author_review");
    expect(task.data.steps.at(-1).state).toBe("pending");
    expect(task.data.budget.turns).toBe(5);
    expect(task.data.budget.tools).toBe(4);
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
      !path.basename(resolved).startsWith("novel-plan-")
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
