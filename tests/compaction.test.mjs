import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { compressMessages } from "../dist/pi-compaction.mjs";
import { validateCheckpoint } from "../dist/pi-checkpoint.mjs";
const usage = {
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 0,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
};
const answer = (text) => ({
  role: "assistant",
  content: [{ type: "text", text }],
  api: "openai-responses",
  provider: "openai",
  model: "mock",
  usage,
  stopReason: "stop",
  timestamp: 1,
});
const user = (text) => ({ role: "user", content: text, timestamp: 1 });
const checkpoint = (messages) => ({
  checkpoint_version: 1,
  id: randomUUID(),
  profile: "author",
  context_key: "a".repeat(64),
  messages,
});
test("完了turn単位で自動圧縮し直近の依頼とUnicodeを維持する", () => {
  const messages = Array.from({ length: 16 }, (_, i) => [
    user(`依頼${i}𠮷😀` + "著者の指示。".repeat(120)),
    answer("未承認の提案。".repeat(140)),
  ]).flat();
  const before = JSON.stringify(messages);
  const result = compressMessages(messages, 9000);
  assert.ok(result.report.after_bytes <= 9000);
  assert.equal(JSON.stringify(messages), before);
  assert.deepEqual(result.messages.at(-2), messages.at(-2));
  assert.ok(result.messages[0].content.includes("省略"));
  assert.ok(!JSON.stringify(result.messages).includes("�"));
  validateCheckpoint(checkpoint(result.messages));
});
test("ツール呼出しと結果のペアを維持し、旧ツール本文を記憶にしない", () => {
  const call = {
    ...answer(""),
    content: [
      {
        type: "toolCall",
        id: "call",
        name: "read_scene",
        arguments: { node_id: "scene" },
      },
    ],
    stopReason: "toolUse",
  };
  const tool = {
    role: "toolResult",
    toolCallId: "call",
    toolName: "read_scene",
    content: [{ type: "text", text: "秘密の原稿".repeat(900) }],
    isError: false,
    timestamp: 1,
  };
  const messages = [
    user("昔の依頼"),
    call,
    tool,
    answer("昔の感想"),
    user("今回の依頼"),
    answer("今回の答え"),
  ];
  const result = compressMessages(messages, 4000);
  validateCheckpoint(checkpoint(result.messages), new Set(["read_scene"]));
  assert.ok(!JSON.stringify(result.messages).includes("秘密の原稿"));
  const live = compressMessages(
    [
      ...messages,
      user("進行中の依頼"),
      call,
      { ...tool, content: [{ type: "text", text: "現在版の抜粋" }] },
    ],
    4200,
    true,
  );
  assert.deepEqual(live.messages.slice(-3), [
    user("進行中の依頼"),
    call,
    { ...tool, content: [{ type: "text", text: "現在版の抜粋" }] },
  ]);
});
test("今回の情報だけで上限超過の場合は捨てずに停止する", () => {
  assert.throws(
    () =>
      compressMessages(
        [user("昔"), answer("応答"), user("今".repeat(20000))],
        3000,
        true,
      ),
    /BUDGET/,
  );
});
test("圧縮を繰り返しても上限と会話形式を維持する", () => {
  let messages = [
    user("最初の目的は長編を完成させる。"),
    answer("計画します。"),
  ];
  for (let i = 0; i < 80; i++) {
    messages.push(
      user(`依頼${i}:` + "本文。".repeat(140)),
      answer("検討。".repeat(100)),
    );
    messages = compressMessages(messages, 6000).messages;
    validateCheckpoint(checkpoint(messages));
  }
  assert.ok(Buffer.byteLength(JSON.stringify(messages)) <= 6000);
});
