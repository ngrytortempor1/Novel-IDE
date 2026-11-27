import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import jsYaml from "js-yaml";

export const DSH_API_PROTOCOLS = [
  "openai-completions",
  "openai-responses",
  "anthropic-messages",
  "google-generative-ai",
  "mistral-conversations",
] as const;

export type DshApiProtocol = (typeof DSH_API_PROTOCOLS)[number];

export const DSH_API_PROTOCOL_LABELS: Record<DshApiProtocol, string> = {
  "openai-completions": "OpenAI Chat Completions 互換 (DeepSeek / OpenRouter / Ollama 等)",
  "openai-responses": "OpenAI Responses API (responses)",
  "anthropic-messages": "Anthropic Messages API (Claude 等)",
  "google-generative-ai": "Google Gemini Generative AI API (gemini)",
  "mistral-conversations": "Mistral Conversations / Proxy 互換 (Mistral / GLM-5.3 / DS V4.1 Flash 等)",
};

export type DshCatalogEntry = {
  displayName: string;
  api: DshApiProtocol;
  baseUrl: string;
  apiKeyEnv?: string;
};

/**
 * Built-in provider route catalog mirrored from DSH `@deepseek-ai/dsh-llm-pi-ai`
 * (`provider-data.generated.ts` + `@earendil-works/pi-ai/providers/all`).
 */
export const DSH_PROVIDER_CATALOG: Record<string, DshCatalogEntry> = {
  mistral: {
    displayName: "Mistral",
    api: "mistral-conversations",
    baseUrl: "https://api.mistral.ai",
    apiKeyEnv: "MISTRAL_API_KEY",
  },
  deepseek: {
    displayName: "DeepSeek",
    api: "openai-completions",
    baseUrl: "https://api.deepseek.com/v1",
    apiKeyEnv: "DEEPSEEK_API_KEY",
  },
  anthropic: {
    displayName: "Anthropic",
    api: "anthropic-messages",
    baseUrl: "https://api.anthropic.com",
    apiKeyEnv: "ANTHROPIC_API_KEY",
  },
  google: {
    displayName: "Google Gemini",
    api: "google-generative-ai",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta",
    apiKeyEnv: "GEMINI_API_KEY",
  },
  openai: {
    displayName: "OpenAI",
    api: "openai-responses",
    baseUrl: "https://api.openai.com/v1",
    apiKeyEnv: "OPENAI_API_KEY",
  },
  openrouter: {
    displayName: "OpenRouter",
    api: "openai-completions",
    baseUrl: "https://openrouter.ai/api/v1",
    apiKeyEnv: "OPENROUTER_API_KEY",
  },
  zai: {
    displayName: "Z.AI (GLM Coding)",
    api: "openai-completions",
    baseUrl: "https://api.z.ai/api/coding/paas/v4",
    apiKeyEnv: "ZAI_API_KEY",
  },
  "zai-coding-cn": {
    displayName: "Z.AI CN",
    api: "openai-completions",
    baseUrl: "https://open.bigmodel.cn/api/coding/paas/v4",
    apiKeyEnv: "ZAI_API_KEY",
  },
  xai: {
    displayName: "xAI (Grok)",
    api: "openai-completions",
    baseUrl: "https://api.x.ai/v1",
    apiKeyEnv: "XAI_API_KEY",
  },
  groq: {
    displayName: "Groq",
    api: "openai-completions",
    baseUrl: "https://api.groq.com/openai/v1",
    apiKeyEnv: "GROQ_API_KEY",
  },
  moonshotai: {
    displayName: "Moonshot AI",
    api: "openai-completions",
    baseUrl: "https://api.moonshot.ai/v1",
    apiKeyEnv: "MOONSHOT_API_KEY",
  },
  "kimi-coding": {
    displayName: "Kimi Coding",
    api: "anthropic-messages",
    baseUrl: "https://api.kimi.com/coding",
    apiKeyEnv: "KIMI_API_KEY",
  },
  minimax: {
    displayName: "MiniMax",
    api: "anthropic-messages",
    baseUrl: "https://api.minimax.io/anthropic",
    apiKeyEnv: "MINIMAX_API_KEY",
  },
  "qwen-token-plan": {
    displayName: "Qwen Token Plan",
    api: "openai-completions",
    baseUrl: "https://token-plan.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1",
    apiKeyEnv: "DASHSCOPE_API_KEY",
  },
  together: {
    displayName: "Together AI",
    api: "openai-completions",
    baseUrl: "https://api.together.ai/v1",
    apiKeyEnv: "TOGETHER_API_KEY",
  },
  fireworks: {
    displayName: "Fireworks AI",
    api: "openai-completions",
    baseUrl: "https://api.fireworks.ai/inference/v1",
    apiKeyEnv: "FIREWORKS_API_KEY",
  },
  cerebras: {
    displayName: "Cerebras",
    api: "openai-completions",
    baseUrl: "https://api.cerebras.ai/v1",
    apiKeyEnv: "CEREBRAS_API_KEY",
  },
  nvidia: {
    displayName: "NVIDIA NIM",
    api: "openai-completions",
    baseUrl: "https://integrate.api.nvidia.com/v1",
    apiKeyEnv: "NVIDIA_API_KEY",
  },
  huggingface: {
    displayName: "Hugging Face Router",
    api: "openai-completions",
    baseUrl: "https://router.huggingface.co/v1",
    apiKeyEnv: "HF_TOKEN",
  },
};

export type ApiProfile = {
  id: string;
  name: string;
  api: DshApiProtocol;
  baseUrl: string;
  model: string;
  providerRoute?: string;
  apiKeyEnv?: string;
  source?: "manual" | "dsh-auto";
  headers?: Record<string, string>;
  contextWindow?: number;
  maxTokens?: number;
  reasoning?: boolean;
};

export type ApiProfileState = {
  schema_version: 1;
  activeId: string;
  profiles: ApiProfile[];
};

export type DshProviderPreset = Omit<ApiProfile, "id"> & {
  presetId: string;
  description: string;
  requiresKey: boolean;
};

export const DSH_PROVIDER_PRESETS: DshProviderPreset[] = [
  {
    presetId: "deepseek-v4-flash-mistral",
    name: "DeepSeek V4.1 Flash (Mistral Route)",
    api: "mistral-conversations",
    baseUrl: "https://api.mistral.ai",
    model: "deepseek-v4-1-flash-1017",
    providerRoute: "mistral",
    apiKeyEnv: "MISTRAL_API_KEY",
    contextWindow: 1000000,
    maxTokens: 256000,
    reasoning: true,
    description: "DSH 互換 Mistral 経由 DeepSeek V4.1 Flash (MISTRAL_API_KEY 自動解決)",
    requiresKey: true,
  },
  {
    presetId: "glm-5-3-mistral",
    name: "GLM-5.3 (Mistral Route)",
    api: "mistral-conversations",
    baseUrl: "https://api.mistral.ai",
    model: "zai-glm-5-3",
    providerRoute: "mistral",
    apiKeyEnv: "MISTRAL_API_KEY",
    contextWindow: 1048576,
    maxTokens: 131072,
    reasoning: true,
    description: "DSH 互換 Mistral 経由 GLM-5.3 (MISTRAL_API_KEY 自動解決)",
    requiresKey: true,
  },
  {
    presetId: "deepseek",
    name: "DeepSeek Chat",
    api: "openai-completions",
    baseUrl: "https://api.deepseek.com/v1",
    model: "deepseek-chat",
    providerRoute: "deepseek",
    apiKeyEnv: "DEEPSEEK_API_KEY",
    contextWindow: 128000,
    maxTokens: 8192,
    reasoning: false,
    description: "DeepSeek 公式 API (DEEPSEEK_API_KEY)",
    requiresKey: true,
  },
  {
    presetId: "deepseek-reasoner",
    name: "DeepSeek Reasoner",
    api: "openai-completions",
    baseUrl: "https://api.deepseek.com/v1",
    model: "deepseek-reasoner",
    providerRoute: "deepseek",
    apiKeyEnv: "DEEPSEEK_API_KEY",
    contextWindow: 128000,
    maxTokens: 8192,
    reasoning: true,
    description: "DeepSeek 推論モデル (DEEPSEEK_API_KEY)",
    requiresKey: true,
  },
  {
    presetId: "mistral",
    name: "Mistral / Devstral 2",
    api: "mistral-conversations",
    baseUrl: "https://api.mistral.ai",
    model: "devstral-medium-latest",
    providerRoute: "mistral",
    apiKeyEnv: "MISTRAL_API_KEY",
    contextWindow: 262144,
    maxTokens: 262144,
    reasoning: false,
    description: "Mistral API (codestral-latest / devstral 等 · MISTRAL_API_KEY)",
    requiresKey: true,
  },
  {
    presetId: "anthropic",
    name: "Anthropic Claude",
    api: "anthropic-messages",
    baseUrl: "https://api.anthropic.com",
    model: "claude-sonnet-4-20250514",
    providerRoute: "anthropic",
    apiKeyEnv: "ANTHROPIC_API_KEY",
    contextWindow: 200000,
    maxTokens: 8192,
    reasoning: true,
    description: "Anthropic Messages API (ANTHROPIC_API_KEY)",
    requiresKey: true,
  },
  {
    presetId: "google",
    name: "Google Gemini",
    api: "google-generative-ai",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta",
    model: "gemini-2.5-pro",
    providerRoute: "google",
    apiKeyEnv: "GEMINI_API_KEY",
    contextWindow: 1000000,
    maxTokens: 8192,
    reasoning: true,
    description: "Google Gemini API (GEMINI_API_KEY)",
    requiresKey: true,
  },
  {
    presetId: "openrouter",
    name: "OpenRouter",
    api: "openai-completions",
    baseUrl: "https://openrouter.ai/api/v1",
    model: "deepseek/deepseek-chat",
    providerRoute: "openrouter",
    apiKeyEnv: "OPENROUTER_API_KEY",
    contextWindow: 128000,
    maxTokens: 8192,
    reasoning: false,
    description: "OpenRouter 統合エンドポイント (OPENROUTER_API_KEY)",
    requiresKey: true,
  },
  {
    presetId: "openai-responses",
    name: "OpenAI Responses API",
    api: "openai-responses",
    baseUrl: "https://api.openai.com/v1",
    model: "gpt-4.1-mini",
    providerRoute: "openai",
    apiKeyEnv: "OPENAI_API_KEY",
    contextWindow: 128000,
    maxTokens: 8192,
    reasoning: false,
    description: "OpenAI 新世代 Responses API 形式 (OPENAI_API_KEY)",
    requiresKey: true,
  },
  {
    presetId: "ollama",
    name: "Ollama / ローカル互換",
    api: "openai-completions",
    baseUrl: "http://127.0.0.1:11434/v1",
    model: "qwen2.5:14b",
    contextWindow: 32768,
    maxTokens: 4096,
    reasoning: false,
    description: "ローカル OpenAI 互換サーバー (APIキー任意)",
    requiresKey: false,
  },
];

const HEADER_KEY_RE = /^[A-Za-z0-9-]{1,64}$/;
const ENV_REF_RE = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;

export function defaultApiProfileState(): ApiProfileState {
  return {
    schema_version: 1,
    activeId: "",
    profiles: [],
  };
}

export function validateApiBaseUrl(raw: unknown): string {
  if (typeof raw !== "string" || !raw.trim() || raw.length > 2048) {
    throw new Error("SCHEMA: Base URL を入力してください");
  }
  let parsed: URL;
  try {
    parsed = new URL(raw.trim());
  } catch {
    throw new Error("SCHEMA: Base URL の形式が不正です");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("NETWORK: Base URL は http:// または https:// のみ対応しています");
  }
  if (parsed.username || parsed.password) {
    throw new Error("NETWORK: URLに認証情報を含めず、APIキー設定またはヘッダーで指定してください");
  }
  return parsed.href.replace(/\/+$/, "");
}

export function isLoopbackApiUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname);
  } catch {
    return false;
  }
}

export function normalizeApiProfile(raw: unknown): ApiProfile {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("SCHEMA: APIプロファイル設定が不正です");
  }
  const obj = raw as Record<string, unknown>;
  const id =
    typeof obj.id === "string" && obj.id.trim()
      ? obj.id.trim().slice(0, 80)
      : `api:${randomUUID()}`;
  const name = typeof obj.name === "string" ? obj.name.trim() : "";
  if (!name || name.length > 100) {
    throw new Error("SCHEMA: プロファイル名は1〜100文字で入力してください");
  }
  const api = DSH_API_PROTOCOLS.includes(obj.api as DshApiProtocol)
    ? (obj.api as DshApiProtocol)
    : null;
  if (!api) {
    throw new Error(
      `SCHEMA: API形式は ${DSH_API_PROTOCOLS.join(" / ")} のいずれかを指定してください`,
    );
  }
  const baseUrl = validateApiBaseUrl(obj.baseUrl);
  const model = typeof obj.model === "string" ? obj.model.trim() : "";
  if (!model || model.length > 200 || /[\r\n\0]/.test(model)) {
    throw new Error("SCHEMA: モデルIDは1〜200文字で入力してください");
  }
  const providerRoute =
    typeof obj.providerRoute === "string" && obj.providerRoute.trim()
      ? obj.providerRoute.trim().slice(0, 64)
      : undefined;
  const apiKeyEnv =
    typeof obj.apiKeyEnv === "string" && ENV_REF_RE.test(obj.apiKeyEnv.trim())
      ? obj.apiKeyEnv.trim()
      : undefined;
  const source: "manual" | "dsh-auto" | undefined =
    obj.source === "dsh-auto" ? "dsh-auto" : obj.source === "manual" ? "manual" : undefined;

  const headers: Record<string, string> = {};
  if (obj.headers && typeof obj.headers === "object" && !Array.isArray(obj.headers)) {
    for (const [k, v] of Object.entries(obj.headers as Record<string, unknown>).slice(0, 24)) {
      if (
        HEADER_KEY_RE.test(k) &&
        typeof v === "string" &&
        v.length <= 4096 &&
        !/[\r\n\0]/.test(v)
      ) {
        headers[k] = v;
      }
    }
  }
  const contextWindow =
    typeof obj.contextWindow === "number" && Number.isFinite(obj.contextWindow)
      ? Math.max(2048, Math.min(4_000_000, Math.round(obj.contextWindow)))
      : 128000;
  const maxTokens =
    typeof obj.maxTokens === "number" && Number.isFinite(obj.maxTokens)
      ? Math.max(256, Math.min(1_000_000, Math.round(obj.maxTokens)))
      : 8192;
  const reasoning = Boolean(obj.reasoning);

  // Never store apiKey / key / token inside the serialized profile object.
  return {
    id,
    name,
    api,
    baseUrl,
    model,
    ...(providerRoute ? { providerRoute } : {}),
    ...(apiKeyEnv ? { apiKeyEnv } : {}),
    ...(source ? { source } : {}),
    ...(Object.keys(headers).length ? { headers } : {}),
    contextWindow,
    maxTokens,
    reasoning,
  };
}

export function normalizeApiProfileState(raw: unknown): ApiProfileState {
  const fallback = defaultApiProfileState();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return fallback;
  const obj = raw as Record<string, unknown>;
  const profiles: ApiProfile[] = [];
  const seen = new Set<string>();
  if (Array.isArray(obj.profiles)) {
    for (const item of obj.profiles.slice(0, 128)) {
      try {
        const normalized = normalizeApiProfile(item);
        if (!seen.has(normalized.id)) {
          seen.add(normalized.id);
          profiles.push(normalized);
        }
      } catch {
        // Ignore corrupt rows
      }
    }
  }
  const activeId =
    typeof obj.activeId === "string" && seen.has(obj.activeId)
      ? obj.activeId
      : profiles[0]?.id || "";
  return { schema_version: 1, activeId, profiles };
}

export class ApiProfileRegistry {
  private state: ApiProfileState;

  constructor(private filePath: string) {
    this.state = this.load();
  }

  private load(): ApiProfileState {
    try {
      if (!fs.existsSync(this.filePath)) return defaultApiProfileState();
      const parsed = JSON.parse(fs.readFileSync(this.filePath, "utf8"));
      return normalizeApiProfileState(parsed);
    } catch {
      return defaultApiProfileState();
    }
  }

  private persist() {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.${randomUUID()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2) + "\n", "utf8");
    fs.renameSync(tmp, this.filePath);
  }

  getState(): ApiProfileState {
    return {
      schema_version: 1,
      activeId: this.state.activeId,
      profiles: this.state.profiles.map((p) => ({
        ...p,
        ...(p.headers ? { headers: { ...p.headers } } : {}),
      })),
    };
  }

  getActive(): ApiProfile | null {
    if (!this.state.activeId) return this.state.profiles[0] || null;
    return (
      this.state.profiles.find((p) => p.id === this.state.activeId) ||
      this.state.profiles[0] ||
      null
    );
  }

  getById(id?: string): ApiProfile | null {
    if (!id) return null;
    return this.state.profiles.find((p) => p.id === id) || null;
  }

  save(input: unknown): ApiProfile {
    const profile = normalizeApiProfile(input);
    const idx = this.state.profiles.findIndex((p) => p.id === profile.id);
    if (idx >= 0) {
      this.state.profiles[idx] = profile;
    } else {
      if (this.state.profiles.length >= 128) {
        throw new Error("LIMIT: APIプロファイルは128件まで登録できます");
      }
      this.state.profiles.push(profile);
    }
    if (!this.state.activeId) {
      this.state.activeId = profile.id;
    }
    this.persist();
    return profile;
  }

  /**
   * Synchronize profiles imported from DSH `cordis.patch.yml` without touching
   * user-created manual profiles. Optionally selects the DSH default model when
   * no active profile has been chosen yet.
   */
  syncFromDsh(
    entries: Array<Omit<ApiProfile, "id">>,
    defaultModel?: { provider?: string; model?: string } | null,
  ): { syncedCount: number; state: ApiProfileState } {
    if (!entries.length) return { syncedCount: 0, state: this.getState() };
    const manual = this.state.profiles.filter((p) => p.source !== "dsh-auto");
    const manualIds = new Set(manual.map((p) => p.id));
    const synced: ApiProfile[] = [];

    for (const rawEntry of entries.slice(0, 96)) {
      const route = (rawEntry.providerRoute || "custom")
        .replace(/[^a-zA-Z0-9._-]/g, "_")
        .slice(0, 24);
      const modelSlug = rawEntry.model
        .replace(/[^a-zA-Z0-9._-]/g, "_")
        .slice(0, 48);
      const deterministicId = `dsh:${route}:${modelSlug}`;
      if (manualIds.has(deterministicId)) continue;
      try {
        synced.push(
          normalizeApiProfile({
            ...rawEntry,
            id: deterministicId,
            source: "dsh-auto",
          }),
        );
      } catch {
        // Ignore malformed entry
      }
    }

    this.state.profiles = [...synced, ...manual].slice(0, 128);
    if (
      !this.state.activeId ||
      !this.state.profiles.some((p) => p.id === this.state.activeId)
    ) {
      let preferredId = "";
      if (defaultModel?.model) {
        const hit = synced.find(
          (p) =>
            p.model === defaultModel.model &&
            (!defaultModel.provider || p.providerRoute === defaultModel.provider),
        );
        if (hit) preferredId = hit.id;
      }
      this.state.activeId = preferredId || this.state.profiles[0]?.id || "";
    }
    this.persist();
    return { syncedCount: synced.length, state: this.getState() };
  }

  delete(id: string): ApiProfileState {
    this.state.profiles = this.state.profiles.filter((p) => p.id !== id);
    if (this.state.activeId === id) {
      this.state.activeId = this.state.profiles[0]?.id || "";
    }
    this.persist();
    return this.getState();
  }

  select(id: string): ApiProfileState {
    if (id && !this.state.profiles.some((p) => p.id === id)) {
      throw new Error("NOT_FOUND: 指定したAPIプロファイルが見つかりません");
    }
    this.state.activeId = id;
    this.persist();
    return this.getState();
  }
}

function collectProviderBlock(
  route: string,
  block: Record<string, unknown>,
  out: Array<Omit<ApiProfile, "id">>,
) {
  const catalog = DSH_PROVIDER_CATALOG[route];
  const rawApi = typeof block.api === "string" ? block.api.trim() : "";
  const resolvedApi = DSH_API_PROTOCOLS.includes(rawApi as DshApiProtocol)
    ? (rawApi as DshApiProtocol)
    : catalog?.api || "openai-completions";

  const rawBaseUrl =
    typeof block.baseUrl === "string"
      ? block.baseUrl
      : typeof block.base_url === "string"
        ? block.base_url
        : typeof block.endpoint === "string"
          ? block.endpoint
          : catalog?.baseUrl;

  if (!rawBaseUrl) return;
  let cleanUrl = "";
  try {
    cleanUrl = validateApiBaseUrl(rawBaseUrl);
  } catch {
    return;
  }

  const rawApiKeyEnv =
    typeof block.apiKeyEnv === "string" && ENV_REF_RE.test(block.apiKeyEnv.trim())
      ? block.apiKeyEnv.trim()
      : catalog?.apiKeyEnv;

  const routeReasoning = Boolean(block.reasoning);
  const modelsList: Array<Record<string, unknown>> = [];

  if (Array.isArray(block.models)) {
    for (const item of block.models) {
      if (typeof item === "string" && item.trim()) {
        modelsList.push({ id: item.trim() });
      } else if (item && typeof item === "object" && !Array.isArray(item)) {
        modelsList.push(item as Record<string, unknown>);
      }
    }
  } else if (typeof block.model === "string" && block.model.trim()) {
    modelsList.push({ id: block.model.trim() });
  }

  for (const m of modelsList) {
    const id = typeof m.id === "string" ? m.id.trim() : "";
    if (!id) continue;
    const displayModelName = typeof m.name === "string" ? m.name.trim() : "";
    const hasReasoningEfforts =
      m.reasoningEfforts && typeof m.reasoningEfforts === "object";
    const ctxWin = Number(m.contextWindow);
    const maxTok = Number(m.maxTokens);
    const displayRoute = catalog?.displayName || route;

    out.push({
      name: displayModelName
        ? `${displayModelName} (${displayRoute})`
        : `${route} (${id})`,
      api: resolvedApi,
      baseUrl: cleanUrl,
      model: id,
      providerRoute: route,
      ...(rawApiKeyEnv ? { apiKeyEnv: rawApiKeyEnv } : {}),
      source: "dsh-auto",
      ...(Number.isFinite(ctxWin) && ctxWin >= 2048 ? { contextWindow: ctxWin } : {}),
      ...(Number.isFinite(maxTok) && maxTok >= 256 ? { maxTokens: maxTok } : {}),
      reasoning: Boolean(m.reasoning ?? (hasReasoningEfforts || routeReasoning)),
    });
  }
}

/**
 * Extract non-secret provider/model entries from a DSH `cordis.patch.yml` file.
 * Supports both DSH desktop array patches (`- id: llm-pi-ai`) and nested maps.
 * Deliberately ignores any secret fields (`apiKey`, `token`, `secret`, etc.).
 */
export function parseDshCordisYaml(yamlText: string): Array<Omit<ApiProfile, "id">> {
  if (typeof yamlText !== "string" || !yamlText.trim()) return [];
  let doc: unknown;
  try {
    doc = jsYaml.load(yamlText);
  } catch {
    return [];
  }
  const results: Array<Omit<ApiProfile, "id">> = [];

  if (Array.isArray(doc)) {
    for (const entry of doc) {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
      const e = entry as Record<string, unknown>;
      const isLlmEntry =
        e.id === "llm-pi-ai" ||
        e.name === "@deepseek-ai/dsh-llm-pi-ai" ||
        (e.config &&
          typeof e.config === "object" &&
          !Array.isArray(e.config) &&
          "providers" in (e.config as Record<string, unknown>));
      if (!isLlmEntry) continue;
      const cfg = (e.config || {}) as Record<string, unknown>;
      const providers = cfg.providers;
      if (providers && typeof providers === "object" && !Array.isArray(providers)) {
        for (const [route, block] of Object.entries(providers as Record<string, unknown>)) {
          if (block && typeof block === "object" && !Array.isArray(block)) {
            collectProviderBlock(route, block as Record<string, unknown>, results);
          }
        }
      }
    }
    return results;
  }

  if (doc && typeof doc === "object") {
    const obj = doc as Record<string, unknown>;
    const providersNode =
      (obj.llm && typeof obj.llm === "object" && !Array.isArray(obj.llm)
        ? (obj.llm as Record<string, unknown>).providers
        : undefined) ?? obj.providers;
    if (providersNode && typeof providersNode === "object" && !Array.isArray(providersNode)) {
      for (const [route, block] of Object.entries(providersNode as Record<string, unknown>)) {
        if (block && typeof block === "object" && !Array.isArray(block)) {
          collectProviderBlock(route, block as Record<string, unknown>, results);
        }
      }
    } else {
      for (const [route, block] of Object.entries(obj)) {
        if (
          !["llm", "runtime", "agent", "tools", "defaults", "settings"].includes(route) &&
          block &&
          typeof block === "object" &&
          !Array.isArray(block)
        ) {
          collectProviderBlock(route, block as Record<string, unknown>, results);
        }
      }
    }
  }
  return results;
}

export function parseDshDefaultModel(
  yamlText: string,
): { provider?: string; model?: string; reasoningEffort?: string } | null {
  if (typeof yamlText !== "string" || !yamlText.trim()) return null;
  let doc: unknown;
  try {
    doc = jsYaml.load(yamlText);
  } catch {
    return null;
  }
  if (!Array.isArray(doc)) return null;
  for (const entry of doc) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const e = entry as Record<string, unknown>;
    if (
      e.id === "agent-default-model" ||
      e.name === "@deepseek-ai/dsh-agent-default-model"
    ) {
      const cfg = (e.config || {}) as Record<string, unknown>;
      return {
        ...(typeof cfg.provider === "string" ? { provider: cfg.provider } : {}),
        ...(typeof cfg.model === "string" ? { model: cfg.model } : {}),
        ...(typeof cfg.reasoningEffort === "string"
          ? { reasoningEffort: cfg.reasoningEffort }
          : {}),
      };
    }
  }
  return null;
}

export async function callDshProtocolOnce(
  profile: ApiProfile,
  apiKey: string,
  systemPrompt: string,
  userPrompt: string,
  opts: { maxTokens?: number; timeoutMs?: number } = {},
): Promise<string> {
  const timeoutMs = opts.timeoutMs ?? 60_000;
  const maxTokens = opts.maxTokens ?? profile.maxTokens ?? 4096;
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  const base = profile.baseUrl.replace(/\/+$/, "");

  const extractAnthropicText = (data: any): string => {
    if (typeof data?.content === "string") return data.content;
    if (Array.isArray(data?.content)) {
      return data.content
        .map((c: any) => (typeof c?.text === "string" ? c.text : ""))
        .join("");
    }
    return "";
  };

  try {
    let url = "";
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      ...profile.headers,
    };
    let body: Record<string, unknown> = {};

    if (profile.api === "openai-completions") {
      url = base.endsWith("/chat/completions") ? base : `${base}/chat/completions`;
      if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
      body = {
        model: profile.model,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        max_tokens: maxTokens,
      };
    } else if (profile.api === "mistral-conversations") {
      const root = base.replace(/\/v1$/i, "");
      url = base.endsWith("/chat/completions") ? base : `${root}/v1/chat/completions`;
      if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
      body = {
        model: profile.model,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        max_tokens: maxTokens,
      };
    } else if (profile.api === "openai-responses") {
      url = base.endsWith("/responses") ? base : `${base}/responses`;
      if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
      body = {
        model: profile.model,
        instructions: systemPrompt,
        input: userPrompt,
        max_output_tokens: maxTokens,
      };
    } else if (profile.api === "anthropic-messages") {
      const root = base.replace(/\/v1$/i, "");
      url = base.endsWith("/messages") ? base : `${root}/v1/messages`;
      if (apiKey) headers["x-api-key"] = apiKey;
      if (!headers["anthropic-version"]) {
        headers["anthropic-version"] = "2023-06-01";
      }
      body = {
        model: profile.model,
        system: systemPrompt,
        messages: [{ role: "user", content: userPrompt }],
        max_tokens: maxTokens,
      };
    } else {
      // google-generative-ai
      url = `${base}/models/${encodeURIComponent(profile.model)}:generateContent`;
      if (apiKey) headers["x-goog-api-key"] = apiKey;
      body = {
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: "user", parts: [{ text: userPrompt }] }],
        generationConfig: { maxOutputTokens: maxTokens },
      };
    }

    const res = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: ac.signal,
    });
    if (!res.ok) {
      const errBody = await res.text().catch(() => "");
      throw new Error(
        `NETWORK: ${profile.api} HTTP ${res.status} ${errBody.slice(0, 240)}`.trim(),
      );
    }

    const data: any = await res.json();
    if (profile.api === "openai-completions" || profile.api === "mistral-conversations") {
      return String(data?.choices?.[0]?.message?.content ?? "");
    }
    if (profile.api === "openai-responses") {
      if (typeof data?.output_text === "string") return data.output_text;
      if (Array.isArray(data?.output)) {
        return data.output
          .flatMap((item: any) =>
            Array.isArray(item?.content) ? item.content : [],
          )
          .map((part: any) => (typeof part?.text === "string" ? part.text : ""))
          .join("");
      }
      return "";
    }
    if (profile.api === "anthropic-messages") {
      return extractAnthropicText(data);
    }
    // google-generative-ai
    const parts = data?.candidates?.[0]?.content?.parts;
    if (Array.isArray(parts)) {
      return parts
        .map((p: any) => (typeof p?.text === "string" ? p.text : ""))
        .join("");
    }
    return "";
  } finally {
    clearTimeout(timer);
  }
}
