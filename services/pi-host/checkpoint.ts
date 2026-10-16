import { z } from "zod";
import type { JsonValue } from "@earendil-works/pi-ai";

const jsonValue: z.ZodType<JsonValue> = z.lazy(() =>
  z.union([
    z.null(),
    z.boolean(),
    z.number().finite(),
    z.string(),
    z.array(jsonValue),
    z.record(jsonValue),
  ]),
);

const identifier = z.string().min(1).max(256);
const content = z
  .array(
    z.discriminatedUnion("type", [
      z.object({ type: z.literal("text"), text: z.string().max(256 * 1024) }),
      z.object({
        type: z.literal("thinking"),
        thinking: z.string().max(64 * 1024),
        thinkingSignature: z.string().max(4096).optional(),
      }),
      z.object({
        type: z.literal("toolCall"),
        id: identifier,
        name: identifier,
        arguments: z.record(jsonValue),
      }),
    ]),
  )
  .max(64);
const usage = z.object({
  input: z.number().nonnegative(),
  output: z.number().nonnegative(),
  cacheRead: z.number().nonnegative(),
  cacheWrite: z.number().nonnegative(),
  totalTokens: z.number().nonnegative(),
  cost: z.object({
    input: z.number().nonnegative(),
    output: z.number().nonnegative(),
    cacheRead: z.number().nonnegative(),
    cacheWrite: z.number().nonnegative(),
    total: z.number().nonnegative(),
  }),
});
const message = z.discriminatedUnion("role", [
  z.object({
    role: z.literal("user"),
    content: z.union([
      z.string(),
      z.array(z.object({ type: z.literal("text"), text: z.string() })).max(64),
    ]),
    timestamp: z.number(),
  }),
  z.object({
    role: z.literal("assistant"),
    content,
    api: identifier,
    provider: identifier,
    model: identifier,
    usage,
    stopReason: z.enum(["stop", "length", "toolUse"]),
    timestamp: z.number(),
  }),
  z.object({
    role: z.literal("toolResult"),
    toolCallId: identifier,
    toolName: identifier,
    content: z
      .array(z.object({ type: z.literal("text"), text: z.string() }))
      .max(16),
    isError: z.boolean(),
    timestamp: z.number(),
  }),
]);
export const checkpointSchema = z.object({
  checkpoint_version: z.literal(1),
  id: z.string().uuid(),
  profile: z.enum(["author", "maintenance", "research"]),
  context_key: z.string().regex(/^[a-f0-9]{64}$/),
  messages: z.array(message).max(256),
});
export type PiCheckpoint = z.infer<typeof checkpointSchema>;
export function validateCheckpoint(
  data: unknown,
  tools?: Set<string>,
): PiCheckpoint {
  if (Buffer.byteLength(JSON.stringify(data)) > 1024 * 1024)
    throw new Error("BUDGET: 会話チェックポイントの容量上限です");
  const snapshot = checkpointSchema.parse(data);
  const waiting = new Map<string, string>();
  let previousRole = "";
  for (const m of snapshot.messages) {
    if (m.role !== "toolResult" && waiting.size)
      throw new Error("SCHEMA: 中断したツール呼出しを再開できません");
    if (m.role === "toolResult") {
      if (waiting.get(m.toolCallId) !== m.toolName)
        throw new Error("SCHEMA: 対応しないツール結果です");
      waiting.delete(m.toolCallId);
    } else if (m.role === "assistant") {
      if (!previousRole || previousRole === "assistant")
        throw new Error("SCHEMA: 会話の順序が不正です");
      for (const part of m.content) {
        if (part.type !== "toolCall") continue;
        if (waiting.has(part.id) || (tools && !tools.has(part.name)))
          throw new Error("SCHEMA: 未承認または重複したツールです");
        waiting.set(part.id, part.name);
      }
      // SDK steering can append another user message before the next assistant.
      // Pending tool calls are still rejected above, and completion still needs an assistant.
    } else if (previousRole && !["assistant", "user"].includes(previousRole))
      throw new Error("SCHEMA: 会話の順序が不正です");
    previousRole = m.role;
  }
  if (
    waiting.size ||
    (snapshot.messages.length && previousRole !== "assistant")
  )
    throw new Error("SCHEMA: 完了していない会話を自動再実行しません");
  return snapshot;
}
