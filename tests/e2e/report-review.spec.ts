import { waitForFirstWindow } from "./first-window";
import { test, expect, _electron as electron } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import http from "node:http";
import { randomUUID } from "node:crypto";
test("3観点を独立文脈で直列実行し全体予算・出典・著者確認を保つ", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "novel-review-"));
  let nid = "";
  const requests: any[] = [];
  const server = http.createServer((req, res) => {
    let input = "";
    req.setEncoding("utf8");
    req.on("data", (b) => (input += b));
    req.on("end", () => {
      const body = JSON.parse(input);
      requests.push(body);
      const tools = body.messages.filter((m: any) => m.role === "tool");
      const source = tools.length ? JSON.parse(tools[0].content) : null;
      const tool =
        tools.length === 0
          ? { name: "read_scene", args: { node_id: nid } }
          : tools.length === 1
            ? {
                name: "submit_findings",
                args: {
                  findings: [
                    {
                      category: "quote",
                      claim: "猫は眠る。",
                      evidence_ids: [source.evidence_id],
                      uncertainty: "文学的判断は著者が確認",
                      suggested_action: "原文を保持",
                    },
                  ],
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
        : { content: "取得した出典を点検しました。" };
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      for (const [d, finish] of [
        [{ role: "assistant", ...delta }, null],
        [{}, tool ? "tool_calls" : "stop"],
      ])
        res.write(
          `data: ${JSON.stringify({ id: "review", object: "chat.completion.chunk", created: 1, model: "test-model", choices: [{ index: 0, delta: d, finish_reason: finish }] })}\n\n`,
        );
      res.end("data: [DONE]\n\n");
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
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
      page.evaluate(({ m, p }) => (window as any).novel.call(m, p), { m, p });
    const system = (m: string, p: any = {}) =>
      page.evaluate(({ m, p }) => (window as any).novel.system(m, p), { m, p });
    await page.getByRole("button", { name: "新しい作品をはじめる" }).click();
    await page.getByLabel("作品名").fill("観点別点検");
    await page.getByRole("button", { name: "作品を作成", exact: true }).click();
    const pid = (await call("workspace.list"))[0].id;
    nid = (
      await call("node.create", {
        project_id: pid,
        kind: "scene",
        title: "原文",
        content: "猫は眠る。𠮷😀\r\n",
      })
    ).id;
    await page.evaluate(() => {
      (window as any).__reviews = [];
      (window as any).novel.onEvent((e: any) => {
        if (e.event === "review.state") (window as any).__reviews.push(e.data);
      });
    });
    const started = await system("review.run", {
      project_id: pid,
      node_ids: [nid],
      focus_node_id: nid,
      prompt: "原文を観点別に確認",
      provider: "local",
      model: "test-model",
      endpoint: `http://127.0.0.1:${(server.address() as any).port}/v1`,
      consented: true,
      passes: ["orthography", "perspective", "causality"],
    });
    await expect
      .poll(() => page.evaluate(() => (window as any).__reviews.at(-1)?.busy), {
        timeout: 30000,
      })
      .toBe(false);
    const result = await page.evaluate(() => (window as any).__reviews.at(-1));
    expect(result.error).toBeUndefined();
    expect(result.results).toHaveLength(3);
    expect(requests).toHaveLength(9);
    const starts = requests.filter(
      (b) => !b.messages.some((m: any) => m.role === "tool"),
    );
    expect(starts).toHaveLength(3);
    for (const b of starts) {
      expect(
        b.messages.filter((m: any) => m.role === "assistant"),
      ).toHaveLength(0);
      expect(b.tools.map((t: any) => t.function.name)).not.toContain(
        "propose_edit",
      );
      expect(b.tools.map((t: any) => t.function.name)).not.toContain(
        "propose_memory",
      );
    }
    expect(
      starts
        .map((b) => b.messages[0].content)
        .every((s: string) => s.includes("今回だけの観点")),
    ).toBe(true);
    let task = await call("writing_task.get", {
      project_id: pid,
      task_id: started.task_id,
    });
    expect(task.data.budget.turns).toBe(9);
    expect(task.data.budget.tools).toBe(6);
    expect(task.data.budget.wall_ms).toBeLessThanOrEqual(120000);
    expect(task.data.steps.slice(0, 3).map((s: any) => s.state)).toEqual([
      "done",
      "done",
      "done",
    ]);
    expect(task.data.steps.at(-1).state).toBe("pending");
    const artifacts = await call("artifact.list", {
      project_id: pid,
      task_id: task.data.id,
      node_ids: [nid],
    });
    expect(artifacts.items).toHaveLength(3);
    task = await call("writing_task.finish", {
      project_id: pid,
      task_id: task.data.id,
      revision: task.revision,
    });
    expect(task.data.state).toBe("done");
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
      !path.basename(resolved).startsWith("novel-review-")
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
