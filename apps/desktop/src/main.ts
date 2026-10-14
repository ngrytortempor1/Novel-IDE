import {
  app,
  BrowserWindow,
  ipcMain,
  dialog,
  protocol,
  safeStorage,
  shell,
} from "electron";
import { spawn, ChildProcess } from "node:child_process";
import { createInterface } from "node:readline";
import { randomBytes, randomUUID, createHash } from "node:crypto";
import path from "node:path";
import fs from "node:fs";
import { pathToFileURL, fileURLToPath } from "node:url";
import { z } from "zod";
import { AppUpdater } from "./updater";
import {
  PiHarness,
  piBudgets,
  readPiFrames,
  sceneExcerpt,
  piProgress,
  boundedSearchResults,
  type PiProgress,
  type CareAIState,
  type PiRun,
} from "./pi-harness";
import {
  validateCheckpoint,
  type PiCheckpoint,
} from "../../../services/pi-host/checkpoint";
import { manifestSchema as pluginSchema } from "../../../packages/plugin-sdk/src/index";
import { relativeWithin } from "./path-security";
import { ChatGPTAuth } from "./chatgpt-auth";
import { OfficialChatGPTConnector, createChatGPT } from "./chatgpt-connector";
import { ChatGPTBridge } from "./chatgpt-bridge";
import { MemoryGuard, type MemorySample } from "./memory-guard";
import {
  writeMemoryDiagnostic,
  finishMemoryDiagnostic,
} from "./memory-diagnostics";
import {
  SelfCareLoop,
  defaultCareConfig,
  type CareHealth,
  type CareRecord,
  type RendererHealth,
} from "./self-care";
const repo = app.isPackaged
  ? process.resourcesPath
  : path.resolve(__dirname, "..");
let updater: AppUpdater;
function updateTokenPath(): string {
  return path.join(app.getPath("userData"), "update-github.enc");
}
function updateToken(): string {
  if (!fs.existsSync(updateTokenPath())) return "";
  if (
    !safeStorage.isEncryptionAvailable() ||
    (process.platform === "linux" &&
      safeStorage.getSelectedStorageBackend() === "basic_text")
  )
    throw new Error("UPDATE: OSの暗号化ストレージを利用できません");
  try {
    return safeStorage.decryptString(fs.readFileSync(updateTokenPath()));
  } catch {
    throw new Error("UPDATE: 更新用のGitHub接続を保存し直してください");
  }
}
const tools = app.isPackaged
  ? path.join(repo, "tools")
  : path.join(
      repo,
      "resources",
      ...(process.platform === "win32" ? ["platforms", "win32-x64"] : []),
    );
const corePath = app.isPackaged
  ? path.join(
      repo,
      "bin",
      process.platform === "win32" ? "novel-core.exe" : "novel-core",
    )
  : path.join(
      repo,
      "target",
      "release",
      process.platform === "win32" ? "novel-core.exe" : "novel-core",
    );
let win: BrowserWindow,
  core: ChildProcess | null = null,
  pi: ChildProcess | null = null,
  workspace = "",
  switching = false,
  closing = false;
let token = "";
let chatgptAuth = new ChatGPTAuth();
let chatgptConnector: OfficialChatGPTConnector;
let chatgptBridge: ChatGPTBridge | undefined;
let piBusy = false;
let piGeneration = 0;
export const piHarness = new PiHarness();
let piWatchdog: NodeJS.Timeout | undefined;
let piIdleTimer: NodeJS.Timeout | undefined;
let piQueue = { frames: 0, bytes: 0 };
let careAI: Pick<CareAIState, "busy" | "text" | "error" | "progress"> = {
  busy: false,
  text: "",
  error: "",
};
const carePlans = new Map<
  string,
  { plan: any; core: ChildProcess | null; workspace: string }
>();
const careAnalyses: { time: number; fingerprint: string }[] = [];
const revisionSchema = z.string().regex(/^[a-f0-9]{64}$/);
const patchSchema = z
  .object({
    start: z.number().int().nonnegative(),
    end: z.number().int().nonnegative(),
    text: z.string().max(64 * 1024),
  })
  .strict();
const piProposalSchema = z
  .object({
    project_id: z.string().uuid(),
    node_id: z.string().uuid(),
    base_revision: revisionSchema,
    after: z
      .string()
      .max(64 * 1024)
      .optional(),
    patches: z.array(patchSchema).min(1).max(64).optional(),
    reason: z.string().max(4000),
  })
  .strict()
  .refine(
    (p) => (p.after !== undefined) !== (p.patches !== undefined),
    "全文または範囲パッチを指定してください",
  );
const piToolRegistry = new Map<
  string,
  {
    plugin_id: string;
    operation: { method: string; args: Record<string, unknown> };
  }
>();
const pending = new Map<
  string,
  {
    resolve: (v: any) => void;
    reject: (e: Error) => void;
    timer: NodeJS.Timeout;
    bytes: number;
  }
>();
const artifacts = new Map<string, string>();
const activePlugins = new Map<string, any>();
const pluginHosts = new Set<ChildProcess>();
let selfCare: SelfCareLoop;
// Exported only to the trusted Node Main module; never bridged to Renderer.
export let memoryGuard: MemoryGuard;
let memoryMonitor: ChildProcess | null = null;
let memoryWatchdog: NodeJS.Timeout | undefined;
let memoryRestart: NodeJS.Timeout | undefined;
const memoryAllowedRPC = new Set([
  "ping",
  "document.write",
  "settings.get",
  "settings.set",
  "export.cancel",
  "runtime.release_memory",
  "ai.revoke",
  "plugin.failure",
]);
const memoryAllowedSystem = new Set([
  "auth.chatgpt.status",
  "auth.chatgpt.cancel",
  "auth.chatgpt.signout",
  "memory.status",
  "memory.retry",
  "memory.open-logs",
  "self-care.status",
  "self-care.ai-status",
  "self-care.renderer-report",
  "close",
]);
const memorySampleSchema = z
  .object({
    time: z.number().int().nonnegative(),
    complete: z.boolean(),
    totalBytes: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    growthBytes: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    processes: z
      .array(
        z
          .object({
            pid: z.number().int().positive(),
            parentPid: z.number().int().nonnegative(),
            residentBytes: z
              .number()
              .int()
              .nonnegative()
              .max(Number.MAX_SAFE_INTEGER),
            privateBytes: z
              .number()
              .int()
              .nonnegative()
              .max(Number.MAX_SAFE_INTEGER)
              .nullable(),
          })
          .strict(),
      )
      .max(512),
  })
  .strict();
function memoryLogsDirectory() {
  return path.join(app.getPath("userData"), "memory-diagnostics");
}
function createMemoryGuard() {
  return new MemoryGuard({
    changed: (state) => notify("memory-state", state),
    settled: (file, after, actions) =>
      finishMemoryDiagnostic(memoryLogsDirectory(), file, after, actions),
    pause: async () => {
      // Ordered IPC: the lock event arrives before this nonce-protected report.
      await rendererHealth().catch(() => undefined);
    },
    diagnostics: async () => ({
      renderer: await rendererHealth(),
      main: process.memoryUsage(),
      pendingRequests: pending.size,
      pendingBytes: [...pending.values()].reduce((sum, p) => sum + p.bytes, 0),
      artifactEntries: artifacts.size,
      piActive: piBusy,
      piQueuedFrames: piQueue.frames,
      piQueuedBytes: piQueue.bytes,
      pluginHosts: pluginHosts.size,
      openWindows: BrowserWindow.getAllWindows().length,
    }),
    writeLog: async (incident) =>
      writeMemoryDiagnostic(memoryLogsDirectory(), incident),
    repair: async () => {
      const actions: string[] = [];
      // These happen only after a durable pre-repair log exists.
      if (stopPi("MEMORY_LIMIT: メモリ保護のためPiを停止しました"))
        actions.push("AI処理を停止");
      for (const host of pluginHosts) host.kill();
      if (pluginHosts.size) actions.push("プラグイン処理を停止");
      try {
        const result = await rpc("runtime.release_memory", {}, "ui", 2000);
        if (result.cancelled)
          actions.push(`変換処理${result.cancelled}件を停止`);
        if (result.released_records)
          actions.push("完了した変換記録のメモリを整理");
      } catch {
        actions.push("Coreの整理要求は未確認");
      }
      for (const browser of BrowserWindow.getAllWindows())
        if (browser !== win) browser.destroy();
      const renderer = await rendererHealth(true, true, true);
      if (renderer.composing || renderer.busy || !renderer.ready)
        actions.push("IME・保存処理の完了まで画面の整理を延期");
      else {
        if (renderer.cleaned) actions.push("閉じた文書のモデルを解放");
        if (renderer.cacheCleared)
          actions.push("未使用キャッシュとプレビューを解放");
        artifacts.clear();
      }
      return actions;
    },
  });
}
function startMemoryMonitor() {
  if (closing || memoryMonitor) return;
  let lastSample = Date.now();
  const child = spawn(corePath, ["--memory-monitor", String(process.pid)], {
    windowsHide: true,
    stdio: ["pipe", "pipe", "pipe"],
    env:
      process.platform === "win32"
        ? { SystemRoot: process.env.SystemRoot, WINDIR: process.env.WINDIR }
        : {},
  });
  memoryMonitor = child;
  let buffered = "";
  child.stdout!.on("data", (data: Buffer) => {
    buffered += data.toString("utf8");
    if (Buffer.byteLength(buffered) > 128 * 1024) {
      child.kill();
      return;
    }
    let end: number;
    while ((end = buffered.indexOf("\n")) >= 0) {
      const line = buffered.slice(0, end);
      buffered = buffered.slice(end + 1);
      try {
        const sample = memorySampleSchema.parse(JSON.parse(line));
        if (
          !sample.processes.some((p) => p.pid === process.pid) ||
          sample.totalBytes !==
            sample.processes.reduce((sum, p) => sum + p.residentBytes, 0)
        )
          throw new Error("SCHEMA");
        if (sample.time < Date.now() - 5000 || sample.time > Date.now() + 2000)
          throw new Error("STALE");
        const metrics = new Map(
          app.getAppMetrics().map((p) => [p.pid, p.type]),
        );
        const frame: MemorySample = {
          ...sample,
          processes: sample.processes.map((p) => ({
            ...p,
            role:
              p.pid === process.pid
                ? "Main"
                : p.pid === core?.pid
                  ? "Core"
                  : p.pid === pi?.pid
                    ? "Pi"
                    : p.pid === child.pid
                      ? "Memory monitor"
                      : [...pluginHosts].some((h) => h.pid === p.pid)
                        ? "Plugin"
                        : metrics.get(p.pid) || "Converter/child",
          })),
        };
        lastSample = Date.now();
        memoryGuard.accept(frame);
      } catch {
        memoryGuard.unavailable();
      }
    }
  });
  child.stderr!.resume();
  const failed = () => {
    if (memoryMonitor !== child) return;
    memoryMonitor = null;
    clearInterval(memoryWatchdog);
    memoryGuard.unavailable();
    if (!closing) memoryRestart = setTimeout(startMemoryMonitor, 2000);
  };
  child.on("error", failed);
  child.on("exit", failed);
  child.stdin!.on("error", () => child.kill());
  memoryWatchdog = setInterval(() => {
    if (Date.now() - lastSample > 5000) child.kill();
  }, 1000);
  memoryWatchdog.unref();
}
const careConfigSchema = z
  .object({
    enabled: z.boolean(),
    intervalSeconds: z.union([
      z.literal(10),
      z.literal(30),
      z.literal(60),
      z.literal(300),
    ]),
    memoryThresholdMiB: z.union([
      z.literal(128),
      z.literal(256),
      z.literal(512),
      z.literal(768),
      z.literal(1024),
      z.literal(2048),
      z.literal(4096),
    ]),
  })
  .strict();
const careCount = z.number().int().nonnegative().max(100_000);
const rendererHealthSchema = z
  .object({
    ready: z.boolean(),
    busy: z.boolean(),
    composing: z.boolean(),
    openDocuments: careCount,
    unsavedDocuments: careCount,
    failedSaves: careCount,
    conflicts: careCount,
    documentModels: careCount,
    closedModels: careCount,
    closedViewStates: careCount,
    orphanedDocuments: careCount,
    previewId: z.string().max(36),
    cleaned: careCount,
    cacheCleared: z.boolean(),
    documentBufferBytes: z
      .number()
      .nonnegative()
      .max(Number.MAX_SAFE_INTEGER)
      .optional(),
    modelTextCharacters: z
      .number()
      .nonnegative()
      .max(Number.MAX_SAFE_INTEGER)
      .optional(),
    resourceCacheBytes: z
      .number()
      .nonnegative()
      .max(Number.MAX_SAFE_INTEGER)
      .optional(),
    rendererJSHeapBytes: z
      .number()
      .nonnegative()
      .max(Number.MAX_SAFE_INTEGER)
      .optional(),
  })
  .strict();
const careRequests = new Map<
  string,
  {
    resolve: (value: RendererHealth) => void;
    reject: (error: Error) => void;
    timer: NodeJS.Timeout;
  }
>();
function rendererHealth(
  repair = false,
  clearCache = false,
  emergency = false,
): Promise<RendererHealth> {
  return new Promise((resolve, reject) => {
    if (!win || win.isDestroyed() || win.webContents.isDestroyed()) {
      reject(new Error("CORE_STOPPED"));
      return;
    }
    const id = randomUUID();
    const timer = setTimeout(() => {
      careRequests.delete(id);
      reject(new Error("TIMEOUT"));
    }, 5000);
    careRequests.set(id, { resolve, reject, timer });
    notify("self-care-request", { id, repair, clearCache, emergency });
  });
}
function careBusy() {
  return (
    switching ||
    closing ||
    memoryGuard?.isLocked() ||
    pending.size > 0 ||
    piBusy ||
    pluginHosts.size > 0
  );
}
async function inspectCare(): Promise<CareHealth> {
  const renderer = await rendererHealth();
  const metrics = app
    .getAppMetrics()
    .find((p) => p.pid === win.webContents.getOSProcessId());
  let coreResponsive: boolean | null = null;
  if (
    core &&
    !careBusy() &&
    renderer.ready &&
    !renderer.busy &&
    !renderer.composing
  ) {
    try {
      await rpc("ping", {}, "ui", 2000);
      coreResponsive = true;
    } catch {
      coreResponsive = false;
    }
  }
  return {
    coreAlive: !!core && core.exitCode === null && core.signalCode === null,
    coreResponsive,
    busy: careBusy(),
    pendingRequests: pending.size,
    pendingBytes: [...pending.values()].reduce((sum, p) => sum + p.bytes, 0),
    rendererWorkingSetMiB: metrics
      ? metrics.memory.workingSetSize / 1024
      : null,
    artifactEntries: artifacts.size,
    renderer,
  };
}
async function repairCare(
  _before: CareHealth,
  cleanMemory: boolean,
): Promise<string[]> {
  if (careBusy()) return ["deferred"];
  // Renderer checks current input/save activity again before touching its caches.
  const renderer = await rendererHealth(true, cleanMemory);
  if (careBusy() || !renderer.ready || renderer.busy || renderer.composing)
    return ["deferred"];
  const actions: string[] = [];
  if (renderer.cleaned) actions.push("closed-documents");
  if (renderer.cacheCleared) actions.push("memory-cache");
  if (cleanMemory && artifacts.size > 256) {
    for (const id of artifacts.keys()) {
      if (artifacts.size <= 256) break;
      if (id !== renderer.previewId) artifacts.delete(id);
    }
    actions.push("artifact-cache");
  }
  if (!core) {
    stopPi("CORE_STOPPED: 停止したCoreを復旧します");
    try {
      startCore(workspace);
      const child = core;
      await rpc("ping", {}, "ui", 2000);
      if (core !== child) throw new Error("CORE_STOPPED");
      actions.push("core-restarted");
      notify("core-restored", {});
    } catch {
      stopCore();
      notify("core-stopped", {});
      throw new Error("CORE_STOPPED");
    }
  }
  return actions;
}
function createSelfCare() {
  const file = path.join(app.getPath("userData"), "self-care.json");
  let config = defaultCareConfig;
  let history: CareRecord[] = [];
  let failures = 0;
  try {
    if (fs.statSync(file).size > 256 * 1024) throw new Error("LIMIT");
    const saved = JSON.parse(fs.readFileSync(file, "utf8"));
    config = careConfigSchema.parse(saved.config);
    failures = z
      .number()
      .int()
      .min(0)
      .max(3)
      .parse(saved.consecutiveFailures ?? 0);
    const health = z
      .object({
        coreAlive: z.boolean(),
        coreResponsive: z.boolean().nullable(),
        busy: z.boolean(),
        pendingRequests: careCount,
        pendingBytes: z
          .number()
          .nonnegative()
          .max(64 * 1024 * 1024),
        rendererWorkingSetMiB: z
          .number()
          .nonnegative()
          .max(1_000_000)
          .nullable(),
        artifactEntries: careCount,
        renderer: rendererHealthSchema,
      })
      .strict();
    history = z
      .array(
        z
          .object({
            id: z.string().max(80),
            time: z.number().nonnegative(),
            trigger: z.enum(["automatic", "manual"]),
            status: z.enum([
              "idle",
              "running",
              "healthy",
              "repaired",
              "attention",
              "deferred",
              "paused",
              "error",
            ]),
            before: health.optional(),
            after: health.optional(),
            actions: z
              .array(
                z.enum([
                  "core-restarted",
                  "memory-cache",
                  "closed-documents",
                  "artifact-cache",
                  "deferred",
                ]),
              )
              .max(5),
            notes: z.array(z.string().max(160)).max(8),
          })
          .strict(),
      )
      .max(32)
      .parse(saved.history);
  } catch {
    /* Missing/invalid local health history cannot block writing. */
  }
  return new SelfCareLoop(
    {
      inspect: inspectCare,
      repair: repairCare,
      changed: (state) => notify("self-care-state", state),
      persist: (state) => {
        const temporary = file + ".tmp";
        try {
          fs.mkdirSync(path.dirname(file), { recursive: true });
          fs.writeFileSync(
            temporary,
            JSON.stringify({
              config: state.config,
              history: state.history,
              consecutiveFailures: state.consecutiveFailures,
            }),
            { mode: 0o600 },
          );
          fs.renameSync(temporary, file);
        } finally {
          fs.rmSync(temporary, { force: true });
        }
      },
    },
    config,
    history,
    failures,
  );
}
const uuid = z.string().uuid();
const doc = z.object({ project_id: uuid, node_id: uuid });
const schemas: Record<string, z.ZodTypeAny> = {
  ping: z.object({}),
  "workspace.list": z.object({}),
  "project.create": z.object({ name: z.string().min(1).max(500) }),
  "project.structure": z.object({ project_id: uuid }),
  "research.get": z.object({ project_id: uuid }),
  "research.set": z.object({
    project_id: uuid,
    revision: z.string(),
    data: z.record(z.unknown()),
  }),
  "git.status": z.object({ project_id: uuid }),
  "git.init": z.object({ project_id: uuid }),
  "git.commit": z.object({
    project_id: uuid,
    message: z.string().min(1).max(2000),
  }),
  "project.recover": z.object({ project_id: uuid }),
  "node.create": z.object({
    project_id: uuid,
    kind: z.enum([
      "part",
      "chapter",
      "scene",
      "character",
      "world",
      "note",
      "reference",
      "term",
      "timeline",
    ]),
    title: z.string().min(1).max(500),
    parent: z.string().optional(),
    content: z.string().max(20_000_000).optional(),
  }),
  "node.update": doc.extend({
    title: z.string().min(1).max(500).optional(),
    parent: z.string().optional(),
    status: z.string().optional(),
    memo: z.string().optional(),
    order: z.number().finite().optional(),
  }),
  "node.delete": doc,
  "node.reorder": z.object({
    project_id: uuid,
    parent: z.string(),
    revision: z.string().regex(/^[a-f0-9]{64}$/),
    node_ids: z.array(uuid).max(10000),
  }),
  "document.read": doc,
  "document.check": doc,
  "document.propose": doc.extend({
    revision: z.string(),
    after: z.string().max(20000000),
  }),
  "document.write": doc.extend({
    revision: z.string().regex(/^[a-f0-9]{64}$/),
    content: z.string().max(20_000_000),
  }),
  "recovery.list": z.object({}),
  "recovery.read": doc,
  "recovery.write": doc.extend({
    base_revision: z.string().regex(/^[a-f0-9]{64}$/),
    revision: z.string().regex(/^(|[a-f0-9]{64})$/),
    content: z.string().max(20_000_000),
  }),
  "recovery.remove": doc.extend({
    revision: z.string().regex(/^[a-f0-9]{64}$/),
  }),
  search: z.object({
    project_id: uuid.optional(),
    query: z.string().max(1000),
    case_sensitive: z.boolean().optional(),
  }),
  "settings.get": z.object({}),
  "settings.recover": z.object({}),
  "settings.set": z.record(z.unknown()),
  "snippets.get": z.object({ project_id: uuid }),
  "snippets.read": z.object({ project_id: uuid }),
  "snippets.write": z.object({
    project_id: uuid,
    revision: z.string().max(128),
    data: z.record(z.unknown()),
  }),
  "snippets.set": z.object({
    project_id: uuid,
    revision: z.string().max(128).optional(),
    data: z.record(z.unknown()),
  }),
  "presets.get": z.object({ project_id: uuid }),
  "presets.set": z.object({ project_id: uuid, data: z.record(z.unknown()) }),
  "history.list": z.object({ project_id: uuid, node_id: z.string() }),
  "history.read": z.object({
    project_id: uuid,
    node_id: z.string(),
    snapshot: z.string().max(200),
  }),
  "history.restore": z.object({
    project_id: uuid,
    node_id: z.string(),
    snapshot: z.string().max(200),
    revision: z.string().optional(),
  }),
  "export.submit": z.object({
    project_id: uuid,
    format: z.enum(["docx", "pdf", "md", "html", "epub"]),
    node_ids: z.array(uuid).optional(),
    selection_order: z.boolean().optional(),
    preset: z.record(z.unknown()),
    title: z.string().optional(),
    range: z
      .object({
        node_id: uuid,
        revision: z.string(),
        start: z.number().int().nonnegative(),
        end: z.number().int().positive(),
      })
      .optional(),
  }),
  "export.list": z.object({ project_id: uuid }),
  "diagnostics.list": z.object({}),
  "export.status": z.object({ job_id: uuid }),
  "export.cancel": z.object({ job_id: uuid }),
  "backup.create": z.object({}),
  "ai.apply": z.object({
    proposal_id: uuid,
    approved: z.literal(true),
    proposal_digest: z.string().regex(/^[a-f0-9]{64}$/),
    base_revision: z.string().regex(/^[a-f0-9]{64}$/),
  }),
  "ai.reject": z.object({ proposal_id: uuid }),
  "ai.proposals": z.object({}),
  "ai.revoke": z.object({}),
  "session.list": z.object({
    project_id: uuid,
    cursor: z.number().int().min(0).max(1024).optional(),
  }),
  "session.read": z.object({ project_id: uuid, session_id: uuid }),
  "session.save": z.object({
    project_id: uuid,
    session_id: uuid,
    data: z.unknown(),
  }),
};
function notify(event: string, data: any) {
  if (win && !win.isDestroyed())
    win.webContents.send("novel:event", { event, data });
}
function stopCore() {
  stopPi("CORE_STOPPED: Coreの接続を切り替えました");
  carePlans.clear();
  updateCareAI();
  core?.kill();
  core = null;
  for (const p of pending.values()) {
    clearTimeout(p.timer);
    p.reject(new Error("CORE_STOPPED: Coreを再接続してください"));
  }
  pending.clear();
}
function startCore(root: string) {
  if (!path.isAbsolute(root)) throw new Error("PATH");
  stopCore();
  workspace = root;
  artifacts.clear();
  activePlugins.clear();
  token = randomBytes(32).toString("hex");
  const child = spawn(corePath, [root, tools], {
    windowsHide: true,
    stdio: ["pipe", "pipe", "pipe"],
    env: {
      ...process.env,
      NOVEL_RPC_TOKEN: token,
      ...(process.platform === "win32"
        ? { NOVEL_PARENT_PID: String(process.pid) }
        : {}),
    },
  });
  core = child;
  createInterface({ input: child.stdout! }).on("line", (line) => {
    try {
      const res = JSON.parse(line);
      const p = pending.get(res.id);
      if (p) {
        clearTimeout(p.timer);
        pending.delete(res.id);
        res.error
          ? p.reject(new Error(res.error.message))
          : p.resolve(res.result);
      }
    } catch {
      notify("diagnostic", { message: "Core応答形式エラー" });
    }
  });
  child.stderr?.on("data", () => {});
  child.on("error", () => {
    if (core !== child) return;
    stopCore();
    notify("core-stopped", {});
  });
  child.on("exit", () => {
    if (core !== child) return;
    core = null;
    stopPi("CORE_STOPPED: Coreが停止したためPiを中止しました");
    carePlans.clear();
    updateCareAI();
    for (const p of pending.values()) {
      clearTimeout(p.timer);
      p.reject(new Error("CORE_STOPPED: 未保存の文書を維持しています"));
    }
    pending.clear();
    notify("core-stopped", {});
  });
  child.stdin!.on("error", () => {
    if (core !== child) return;
    stopCore();
    notify("core-stopped", {});
  });
  fs.mkdirSync(app.getPath("userData"), { recursive: true });
  fs.writeFileSync(
    path.join(app.getPath("userData"), "workspace.json"),
    JSON.stringify({ root }),
  );
}
function rpc(
  method: string,
  params: object = {},
  actor = "ui",
  timeoutMs?: number,
): Promise<any> {
  if (
    memoryGuard?.isLocked() &&
    (actor !== "ui" || !memoryAllowedRPC.has(method))
  )
    return Promise.reject(
      new Error("MEMORY_LIMIT: メモリ保護のため新しい処理を停止しています"),
    );
  if (!core?.stdin?.writable)
    return Promise.reject(new Error("CORE_STOPPED: 再接続が必要です"));
  if (pending.size >= 128)
    return Promise.reject(new Error("BUSY: Coreの処理待ちが多すぎます"));
  return new Promise((resolve, reject) => {
    const id = randomUUID();
    const line =
      JSON.stringify({ api_version: "1.0", id, token, actor, method, params }) +
      "\n";
    const bytes = Buffer.byteLength(line);
    let queuedBytes = 0;
    for (const entry of pending.values()) queuedBytes += entry.bytes;
    if (bytes > 64 * 1024 * 1024) {
      reject(new Error("LIMIT: Coreへ送るデータが大きすぎます"));
      return;
    }
    if (queuedBytes + bytes > 64 * 1024 * 1024) {
      reject(new Error("BUSY: Coreの処理待ちのデータ量が多すぎます"));
      return;
    }
    const timer = setTimeout(
      () => {
        pending.delete(id);
        reject(new Error("TIMEOUT: Core応答期限"));
      },
      timeoutMs ??
        (method.startsWith("backup.") ||
        method.startsWith("document.import_docx")
          ? 150_000
          : 30_000),
    );
    pending.set(id, { resolve, reject, timer, bytes });
    core!.stdin!.write(line);
  });
}
function sender(event: Electron.IpcMainInvokeEvent) {
  if (
    event.sender !== win.webContents ||
    event.senderFrame !== win.webContents.mainFrame
  )
    throw new Error("SENDER: 信頼されないIPC");
  const url = event.senderFrame?.url;
  const expected = pathToFileURL(
    path.join(__dirname, "renderer/index.html"),
  ).href;
  if (
    url !== expected &&
    !(process.env.NOVEL_DEV_URL && url === process.env.NOVEL_DEV_URL + "/")
  )
    throw new Error("ORIGIN: 信頼されない送信元");
}
function trustedPath(file: string) {
  const root = fs.realpathSync(workspace);
  let check = root;
  for (const part of relativeWithin(root, path.resolve(file)).split(path.sep)) {
    check = path.join(check, part);
    if (fs.lstatSync(check).isSymbolicLink()) throw new Error("PATH: symlink");
  }
  const abs = fs.realpathSync(file);
  relativeWithin(root, abs);
  return abs;
}
function providerSecret() {
  const file = path.join(app.getPath("userData"), "provider.enc");
  if (!fs.existsSync(file)) return "";
  if (
    !safeStorage.isEncryptionAvailable() ||
    (process.platform === "linux" &&
      safeStorage.getSelectedStorageBackend() === "basic_text")
  )
    throw new Error("AUTH: 安全なOSストレージを利用できません");
  return safeStorage.decryptString(fs.readFileSync(file));
}
const piContexts = new Map<
  string,
  {
    revision: string;
    snapshot?: any;
    delta?: string;
    deltaTimer?: NodeJS.Timeout;
    progressTimer?: NodeJS.Timeout;
    progressAt?: number;
  }
>();
function flushPiText(run: PiRun) {
  const context = piContexts.get(run.id);
  if (!context) return;
  clearTimeout(context.deltaTimer);
  context.deltaTimer = undefined;
  if (!context.delta) return;
  const text = context.delta;
  context.delta = "";
  if (run.profile === "maintenance") {
    careAI.text += text;
    updateCareAI();
  } else piNotice(run, { type: "text", text });
  if (!run.terminal) reportPiProgress(run);
}
function piNotice(run: PiRun, message: any) {
  notify("ai", {
    ...message,
    run_id: run.id,
    generation: run.generation,
    session_id: run.sessionId,
    profile: run.profile,
  });
}
function reportPiProgress(run: PiRun, progress: PiProgress = piProgress(run)) {
  const context = piContexts.get(run.id);
  if (
    context &&
    progress.state === "running" &&
    Date.now() - (context.progressAt || 0) < 50
  ) {
    if (!context.progressTimer)
      context.progressTimer = setTimeout(() => {
        context.progressTimer = undefined;
        if (piHarness.current() === run) reportPiProgress(run);
      }, 50);
    return;
  }
  if (context) {
    clearTimeout(context.progressTimer);
    context.progressTimer = undefined;
    context.progressAt = Date.now();
  }
  if (run.profile === "maintenance") {
    careAI.progress = progress;
    updateCareAI();
  } else piNotice(run, { type: "progress", progress });
}
function careAIState() {
  for (const [id, entry] of carePlans)
    if (entry.plan.expires_at <= Date.now()) carePlans.delete(id);
  return { ...careAI, proposals: [...carePlans.values()].map((v) => v.plan) };
}
function updateCareAI() {
  notify("care-ai", careAIState());
}
function stopPi(reason = "CANCELLED: Pi処理を停止しました", graceful = false) {
  chatgptBridge?.close();
  chatgptBridge = undefined;
  const active = piHarness.current();
  const progress = active
    ? piProgress(
        active,
        reason.startsWith("CANCELLED:") ? "cancelled" : "error",
      )
    : undefined;
  const run = piHarness.invalidate();
  if (run) flushPiText(run);
  clearTimeout(piWatchdog);
  clearTimeout(piIdleTimer);
  piIdleTimer = undefined;
  piWatchdog = undefined;
  for (const context of piContexts.values())
    clearTimeout(context.progressTimer);
  piContexts.clear();
  piToolRegistry.clear();
  piGeneration++;
  const child = pi;
  pi = null;
  piBusy = false;
  piQueue = { frames: 0, bytes: 0 };
  if (child && graceful && run) {
    child.stdin?.write(
      JSON.stringify({ type: "cancel", run_id: run.id }) + "\n",
    );
    const timer = setTimeout(() => child.kill(), 2000);
    child.once("exit", () => clearTimeout(timer));
  } else child?.kill();
  if (run?.profile === "maintenance") {
    for (const [id, entry] of carePlans)
      if (entry.plan.run_id === run.id && !entry.plan.ready)
        carePlans.delete(id);
    careAI.busy = false;
    careAI.error = reason;
    updateCareAI();
  }
  if (run) reportPiProgress(run, progress);
  if (run)
    piNotice(
      run,
      reason.startsWith("CANCELLED:")
        ? { type: "done", cancelled: true }
        : { type: "error", message: reason },
    );
  return !!child;
}
function careCheckpointFile() {
  return path.join(app.getPath("userData"), "maintenance-checkpoint.json");
}
function readCareCheckpoint(): PiCheckpoint | undefined {
  const file = careCheckpointFile();
  if (!fs.existsSync(file)) return undefined;
  if (fs.lstatSync(file).isSymbolicLink())
    throw new Error(
      "SCHEMA: 保守会話の記録を確認できません。元のファイルを保持しています",
    );
  const descriptor = fs.openSync(
    file,
    fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0),
  );
  try {
    const stat = fs.fstatSync(descriptor);
    if (!stat.isFile() || stat.size > 1024 * 1024)
      throw new Error(
        "SCHEMA: 保守会話の記録が大きすぎます。元のファイルを保持しています",
      );
    const buffer = Buffer.alloc(1024 * 1024 + 1);
    let bytes = 0,
      read = 0;
    while (
      bytes < buffer.length &&
      (read = fs.readSync(
        descriptor,
        buffer,
        bytes,
        buffer.length - bytes,
        null,
      )) > 0
    )
      bytes += read;
    if (bytes > 1024 * 1024)
      throw new Error(
        "SCHEMA: 保守会話の記録が大きすぎます。元のファイルを保持しています",
      );
    return validateCheckpoint(
      JSON.parse(buffer.subarray(0, bytes).toString("utf8")),
    );
  } finally {
    fs.closeSync(descriptor);
  }
}
function saveCareCheckpoint(data: PiCheckpoint) {
  const file = careCheckpointFile();
  if (fs.existsSync(file) && fs.lstatSync(file).isSymbolicLink())
    throw new Error("PATH: 保守記録のリンクは禁止です");
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    const descriptor = fs.openSync(temporary, "wx", 0o600);
    try {
      fs.writeFileSync(descriptor, JSON.stringify(data));
      fs.fsyncSync(descriptor);
    } finally {
      fs.closeSync(descriptor);
    }
    fs.renameSync(temporary, file);
    if (process.platform !== "win32") {
      const directory = fs.openSync(path.dirname(file), "r");
      try {
        fs.fsyncSync(directory);
      } finally {
        fs.closeSync(directory);
      }
    }
  } finally {
    fs.rmSync(temporary, { force: true });
  }
}
function proposalMetadata(proposal: any) {
  return {
    id: proposal.id,
    project_id: proposal.project_id,
    node_id: proposal.node_id,
    revision: proposal.revision,
    digest: proposal.digest,
    title: proposal.title,
    reason: proposal.reason,
  };
}
function piToolNames(run: PiRun) {
  return new Set(
    run.profile === "maintenance"
      ? [
          "get_runtime_health",
          "list_maintenance_actions",
          "propose_maintenance_action",
        ]
      : [
          "read_scene",
          "search_manuscript",
          "get_character",
          "get_world_setting",
          "query_context",
          ...(run.mode === "critique" ? [] : ["propose_edit"]),
          ...piToolRegistry.keys(),
        ],
  );
}
async function piTool(run: PiRun, message: any) {
  if (memoryGuard?.isLocked())
    throw new Error("MEMORY_LIMIT: 保護中はPiのツールを停止しています");
  piHarness.tool(run, message.method, message.params);
  const p = message.params || {};
  if (run.profile === "maintenance") {
    const snapshot = piContexts.get(run.id)?.snapshot;
    if (!snapshot) throw new Error("STALE_RUN: 点検記録は失効しました");
    if (message.method === "care.health") return snapshot;
    if (message.method === "care.actions")
      return [
        {
          recipe_id: "inspect-and-repair",
          description:
            "現在の状態を再点検し、既存の安全な整理・停止Core復旧だけを行う。入力や保存中は延期する。",
        },
      ];
    const request = z
      .object({
        recipe_id: z.literal("inspect-and-repair"),
        snapshot_id: uuid,
        reason: z.string().max(2000),
      })
      .strict()
      .parse(p);
    if (request.snapshot_id !== snapshot.snapshot_id)
      throw new Error("STALE_RUN: 点検記録が一致しません");
    careAIState();
    if (carePlans.size >= 8) throw new Error("BUDGET: 対処案は8件までです");
    const plan = {
      id: randomUUID(),
      recipe_id: request.recipe_id,
      snapshot_id: request.snapshot_id,
      reason: request.reason,
      expires_at: Date.now() + 120_000,
      run_id: run.id,
      ready: false,
    };
    carePlans.set(plan.id, { plan, core, workspace });
    updateCareAI();
    return { id: plan.id, state: "proposed", recipe_id: plan.recipe_id };
  }
  let method = message.method;
  let params: any = p;
  let result: any;
  let proposal: any;
  if (method === "plugin.tool") {
    const request = z
      .object({ name: z.string().max(100), args: z.record(z.unknown()) })
      .strict()
      .parse(p);
    const entry = piToolRegistry.get(request.name);
    if (!entry) throw new Error("PERMISSION: 未承認のAIツールです");
    method = entry.operation.method;
    params = {
      ...entry.operation.args,
      ...request.args,
      project_id: run.projectId,
    };
    const grant = activePlugins.get(entry.plugin_id);
    params.node_id ||= grant?.node_ids[0];
    if (params.node_id && !run.nodeIds.includes(params.node_id))
      throw new Error("PERMISSION: 対象原稿は承認範囲外です");
    if (method === "ai.propose") {
      params = piProposalSchema.parse(params);
      piHarness.proposal(run, params);
    }
    const generation = piGeneration;
    result = (
      await runPlugin(entry.plugin_id, { method, args: params }, () => {
        piHarness.ensure(run);
        if (generation !== piGeneration || !piToolRegistry.has(request.name))
          throw new Error("STALE_RUN: Pluginの許可が変更されました");
      })
    ).data;
  } else {
    if (method === "document.read")
      params = z
        .object({
          project_id: uuid,
          node_id: uuid,
          start: z.number().int().nonnegative().optional(),
        })
        .strict()
        .parse(p);
    else if (method === "search")
      params = z
        .object({
          project_id: uuid,
          query: z.string().min(1).max(1000),
          node_id: uuid.optional(),
        })
        .strict()
        .parse(p);
    else if (method === "research.context")
      params = z
        .object({ project_id: uuid, focus_node_id: uuid.optional() })
        .strict()
        .parse(p);
    else if (method === "ai.propose") params = piProposalSchema.parse(p);
    else throw new Error("PERMISSION: 未登録のPiツールです");
    piHarness.ensure(run);
    result = await rpc(method, params, "pi");
  }
  if (method === "ai.propose") proposal = result;
  try {
    piHarness.ensure(run);
  } catch (error) {
    if (proposal?.id)
      await rpc("ai.reject", { proposal_id: proposal.id }).catch(() => {});
    throw error;
  }
  if (method === "document.read") {
    const excerpt = sceneExcerpt(result.content, params.start || 0, 4096);
    piHarness.ensure(run);
    run.reads.set(params.node_id, {
      title: String(
        result.node?.title || result.title || params.node_id.slice(0, 8),
      ).slice(0, 120),
      revision: result.revision,
      start: excerpt.range.start,
      end: excerpt.range.end,
      complete: excerpt.complete,
    });
    const source = run.reads.get(params.node_id)!;
    if (
      !run.readHistory.some(
        (previous) =>
          previous.node_id === params.node_id &&
          previous.revision === source.revision &&
          previous.start === source.start &&
          previous.end === source.end,
      )
    )
      run.readHistory.push({
        ...source,
        node_id: params.node_id,
        title: source.title || params.node_id.slice(0, 8),
      });
    result = { ...result, ...excerpt };
  } else if (method === "search" && Array.isArray(result)) {
    const scope = {
      document_count: params.node_id ? 1 : run.nodeIds.length,
      complete: result.length < 50,
    };
    result = { ...boundedSearchResults(result), query: params.query, scope };
  } else if (method === "ai.propose") {
    result = proposalMetadata(proposal);
  }
  if (result && typeof result === "object" && !Array.isArray(result))
    result = {
      ...result,
      run_budget: {
        remaining_model_turns: piBudgets[run.profile].turns - run.turns,
        remaining_tools: piBudgets[run.profile].tools - run.tools,
        remaining_seconds: Math.max(
          0,
          Math.floor((run.expiresAt - Date.now()) / 1000),
        ),
      },
    };
  piHarness.result(run, result);
  if (proposal) piNotice(run, { type: "proposal", proposal });
  reportPiProgress(run);
  return result;
}
async function piMessage(host: ChildProcess, message: any) {
  if (pi !== host) return;
  let run: PiRun;
  try {
    run = piHarness.event(message);
  } catch (error) {
    if (String(error).includes("STALE_RUN")) return;
    throw error;
  }
  if (message.type === "tool") {
    run.phase =
      (
        {
          "document.read": "原稿を読み取り",
          search: "原稿を検索",
          "research.context": "資料を確認",
          "ai.propose": "修正案を作成",
          "plugin.tool": "拡張ツールを使用",
          "care.health": "点検数値を取得",
          "care.actions": "定型対処を確認",
          "care.propose": "対処案を作成",
        } as Record<string, string>
      )[message.method] || "許可されたツールを使用";
    try {
      const result = await piTool(run, message);
      piHarness.ensure(run);
      host.stdin?.write(
        JSON.stringify({
          type: "tool-result",
          id: message.id,
          run_id: run.id,
          generation: run.generation,
          result,
        }) + "\n",
      );
    } catch (error) {
      if (pi !== host || piHarness.current() !== run) return;
      const code =
        /(?:^|\s)([A-Z_]{2,30}):/.exec(String(error))?.[1] || "SCHEMA";
      host.stdin?.write(
        JSON.stringify({
          type: "tool-result",
          id: message.id,
          run_id: run.id,
          generation: run.generation,
          error:
            run.profile === "maintenance"
              ? `${code}: 保守ツールの要求を拒否しました`
              : String(error).slice(0, 2000),
        }) + "\n",
      );
    }
    return;
  }
  if (message.type === "turn") {
    run.phase = "応答を生成";
    reportPiProgress(run);
    return;
  }
  if (message.type === "output-size") {
    reportPiProgress(run);
    return;
  }
  if (message.type === "checkpoint") {
    run.phase = "会話を記録";
    reportPiProgress(run);
    const snapshot = validateCheckpoint(message.checkpoint, piToolNames(run));
    if (
      snapshot.id !== run.sessionId ||
      snapshot.profile !== run.profile ||
      snapshot.context_key !== run.contextKey
    )
      throw new Error("PROTOCOL: 会話の対象が一致しません");
    if (run.profile === "author") {
      const result = await rpc("session.checkpoint.write", {
        project_id: run.projectId,
        session_id: run.sessionId,
        revision: piContexts.get(run.id)!.revision,
        data: snapshot,
      });
      piHarness.ensure(run);
      piContexts.get(run.id)!.revision = result.revision;
    } else saveCareCheckpoint(snapshot);
    return;
  }
  if (message.type === "text") {
    const context = piContexts.get(run.id)!;
    context.delta = (context.delta || "") + message.text;
    if (!context.deltaTimer)
      context.deltaTimer = setTimeout(() => {
        if (piHarness.current() === run) flushPiText(run);
      }, 50);
    if (Buffer.byteLength(context.delta) >= 4096) flushPiText(run);
    return;
  }
  if (message.type === "done" || message.type === "error") {
    flushPiText(run);
    if (run.profile === "author") await rpc("ai.revoke").catch(() => {});
    piHarness.ensure(run);
    reportPiProgress(
      run,
      piProgress(
        run,
        message.type === "error"
          ? "error"
          : message.cancelled
            ? "cancelled"
            : "done",
      ),
    );
    piHarness.finish(run);
    chatgptBridge?.close();
    chatgptBridge = undefined;
    piBusy = false;
    piContexts.delete(run.id);
    clearTimeout(piWatchdog);
    piWatchdog = undefined;
    clearTimeout(piIdleTimer);
    piIdleTimer = setTimeout(() => {
      if (pi === host && !piBusy && !piHarness.current()) {
        pi = null;
        host.kill();
      }
    }, 15_000);
    if (run.profile === "maintenance") {
      careAI.busy = false;
      careAI.error =
        message.type === "error" ? String(message.message).slice(0, 2000) : "";
      for (const [id, entry] of carePlans)
        if (entry.plan.run_id === run.id) {
          if (message.type === "done" && !message.cancelled)
            entry.plan.ready = true;
          else carePlans.delete(id);
        }
      updateCareAI();
    }
  }
  if (run.profile === "author") piNotice(run, message);
}
function startPi() {
  if (memoryGuard?.isLocked()) throw new Error("MEMORY_LIMIT");
  if (pi) return pi;
  const allowedEnvironment: NodeJS.ProcessEnv = { ELECTRON_RUN_AS_NODE: "1" };
  // Host gets runtime necessities, never Core's token or inherited credentials.
  for (const name of [
    "PATH",
    "SystemRoot",
    "WINDIR",
    "TEMP",
    "TMP",
    "TMPDIR",
    "LANG",
    "LC_ALL",
    "DISPLAY",
    "LD_LIBRARY_PATH",
    "NODE_EXTRA_CA_CERTS",
    "SSL_CERT_FILE",
    "SSL_CERT_DIR",
    "HTTP_PROXY",
    "HTTPS_PROXY",
    "ALL_PROXY",
    "NO_PROXY",
    "http_proxy",
    "https_proxy",
    "all_proxy",
    "no_proxy",
  ])
    if (process.env[name]) allowedEnvironment[name] = process.env[name];
  const host = spawn(
    process.execPath,
    [path.join(app.getAppPath(), "dist/pi-host.mjs")],
    {
      windowsHide: true,
      env: allowedEnvironment,
      stdio: ["pipe", "pipe", "pipe"],
    },
  );
  pi = host;
  let queue = Promise.resolve();
  const queueStats = { frames: 0, bytes: 0 };
  piQueue = queueStats;
  readPiFrames(
    host.stdout!,
    (message) => {
      if (pi !== host) return;
      const bytes = Buffer.byteLength(JSON.stringify(message));
      if (
        queueStats.frames >= 512 ||
        queueStats.bytes + bytes > 2 * 1024 * 1024
      ) {
        stopPi("BUDGET: Piの応答待ち容量の上限です");
        return;
      }
      queueStats.frames++;
      queueStats.bytes += bytes;
      queue = queue
        .then(() => piMessage(host, message))
        .catch((error) => {
          if (pi === host) stopPi(String(error).slice(0, 2000));
        })
        .finally(() => {
          queueStats.frames--;
          queueStats.bytes -= bytes;
        });
    },
    (error) => {
      if (pi === host) stopPi(String(error));
    },
  );
  host.stderr?.on("data", () => {});
  host.stdin?.on("error", () => {
    if (pi === host) stopPi("HOST_STOPPED: Piへの接続が停止しました");
  });
  host.on("error", () => {
    if (pi === host) stopPi("HOST_STOPPED: Piを起動できませんでした");
  });
  host.on("exit", () => {
    if (pi === host)
      stopPi("HOST_STOPPED: Piが停止しました。保存済み会話から再開できます");
  });
  return host;
}
async function startPiRun(p: any, profile: "author" | "maintenance") {
  if (piBusy || piHarness.current()) throw new Error("BUSY: Piは処理中です");
  clearTimeout(piIdleTimer);
  piIdleTimer = undefined;
  if (memoryGuard.isLocked()) throw new Error("MEMORY_LIMIT");
  if (profile === "maintenance" && selfCare.getState().running)
    throw new Error("BUSY: 点検の完了を待ってください");
  const input = z
    .object({
      project_id: uuid.optional(),
      node_ids: z.array(uuid).min(1).max(128).optional(),
      focus_node_id: uuid.optional(),
      session_id: uuid.optional(),
      prompt: z.string().min(1).max(20_000),
      mode: z
        .enum(["proofread", "critique", "consistency", "structure", "generate"])
        .default("critique"),
      provider: z.enum(["mock", "openai", "local", "chatgpt"]),
      model: z.string().min(1).max(200),
      endpoint: z.string().max(2048).optional(),
      consented: z.literal(true),
    })
    .parse(p);
  if (profile === "author" && (!input.project_id || !input.node_ids))
    throw new Error("SCHEMA: 作品と原稿を指定してください");
  let key = "";
  let chatgptProfile: string | undefined;
  if (input.provider === "openai") {
    key = providerSecret();
    if (!key) throw new Error("AUTH: OpenAI APIキーを設定してください");
  }
  if (input.provider === "chatgpt") {
    await chatgptAuth.restore();
    if (!chatgptAuth.status().planUsageEnabled)
      throw new Error(
        "AUTH: ChatGPTにログインしてプラン利用を有効にしてください",
      );
    chatgptProfile = chatgptAuth.status().account?.id;
    const models = await chatgptConnector.client.listModels().catch(() => {
      throw new Error(
        "AUTH: ChatGPTのモデル一覧を取得できません。接続を確認してください",
      );
    });
    if (
      chatgptProfile !== chatgptAuth.status().account?.id ||
      chatgptAuth.status().busy
    )
      throw new Error(
        "CANCELLED: ChatGPTのアカウントが変わりました。再度送信してください",
      );
    if (!models.some((model) => model.slug === input.model))
      throw new Error(
        "MODEL: このChatGPTアカウントでは選択したモデルを利用できません",
      );
  }
  if (input.provider === "local") {
    const url = new URL(input.endpoint || "http://127.0.0.1:11434/v1");
    if (
      !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
      url.protocol !== "http:" ||
      url.username ||
      url.password ||
      url.hash
    )
      throw new Error(
        "NETWORK: ローカルモデルは認証を含まないループバックURLのみです",
      );
    input.endpoint = url.href;
  }
  const nodeIds = profile === "author" ? [...new Set(input.node_ids)] : [];
  if (
    profile === "author" &&
    input.focus_node_id &&
    !nodeIds.includes(input.focus_node_id)
  )
    throw new Error("PERMISSION: 焦点場面は選択した原稿の範囲内です");
  if (piBusy || piHarness.current()) throw new Error("BUSY: Piは処理中です");
  const agentTools: any[] = [];
  piToolRegistry.clear();
  piGeneration++;
  if (profile === "author")
    for (const manifest of listPlugins()) {
      const grant = activePlugins.get(manifest.plugin_id);
      if (
        !grant ||
        grant.project_id !== input.project_id ||
        !manifest.capabilities.includes("ai.tool") ||
        grant.node_ids.some((id: string) => !nodeIds.includes(id))
      )
        continue;
      for (const definition of manifest.agent_tools || []) {
        if (
          definition.operation.method === "export.submit" ||
          (input.mode === "critique" &&
            definition.operation.method === "ai.propose")
        )
          continue;
        const name = `plugin_${createHash("sha256").update(manifest.plugin_id).digest("hex").slice(0, 8)}_${definition.name.replace(/[^a-zA-Z0-9_]/g, "_").slice(0, 40)}`;
        piToolRegistry.set(name, {
          plugin_id: manifest.plugin_id,
          operation: definition.operation,
        });
        agentTools.push({
          name,
          description: definition.description,
          method: definition.operation.method,
        });
      }
    }
  let previous = profile === "maintenance" ? readCareCheckpoint() : undefined;
  const sessionId =
    profile === "maintenance"
      ? previous?.id || randomUUID()
      : input.session_id || randomUUID();
  const contextKey = createHash("sha256")
    .update(
      JSON.stringify({
        workspace,
        profile,
        project: profile === "author" ? input.project_id : undefined,
        nodes: [...nodeIds].sort(),
        focus: profile === "author" ? input.focus_node_id : undefined,
        mode: profile === "author" ? input.mode : "maintenance",
        provider: input.provider,
        chatgpt_profile: chatgptProfile,
        model: input.model,
        endpoint: input.endpoint,
        plugins: [...piToolRegistry.entries()],
      }),
    )
    .digest("hex");
  const run = piHarness.start({
    sessionId,
    profile,
    projectId: profile === "author" ? input.project_id : undefined,
    nodeIds,
    mode: profile === "author" ? input.mode : "maintenance",
    contextKey,
  });
  piBusy = true;
  piContexts.set(run.id, { revision: "" });
  piWatchdog = setTimeout(
    () => {
      if (piHarness.current() === run)
        stopPi("TIMEOUT: Piの実行期限を超えました");
    },
    Math.max(1, run.expiresAt - Date.now()),
  );
  if (profile === "author")
    piNotice(run, { type: "started", phase: "preparing" });
  else {
    careAI = { busy: true, text: "", error: "" };
    updateCareAI();
  }
  reportPiProgress(run);
  try {
    if (profile === "author") {
      await rpc("ai.grant", {
        project_id: input.project_id,
        node_ids: nodeIds,
      });
      piHarness.ensure(run);
      try {
        const saved = await rpc("session.checkpoint.read", {
          project_id: input.project_id,
          session_id: sessionId,
        });
        piHarness.ensure(run);
        previous = validateCheckpoint(saved.data);
        piContexts.get(run.id)!.revision = saved.revision;
      } catch (error) {
        if (!String(error).includes("NOT_FOUND:")) throw error;
      }
    } else {
      const renderer = await rendererHealth();
      piHarness.ensure(run);
      let responsive: boolean | null = null;
      if (core) {
        try {
          await rpc("ping", {}, "ui", 2000);
          responsive = true;
        } catch {
          responsive = false;
        }
      }
      piHarness.ensure(run);
      const sample = memoryGuard.getState().sample;
      const snapshot = {
        snapshot_id: randomUUID(),
        created_at: Date.now(),
        core_alive: !!core,
        core_responsive: responsive,
        sample_complete: sample?.complete || false,
        app_resident_bytes: sample?.totalBytes ?? null,
        pending_requests: pending.size,
        open_documents: renderer.openDocuments,
        unsaved_documents: renderer.unsavedDocuments,
        failed_saves: renderer.failedSaves,
        conflicts: renderer.conflicts,
        document_models: renderer.documentModels,
        renderer_busy: renderer.busy,
        renderer_composing: renderer.composing,
      };
      const fingerprint = createHash("sha256")
        .update(
          JSON.stringify({
            core: snapshot.core_alive,
            responsive,
            memory_bucket: Math.floor(
              (snapshot.app_resident_bytes || 0) / (64 * 1024 * 1024),
            ),
            unsaved: snapshot.unsaved_documents,
            failed: snapshot.failed_saves,
            conflicts: snapshot.conflicts,
          }),
        )
        .digest("hex");
      const now = Date.now();
      for (let i = careAnalyses.length - 1; i >= 0; i--)
        if (careAnalyses[i].time <= now - 3_600_000) careAnalyses.splice(i, 1);
      if (
        careAnalyses.length >= 6 ||
        careAnalyses.some(
          (a) => a.fingerprint === fingerprint && a.time > now - 300_000,
        )
      )
        throw new Error(
          "BUDGET: 同じ状態の分析は5分間隔、全体で1時間6回までです。通常の点検は利用できます",
        );
      careAnalyses.push({ time: now, fingerprint });
      piContexts.get(run.id)!.snapshot = snapshot;
    }
    piHarness.ensure(run);
    const checkpoint =
      previous?.context_key === contextKey && previous.profile === profile
        ? previous
        : undefined;
    if (previous && !checkpoint && profile === "author")
      piNotice(run, {
        type: "context-reset",
        message:
          "対象・モード・接続先が変わったため、AIの文脈を新しくしました。表示用の会話履歴は保持しています。",
      });
    const host = startPi();
    if (input.provider === "chatgpt") {
      chatgptBridge = await new ChatGPTBridge(
        chatgptConnector.client,
        input.model,
        () => piHarness.ensure(run),
      ).start();
      piHarness.ensure(run);
      input.endpoint = chatgptBridge.endpoint;
      key = chatgptBridge.key;
    }
    host.stdin!.write(
      JSON.stringify({
        type: "prompt",
        ...input,
        profile,
        node_ids: nodeIds,
        session_id: sessionId,
        run_id: run.id,
        generation: run.generation,
        context_key: contextKey,
        key,
        agent_tools: agentTools,
        checkpoint,
        ...(profile === "maintenance"
          ? {
              project_id: undefined,
              prompt:
                "今回の点検数値を確認して、実装済みの安全な対処案を提案してください。原稿や執筆会話は参照しません。",
            }
          : {}),
      }) + "\n",
    );
    return { started: true, run_id: run.id, session_id: sessionId, profile };
  } catch (error) {
    const owned = piHarness.current() === run;
    if (owned) stopPi(String(error).slice(0, 2000));
    if (owned && profile === "author") await rpc("ai.revoke").catch(() => {});
    throw error;
  }
}
protocol.registerSchemesAsPrivileged([
  {
    scheme: "novel-asset",
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
    },
  },
]);
app.whenReady().then(async () => {
  if (process.env.NOVEL_USER_DATA)
    app.setPath("userData", process.env.NOVEL_USER_DATA);
  updater = new AppUpdater(
    app.getVersion(),
    path.join(app.getPath("userData"), "updates"),
  );
  // One normal application instance per user-data profile. A second launch
  // focuses the owner instead of opening another Core and memory budget.
  if (!app.requestSingleInstanceLock()) {
    app.quit();
    return;
  }
  app.on("second-instance", () => {
    if (!win || win.isDestroyed()) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  });
  chatgptConnector = new OfficialChatGPTConnector(
    createChatGPT({
      appName: "Novel IDE",
      appId: "jp.novel.ide",
      redirectPort: 0,
      sendHostId: true,
      storageDir: path.join(app.getPath("userData"), "chatgpt"),
      credentialEncryption: {
        id: "electron-safe-storage-v1",
        isAvailable: () =>
          safeStorage.isEncryptionAvailable() &&
          (process.platform !== "linux" ||
            safeStorage.getSelectedStorageBackend() !== "basic_text"),
        encrypt: (text) => safeStorage.encryptString(text),
        decrypt: (bytes) => safeStorage.decryptString(Buffer.from(bytes)),
      },
      openBrowser: async (url) => {
        const target = new URL(url);
        if (target.origin !== "https://auth.openai.com")
          throw new Error("Invalid authorization origin");
        await shell.openExternal(url);
      },
    }),
  );
  chatgptAuth = new ChatGPTAuth(chatgptConnector, 600_000);
  await chatgptAuth.restore().catch(() => {});
  let previous = "";
  try {
    previous = JSON.parse(
      fs.readFileSync(
        path.join(app.getPath("userData"), "workspace.json"),
        "utf8",
      ),
    ).root;
  } catch {}
  startCore(
    process.env.NOVEL_WORKSPACE ||
      previous ||
      path.join(app.getPath("documents"), "Novel IDE Workspace"),
  );
  protocol.handle("novel-asset", async (request) => {
    const u = new URL(request.url);
    const known = artifacts.get(u.hostname);
    let file: string;
    if (known) {
      file = trustedPath(known);
    } else {
      try {
        uuid.parse(u.hostname);
        const rel = decodeURIComponent(u.pathname).slice(1);
        if (
          !/^(assets|references)\//.test(rel) ||
          rel.split("/").some((s) => s === ".." || s === ".")
        )
          throw new Error("PATH");
        file = trustedPath(path.join(workspace, "projects", u.hostname, rel));
        if (!/\.(png|jpe?g|gif|webp|pdf)$/i.test(file)) throw new Error("TYPE");
      } catch {
        return new Response("Not found", { status: 404 });
      }
    }
    return new Response(fs.readFileSync(file), {
      headers: {
        "Content-Type": file.endsWith(".pdf")
          ? "application/pdf"
          : file.endsWith(".png")
            ? "image/png"
            : /\.jpe?g$/i.test(file)
              ? "image/jpeg"
              : file.endsWith(".webp")
                ? "image/webp"
                : file.endsWith(".gif")
                  ? "image/gif"
                  : "application/octet-stream",
        "Content-Security-Policy": "default-src 'none'",
      },
    });
  });
  win = new BrowserWindow({
    width: 1460,
    height: 940,
    minWidth: 1000,
    minHeight: 680,
    backgroundColor: "#12151c",
    title: "Novel IDE",
    icon: path.join(
      app.isPackaged ? process.resourcesPath : path.resolve("build"),
      "icon.png",
    ),
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      spellcheck: false,
    },
  });
  win.webContents.session.webRequest.onBeforeRequest(
    { urls: ["http://*/*", "https://*/*"] },
    (details, callback) => {
      callback({
        cancel:
          !process.env.NOVEL_DEV_URL ||
          !details.url.startsWith(process.env.NOVEL_DEV_URL + "/"),
      });
    },
  );
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  win.webContents.on("will-attach-webview", (e) => e.preventDefault());
  win.on("close", (event) => {
    if (!closing) {
      event.preventDefault();
      notify("before-close", {});
    }
  });
  selfCare = createSelfCare();
  memoryGuard = createMemoryGuard();
  ipcMain.handle(
    "novel:call",
    async (event, method: string, params: unknown) => {
      sender(event);
      if (!schemas[method]) throw new Error("METHOD: 許可されていません");
      const parsed = schemas[method].parse(params);
      if (method === "ai.revoke")
        stopPi("PERMISSION: 原稿の読取許可を取り消しました");
      const result = await rpc(method, parsed);
      if (method === "document.write" || method === "ai.apply")
        notify("document.saved", {
          project_id: (parsed as any).project_id,
          node_id: (parsed as any).node_id,
          revision: result.revision,
        });
      if (
        ["node.create", "node.update", "node.delete", "node.reorder"].includes(
          method,
        )
      )
        notify("project.changed", { project_id: (parsed as any).project_id });
      if (method === "export.list") {
        for (const record of result) {
          for (const file of record.artifacts || [])
            artifacts.set(record.id, file);
          record.preview_url = `novel-asset://${record.id}/artifact.pdf`;
        }
      }
      if (method === "export.status") {
        for (const file of result.artifacts || [])
          artifacts.set(result.id, file);
        result.preview_url = `novel-asset://${result.id}/artifact.pdf`;
      }
      return result;
    },
  );
  ipcMain.handle("novel:system", async (event, action: string, p: any = {}) => {
    sender(event);
    if (memoryGuard.isLocked() && !memoryAllowedSystem.has(action))
      throw new Error(
        "MEMORY_LIMIT: メモリ保護のため新しい処理を停止しています",
      );
    switch (action) {
      case "update.status":
        return updater.getStatus();
      case "update.check":
        updater.setToken(updateToken());
        return updater.check();
      case "update.download":
        return updater.download();
      case "update.release":
        await shell.openExternal(updater.getStatus().releaseUrl);
        return updater.getStatus();
      case "update.reveal":
        shell.showItemInFolder(await updater.verifiedFile());
        return updater.getStatus();
      case "update.token-status":
        return { configured: fs.existsSync(updateTokenPath()) };
      case "update.token-save": {
        const token = z
          .string()
          .min(1)
          .max(8192)
          .regex(/^[A-Za-z0-9_]+$/)
          .parse(p.token);
        if (
          !safeStorage.isEncryptionAvailable() ||
          (process.platform === "linux" &&
            safeStorage.getSelectedStorageBackend() === "basic_text")
        )
          throw new Error("UPDATE: OSの暗号化ストレージを利用できません");
        const directory = path.dirname(updateTokenPath());
        fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
        const temporary = path.join(
          directory,
          `update-github-${randomUUID()}.tmp`,
        );
        try {
          fs.writeFileSync(temporary, safeStorage.encryptString(token), {
            mode: 0o600,
            flag: "wx",
          });
          fs.renameSync(temporary, updateTokenPath());
        } finally {
          if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
        }
        updater.setToken(token);
        return { configured: true };
      }
      case "update.token-clear":
        fs.rmSync(updateTokenPath(), { force: true });
        updater.setToken("");
        return { configured: false };
      case "memory.status":
        return memoryGuard.getState();
      case "memory.retry":
        await memoryGuard.retry();
        return memoryGuard.getState();
      case "memory.open-logs": {
        fs.mkdirSync(memoryLogsDirectory(), { recursive: true, mode: 0o700 });
        const error = await shell.openPath(memoryLogsDirectory());
        if (error) throw new Error("IO: ログフォルダーを開けません");
        return {};
      }
      case "self-care.status":
        return selfCare.getState();
      case "self-care.ai-status":
        return careAIState();
      case "self-care.ai-analyze":
        return startPiRun(
          { ...p, prompt: "点検数値を分析してください" },
          "maintenance",
        );
      case "self-care.ai-apply": {
        const id = uuid.parse(p.proposal_id);
        const entry = carePlans.get(id);
        if (
          !entry ||
          !entry.plan.ready ||
          entry.plan.expires_at <= Date.now() ||
          entry.workspace !== workspace ||
          entry.core !== core
        )
          throw new Error(
            "STALE_RUN: 対処案は失効しました。現在の状態を再点検してください",
          );
        if (piBusy || selfCare.getState().running)
          throw new Error("BUSY: 処理の完了を待ってください");
        carePlans.delete(id);
        updateCareAI();
        return selfCare.run(true);
      }
      case "self-care.ai-reject":
        carePlans.delete(uuid.parse(p.proposal_id));
        updateCareAI();
        return careAIState();
      case "self-care.configure":
        return selfCare.configure(careConfigSchema.parse(p));
      case "self-care.run":
        return selfCare.run(true);
      case "self-care.renderer-report": {
        const { id, health } = z
          .object({ id: z.string().uuid(), health: rendererHealthSchema })
          .strict()
          .parse(p);
        const request = careRequests.get(id);
        if (!request) throw new Error("NOT_FOUND: 点検要求の期限切れ");
        careRequests.delete(id);
        clearTimeout(request.timer);
        request.resolve(health);
        return {};
      }
      case "preset.share": {
        const preset = z.record(z.unknown()).parse(p.preset);
        const result = await dialog.showSaveDialog(win, {
          defaultPath: "novel-export-preset.json",
          filters: [{ name: "JSON", extensions: ["json"] }],
        });
        if (result.canceled || !result.filePath) return null;
        fs.writeFileSync(result.filePath, JSON.stringify(preset, null, 2));
        return { saved: true };
      }
      case "preset.import": {
        const selected = await dialog.showOpenDialog(win, {
          properties: ["openFile"],
          filters: [{ name: "JSON", extensions: ["json"] }],
        });
        if (selected.canceled) return null;
        const file = selected.filePaths[0];
        if (fs.statSync(file).size > 100000) throw new Error("LIMIT: preset");
        const preset = z
          .object({
            id: z
              .string()
              .min(1)
              .regex(/^[a-zA-Z0-9_-]+$/),
            name: z.string().min(1),
          })
          .passthrough()
          .parse(JSON.parse(fs.readFileSync(file, "utf8")));
        return preset;
      }
      case "research.browse": {
        const address = z.string().url().max(4096).parse(p.url);
        const url = new URL(address);
        if (
          !["http:", "https:"].includes(url.protocol) ||
          url.username ||
          url.password
        )
          throw new Error("NETWORK: HTTP(S)資料のみです");
        const browser = new BrowserWindow({
          parent: win,
          width: 1000,
          height: 800,
          title: "Web資料",
          webPreferences: {
            sandbox: true,
            contextIsolation: true,
            nodeIntegration: false,
            partition: `research-${randomUUID()}`,
          },
        });
        browser.webContents.session.setPermissionRequestHandler(
          (_wc, _permission, callback) => callback(false),
        );
        browser.webContents.session.webRequest.onBeforeRequest(
          (details, callback) =>
            callback({
              cancel: !["http:", "https:"].includes(
                new URL(details.url).protocol,
              ),
            }),
        );
        browser.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
        browser.webContents.on("will-navigate", (event, next) => {
          if (!["http:", "https:"].includes(new URL(next).protocol))
            event.preventDefault();
        });
        browser.webContents.on("will-attach-webview", (e) =>
          e.preventDefault(),
        );
        await browser.loadURL(address);
        return { opened: true };
      }
      case "workspace.info":
        return { root: workspace, platform: process.platform };
      case "workspace.choose": {
        if (switching) return null;
        switching = true;
        try {
          const selected = await dialog.showOpenDialog(win, {
            properties: ["openDirectory", "createDirectory"],
          });
          if (selected.canceled) return null;
          pi?.kill();
          pi = null;
          startCore(selected.filePaths[0]);
          return { root: workspace };
        } finally {
          switching = false;
        }
      }
      case "core.restart":
        startCore(workspace);
        return { connected: true };
      case "close":
        closing = true;
        win.close();
        return {};
      case "import.docx": {
        uuid.parse(p.project_id);
        const files = await dialog.showOpenDialog(win, {
          properties: ["openFile"],
          filters: [{ name: "Word DOCX", extensions: ["docx"] }],
        });
        if (files.canceled) return null;
        const file = files.filePaths[0];
        if (fs.statSync(file).size > 10000000)
          throw new Error("LIMIT: DOCX取込は10MBまでです");
        return rpc("document.import_docx_file", {
          project_id: p.project_id,
          file_path: file,
        });
      }
      case "import.text": {
        const files = await dialog.showOpenDialog(win, {
          properties: ["openFile", "multiSelections"],
          filters: [{ name: "Markdown / Text", extensions: ["md", "txt"] }],
        });
        if (files.canceled) return [];
        return files.filePaths.map((file) => ({
          name: path.basename(file, path.extname(file)),
          content: new TextDecoder("utf-8", { fatal: true }).decode(
            fs.readFileSync(file),
          ),
        }));
      }
      case "import.asset": {
        uuid.parse(p.project_id);
        const files = await dialog.showOpenDialog(win, {
          properties: ["openFile"],
        });
        if (files.canceled) return null;
        const file = files.filePaths[0];
        return rpc("asset.import_file", {
          project_id: p.project_id,
          name: path.basename(file),
          file_path: file,
        });
      }
      case "backup.restore": {
        const files = await dialog.showOpenDialog(win, {
          properties: ["openFile"],
          filters: [{ name: "Backup", extensions: ["zip"] }],
        });
        if (files.canceled) return null;
        return rpc("backup.restore_file", { file_path: files.filePaths[0] });
      }
      case "artifact.open": {
        uuid.parse(p.job_id);
        const file = artifacts.get(p.job_id);
        if (!file) throw new Error("NOT_FOUND: output");
        return shell.openPath(trustedPath(file));
      }
      case "artifact.save": {
        uuid.parse(p.job_id);
        const file = artifacts.get(p.job_id);
        if (!file) throw new Error("NOT_FOUND: output");
        const result = await dialog.showSaveDialog(win, {
          defaultPath: path.basename(file),
        });
        if (result.canceled || !result.filePath) return null;
        fs.copyFileSync(trustedPath(file), result.filePath);
        return { saved: true };
      }
      case "backup.save": {
        const b = await rpc("backup.create");
        const result = await dialog.showSaveDialog(win, {
          defaultPath: "novel-workspace-backup.zip",
        });
        if (result.canceled || !result.filePath) return null;
        fs.copyFileSync(trustedPath(b.path), result.filePath);
        return { saved: true };
      }
      case "auth.status":
        return {
          configured: fs.existsSync(
            path.join(app.getPath("userData"), "provider.enc"),
          ),
          secure:
            safeStorage.isEncryptionAvailable() &&
            (process.platform !== "linux" ||
              safeStorage.getSelectedStorageBackend() !== "basic_text"),
          siwc: "available",
          chatgpt: chatgptAuth.status(),
        };
      case "auth.chatgpt.status":
        z.object({}).strict().parse(p);
        return chatgptAuth.status().busy
          ? chatgptAuth.status()
          : chatgptAuth.restore();
      case "auth.chatgpt.signin":
        p = z
          .object({
            newProfile: z.boolean().optional(),
            reconsent: z.boolean().optional(),
          })
          .strict()
          .parse(p);
        stopPi("CANCELLED: ChatGPTの接続を変更します");
        if (core) await rpc("ai.revoke");
        return chatgptAuth.signIn(p);
      case "auth.chatgpt.profiles":
        z.object({}).strict().parse(p);
        return chatgptConnector.client.listProfiles().catch(() => {
          throw new Error("AUTH: 保存したアカウントを確認できません");
        });
      case "auth.chatgpt.select":
        p = z.object({ profileId: uuid }).strict().parse(p);
        stopPi("CANCELLED: ChatGPTのアカウントを変更しました");
        if (core) await rpc("ai.revoke");
        return chatgptAuth.select(p.profileId);
      case "auth.chatgpt.models":
        z.object({}).strict().parse(p);
        return chatgptConnector.client.listModels().catch(() => {
          throw new Error(
            "AUTH: モデル一覧を取得できません。ログインとプラン利用を確認してください",
          );
        });
      case "auth.chatgpt.usage":
        z.object({}).strict().parse(p);
        await shell.openExternal("https://chatgpt.com/settings/usage");
        return { opened: true };
      case "auth.chatgpt.cancel":
        z.object({}).strict().parse(p);
        return chatgptAuth.cancel();
      case "auth.chatgpt.signout":
        z.object({}).strict().parse(p);
        if (chatgptAuth.status().connectorInstalled) {
          stopPi("CANCELLED: ChatGPTからサインアウトしました");
          if (core) await rpc("ai.revoke");
        }
        return chatgptAuth.signOut();
      case "auth.set": {
        z.string().min(1).max(4096).parse(p.key);
        if (
          !safeStorage.isEncryptionAvailable() ||
          (process.platform === "linux" &&
            safeStorage.getSelectedStorageBackend() === "basic_text")
        )
          throw new Error("AUTH: 安全なOSストレージを利用できません");
        stopPi("CANCELLED: モデルの接続設定を変更しました");
        fs.writeFileSync(
          path.join(app.getPath("userData"), "provider.enc"),
          safeStorage.encryptString(p.key),
        );
        return { configured: true };
      }
      case "auth.signout":
        stopPi("CANCELLED: サインアウトしました");
        fs.rmSync(path.join(app.getPath("userData"), "provider.enc"), {
          force: true,
        });
        if (core) await rpc("ai.revoke");
        return {};
      case "ai.send":
        return startPiRun(p, "author");
      case "ai.cancel":
        stopPi("CANCELLED: Pi処理を中止しました", true);
        if (core) await rpc("ai.revoke");
        return {};
      case "ai.stop":
        stopPi("CANCELLED: Piを停止しました");
        if (core) await rpc("ai.revoke");
        return {};
      case "plugins.list":
        return listPlugins();
      case "plugins.activate": {
        stopPi("PERMISSION: Pluginの許可を変更しました");
        const info = listPlugins().find((m) => m.plugin_id === p.plugin_id);
        if (!info) throw new Error("NOT_FOUND: plugin");
        await rpc("plugin.install", {
          manifest: info,
          grant: {
            project_id: p.project_id,
            node_ids: z.array(uuid).parse(p.node_ids || []),
          },
        });
        activePlugins.set(info.plugin_id, {
          project_id: p.project_id,
          node_ids: p.node_ids || [],
        });
        return info;
      }
      case "plugins.deactivate":
        stopPi("PERMISSION: Pluginの許可を取り消しました");
        activePlugins.delete(p.plugin_id);
        return rpc("plugin.deactivate", {
          plugin_id: z.string().parse(p.plugin_id),
        });
      case "plugins.search": {
        const manifest = listPlugins().find((m) => m.plugin_id === p.plugin_id);
        if (!manifest?.search_providers?.length)
          throw new Error("PERMISSION: Search Provider");
        return runPlugin(p.plugin_id, {
          method: "search",
          args: { query: z.string().max(1000).parse(p.query) },
        });
      }
      case "plugins.export": {
        const manifest = listPlugins().find((m) => m.plugin_id === p.plugin_id);
        const provider = manifest?.export_providers?.find(
          (e) => e.id === p.provider_id,
        );
        if (!provider) throw new Error("PERMISSION: Export Provider");
        return runPlugin(p.plugin_id, {
          method: "export.submit",
          args: { format: provider.format, preset: provider.preset || {} },
        });
      }
      case "plugins.run":
        return runPlugin(p.plugin_id);
      case "plugins.cancel":
        for (const host of pluginHosts) host.kill();
        return { cancelled: true };
      case "plugins.install": {
        const selected = await dialog.showOpenDialog(win, {
          properties: ["openDirectory"],
        });
        if (selected.canceled) return null;
        const source = selected.filePaths[0];
        const manifestFile = path.join(source, "manifest.json");
        if (
          fs.lstatSync(manifestFile).isSymbolicLink() ||
          fs.statSync(manifestFile).size > 1000000
        )
          throw new Error("PATH: Manifest");
        const m = JSON.parse(fs.readFileSync(manifestFile, "utf8"));
        const validated = pluginSchema.parse(m);
        const moduleFile = path.join(source, validated.entry);
        if (
          fs.lstatSync(moduleFile).isSymbolicLink() ||
          fs.statSync(moduleFile).size > 2000000
        )
          throw new Error("PATH: WASM");
        const dest = path.join(
          app.getPath("userData"),
          "plugins",
          validated.plugin_id,
        );
        if (
          fs.existsSync(dest) ||
          listPlugins().some((info) => info.plugin_id === validated.plugin_id)
        )
          throw new Error("CONFLICT: Pluginは既に導入されています");
        const staging = dest + "-" + randomUUID() + ".tmp";
        fs.mkdirSync(staging, { recursive: true });
        try {
          fs.writeFileSync(
            path.join(staging, "manifest.json"),
            JSON.stringify(validated, null, 2),
          );
          fs.copyFileSync(moduleFile, path.join(staging, validated.entry));
          await rpc("plugin.install", { manifest: validated });
          await rpc("plugin.deactivate", { plugin_id: validated.plugin_id });
          fs.renameSync(staging, dest);
        } finally {
          fs.rmSync(staging, { recursive: true, force: true });
        }
        return m;
      }
      case "plugins.uninstall": {
        const id = z
          .string()
          .regex(/^[a-z0-9.-]+$/)
          .parse(p.plugin_id);
        if (id === "." || id === "..") throw new Error("PATH");
        await rpc("plugin.uninstall", { plugin_id: id });
        activePlugins.delete(id);
        fs.rmSync(path.join(app.getPath("userData"), "plugins", id), {
          recursive: true,
          force: true,
        });
        return {};
      }
      default:
        throw new Error("METHOD: unknown system operation");
    }
  });
  if (process.env.NOVEL_DEV_URL) await win.loadURL(process.env.NOVEL_DEV_URL);
  else await win.loadFile(path.join(__dirname, "renderer/index.html"));
  selfCare.start();
  startMemoryMonitor();
});
async function runPlugin(
  plugin_id: string,
  override?: { method: string; args: Record<string, unknown> },
  ensure?: () => void,
) {
  if (memoryGuard?.isLocked()) throw new Error("MEMORY_LIMIT");
  const p = { plugin_id };

  if (!activePlugins.has(p.plugin_id))
    throw new Error("PERMISSION: Pluginを有効化してください");
  const manifest = listPlugins().find((m) => m.plugin_id === p.plugin_id);
  if (!manifest) throw new Error("NOT_FOUND: plugin");
  const dirs = pluginDirectories();
  let file = "";
  for (const dir of dirs) {
    const entry = path.join(dir, manifest.plugin_id, manifest.entry);
    if (fs.existsSync(entry)) {
      const abs = fs.realpathSync(entry);
      relativeWithin(fs.realpathSync(dir), abs);
      file = abs;
      break;
    }
  }
  if (!file) throw new Error("PLUGIN: entry");
  const operation = override || manifest.operation;
  let context: any = null;
  const grant = activePlugins.get(p.plugin_id);
  const args = {
    ...operation?.args,
    project_id: grant.project_id,
    node_id: operation?.args.node_id || grant.node_ids[0],
  };
  if (operation && ["document.read", "search"].includes(operation.method)) {
    ensure?.();
    context = await rpc("plugin.call", {
      plugin_id,
      method: operation.method,
      args,
    });
  }
  const allSettings = await rpc("settings.get");
  const configured = allSettings.plugin_settings?.[plugin_id] || {};
  const settings: Record<string, unknown> = {};
  for (const [key, spec] of Object.entries(
    manifest.settings?.properties || {},
  )) {
    const value = configured[key] ?? spec.default;
    if (value !== undefined && typeof value !== spec.type)
      throw new Error("SCHEMA: Plugin設定");
    settings[key] = value;
  }
  const input = JSON.stringify({ api_version: "1.0.0", settings, context });
  if (input.length > 1_000_000) throw new Error("LIMIT: Plugin入力");
  const workerPath = path.join(__dirname, "plugin-host.cjs");
  const host = spawn(process.execPath, [workerPath, file, "--input"], {
    windowsHide: true,
    env: { ELECTRON_RUN_AS_NODE: "1" },
    stdio: ["pipe", "pipe", "pipe"],
  });
  host.stdin!.end(input);
  pluginHosts.add(host);
  host.once("exit", () => pluginHosts.delete(host));
  const result: any = await new Promise((resolve, reject) => {
    let out = "";
    const timer = setTimeout(() => {
      host.kill();
      void rpc("plugin.failure", { plugin_id, code: "PLUGIN_TIMEOUT" }).catch(
        () => {},
      );
      reject(new Error("PLUGIN_TIMEOUT: プラグインを停止しました"));
    }, 2000);
    host.stdout?.on("data", (b) => {
      out += b;
      if (out.length > 100_000) host.kill();
    });
    host.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    host.on("exit", (code) => {
      clearTimeout(timer);
      if (code !== 0) {
        void rpc("plugin.failure", { plugin_id, code: "PLUGIN_CRASH" }).catch(
          () => {},
        );
        notify("plugin.crashed", { plugin_id });
        return reject(new Error("PLUGIN_CRASH: 例外を隔離しました"));
      }
      try {
        resolve(JSON.parse(out));
      } catch {
        reject(new Error("PLUGIN: response"));
      }
    });
  });
  if (context !== null) {
    ensure?.();
    return { ...result, data: context };
  }
  if (operation) {
    ensure?.();
    const grant = activePlugins.get(p.plugin_id);
    const args = {
      ...operation.args,
      project_id: grant.project_id,
      node_id: operation.args.node_id || grant.node_ids[0],
    };
    const data = await rpc("plugin.call", {
      plugin_id: p.plugin_id,
      method: operation.method,
      args,
    });
    return { ...result, data };
  }
  return result;
}
function pluginDirectories() {
  return [
    app.isPackaged ? path.join(repo, "plugins") : path.join(repo, "plugins"),
    path.join(app.getPath("userData"), "plugins"),
  ];
}
function listPlugins() {
  const out: z.infer<typeof pluginSchema>[] = [];
  for (const dir of pluginDirectories()) {
    if (!fs.existsSync(dir)) continue;
    for (const name of fs.readdirSync(dir)) {
      if (!/^[a-z0-9.-]+$/.test(name)) continue;
      try {
        const m = JSON.parse(
          fs.readFileSync(path.join(dir, name, "manifest.json"), "utf8"),
        );
        if (m.plugin_id === name) out.push(pluginSchema.parse(m));
      } catch {}
    }
  }
  return out;
}
app.on("window-all-closed", () => app.quit());
app.on("before-quit", (event) => {
  if (!closing && win && !win.isDestroyed()) {
    event.preventDefault();
    notify("before-close", {});
    return;
  }
  closing = true;
  selfCare?.stop();
  memoryGuard?.stop();
  clearTimeout(memoryRestart);
  clearInterval(memoryWatchdog);
  memoryMonitor?.kill();
  memoryMonitor = null;
  for (const request of careRequests.values()) {
    clearTimeout(request.timer);
    request.reject(new Error("CANCELLED"));
  }
  careRequests.clear();
  stopCore();
  pi?.kill();
  for (const host of pluginHosts) host.kill();
});
