import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import http from "node:http";
import { randomUUID } from "node:crypto";
import { validateCheckpoint } from "../dist/pi-checkpoint.mjs";

test("最終モデル呼出しでは実SDKがツール宣言を除き、上限内に確認済み結果を回答する", async (t) => {
  const nodeId = randomUUID(),
    runId = randomUUID(),
    frames = [],
    requests = [];
  const server = http.createServer((req, res) => {
    let raw = "";
    req.setEncoding("utf8");
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const body = JSON.parse(raw);
      requests.push(body);
      const turn = requests.length;
      const tool =
        turn === 1
          ? { name: "query_context", arguments: { query: "" } }
          : turn === 2
            ? { name: "read_scene", arguments: { node_id: nodeId } }
            : null;
      const delta = tool
        ? {
            role: "assistant",
            tool_calls: [
              {
                index: 0,
                id: `call${turn}`,
                type: "function",
                function: {
                  name: tool.name,
                  arguments: JSON.stringify(tool.arguments),
                },
              },
            ],
          }
        : {
            role: "assistant",
            content:
              "現在版を確認しました。追加処理は行わず、原稿は変更していません。",
          };
      const frame = (delta, finish = null) =>
        `data: ${JSON.stringify({ id: "final-turn", object: "chat.completion.chunk", created: 1, model: "test-model", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.end(
        frame(delta) +
          frame({}, tool ? "tool_calls" : "stop") +
          "data: [DONE]\n\n",
      );
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const host = spawn(process.execPath, ["dist/pi-host.mjs"], {
    stdio: ["pipe", "pipe", "pipe"],
    windowsHide: true,
  });
  t.after(() => host.kill());
  host.stderr.resume();
  const result = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error("Host deadline")), 15000);
    createInterface({ input: host.stdout }).on("line", (line) => {
      const f = JSON.parse(line);
      frames.push(f);
      if (f.type === "tool")
        host.stdin.write(
          JSON.stringify({
            type: "tool-result",
            id: f.id,
            run_id: runId,
            generation: 1,
            result:
              f.method === "document.read"
                ? {
                    content: "現在の原稿。",
                    revision: "a".repeat(64),
                    complete: true,
                    range: { start: 0, end: 6 },
                  }
                : { catalog: [{ id: nodeId }] },
          }) + "\n",
        );
      if (["done", "error"].includes(f.type)) {
        clearTimeout(timer);
        resolve(f);
      }
    });
    host.on("exit", () => {
      clearTimeout(timer);
      reject(Error("Premature Host exit"));
    });
  });
  host.stdin.write(
    JSON.stringify({
      type: "prompt",
      profile: "author",
      provider: "local",
      endpoint: `http://127.0.0.1:${server.address().port}/v1`,
      model: "test-model",
      mode: "proofread",
      run_id: runId,
      generation: 1,
      session_id: randomUUID(),
      context_key: "a".repeat(64),
      project_id: randomUUID(),
      node_ids: [nodeId],
      focus_node_id: nodeId,
      prompt: "原稿を確認して。",
      run_limits: { turns: 3 },
    }) + "\n",
  );
  assert.equal((await result).type, "done");
  assert.equal(requests.length, 3);
  assert.ok(requests[0].tools.length > 0);
  assert.ok(!requests[2].tools?.length);
  assert.match(
    requests[2].messages
      .filter((m) => m.role === "system")
      .map((m) => m.content)
      .join("\n"),
    /最後/,
  );
  assert.equal(frames.filter((f) => f.type === "tool").length, 2);
  assert.ok(frames.some((f) => f.type === "text" && f.text.includes("現在版")));
  const saved = frames.find((f) => f.type === "checkpoint").checkpoint;
  assert.ok(saved.messages.every((m) => m.role !== "system"));
  validateCheckpoint(saved, new Set(["query_context", "read_scene"]));
});
test("現在の依頼だけで文脈上限を超えたら、実SDKでもBUDGETとして停止する", async (t) => {
  const host = spawn(process.execPath, ["dist/pi-host.mjs"], {
    stdio: ["pipe", "pipe", "pipe"],
    windowsHide: true,
  });
  t.after(() => host.kill());
  host.stderr.resume();
  const frames = createInterface({ input: host.stdout });
  const result = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Host timeout")), 15_000);
    frames.on("line", (line) => {
      const frame = JSON.parse(line);
      if (["error", "done"].includes(frame.type)) {
        clearTimeout(timer);
        resolve(frame);
      }
    });
    host.on("exit", (code) => {
      clearTimeout(timer);
      reject(new Error("Host exited: " + code));
    });
  });
  host.stdin.write(
    JSON.stringify({
      type: "prompt",
      profile: "author",
      run_id: randomUUID(),
      generation: 1,
      session_id: randomUUID(),
      context_key: "a".repeat(64),
      project_id: randomUUID(),
      node_ids: [randomUUID()],
      provider: "mock",
      model: "mock-novel",
      mode: "critique",
      prompt: "長".repeat(10000),
    }) + "\n",
  );
  const terminal = await result;
  assert.equal(terminal.type, "error");
  assert.match(terminal.message, /BUDGET/);
});

test("Pi 1.xで圧縮後も実ツールが実行され、SDKのsystem宣言をチェックポイントに保存しない", async (t) => {
  const host = spawn(process.execPath, ["dist/pi-host.mjs"], {
    stdio: ["pipe", "pipe", "pipe"],
    windowsHide: true,
  });
  t.after(() => host.kill());
  host.stderr.resume();
  const runId = randomUUID(),
    sessionId = randomUUID(),
    nodeId = randomUUID();
  const usage = {
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    totalTokens: 0,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
  };
  const messages = Array.from({ length: 12 }, (_, i) => [
    {
      role: "user",
      content: `旧依頼${i}` + "長編の判断。".repeat(200),
      timestamp: i,
    },
    {
      role: "assistant",
      content: [{ type: "text", text: "未承認の説明。".repeat(200) }],
      api: "novel-mock",
      provider: "novel-mock",
      model: "mock",
      usage,
      stopReason: "stop",
      timestamp: i,
    },
  ]).flat();
  const frames = [],
    methods = [];
  const result = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Host timeout")), 15000);
    createInterface({ input: host.stdout }).on("line", (line) => {
      const frame = JSON.parse(line);
      frames.push(frame);
      if (frame.type === "tool") {
        methods.push(frame.method);
        host.stdin.write(
          JSON.stringify({
            type: "tool-result",
            id: frame.id,
            run_id: runId,
            generation: 1,
            result:
              frame.method === "document.read"
                ? {
                    content: "原稿の正本。",
                    revision: "b".repeat(64),
                    complete: true,
                    range: { start: 0, end: 6 },
                  }
                : { catalog: [{ id: nodeId }], summaries: [] },
          }) + "\n",
        );
      }
      if (["error", "done"].includes(frame.type)) {
        clearTimeout(timer);
        resolve(frame);
      }
    });
    host.on("exit", () => {
      clearTimeout(timer);
      reject(new Error("Premature host exit"));
    });
  });
  host.stdin.write(
    JSON.stringify({
      type: "prompt",
      profile: "author",
      run_id: runId,
      generation: 1,
      session_id: sessionId,
      context_key: "a".repeat(64),
      project_id: randomUUID(),
      node_ids: [nodeId],
      focus_node_id: nodeId,
      provider: "mock",
      model: "mock-novel",
      mode: "critique",
      prompt: "現在の原稿を点検して。",
      checkpoint: {
        checkpoint_version: 1,
        id: sessionId,
        profile: "author",
        context_key: "a".repeat(64),
        messages,
      },
    }) + "\n",
  );
  assert.equal((await result).type, "done");
  assert.ok(frames.some((m) => m.type === "context-compressed"));
  assert.ok(methods.includes("research.context"));
  assert.ok(methods.includes("document.read"));
  const checkpoint = frames.find((m) => m.type === "checkpoint").checkpoint;
  assert.ok(checkpoint.messages.every((m) => m.role !== "system"));
  validateCheckpoint(checkpoint, new Set(["query_context", "read_scene"]));
});
