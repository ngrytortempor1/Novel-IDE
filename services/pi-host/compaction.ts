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
  method: "extractive";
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
