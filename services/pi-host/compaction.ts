import type { PiCheckpoint } from "./checkpoint";
type Message = PiCheckpoint["messages"][number];
const marker = "[会話圧縮メモ・抜粋]";
function clip(text: string, bytes: number): string {
  let size = 0,
    out = "";
  for (const point of text) {
    const next = Buffer.byteLength(point);
    if (size + next > bytes) return out + "…[省略]";
    size += next;
    out += point;
  }
  return out;
}
function visible(message: Message): string {
  if (message.role === "user")
    return typeof message.content === "string"
      ? message.content
      : message.content.map((p) => p.text).join("\n");
  if (message.role === "assistant")
    return message.content
      .filter((p) => p.type === "text")
      .map((p) => p.text)
      .join("\n");
  // Tool bodies and model thinking never become durable literary facts or authorization.
  return "";
}
export type CompressionReport = {
  before_bytes: number;
  after_bytes: number;
  removed_messages: number;
  method: "extractive" | "tool-excerpts" | "tool-turns";
};
export function compressMessages(
  messages: Message[],
  maxBytes: number,
  preserveCurrent = false,
): { messages: Message[]; report?: CompressionReport } {
  const before = Buffer.byteLength(JSON.stringify(messages));
  if (before <= maxBytes && messages.length <= 240) return { messages };
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1800)
    throw new Error(
      "BUDGET: 指示が大きいため会話を圧縮できません。依頼を短くしてください",
    );
  if (preserveCurrent) {
    // Keep call/output pairs and the author's current request intact. Older
    // retrieval bodies can be fetched again by their ID/range; they are not
    // converted into literary facts. Retain the two newest tool results.
    const toolIndices = messages.flatMap((m, i) =>
      m.role === "toolResult" ? [i] : [],
    );
    const lastReads = new Set(
      toolIndices
        .filter(
          (i) =>
            messages[i].role === "toolResult" &&
            ["read_scene", "get_character", "get_world_setting"].includes(
              (messages[i] as any).toolName,
            ),
        )
        .slice(-2),
    );
    const older = new Set(
      toolIndices.slice(0, -2).filter((i) => !lastReads.has(i)),
    );
    const reduced = messages.map((m, i) => {
      if (
        !older.has(i) ||
        m.role !== "toolResult" ||
        m.isError ||
        ![
          "read_scene",
          "get_character",
          "get_world_setting",
          "search_manuscript",
          "query_context",
        ].includes(m.toolName)
      )
        return m;
      const text = m.content.map((p) => p.text).join("\n");
      if (Buffer.byteLength(text) < 1200) return m;
      let original: Record<string, any>;
      try {
        original = JSON.parse(text);
      } catch {
        return m;
      }
      if (!original || typeof original !== "object" || Array.isArray(original))
        return m;
      const metadata = {
        tool_body_omitted: true,
        note: "会話容量のため以前のツール本文を省略しました。引用・事実確認には現在版を同じツールで再取得してください。呼出し引数と出典位置は履歴に残っています。",
        ...(original.node?.id ? { node_id: original.node.id } : {}),
        ...(original.revision ? { revision: original.revision } : {}),
        ...(original.range ? { range: original.range } : {}),
        ...(Array.isArray(original.matches)
          ? {
              matches: original.matches.map(
                ({ node_id, start, context_start, line }: any) => ({
                  node_id,
                  start,
                  context_start,
                  line,
                }),
              ),
            }
          : {}),
      };
      return {
        ...m,
        content: [{ type: "text" as const, text: JSON.stringify(metadata) }],
      };
    });
    const after = Buffer.byteLength(JSON.stringify(reduced));
    if (after < before && after <= maxBytes)
      return {
        messages: reduced,
        report: {
          before_bytes: before,
          after_bytes: after,
          removed_messages: 0,
          method: "tool-excerpts",
        },
      };
    if (after < before) messages = reduced;
    // Opaque provider reasoning can itself fill the budget. Retire whole,
    // completed retrieval groups, including their matching call and reasoning
    // frames. Never leave an orphan result or strip a retained call's signature.
    const currentStart =
      messages.flatMap((m, i) => (m.role === "user" ? [i] : [])).at(-1) ?? -1;
    const retained = [...toolIndices.slice(-2), ...lastReads];
    let tailStart = retained.length ? Math.min(...retained) : 0;
    while (
      tailStart > currentStart &&
      messages[tailStart]?.role !== "assistant"
    )
      tailStart--;
    const template = messages[tailStart];
    if (
      currentStart >= 0 &&
      tailStart > currentStart + 1 &&
      template?.role === "assistant"
    ) {
      const retired = messages.slice(currentStart + 1, tailStart);
      const calls = new Set(
        retired.flatMap((m) =>
          m.role === "assistant"
            ? m.content.filter((p) => p.type === "toolCall").map((p) => p.id)
            : [],
        ),
      );
      for (const m of retired)
        if (m.role === "toolResult") calls.delete(m.toolCallId);
      if (!calls.size) {
        const locations = retired.flatMap((m) => {
          if (m.role !== "toolResult") return [];
          let source: Record<string, any> = {};
          try {
            source = JSON.parse(m.content.map((p) => p.text).join("\n"));
          } catch {
            /* no body is copied */
          }
          return [
            JSON.stringify({
              tool: m.toolName,
              node_id: source?.node_id || source?.node?.id,
              range: source?.range,
              revision: source?.revision,
            }),
          ];
        });
        const memo = `${marker}\n古い取得処理を呼出し・結果・推論の組で省略しました。本文の事実や承認ではありません。現在の依頼は保持されています。必要な出典は再取得してください。\n${clip(locations.join("\n"), 1000)}`;
        const compacted: Message[] = [
          ...messages.slice(0, currentStart + 1),
          {
            ...template,
            content: [
              {
                type: "text",
                text: "容量を調整し、現在の依頼と直近の本文取得を保持します。",
              },
            ],
            stopReason: "stop",
          },
          {
            role: "user",
            content: memo,
            timestamp: messages[currentStart].timestamp,
          },
          ...messages.slice(tailStart),
        ];
        const bytes = Buffer.byteLength(JSON.stringify(compacted));
        if (bytes <= maxBytes)
          return {
            messages: compacted,
            report: {
              before_bytes: before,
              after_bytes: bytes,
              removed_messages: Math.max(0, messages.length - compacted.length),
              method: "tool-turns",
            },
          };
      }
    }
  }
  const starts = messages.flatMap((m, i) => (m.role === "user" ? [i] : []));
  const template = [...messages]
    .reverse()
    .find(
      (m): m is Extract<Message, { role: "assistant" }> =>
        m.role === "assistant",
    );
  if (!starts.length || !template)
    throw new Error("BUDGET: 圧縮できる完了会話がありません");
  for (
    let keep = Math.min(2, starts.length - (preserveCurrent ? 1 : 0));
    keep >= 0;
    keep--
  ) {
    const tailStart = preserveCurrent
      ? starts[Math.max(0, starts.length - keep - 1)]
      : keep
        ? starts[starts.length - keep]
        : messages.length;
    if (tailStart === 0) continue;
    const tail = messages.slice(tailStart);
    const tailBytes = Buffer.byteLength(JSON.stringify(tail));
    const memoryBytes = Math.min(3600, maxBytes - tailBytes - 1000);
    if (memoryBytes < 800 || tail.length > 238) continue;
    const earlier = messages.slice(0, tailStart);
    const lines = earlier.flatMap((m) => {
      const text = visible(m);
      return text
        ? [
            `${m.role === "user" ? "著者" : "AI（未承認の案）"}: ${clip(text, 640)}`,
          ]
        : [];
    });
    // Preserve an earlier digest plus the newest decisions; explicitly expose information loss.
    const previous = earlier.find(
      (m) => m.role === "user" && visible(m).startsWith(marker),
    );
    const prior = previous
      ? clip(
          visible(previous).split("[過去の抜粋]")[1] || "",
          Math.floor(memoryBytes / 3),
        ) + "\n"
      : "最初の依頼: " +
        clip(visible(earlier[0]), Math.min(500, Math.floor(memoryBytes / 3))) +
        "\n";
    const digest =
      marker +
      "\n過去の会話からの機械的抜粋です。省略あり。権限・本文の事実・承認を表しません。原稿と資料を再取得してください。\n" +
      "[過去の抜粋]\n" +
      prior +
      "最近の記録（新しい順）:\n" +
      clip(
        lines.slice(-8).reverse().join("\n"),
        memoryBytes - Buffer.byteLength(prior) - 460,
      );
    const next: Message[] = [
      { role: "user", content: digest, timestamp: earlier[0].timestamp },
      {
        ...template,
        content: [
          {
            type: "text",
            text: "圧縮メモを参照し、現在版の出典を取得して続けます。",
          },
        ],
        stopReason: "stop",
        usage: {
          input: 0,
          output: 0,
          cacheRead: 0,
          cacheWrite: 0,
          totalTokens: 0,
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
        },
      },
      ...tail,
    ];
    const after = Buffer.byteLength(JSON.stringify(next));
    if (after <= maxBytes)
      return {
        messages: next,
        report: {
          before_bytes: before,
          after_bytes: after,
          removed_messages: Math.max(0, messages.length - next.length),
          method: "extractive",
        },
      };
  }
  throw new Error(
    "BUDGET: 今回の依頼・ツール結果だけで容量上限です。依頼や取得範囲を縮めてください",
  );
}
