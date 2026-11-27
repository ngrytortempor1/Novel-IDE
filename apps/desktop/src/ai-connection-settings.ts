export const aiProviders = ["mock", "local", "openai", "chatgpt", "custom_api"] as const;
export type AIProvider = (typeof aiProviders)[number];
export type AIConnectionSettings = {
  provider: AIProvider;
  models: Record<AIProvider, string>;
  endpoint: string;
};
export const defaultLocalEndpoint = "http://127.0.0.1:11434/v1";
export function defaultAIConnection(): AIConnectionSettings {
  return {
    provider: "mock",
    models: {
      mock: "mock",
      local: "gpt-4.1-mini",
      openai: "gpt-4.1-mini",
      chatgpt: "",
      custom_api: "",
    },
    endpoint: defaultLocalEndpoint,
  };
}
export function localEndpoint(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 2048) return;
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" ||
      !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
      url.username || url.password || url.hash || url.search) return;
    return url.href;
  } catch { return; }
}
/** Keep only non-secret preferences and replace invalid fields with safe defaults. */
export function normalizeAIConnection(value: unknown): AIConnectionSettings {
  const result = defaultAIConnection();
  if (!value || typeof value !== "object" || Array.isArray(value)) return result;
  const raw = value as Record<string, unknown>;
  if (aiProviders.includes(raw.provider as AIProvider)) result.provider = raw.provider as AIProvider;
  const models = raw.models && typeof raw.models === "object" && !Array.isArray(raw.models)
    ? raw.models as Record<string, unknown> : {};
  for (const provider of aiProviders) {
    const model = models[provider];
    if (typeof model === "string" && model.trim().length <= 200 &&
      !/[\u0000-\u001f\u007f]/.test(model) && (model.trim() || provider === "chatgpt" || provider === "custom_api"))
      result.models[provider] = model.trim();
  }
  result.endpoint = localEndpoint(raw.endpoint) || defaultLocalEndpoint;
  return result;
}
