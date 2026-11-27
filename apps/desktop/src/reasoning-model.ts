import { openaiProvider } from "@earendil-works/pi-ai/providers/openai";
import { getSupportedThinkingLevels, type Model } from "@earendil-works/pi-ai";
import { reasoningEffortSchema } from "./reasoning-effort";
const catalog = openaiProvider().getModels();
// Local SDK registrations, not a query of the account's service entitlements.
export function openAIModelOptions() {
  return catalog.map(({ id, name, reasoning }) => ({ id, name, reasoning }));
}
export function connectionReasoning(
  provider: string,
  id: string,
): Pick<Model<any>, "reasoning" | "thinkingLevelMap"> {
  const known = catalog.find((model) => model.id === id);
  if (provider === "openai" || provider === "chatgpt") {
    if (known) return known;
    if (provider === "openai") return { reasoning: false };
    // These account aliases already required the family's Low baseline. Use
    // its complete SDK map too: offering Off/Minimal here would send a value
    // the recognized family does not support, and would hide XHigh/Max.
    const family = /^(gpt-6-astra|gpt-6\.1-sol)(?:$|-)/.exec(id)?.[1];
    const familyModel = family && catalog.find((model) => model.id === family);
    if (familyModel) return familyModel;
    // Other account-only models are not necessarily in the API catalog. Retain
    // the previous baseline and expose only the SDK's basic effort range.
    return { reasoning: true };
  }
  return { reasoning: provider === "local" || provider === "custom_api" };
}
export function reasoningOptions(provider: string, id: string) {
  const model = connectionReasoning(provider, id);
  return model.reasoning ? getSupportedThinkingLevels(model as Model<any>) : [];
}
export function resolveReasoningEffort(
  provider: string,
  id: string,
  value: unknown,
) {
  const requested = reasoningEffortSchema.parse(
    value === undefined ? "default" : value,
  );
  const options = reasoningOptions(provider, id);
  // Keep the legacy baseline for older settings and unsupported models. SDK
  // clamps off to the model's minimum where disabling reasoning is unavailable.
  return requested !== "default" && options.includes(requested)
    ? requested
    : "off";
}
