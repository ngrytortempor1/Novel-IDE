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
import { manifestSchema as pluginSchema } from "../../../packages/plugin-sdk/src/index";
import { relativeWithin } from "./path-security";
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
let piBusy = false;
let piGeneration = 0;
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
  "memory.status",
  "memory.retry",
  "memory.open-logs",
  "self-care.status",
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
      pluginHosts: pluginHosts.size,
      openWindows: BrowserWindow.getAllWindows().length,
    }),
    writeLog: async (incident) =>
      writeMemoryDiagnostic(memoryLogsDirectory(), incident),
    repair: async () => {
      const actions: string[] = [];
      // These happen only after a durable pre-repair log exists.
      piGeneration++;
      const oldPi = pi;
      pi = null;
      piBusy = false;
      if (oldPi) {
        oldPi.kill();
        actions.push("AI処理を停止");
      }
      piToolRegistry.clear();
      notify("ai", { type: "stopped" });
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
    piGeneration++;
    pi?.kill();
    pi = null;
    piBusy = false;
    piToolRegistry.clear();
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
  "ai.apply": z.object({ proposal_id: uuid, approved: z.literal(true) }),
  "ai.reject": z.object({ proposal_id: uuid }),
  "ai.proposals": z.object({}),
  "ai.revoke": z.object({}),
  "session.list": z.object({ project_id: uuid }),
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
function startPi() {
  if (memoryGuard?.isLocked()) throw new Error("MEMORY_LIMIT");
  if (pi) return pi;
  const entry = path.join(app.getAppPath(), "dist/pi-host.mjs");
  const host = spawn(process.execPath, [entry], {
    windowsHide: true,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
    stdio: ["pipe", "pipe", "pipe"],
  });
  pi = host;
  createInterface({ input: host.stdout! }).on("line", async (line) => {
    try {
      const msg = JSON.parse(line);
      if (msg.type === "tool") {
        try {
          let result;
          if (msg.method === "plugin.tool") {
            const entry = piToolRegistry.get(msg.params.name);
            if (!entry) throw new Error("PERMISSION: 未承認のAIツール");
            const generation = piGeneration;
            const args = z
              .record(z.string().max(20000))
              .parse(msg.params.args || {});
            result = (
              await runPlugin(
                entry.plugin_id,
                {
                  method: entry.operation.method,
                  args: { ...entry.operation.args, ...args },
                },
                () => {
                  if (
                    generation !== piGeneration ||
                    !piToolRegistry.has(msg.params.name)
                  )
                    throw new Error(
                      "PERMISSION: AIツールの許可は取り消されました",
                    );
                },
              )
            ).data;
          } else result = await rpc(msg.method, msg.params, "pi");
          host.stdin!.write(
            JSON.stringify({ type: "tool-result", id: msg.id, result }) + "\n",
          );
        } catch (e) {
          host.stdin!.write(
            JSON.stringify({
              type: "tool-result",
              id: msg.id,
              error: String(e),
            }) + "\n",
          );
        }
      } else {
        if (msg.type === "done" || msg.type === "error") piBusy = false;
        notify("ai", msg);
      }
    } catch {
      notify("diagnostic", { message: "Pi応答形式エラー" });
    }
  });
  host.stderr?.on("data", () => {});
  host.on("exit", () => {
    if (pi === host) {
      pi = null;
      piBusy = false;
      notify("ai", { type: "stopped" });
    }
  });
  return host;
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
      const result = await rpc(method, parsed);
      if (method === "document.write" || method === "ai.apply")
        notify("document.saved", {
          project_id: (parsed as any).project_id,
          node_id: (parsed as any).node_id,
          revision: result.revision,
        });
      if (["node.create", "node.update", "node.delete"].includes(method))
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
          siwc: "deferred",
        };
      case "auth.set": {
        z.string().min(1).max(4096).parse(p.key);
        if (
          !safeStorage.isEncryptionAvailable() ||
          (process.platform === "linux" &&
            safeStorage.getSelectedStorageBackend() === "basic_text")
        )
          throw new Error("AUTH: 安全なOSストレージを利用できません");
        fs.writeFileSync(
          path.join(app.getPath("userData"), "provider.enc"),
          safeStorage.encryptString(p.key),
        );
        return { configured: true };
      }
      case "auth.signout":
        piToolRegistry.clear();
        piGeneration++;
        fs.rmSync(path.join(app.getPath("userData"), "provider.enc"), {
          force: true,
        });
        pi?.kill();
        pi = null;
        piBusy = false;
        await rpc("ai.revoke");
        return {};
      case "ai.send": {
        if (piBusy)
          throw new Error("BUSY: 処理中のセッションを中止してください");
        const input = z
          .object({
            project_id: uuid,
            node_ids: z.array(uuid).min(1),
            prompt: z.string().min(1).max(20_000),
            mode: z.enum([
              "proofread",
              "critique",
              "consistency",
              "structure",
              "generate",
            ]),
            provider: z.enum(["mock", "openai", "local"]),
            model: z.string().max(200),
            endpoint: z.string().optional(),
            consented: z.literal(true),
          })
          .parse(p);
        let key = "";
        if (input.provider === "openai") key = providerSecret();
        if (input.provider === "openai" && !key)
          throw new Error("AUTH: 認証作業は後回しです。接続を設定してください");
        if (input.provider === "local") {
          const url = new URL(input.endpoint || "http://127.0.0.1:11434/v1");
          if (
            !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
            url.protocol !== "http:"
          )
            throw new Error("NETWORK: ローカルモデルはループバックのみです");
        }
        await rpc("ai.grant", {
          project_id: input.project_id,
          node_ids: input.node_ids,
        });
        piToolRegistry.clear();
        piGeneration++;
        const agentTools: any[] = [];
        for (const manifest of listPlugins()) {
          const grant = activePlugins.get(manifest.plugin_id);
          if (
            !grant ||
            grant.project_id !== input.project_id ||
            !manifest.capabilities.includes("ai.tool") ||
            grant.node_ids.some((id: string) => !input.node_ids.includes(id))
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
        const host = startPi();
        piBusy = true;
        host.stdin!.write(
          JSON.stringify({
            type: "prompt",
            ...input,
            key,
            agent_tools: agentTools,
          }) + "\n",
        );
        return { started: true };
      }
      case "ai.cancel":
        piToolRegistry.clear();
        piGeneration++;
        pi?.stdin?.write(JSON.stringify({ type: "cancel" }) + "\n");
        await rpc("ai.revoke");
        return {};
      case "ai.stop":
        piToolRegistry.clear();
        piGeneration++;
        pi?.kill();
        pi = null;
        piBusy = false;
        await rpc("ai.revoke");
        return {};
      case "plugins.list":
        return listPlugins();
      case "plugins.activate": {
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
