import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";

export const BUILTIN_PI_HARNESS_ID = "builtin:pi";

export type CustomHarnessKind = "cli" | "stdio" | "http";
export type CliPromptDelivery = "file" | "stdin" | "arg";
export type CliOutputMode = "vibe-streaming" | "json-lines" | "text";

export type CustomHarnessConfig = {
  id: string;
  name: string;
  kind: CustomHarnessKind;
  description?: string;
  // For kind === "stdio" | "cli"
  command?: string;
  args?: string[];
  cwd?: string;
  env?: Record<string, string>;
  // For kind === "cli"
  promptDelivery?: CliPromptDelivery;
  outputMode?: CliOutputMode;
  passHostEnv?: boolean;
  // For kind === "http"
  url?: string;
  headers?: Record<string, string>;
  timeoutMs?: number;
};

export type HarnessPreset = Omit<CustomHarnessConfig, "id"> & {
  presetId: string;
  cliName: string;
  badge: string;
};

export const HARNESS_PRESETS: HarnessPreset[] = [
  {
    presetId: "vibe-streaming",
    cliName: "vibe",
    badge: "Mistral Vibe (推奨)",
    name: "Mistral Vibe (自動承認・ストリーミング)",
    kind: "cli",
    description:
      "Mistral Vibe CLI を非対話モード (--output streaming) で実行し、応答をリアルタイム表示します。",
    command: "vibe",
    args: [
      "--prompt-file",
      "{{prompt_file}}",
      "--output",
      "streaming",
      "--auto-approve",
    ],
    cwd: "{{project_dir}}",
    promptDelivery: "file",
    outputMode: "vibe-streaming",
    passHostEnv: true,
    timeoutMs: 300_000,
  },
  {
    presetId: "vibe-text",
    cliName: "vibe",
    badge: "Mistral Vibe (シンプル)",
    name: "Mistral Vibe (テキスト出力)",
    kind: "cli",
    description:
      "Mistral Vibe CLI に標準入力でプロンプトを渡し、テキスト応答を受け取ります。",
    command: "vibe",
    args: ["-p", "--output", "text", "--auto-approve"],
    cwd: "{{project_dir}}",
    promptDelivery: "stdin",
    outputMode: "text",
    passHostEnv: true,
    timeoutMs: 300_000,
  },
  {
    presetId: "claude-cli",
    cliName: "claude",
    badge: "Claude Code",
    name: "Claude Code CLI",
    kind: "cli",
    description: "Anthropic Claude Code CLI (-p) に標準入力で指示を渡します。",
    command: "claude",
    args: ["-p", "--output-format", "text"],
    cwd: "{{project_dir}}",
    promptDelivery: "stdin",
    outputMode: "text",
    passHostEnv: true,
    timeoutMs: 300_000,
  },
  {
    presetId: "codex-cli",
    cliName: "codex",
    badge: "Codex CLI",
    name: "Codex CLI (非対話 exec)",
    kind: "cli",
    description: "OpenAI Codex CLI (codex exec -) を作品フォルダで実行します。",
    command: "codex",
    args: ["exec", "-"],
    cwd: "{{project_dir}}",
    promptDelivery: "stdin",
    outputMode: "text",
    passHostEnv: true,
    timeoutMs: 300_000,
  },
  {
    presetId: "generic-cli",
    cliName: "python",
    badge: "自作CLI",
    name: "汎用 CLI スクリプト (標準入出力)",
    kind: "cli",
    description:
      "Python / Node / 任意のCLIに標準入力でプロンプトを渡し、標準出力をそのまま表示します。",
    command: "python",
    args: ["my_agent.py"],
    cwd: "{{project_dir}}",
    promptDelivery: "stdin",
    outputMode: "text",
    passHostEnv: true,
    timeoutMs: 120_000,
  },
];

export type HarnessRegistryState = {
  schema_version: 1;
  activeId: string;
  harnesses: CustomHarnessConfig[];
};

const ENV_KEY_RE = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
const HEADER_KEY_RE = /^[A-Za-z0-9-]{1,64}$/;
const PROMPT_DELIVERIES = new Set<CliPromptDelivery>(["file", "stdin", "arg"]);
const OUTPUT_MODES = new Set<CliOutputMode>(["vibe-streaming", "json-lines", "text"]);

export function defaultHarnessState(): HarnessRegistryState {
  return {
    schema_version: 1,
    activeId: BUILTIN_PI_HARNESS_ID,
    harnesses: [],
  };
}

export function validateHarnessUrl(raw: unknown): string {
  if (typeof raw !== "string" || !raw.trim() || raw.length > 2048) {
    throw new Error("SCHEMA: ハーネスURLを入力してください");
  }
  let parsed: URL;
  try {
    parsed = new URL(raw.trim());
  } catch {
    throw new Error("SCHEMA: ハーネスURLの形式が不正です");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("NETWORK: ハーネスURLは http:// または https:// のみ対応しています");
  }
  if (parsed.username || parsed.password) {
    throw new Error("NETWORK: URLにユーザー名やパスワードを含めず、ヘッダーで指定してください");
  }
  return parsed.href;
}

export function normalizeHarnessConfig(raw: unknown): CustomHarnessConfig {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("SCHEMA: ハーネス設定が不正です");
  }
  const obj = raw as Record<string, unknown>;
  const id =
    typeof obj.id === "string" && obj.id.trim() && obj.id !== BUILTIN_PI_HARNESS_ID
      ? obj.id.trim().slice(0, 80)
      : `custom:${randomUUID()}`;
  const name = typeof obj.name === "string" ? obj.name.trim() : "";
  if (!name || name.length > 100) {
    throw new Error("SCHEMA: ハーネス名は1〜100文字で入力してください");
  }
  const kind: CustomHarnessKind | null =
    obj.kind === "http"
      ? "http"
      : obj.kind === "stdio"
        ? "stdio"
        : obj.kind === "cli"
          ? "cli"
          : null;
  if (!kind) {
    throw new Error("SCHEMA: ハーネス種別は cli / stdio / http のいずれかを指定してください");
  }
  const description =
    typeof obj.description === "string" ? obj.description.trim().slice(0, 300) : "";

  const timeoutMs =
    typeof obj.timeoutMs === "number" && Number.isFinite(obj.timeoutMs)
      ? Math.max(5_000, Math.min(600_000, Math.round(obj.timeoutMs)))
      : 120_000;

  if (kind === "stdio" || kind === "cli") {
    const command = typeof obj.command === "string" ? obj.command.trim() : "";
    if (!command || command.length > 512 || /[\r\n\0]/.test(command)) {
      throw new Error("SCHEMA: 実行コマンドを入力してください");
    }
    const args = Array.isArray(obj.args)
      ? obj.args
          .filter((a): a is string => typeof a === "string")
          .map((a) => a.slice(0, 1024))
          .slice(0, 64)
      : [];
    const cwd =
      typeof obj.cwd === "string" && obj.cwd.trim() && !/[\r\n\0]/.test(obj.cwd)
        ? obj.cwd.trim().slice(0, 512)
        : undefined;
    const env: Record<string, string> = {};
    if (obj.env && typeof obj.env === "object" && !Array.isArray(obj.env)) {
      for (const [k, v] of Object.entries(obj.env as Record<string, unknown>).slice(0, 32)) {
        if (ENV_KEY_RE.test(k) && typeof v === "string" && v.length <= 2048) {
          env[k] = v;
        }
      }
    }
    if (kind === "stdio") {
      return { id, name, kind, description, command, args, cwd, env, timeoutMs };
    }
    const promptDelivery: CliPromptDelivery = PROMPT_DELIVERIES.has(
      obj.promptDelivery as CliPromptDelivery,
    )
      ? (obj.promptDelivery as CliPromptDelivery)
      : "file";
    const outputMode: CliOutputMode = OUTPUT_MODES.has(
      obj.outputMode as CliOutputMode,
    )
      ? (obj.outputMode as CliOutputMode)
      : "text";
    const passHostEnv = obj.passHostEnv !== false;
    return {
      id,
      name,
      kind,
      description,
      command,
      args,
      cwd,
      env,
      promptDelivery,
      outputMode,
      passHostEnv,
      timeoutMs,
    };
  }

  const url = validateHarnessUrl(obj.url);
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
  return { id, name, kind, description, url, headers, timeoutMs };
}

export function normalizeHarnessState(raw: unknown): HarnessRegistryState {
  const fallback = defaultHarnessState();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return fallback;
  const obj = raw as Record<string, unknown>;
  const harnesses: CustomHarnessConfig[] = [];
  const seen = new Set<string>();
  if (Array.isArray(obj.harnesses)) {
    for (const item of obj.harnesses.slice(0, 32)) {
      try {
        const normalized = normalizeHarnessConfig(item);
        if (!seen.has(normalized.id)) {
          seen.add(normalized.id);
          harnesses.push(normalized);
        }
      } catch {
        // Skip corrupt entries rather than breaking startup
      }
    }
  }
  const activeId =
    typeof obj.activeId === "string" &&
    (obj.activeId === BUILTIN_PI_HARNESS_ID || seen.has(obj.activeId))
      ? obj.activeId
      : BUILTIN_PI_HARNESS_ID;
  return { schema_version: 1, activeId, harnesses };
}

/**
 * Allows simple custom STDIO harnesses to omit boilerplate run_id/generation/
 * session_id/profile/seq fields while staying 100% compatible with full Pi frames.
 */
export function normalizeHarnessFrame(
  raw: Record<string, unknown>,
  activeRun?: {
    id: string;
    generation: number;
    sessionId: string;
    profile: string;
    seq: number;
  },
): Record<string, unknown> {
  if (!activeRun || typeof raw !== "object" || !raw) return raw;
  const type = raw.type === "delta" ? "text" : raw.type;
  return {
    ...raw,
    ...(type !== undefined ? { type } : {}),
    run_id: typeof raw.run_id === "string" ? raw.run_id : activeRun.id,
    generation:
      typeof raw.generation === "number" ? raw.generation : activeRun.generation,
    session_id:
      typeof raw.session_id === "string" ? raw.session_id : activeRun.sessionId,
    profile: typeof raw.profile === "string" ? raw.profile : activeRun.profile,
    seq: typeof raw.seq === "number" ? raw.seq : activeRun.seq + 1,
  };
}

export function resolveCliTemplate(
  template: string,
  vars: Record<string, string>,
): string {
  return template.replace(/\{\{([a-zA-Z0-9_]+)\}\}/g, (full, key) =>
    Object.prototype.hasOwnProperty.call(vars, key) ? vars[key] : full,
  );
}

export function resolveCliArgs(
  args: string[],
  vars: Record<string, string>,
): string[] {
  return args.map((arg) => resolveCliTemplate(arg, vars));
}

export function buildCliPromptDocument(params: {
  prompt: string;
  mode?: string;
  documents?: Array<{ id: string; title: string; content: string }>;
  bridgeUrl?: string;
}): string {
  const parts: string[] = [
    "以下は小説執筆IDE (Novel IDE) からの依頼です。日本語で丁寧に回答してください。",
  ];
  if (params.mode) {
    parts.push(`作業モード: ${params.mode}`);
  }
  if (params.bridgeUrl) {
    parts.push(
      `ローカルAPI URL (必要な場合): ${params.bridgeUrl} (環境変数 DOVEL_API_URL / DOVEL_API_TOKEN でも参照可)`,
    );
  }
  parts.push(`--- ユーザーからの指示 ---\n${params.prompt.trim()}`);

  const docs = params.documents || [];
  if (docs.length > 0) {
    const docBlocks: string[] = [];
    let totalBytes = 0;
    for (const d of docs) {
      const snippet = String(d.content || "").slice(0, 32 * 1024);
      const block = `### ${d.title} (id: ${d.id})\n${snippet}`;
      totalBytes += block.length;
      if (totalBytes > 128 * 1024 && docBlocks.length > 0) break;
      docBlocks.push(block);
    }
    parts.push(`--- 選択中の関連文書・原稿 ---\n${docBlocks.join("\n\n")}`);
  }

  return parts.join("\n\n");
}

function extractContentText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === "string") return part;
        if (part && typeof part === "object") {
          const p = part as Record<string, unknown>;
          if (typeof p.text === "string") return p.text;
          if (typeof p.content === "string") return p.content;
        }
        return "";
      })
      .join("");
  }
  return "";
}

/**
 * Parses a single stdout line emitted by a CLI harness (`text`, `vibe-streaming`,
 * or `json-lines`) and extracts assistant text or status updates.
 */
export function parseCliOutputLine(
  rawLine: string,
  outputMode: CliOutputMode,
): { text?: string; phase?: string; error?: string } | null {
  if (outputMode === "text") {
    return { text: rawLine + "\n" };
  }

  const trimmed = rawLine.replace(/\r$/, "").trim();
  if (!trimmed) return null;

  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) {
    return { text: rawLine + "\n" };
  }

  let parsed: any;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return { text: rawLine + "\n" };
  }

  if (Array.isArray(parsed)) {
    const collected = parsed
      .filter((m) => m && typeof m === "object" && m.role === "assistant")
      .map((m) => extractContentText(m.content))
      .filter(Boolean)
      .join("\n\n");
    return collected ? { text: collected } : null;
  }

  if (!parsed || typeof parsed !== "object") return null;

  if (parsed.type === "error" || typeof parsed.error === "string") {
    const msg =
      typeof parsed.message === "string"
        ? parsed.message
        : typeof parsed.error === "string"
          ? parsed.error
          : JSON.stringify(parsed.error);
    return { error: msg };
  }

  if (outputMode === "vibe-streaming") {
    if (parsed.role === "user" || parsed.role === "system") return null;
    if (parsed.role === "tool") {
      return { phase: "CLIツール結果を処理中" };
    }
    if (parsed.role === "assistant") {
      if (Array.isArray(parsed.tool_calls) && parsed.tool_calls.length && !parsed.content) {
        return { phase: "Vibe ツール実行中" };
      }
      const txt = extractContentText(parsed.content);
      return txt ? { text: txt } : null;
    }
    if (
      parsed.type === "assistant" &&
      parsed.message &&
      typeof parsed.message === "object"
    ) {
      const txt = extractContentText(parsed.message.content);
      return txt ? { text: txt } : null;
    }
    if (
      parsed.type === "delta" ||
      parsed.type === "text" ||
      parsed.type === "content_block_delta"
    ) {
      const deltaText =
        typeof parsed.text === "string"
          ? parsed.text
          : typeof parsed.delta?.text === "string"
            ? parsed.delta.text
            : "";
      return deltaText ? { text: deltaText } : null;
    }
    if (typeof parsed.content === "string" && parsed.content) {
      return { text: parsed.content };
    }
    return null;
  }

  // json-lines
  if (typeof parsed.text === "string") return { text: parsed.text };
  if (typeof parsed.delta === "string") return { text: parsed.delta };
  if (typeof parsed.delta?.text === "string") return { text: parsed.delta.text };
  if (typeof parsed.content === "string") return { text: parsed.content };
  if (parsed.message && typeof parsed.message === "object") {
    const txt = extractContentText(parsed.message.content);
    if (txt) return { text: txt };
  }
  const choiceDelta = parsed.choices?.[0]?.delta?.content;
  if (typeof choiceDelta === "string" && choiceDelta) {
    return { text: choiceDelta };
  }
  const choiceMsg = parsed.choices?.[0]?.message?.content;
  if (typeof choiceMsg === "string" && choiceMsg) {
    return { text: choiceMsg };
  }
  return null;
}

export class HarnessRegistry {
  private state: HarnessRegistryState;

  constructor(private filePath: string) {
    this.state = this.load();
  }

  private load(): HarnessRegistryState {
    try {
      if (!fs.existsSync(this.filePath)) return defaultHarnessState();
      const parsed = JSON.parse(fs.readFileSync(this.filePath, "utf8"));
      return normalizeHarnessState(parsed);
    } catch {
      return defaultHarnessState();
    }
  }

  private persist() {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.${randomUUID()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2) + "\n", "utf8");
    fs.renameSync(tmp, this.filePath);
  }

  getState(): HarnessRegistryState {
    return {
      schema_version: 1,
      activeId: this.state.activeId,
      harnesses: this.state.harnesses.map((h) => ({
        ...h,
        args: h.args ? [...h.args] : undefined,
        env: h.env ? { ...h.env } : undefined,
        headers: h.headers ? { ...h.headers } : undefined,
      })),
    };
  }

  getActive(): CustomHarnessConfig | null {
    if (this.state.activeId === BUILTIN_PI_HARNESS_ID) return null;
    return this.state.harnesses.find((h) => h.id === this.state.activeId) || null;
  }

  getById(id?: string): CustomHarnessConfig | null {
    if (!id || id === BUILTIN_PI_HARNESS_ID) return null;
    return this.state.harnesses.find((h) => h.id === id) || null;
  }

  save(input: unknown): CustomHarnessConfig {
    const config = normalizeHarnessConfig(input);
    const idx = this.state.harnesses.findIndex((h) => h.id === config.id);
    if (idx >= 0) {
      this.state.harnesses[idx] = config;
    } else {
      if (this.state.harnesses.length >= 32) {
        throw new Error("LIMIT: 自前ハーネスは32件まで登録できます");
      }
      this.state.harnesses.push(config);
    }
    this.persist();
    return config;
  }

  delete(id: string): HarnessRegistryState {
    this.state.harnesses = this.state.harnesses.filter((h) => h.id !== id);
    if (this.state.activeId === id) {
      this.state.activeId = BUILTIN_PI_HARNESS_ID;
    }
    this.persist();
    return this.getState();
  }

  select(id: string): HarnessRegistryState {
    if (
      id !== BUILTIN_PI_HARNESS_ID &&
      !this.state.harnesses.some((h) => h.id === id)
    ) {
      throw new Error("NOT_FOUND: 指定したハーネスが見つかりません");
    }
    this.state.activeId = id;
    this.persist();
    return this.getState();
  }
}
