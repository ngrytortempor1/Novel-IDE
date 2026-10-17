import { waitForFirstWindow } from "./first-window";
import { test, expect, _electron as electron } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { randomUUID } from "node:crypto";

test("途中指示の日本語容量・件数・送信先を検査し停止したrunから次へ混ぜない", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "novel-instructions-"));
  const requests: any[] = [];
  let held: http.ServerResponse | undefined;
  function reply(res: http.ServerResponse) {
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    const frame = (delta: any, finish_reason: string | null) =>
      `data: ${JSON.stringify({ id: "instructions", object: "chat.completion.chunk", created: 1, model: "test-model", choices: [{ index: 0, delta, finish_reason }] })}\n\n`;
    res.end(
      frame({ role: "assistant", content: "確認しました。" }, null) +
        frame({}, "stop") +
        "data: [DONE]\n\n",
    );
  }
  const server = http.createServer((req, res) => {
    let body = "";
    req.setEncoding("utf8");
    req.on("data", (chunk) => {
      body += chunk;
    });
    req.on("end", () => {
      requests.push(JSON.parse(body));
      if (requests.length <= 2) held = res;
      else reply(res);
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
      );
    const system = (action: string, params: any = {}) =>
      page.evaluate(
        ({ action, params }) => (window as any).novel.system(action, params),
        { action, params },
      );
    await page.getByRole("button", { name: "新しい作品をはじめる" }).click();
    await page.getByLabel("作品名").fill("途中指示の検証");
    await page.getByRole("button", { name: "作品を作成", exact: true }).click();
    const pid = (await call("workspace.list"))[0].id;
    const node = await call("node.create", {
      project_id: pid,
      kind: "scene",
      title: "原稿",
      content: "猫は眠る。𠮷😀\r\n",
    });
    await page.evaluate(() => {
      (window as any).__instructionEvents = [];
      (window as any).novel.onEvent((m: any) => {
        if (m.event === "ai") (window as any).__instructionEvents.push(m.data);
      });
    });
    const events = () =>
      page.evaluate(() => (window as any).__instructionEvents as any[]);
    const input = {
      project_id: pid,
      node_ids: [node.id],
      focus_node_id: node.id,
      session_id: randomUUID(),
      prompt: "元の点検",
      mode: "critique",
      provider: "local",
      model: "test-model",
      endpoint,
      consented: true,
    };
    const old = await system("ai.send", input);
    await expect.poll(() => requests.length).toBe(1);
    const instruction = (run_id: string, text: string) => ({
      run_id,
      kind: "content",
      text,
    });
    // 1400 Japanese characters fit the character limit but exceed the Host's
    // 4 KiB input limit. Rejection must happen before charging a queue slot.
    await expect(
      system("pi.steer", instruction(old.run_id, "猫".repeat(1400))),
    ).rejects.toThrow(/BUDGET|LIMIT/);
    await expect(
      system("pi.steer", instruction(randomUUID(), "別実行")),
    ).rejects.toThrow(/STALE_RUN/);
    await expect(
      system("pi.steer", {
        ...instruction(old.run_id, "範囲変更"),
        node_ids: [randomUUID()],
      }),
    ).rejects.toThrow();
    for (let i = 0; i < 8; i++)
      expect(
        (await system("pi.steer", instruction(old.run_id, `破棄する指示${i}`)))
          .queued,
      ).toBe(true);
    await expect(
      system("pi.follow_up", instruction(old.run_id, "9件目")),
    ).rejects.toThrow(/BUDGET/);
    await system("ai.cancel");
    await expect
      .poll(async () =>
        (await events()).some(
          (e) => ["done", "error"].includes(e.type) && e.run_id === old.run_id,
        ),
      )
      .toBe(true);
    held?.destroy();

    const current = await system("ai.send", {
      ...input,
      session_id: randomUUID(),
      prompt: "新しい点検",
    });
    await expect.poll(() => requests.length).toBe(2);
    await expect(
      system("pi.steer", instruction(old.run_id, "遅れた旧指示")),
    ).rejects.toThrow(/STALE_RUN/);
    const steering = "地の文だけを確認する𠮷😀",
      followUp = "最後に確認範囲を示す";
    const queued = [
      await system("pi.steer", instruction(current.run_id, steering)),
      await system("pi.follow_up", instruction(current.run_id, followUp)),
    ];
    await expect
      .poll(
        async () =>
          (await events()).filter(
            (e) =>
              e.type === "instruction-queued" &&
              queued.some((q) => q.instruction_id === e.instruction_id),
          ).length,
      )
      .toBe(2);
    reply(held!);
    await expect
      .poll(
        async () =>
          (await events()).some(
            (e) => e.type === "done" && e.run_id === current.run_id,
          ),
        { timeout: 15000 },
      )
      .toBe(true);
    expect(requests).toHaveLength(4);
    const users = requests
      .at(-1)
      .messages.filter((m: any) => m.role === "user")
      .map((m: any) => m.content);
    const text = JSON.stringify(users);
    expect(text).toContain("新しい点検");
    expect(text).toContain(steering);
    expect(text).toContain(followUp);
    expect(text.indexOf(steering)).toBeLessThan(text.indexOf(followUp));
    expect(text).not.toContain("破棄する指示");
    expect(text).not.toContain("遅れた旧指示");
    expect(
      (await events()).some(
        (e) => e.type === "error" && e.run_id === current.run_id,
      ),
    ).toBe(false);
    expect(
      (await call("document.read", { project_id: pid, node_id: node.id }))
        .content,
    ).toBe("猫は眠る。𠮷😀\r\n");
    await expect(
      system("pi.follow_up", instruction(current.run_id, "完了後の指示")),
    ).rejects.toThrow(/STALE_RUN/);
  } finally {
    server.closeAllConnections();
    server.close();
    await app.close().catch(() => {});
    const resolved = path.resolve(root);
    if (
      path.dirname(resolved) !== path.resolve(os.tmpdir()) ||
      !path.basename(resolved).startsWith("novel-instructions-")
    )
      throw new Error("Unexpected cleanup path");
    fs.rmSync(resolved, {
      recursive: true,
      force: true,
      maxRetries: 8,
      retryDelay: 200,
    });
  }
});
