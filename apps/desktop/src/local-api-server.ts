import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";

export type LocalApiConfig = {
  schema_version: 1;
  enabled: boolean;
  port: number;
  token: string;
};

export type LocalApiStatus = {
  enabled: boolean;
  running: boolean;
  host: string;
  port: number;
  baseUrl: string;
  token: string;
  error?: string;
};

export type LocalApiRunRequest = {
  project_id: string;
  node_ids: string[];
  focus_node_id?: string;
  session_id?: string;
  prompt: string;
  mode?: "proofread" | "critique" | "consistency" | "structure" | "generate";
  provider?: "mock" | "openai" | "local" | "chatgpt" | "custom_api";
  model?: string;
  endpoint?: string;
  harness_id?: string;
  stream?: boolean;
};

export type LocalApiBridge = {
  version: string;
  rpc: (method: string, params?: Record<string, unknown>) => Promise<any>;
  getHarnesses: () => any;
  getAiStatus: () => any;
  runAi: (
    request: LocalApiRunRequest,
    onEvent?: (event: Record<string, unknown>) => void,
  ) => Promise<{
    run_id: string;
    session_id: string;
    text: string;
    error?: string;
    cancelled?: boolean;
  }>;
  stopAi: () => Promise<any>;
};

const DEFAULT_PORT = 18420;
const MAX_BODY_BYTES = 4 * 1024 * 1024;
const ALLOWED_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

export function generateApiToken(): string {
  return `dovel_${randomBytes(24).toString("hex")}`;
}

export function normalizeApiPort(port: unknown): number {
  const n = typeof port === "number" ? port : Number(port);
  if (!Number.isInteger(n)) return DEFAULT_PORT;
  if (n === 0) return 0; // ephemeral port for testing
  if (n < 1024 || n > 65535) return DEFAULT_PORT;
  return n;
}

function safeTokenEqual(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function isAllowedHostHeader(hostHeader?: string): boolean {
  if (!hostHeader) return true;
  const host = hostHeader.trim().toLowerCase();
  if (host.startsWith("[::1]")) return true;
  const bare = host.split(":")[0];
  return ALLOWED_HOSTS.has(bare);
}

async function readJsonBody(req: http.IncomingMessage): Promise<any> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > MAX_BODY_BYTES) {
      throw new Error("LIMIT: リクエスト本文が4 MiBを超えています");
    }
    chunks.push(buf);
  }
  if (total === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new Error("SCHEMA: JSON形式が不正です");
  }
}

function sendJson(res: http.ServerResponse, status: number, body: unknown) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(payload);
}

export class LocalApiServer {
  private config: LocalApiConfig;
  private server?: http.Server;
  private boundPort?: number;
  private lastError?: string;

  constructor(
    private configPath: string,
    private bridge: LocalApiBridge,
  ) {
    this.config = this.loadConfig();
  }

  private loadConfig(): LocalApiConfig {
    try {
      if (fs.existsSync(this.configPath)) {
        const raw = JSON.parse(fs.readFileSync(this.configPath, "utf8"));
        return {
          schema_version: 1,
          enabled: !!raw.enabled,
          port: normalizeApiPort(raw.port),
          token:
            typeof raw.token === "string" && raw.token.length >= 16
              ? raw.token
              : generateApiToken(),
        };
      }
    } catch {
      // Fall back to fresh config
    }
    return {
      schema_version: 1,
      enabled: false,
      port: DEFAULT_PORT,
      token: generateApiToken(),
    };
  }

  private persistConfig() {
    fs.mkdirSync(path.dirname(this.configPath), { recursive: true });
    const tmp = `${this.configPath}.${randomUUID()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.config, null, 2) + "\n", "utf8");
    fs.renameSync(tmp, this.configPath);
  }

  status(): LocalApiStatus {
    const port = this.boundPort ?? this.config.port;
    return {
      enabled: this.config.enabled,
      running: !!this.server,
      host: "127.0.0.1",
      port,
      baseUrl: `http://127.0.0.1:${port}`,
      token: this.config.token,
      ...(this.lastError ? { error: this.lastError } : {}),
    };
  }

  async init(): Promise<LocalApiStatus> {
    if (this.config.enabled) {
      try {
        await this.start();
      } catch (err) {
        this.lastError = err instanceof Error ? err.message : String(err);
      }
    }
    return this.status();
  }

  async configure(next: { enabled?: boolean; port?: number }): Promise<LocalApiStatus> {
    const prevPort = this.config.port;
    if (typeof next.enabled === "boolean") this.config.enabled = next.enabled;
    if (next.port !== undefined) this.config.port = normalizeApiPort(next.port);
    this.lastError = undefined;
    this.persistConfig();

    if (!this.config.enabled) {
      await this.stop();
      return this.status();
    }
    if (this.server && prevPort !== this.config.port) {
      await this.stop();
    }
    if (!this.server) {
      try {
        await this.start();
      } catch (err) {
        this.lastError = err instanceof Error ? err.message : String(err);
        throw err;
      }
    }
    return this.status();
  }

  rotateToken(): LocalApiStatus {
    this.config.token = generateApiToken();
    this.persistConfig();
    return this.status();
  }

  async start(): Promise<LocalApiStatus> {
    if (this.server) return this.status();
    const srv = http.createServer((req, res) => {
      void this.handleRequest(req, res);
    });
    await new Promise<void>((resolve, reject) => {
      srv.once("error", reject);
      srv.listen(this.config.port, "127.0.0.1", () => {
        srv.off("error", reject);
        resolve();
      });
    });
    const addr = srv.address();
    this.boundPort =
      addr && typeof addr === "object" ? addr.port : this.config.port;
    this.server = srv;
    this.lastError = undefined;
    return this.status();
  }

  async stop(): Promise<void> {
    const srv = this.server;
    this.server = undefined;
    this.boundPort = undefined;
    if (!srv) return;
    await new Promise<void>((resolve) => srv.close(() => resolve()));
  }

  private async handleRequest(
    req: http.IncomingMessage,
    res: http.ServerResponse,
  ) {
    try {
      if (!isAllowedHostHeader(req.headers.host)) {
        sendJson(res, 403, { error: "FORBIDDEN: loopback host only" });
        return;
      }
      const auth = req.headers.authorization || "";
      const match = /^Bearer\s+(.+)$/i.exec(auth.trim());
      if (!match || !safeTokenEqual(match[1], this.config.token)) {
        sendJson(res, 401, { error: "UNAUTHORIZED: invalid Bearer token" });
        return;
      }

      const url = new URL(req.url || "/", `http://127.0.0.1:${this.boundPort || this.config.port}`);
      const method = (req.method || "GET").toUpperCase();
      const pathname = url.pathname.replace(/\/+$/, "") || "/";

      if (method === "GET" && pathname === "/v1/health") {
        sendJson(res, 200, {
          ok: true,
          version: this.bridge.version,
          ai: this.bridge.getAiStatus(),
          harnesses: this.bridge.getHarnesses(),
        });
        return;
      }

      if (method === "GET" && pathname === "/v1/harnesses") {
        sendJson(res, 200, this.bridge.getHarnesses());
        return;
      }

      if (method === "GET" && pathname === "/v1/projects") {
        const projects = await this.bridge.rpc("workspace.list");
        sendJson(res, 200, { projects });
        return;
      }

      const nodesMatch = /^\/v1\/projects\/([^/]+)\/nodes$/.exec(pathname);
      if (method === "GET" && nodesMatch) {
        const project_id = decodeURIComponent(nodesMatch[1]);
        const structure = await this.bridge.rpc("project.structure", { project_id });
        sendJson(res, 200, structure);
        return;
      }

      const docMatch = /^\/v1\/projects\/([^/]+)\/documents\/([^/]+)$/.exec(pathname);
      if (method === "GET" && docMatch) {
        const project_id = decodeURIComponent(docMatch[1]);
        const node_id = decodeURIComponent(docMatch[2]);
        const doc = await this.bridge.rpc("document.read", { project_id, node_id });
        sendJson(res, 200, doc);
        return;
      }

      const searchMatch = /^\/v1\/projects\/([^/]+)\/search$/.exec(pathname);
      if (method === "POST" && searchMatch) {
        const project_id = decodeURIComponent(searchMatch[1]);
        const body = await readJsonBody(req);
        const result = await this.bridge.rpc("search.query", {
          project_id,
          query: String(body.query || ""),
        });
        sendJson(res, 200, result);
        return;
      }

      const worldMatch = /^\/v1\/projects\/([^/]+)\/world$/.exec(pathname);
      if (method === "GET" && worldMatch) {
        const project_id = decodeURIComponent(worldMatch[1]);
        const world = await this.bridge.rpc("world_branch.context", { project_id });
        sendJson(res, 200, world);
        return;
      }

      const proposeMatch = /^\/v1\/projects\/([^/]+)\/proposals$/.exec(pathname);
      if (method === "POST" && proposeMatch) {
        const project_id = decodeURIComponent(proposeMatch[1]);
        const body = await readJsonBody(req);
        const proposal = await this.bridge.rpc("ai.propose", {
          ...body,
          project_id,
        });
        sendJson(res, 201, proposal);
        return;
      }

      if (method === "GET" && pathname === "/v1/ai/status") {
        sendJson(res, 200, this.bridge.getAiStatus());
        return;
      }

      if (method === "POST" && pathname === "/v1/ai/stop") {
        const result = await this.bridge.stopAi();
        sendJson(res, 200, { ok: true, result });
        return;
      }

      if (method === "POST" && pathname === "/v1/ai/run") {
        const body = await readJsonBody(req);
        const stream = body.stream === true || url.searchParams.get("stream") === "1";
        if (stream) {
          res.writeHead(200, {
            "Content-Type": "application/x-ndjson; charset=utf-8",
            "Cache-Control": "no-store",
            Connection: "keep-alive",
          });
          try {
            const finalResult = await this.bridge.runAi(body, (ev) => {
              if (!res.writableEnded) {
                res.write(JSON.stringify(ev) + "\n");
              }
            });
            if (!res.writableEnded) {
              res.write(JSON.stringify({ type: "result", ...finalResult }) + "\n");
              res.end();
            }
          } catch (err) {
            if (!res.writableEnded) {
              res.write(
                JSON.stringify({
                  type: "error",
                  message: err instanceof Error ? err.message : String(err),
                }) + "\n",
              );
              res.end();
            }
          }
          return;
        }
        const result = await this.bridge.runAi(body);
        sendJson(res, 200, { ok: !result.error, ...result });
        return;
      }

      sendJson(res, 404, { error: `NOT_FOUND: ${method} ${pathname}` });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const code = msg.startsWith("SCHEMA:")
        ? 400
        : msg.startsWith("BUSY:")
          ? 409
          : msg.startsWith("LIMIT:")
            ? 413
            : msg.startsWith("NOT_FOUND:")
              ? 404
              : 500;
      if (!res.headersSent) {
        sendJson(res, code, { error: msg });
      } else if (!res.writableEnded) {
        res.end();
      }
    }
  }
}
