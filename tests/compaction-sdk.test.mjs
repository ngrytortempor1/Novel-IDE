import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { randomUUID } from "node:crypto";
import { validateCheckpoint } from "../dist/pi-checkpoint.mjs";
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
