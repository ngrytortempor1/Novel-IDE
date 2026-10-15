import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline";
import path from "node:path";

test(
  "初期化中の途中指示と追加入力を実SDKへ届け、完了会話へ残す",
  { timeout: 15000 },
  async (t) => {
    const child = spawn(process.execPath, [path.resolve("dist/pi-host.mjs")], {
      stdio: ["pipe", "pipe", "pipe"],
      env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
    });
    const closed = new Promise((resolve) => child.once("close", resolve));
    t.after(async () => {
      child.kill();
      await closed;
    });
    child.stderr.on("data", () => {});
    const run_id = randomUUID(),
      node_id = randomUUID(),
      project_id = randomUUID();
    const steering = {
      type: "steer",
      instruction_id: randomUUID(),
      text: "地の文だけを確認する𠮷😀",
    };
    const followUp = {
      type: "follow-up",
      instruction_id: randomUUID(),
      text: "最後に確認範囲を示す",
    };
    const events = [];
    const completed = new Promise((resolve, reject) => {
      child.once("error", reject);
      child.once("exit", () =>
        reject(new Error("Host exited before completion")),
      );
      createInterface({ input: child.stdout }).on("line", (line) => {
        const event = JSON.parse(line);
        events.push(event);
        if (event.type === "tool") {
          child.stdin.write(
            JSON.stringify({
              type: "tool-result",
              id: event.id,
              run_id,
              generation: 1,
              result: {
                content: "猫は眠る。",
                revision: "a".repeat(64),
                complete: true,
                node: { title: "場面" },
              },
            }) + "\n",
          );
        }
        if (["done", "error"].includes(event.type)) resolve(event);
      });
    });
    // A single pipe write makes the two instructions arrive while ModelRuntime
    // is still being created, before the Host has assigned its AgentSession.
    const frames = [
      {
        type: "prompt",
        run_id,
        generation: 1,
        session_id: randomUUID(),
        profile: "author",
        provider: "mock",
        mode: "critique",
        prompt: "原稿を点検する",
        project_id,
        node_ids: [node_id],
        context_key: "b".repeat(64),
      },
      { ...steering, run_id, generation: 1 },
      { ...followUp, run_id, generation: 1 },
    ];
    child.stdin.write(frames.map((f) => JSON.stringify(f)).join("\n") + "\n");
    assert.equal((await completed).type, "done", JSON.stringify(events.at(-1)));
    assert.deepEqual(
      events
        .filter((e) => e.type === "instruction-queued")
        .map((e) => e.instruction_id),
      [steering.instruction_id, followUp.instruction_id],
    );
    const snapshot = events.find((e) => e.type === "checkpoint").checkpoint;
    const users = snapshot.messages
      .filter((m) => m.role === "user")
      .map((m) =>
        typeof m.content === "string"
          ? m.content
          : m.content
              .filter((p) => p.type === "text")
              .map((p) => p.text)
              .join(""),
      );
    assert.deepEqual(users, ["原稿を点検する", steering.text, followUp.text]);
    assert.ok(events.at(-1).turns <= 10);
    assert.equal(
      events.some((e) => e.method === "ai.propose"),
      false,
    );
  },
);
