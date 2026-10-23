import { z } from "zod";
export const reasoningEffortSchema = z.enum([
  "default",
  "off",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
]);
export type ReasoningEffort = z.infer<typeof reasoningEffortSchema>;
export const reasoningEffortLabels: Record<ReasoningEffort, string> = {
  default: "標準（モデルに合わせる）",
  off: "Off · 推論なし",
  minimal: "Minimal · 最小",
  low: "Low · 低",
  medium: "Medium · 中",
  high: "High · 高",
  xhigh: "XHigh · 非常に高",
  max: "Max · 最大",
};
export function normalizeReasoningEffort(value: unknown): ReasoningEffort {
  const result = reasoningEffortSchema.safeParse(value);
  return result.success ? result.data : "default";
}
