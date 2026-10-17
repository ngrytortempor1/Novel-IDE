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

test("同じ依頼を繰り返し圧縮しても、著者の全文と登録済み提案・指摘のIDを失わない", () => {
  const request = user(
    "今回の条件。".repeat(50) + "末尾条件：僕・過去形・琥珀色を保持する。",
  );
  const group = (name, id, result) => [
    {
      ...answer(""),
      content: [
        { type: "thinking", thinking: "", thinkingSignature: "s".repeat(3500) },
        { type: "toolCall", id, name, arguments: {} },
      ],
      stopReason: "toolUse",
    },
    {
      role: "toolResult",
      toolCallId: id,
      toolName: name,
      content: [{ type: "text", text: JSON.stringify(result) }],
      isError: false,
      timestamp: 1,
    },
  ];
  let messages = [
    request,
    ...group("propose_edit", "p", { id: "already-proposed", state: "pending" }),
    ...group("submit_findings", "f", { finding_ids: ["already-recorded"] }),
  ];
  const tools = new Set([
    "propose_edit",
    "submit_findings",
    "query_context",
    "read_scene",
  ]);
  for (let i = 0; i < 6; i++) {
    messages.push(
      ...group("query_context", `q${i}`, { catalog: [] }),
      ...group("read_scene", `r${i}`, {
        node_id: "scene",
        evidence_id: `e${i}`,
        revision: "a".repeat(64),
        content: "原稿",
      }),
    );
    const result = compressMessages(messages, 8000, true);
    assert.ok(result.report);
    messages = result.messages;
    assert.deepEqual(messages[0], request);
    const text = JSON.stringify(messages);
    assert.ok(text.includes("already-proposed"));
    assert.ok(text.includes("already-recorded"));
    assert.equal(
      messages.filter(
        (m) =>
          m.role === "user" && m.content.startsWith("[会話圧縮メモ・抜粋]"),
      ).length,
      1,
    );
    validateCheckpoint(
      checkpoint([...messages, answer("保存済みの案を確認する。")]),
      tools,
    );
  }
});

test("短い現在依頼でも二つの署名が容量を満たすとき、直近の完全な取得だけを残す", () => {
  const group = (name, id, size, body) => [
    {
      ...answer(""),
      content: [
        { type: "thinking", thinking: "", thinkingSignature: "s".repeat(size) },
        { type: "toolCall", id, name, arguments: {} },
      ],
      stopReason: "toolUse",
    },
    {
      role: "toolResult",
      toolCallId: id,
      toolName: name,
      content: [{ type: "text", text: JSON.stringify(body) }],
      isError: false,
      timestamp: 1,
    },
  ];
  const request = user(
    "僕の一人称と過去形を保持し、現在版で推敲案を提示する。",
  );
  const query = group("query_context", "map", 4000, { scope: "one-scene" });
  const read = group("read_scene", "read", 3500, {
    evidence_id: "current-evidence",
    node_id: "scene",
    revision: "a".repeat(64),
    range: { start: 0, end: 4 },
    content: "人工原稿",
  });
  const compacted = compressMessages([request, ...query, ...read], 6500, true);
  assert.equal(compacted.report.method, "tool-turns");
  assert.deepEqual(compacted.messages[0], request);
  assert.deepEqual(compacted.messages.slice(-2), read);
  assert.ok(!JSON.stringify(compacted.messages).includes('"id":"map"'));
  validateCheckpoint(
    checkpoint([...compacted.messages, answer("現在版の提案。")]),
    new Set(["query_context", "read_scene"]),
  );
  const proposal = group("propose_edit", "proposal", 3800, {
    id: "existing-proposal",
    state: "pending",
  });
  const afterProposal = compressMessages(
    [request, ...query, ...read, ...proposal],
    6500,
    true,
  );
  assert.deepEqual(afterProposal.messages[0], request);
  assert.deepEqual(afterProposal.messages.slice(-2), proposal);
  assert.ok(
    JSON.stringify(afterProposal.messages).includes("current-evidence"),
  );
  assert.ok(!JSON.stringify(afterProposal.messages).includes("人工原稿"));
  validateCheckpoint(
    checkpoint([...afterProposal.messages, answer("著者の承認を待つ。")]),
    new Set(["query_context", "read_scene", "propose_edit"]),
  );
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

test("同一依頼で本文を繰り返し取得しても、位置とツール対応を保持して古い本文だけを省略する", () => {
  const current = user("長編の離れた箇所を比較して。");
  const pairs = Array.from({ length: 4 }, (_, i) => [
    {
      ...answer(""),
      content: [
        {
          type: "toolCall",
          id: `call_${i}`,
          name: "read_scene",
          arguments: { node_id: "scene", start: i * 1000 },
        },
      ],
      stopReason: "toolUse",
    },
    {
      role: "toolResult",
      toolCallId: `call_${i}`,
      toolName: "read_scene",
      content: [
        {
          type: "text",
          text: JSON.stringify({
            node: { id: "scene" },
            revision: "a".repeat(64),
            range: { start: i * 1000, end: (i + 1) * 1000 },
            content: "以前の本文𠮷".repeat(200),
          }),
        },
      ],
      isError: false,
      timestamp: 1,
    },
  ]).flat();
  const result = compressMessages([current, ...pairs], 12500, true);
  assert.equal(result.report.method, "tool-excerpts");
  assert.deepEqual(result.messages[0], current);
  assert.deepEqual(result.messages.slice(-4), pairs.slice(-4));
  assert.equal(result.messages.length, 9);
  const omitted = JSON.parse(result.messages[2].content[0].text);
  assert.equal(omitted.tool_body_omitted, true);
  assert.deepEqual(omitted.range, { start: 0, end: 1000 });
  assert.match(omitted.note, /再取得/);
  validateCheckpoint(
    checkpoint([...result.messages, answer("比較結果。")]),
    new Set(["read_scene"]),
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

test("大きなプロバイダー署名も完了ツール群ごと整理し、残す呼出しの署名と現在の依頼を変更しない", () => {
  const request = user("現在の依頼はこのまま保持する。");
  const groups = Array.from({ length: 6 }, (_, i) => [
    {
      ...answer(""),
      content: [
        {
          type: "thinking",
          thinking: "",
          thinkingSignature: "signed-provider-data".repeat(170),
        },
        {
          type: "toolCall",
          id: `call_${i}`,
          name: "read_scene",
          arguments: { node_id: "scene", start: i * 1000 },
        },
      ],
      stopReason: "toolUse",
    },
    {
      role: "toolResult",
      toolCallId: `call_${i}`,
      toolName: "read_scene",
      content: [
        {
          type: "text",
          text: JSON.stringify({
            node: { id: "scene" },
            revision: "a".repeat(64),
            range: { start: i * 1000, end: i * 1000 + 500 },
            content: `古い本文${i}`.repeat(100),
          }),
        },
      ],
      isError: false,
      timestamp: 1,
    },
  ]).flat();
  const result = compressMessages([request, ...groups], 14000, true);
  assert.equal(result.report.method, "tool-turns");
  assert.deepEqual(result.messages[0], request);
  assert.deepEqual(result.messages.slice(-4), groups.slice(-4));
  assert.ok(!JSON.stringify(result.messages).includes("古い本文0"));
  assert.ok(result.report.after_bytes <= 14000);
  validateCheckpoint(
    checkpoint([...result.messages, answer("確認済みの回答。")]),
    new Set(["read_scene"]),
  );
});
