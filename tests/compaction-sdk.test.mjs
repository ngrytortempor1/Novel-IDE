import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { randomUUID } from "node:crypto";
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
