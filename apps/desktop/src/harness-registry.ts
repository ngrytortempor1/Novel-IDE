import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";

export const BUILTIN_PI_HARNESS_ID = "builtin:pi";

export type CustomHarnessKind = "stdio" | "http";

export type CustomHarnessConfig = {
  id: string;
  name: string;
  kind: CustomHarnessKind;
  description?: string;
  // For kind === "stdio"
  command?: string;
  args?: string[];
  cwd?: string;
  env?: Record<string, string>;
  // For kind === "http"
  url?: string;
  headers?: Record<string, string>;
  timeoutMs?: number;
};

export type HarnessRegistryState = {
  schema_version: 1;
  activeId: string;
  harnesses: CustomHarnessConfig[];
};

const ENV_KEY_RE = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
const HEADER_KEY_RE = /^[A-Za-z0-9-]{1,64}$/;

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
  const kind = obj.kind === "http" ? "http" : obj.kind === "stdio" ? "stdio" : null;
  if (!kind) {
    throw new Error("SCHEMA: ハーネス種別は stdio または http を指定してください");
  }
  const description =
    typeof obj.description === "string" ? obj.description.trim().slice(0, 300) : "";

  const timeoutMs =
    typeof obj.timeoutMs === "number" && Number.isFinite(obj.timeoutMs)
      ? Math.max(5_000, Math.min(600_000, Math.round(obj.timeoutMs)))
      : 120_000;

  if (kind === "stdio") {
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
    return { id, name, kind, description, command, args, cwd, env, timeoutMs };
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
