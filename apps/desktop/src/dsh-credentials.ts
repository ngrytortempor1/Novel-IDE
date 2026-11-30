import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import jsYaml from "js-yaml";

export type CredentialSource =
  | "novel-vault"
  | "dsh-credentials"
  | "env"
  | "workspace-env"
  | "dsh-env";

export type CredentialInfo = {
  ref: string;
  configured: boolean;
  source?: CredentialSource;
  masked?: string;
  writable: boolean;
};

export type ResolvedCredentialValue = {
  value: string;
  source: CredentialSource;
};

export const CREDENTIAL_REF_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

export const COMMON_CREDENTIAL_REFS: readonly string[] = [
  "MISTRAL_API_KEY",
  "DEEPSEEK_API_KEY",
  "OPENAI_API_KEY",
  "ANTHROPIC_API_KEY",
  "GEMINI_API_KEY",
  "OPENROUTER_API_KEY",
  "ZAI_API_KEY",
  "XAI_API_KEY",
  "GROQ_API_KEY",
];

export const CRUNCH_CREDENTIAL_REFS: readonly string[] = [
  "X_API_KEY",
  "X_API_SECRET",
  "X_ACCESS_TOKEN",
  "X_ACCESS_TOKEN_SECRET",
  "X_OAUTH2_ACCESS_TOKEN",
  "X_WEBHOOK_URL",
  "GDRIVE_CLIENT_ID",
  "GDRIVE_CLIENT_SECRET",
  "GDRIVE_REFRESH_TOKEN",
  "GDRIVE_ACCESS_TOKEN",
];

export function maskSecretValue(secret: string): string {
  const s = secret.trim();
  if (!s) return "";
  if (s.length >= 10) {
    return `${s.slice(0, 3)}••••${s.slice(-4)}`;
  }
  if (s.length >= 5) {
    return `${s.slice(0, 2)}••••${s.slice(-2)}`;
  }
  return "••••";
}

export function parseDotEnv(text: string): Map<string, string> {
  const out = new Map<string, string>();
  if (typeof text !== "string" || !text) return out;
  for (const rawLine of text.replace(/\r\n/g, "\n").split("\n")) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const body = trimmed.startsWith("export ") ? trimmed.slice(7).trim() : trimmed;
    const eq = body.indexOf("=");
    if (eq <= 0) continue;
    const key = body.slice(0, eq).trim();
    if (!CREDENTIAL_REF_RE.test(key)) continue;
    let val = body.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"') && val.length >= 2) ||
      (val.startsWith("'") && val.endsWith("'") && val.length >= 2)
    ) {
      val = val.slice(1, -1);
    } else {
      const commentIdx = val.indexOf(" #");
      if (commentIdx >= 0) val = val.slice(0, commentIdx).trim();
    }
    if (val) out.set(key, val);
  }
  return out;
}

export type ParsedCredentialsDocument = {
  refs: Map<string, string>;
  records: Map<string, { key?: string; env?: Record<string, string> }>;
};

/**
 * Parse DSH `$DSH_HOME/.credentials.yaml` safely without ever embedding secret
 * lines or values in thrown error messages.
 */
export function parseDshCredentialsYaml(text: string): ParsedCredentialsDocument {
  const refs = new Map<string, string>();
  const records = new Map<string, { key?: string; env?: Record<string, string> }>();
  if (typeof text !== "string" || !text.trim()) {
    return { refs, records };
  }

  let root: unknown;
  try {
    root = jsYaml.load(text);
  } catch {
    throw new Error("SCHEMA: .credentials.yaml の YAML 構文を解析できませんでした");
  }
  if (root === null || root === undefined) {
    return { refs, records };
  }
  if (typeof root !== "object" || Array.isArray(root)) {
    throw new Error("SCHEMA: .credentials.yaml のルート形式が不正です");
  }

  const obj = root as Record<string, unknown>;
  if ("refs" in obj || "records" in obj || "version" in obj) {
    if (obj.refs && typeof obj.refs === "object" && !Array.isArray(obj.refs)) {
      for (const [k, v] of Object.entries(obj.refs as Record<string, unknown>)) {
        if (CREDENTIAL_REF_RE.test(k) && typeof v === "string" && v.trim()) {
          refs.set(k, v.trim());
        }
      }
    }
    if (obj.records && typeof obj.records === "object" && !Array.isArray(obj.records)) {
      for (const [k, v] of Object.entries(obj.records as Record<string, unknown>)) {
        if (!v || typeof v !== "object" || Array.isArray(v)) continue;
        const rec = v as Record<string, unknown>;
        if (rec.kind === "api-key") {
          const entry: { key?: string; env?: Record<string, string> } = {};
          if (typeof rec.key === "string" && rec.key.trim()) {
            entry.key = rec.key.trim();
          }
          if (rec.env && typeof rec.env === "object" && !Array.isArray(rec.env)) {
            const envMap: Record<string, string> = {};
            for (const [ek, ev] of Object.entries(rec.env as Record<string, unknown>)) {
              if (CREDENTIAL_REF_RE.test(ek) && typeof ev === "string" && ev.trim()) {
                envMap[ek] = ev.trim();
              }
            }
            if (Object.keys(envMap).length) entry.env = envMap;
          }
          if (entry.key || entry.env) {
            records.set(k, entry);
          }
        }
      }
    }
    return { refs, records };
  }

  // Legacy flat YAML mapping fallback
  for (const [k, v] of Object.entries(obj)) {
    if (CREDENTIAL_REF_RE.test(k) && typeof v === "string" && v.trim()) {
      refs.set(k, v.trim());
    }
  }
  return { refs, records };
}

export class DshCredentialResolver {
  private dshHome: string;
  private getWorkspace: () => string;
  private readVaultRef: (ref: string) => string;
  private processEnv: NodeJS.ProcessEnv;

  constructor(opts: {
    dshHome?: string;
    getWorkspace?: () => string;
    readVaultRef: (ref: string) => string;
    processEnv?: NodeJS.ProcessEnv;
  }) {
    this.dshHome =
      opts.dshHome ||
      opts.processEnv?.DSH_HOME ||
      process.env.DSH_HOME ||
      path.join(os.homedir(), ".dsh");
    this.getWorkspace = opts.getWorkspace || (() => "");
    this.readVaultRef = opts.readVaultRef;
    this.processEnv = opts.processEnv || process.env;
  }

  private readDshCredentials(): ParsedCredentialsDocument {
    try {
      const file = path.join(this.dshHome, ".credentials.yaml");
      if (!fs.existsSync(file)) return { refs: new Map(), records: new Map() };
      return parseDshCredentialsYaml(fs.readFileSync(file, "utf8"));
    } catch {
      return { refs: new Map(), records: new Map() };
    }
  }

  private readEnvFile(filePath: string): Map<string, string> {
    try {
      if (!filePath || !fs.existsSync(filePath)) return new Map();
      return parseDotEnv(fs.readFileSync(filePath, "utf8"));
    } catch {
      return new Map();
    }
  }

  resolve(ref?: string, providerRoute?: string): ResolvedCredentialValue | null {
    const cleanRef =
      typeof ref === "string" && CREDENTIAL_REF_RE.test(ref.trim())
        ? ref.trim()
        : "";
    const cleanRoute =
      typeof providerRoute === "string" && providerRoute.trim()
        ? providerRoute.trim().toLowerCase()
        : "";

    // 1. Novel IDE OS encrypted vault
    if (cleanRef) {
      try {
        const vaultVal = this.readVaultRef(cleanRef).trim();
        if (vaultVal) return { value: vaultVal, source: "novel-vault" };
      } catch {
        // Continue down precedence layers
      }
    }

    // 2. DSH managed ~/.dsh/.credentials.yaml (refs + llm-pi-ai/<route> records)
    const dshDoc = this.readDshCredentials();
    if (cleanRef) {
      const fromRef = dshDoc.refs.get(cleanRef);
      if (fromRef) return { value: fromRef, source: "dsh-credentials" };
    }
    if (cleanRoute) {
      const rec =
        dshDoc.records.get(`llm-pi-ai/${cleanRoute}`) ||
        dshDoc.records.get(cleanRoute);
      if (rec?.key) return { value: rec.key, source: "dsh-credentials" };
      if (cleanRef && rec?.env?.[cleanRef]) {
        return { value: rec.env[cleanRef], source: "dsh-credentials" };
      }
    }

    // 3. Inherited process environment
    if (cleanRef) {
      const envVal = this.processEnv[cleanRef]?.trim();
      if (envVal) return { value: envVal, source: "env" };
    }

    // 4. Active workspace .env
    if (cleanRef) {
      const ws = this.getWorkspace();
      if (ws) {
        const wsEnv = this.readEnvFile(path.join(ws, ".env"));
        const wsVal = wsEnv.get(cleanRef);
        if (wsVal) return { value: wsVal, source: "workspace-env" };
      }
    }

    // 5. DSH home .env
    if (cleanRef) {
      const dshEnv = this.readEnvFile(path.join(this.dshHome, ".env"));
      const dshVal = dshEnv.get(cleanRef);
      if (dshVal) return { value: dshVal, source: "dsh-env" };
    }

    return null;
  }

  describe(ref: string, providerRoute?: string): CredentialInfo {
    const cleanRef = ref.trim();
    const resolved = this.resolve(cleanRef, providerRoute);
    if (!resolved) {
      return {
        ref: cleanRef,
        configured: false,
        writable: true,
      };
    }
    return {
      ref: cleanRef,
      configured: true,
      source: resolved.source,
      masked: maskSecretValue(resolved.value),
      writable: true,
    };
  }

  describeMany(refs: readonly string[]): CredentialInfo[] {
    return refs.map((r) => this.describe(r));
  }
}
