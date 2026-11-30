import { writeProviderKey } from "./provider-key-store";
import { ExportToolsSettings } from "./export-tools";
import { libraryImportText } from "./research-import";
import { LibraryIntake } from "./library-intake";
import { ResearchRuntime } from "./research-runtime";
import { ResearchNetwork, webURL } from "./research-network";
import { reasoningOptions, openAIModelOptions } from "./reasoning-model";
import { reasoningEffortSchema } from "./reasoning-effort";
import { researchConfigSchema, connectionSchema } from "./library-contract";
import { schemas, revisionSchema, uuid } from "./rpc-contract";
import { PendingRPC } from "./pending-rpc";
import {
  app,
  BrowserWindow,
  ipcMain,
  dialog,
  protocol,
  safeStorage,
  shell,
  powerMonitor,
  screen,
} from "electron";
import { spawn, ChildProcess } from "node:child_process";
import { createInterface } from "node:readline";
import { randomBytes, randomUUID, createHash } from "node:crypto";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { pathToFileURL, fileURLToPath } from "node:url";
import { z } from "zod";
import {
  HardwareProfileStore,
  overrideSchema,
  digest,
} from "./hardware-profile";
import { HardwareCalibration } from "./hardware-calibration";
import { HardwareRuntime } from "./hardware-runtime";
import { AdmissionLedger } from "./admission-ledger";
import { BoundedGate } from "./resource-registry";
import { BoundaryMaintenance } from "./boundary-maintenance";
import { ReclamationLedger } from "./reclamation-metrics";
import { TaskSourceResources } from "./task-source-resources";
import { AppUpdater } from "./updater";
import { ResearchBrowser, researchURL } from "./research-browser";
import { NativeSpeech } from "./speech";
import { EvidenceRegistry } from "./evidence";
import {
  BUILTIN_PI_HARNESS_ID,
  HarnessRegistry,
  normalizeHarnessFrame,
  buildCliPromptDocument,
  parseCliOutputLine,
  resolveCliArgs,
  resolveCliTemplate,
  type CustomHarnessConfig,
} from "./harness-registry";
import {
  ApiProfileRegistry,
  DSH_API_PROTOCOLS,
  DSH_PROVIDER_CATALOG,
  DSH_PROVIDER_PRESETS,
  callDshProtocolOnce,
  isLoopbackApiUrl,
  parseDshCordisYaml,
  parseDshDefaultModel,
  type ApiProfile,
} from "./dsh-api-profiles";
import {
  COMMON_CREDENTIAL_REFS,
  CREDENTIAL_REF_RE,
  CRUNCH_CREDENTIAL_REFS,
  DshCredentialResolver,
  maskSecretValue,
  type CredentialSource,
} from "./dsh-credentials";
import {
  defaultCrunchSettings,
  normalizeCrunchSettings,
  type CrunchAutomationSettings,
} from "./crunch-engine";
import {
  buildXIntentUrl,
  evaluateAutoPostGuard,
  postToX,
  type XPostLogEntry,
} from "./x-autopost";
import {
  detectGoogleDriveFolders,
  refreshGoogleAccessToken,
  startGoogleOAuthLoopback,
  syncGoogleDriveApi,
  syncLocalGoogleDriveFolder,
  type GDriveSyncSummary,
} from "./gdrive-sync";
import {
  analyzeDocumentHeuristic,
  buildHierarchyPrompt,
  parseAiHierarchyResponse,
  type HierarchyGranularity,
} from "./auto-hierarchy";
import {
  ChimeraConfigStore,
  ChimeraRunStore,
  buildHeuristicManifest,
  buildLandingSupervisorPrompt,
  buildNovelContextPacket,
  buildPlanReviewPrompt,
  buildPlannerPrompt,
  buildWorkerTaskPrompt,
  classifyChimeraFailure,
  computeBackoffMs,
  computeChimeraMetrics,
  computeExecutionLevels,
  parseLandingVerdict,
  parsePlanReviewResponse,
  parsePlannerResponse,
  validateChimeraManifest,
  type ChimeraConfig,
  type ChimeraManifest,
  type ChimeraRoleEndpoint,
  type ChimeraRunState,
} from "./chimera-enclosure";
import { LocalApiServer } from "./local-api-server";
import {
  MAX_IMPORT_BYTES,
  mergeMakingEvents,
  parseMakingImport,
  sanitizeMakingEvent,
  serializeMakingArchive,
} from "./making-log";
import {
  appendMakingEvents,
  readMakingEvents,
  replaceMakingEvents,
} from "./making-store";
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
import {
  manifestSchema as pluginSchema,
  isUIPlugin,
  isWasmPlugin,
  bridgeGrantSchema,
  type BridgeGrant,
} from "../../../packages/plugin-sdk/src/index";
import { PluginBridge } from "./plugin-bridge";
import { relativeWithin, trustedPathWithin } from "./path-security";
import { ChatGPTAuth } from "./chatgpt-auth";
import { OfficialChatGPTConnector, createChatGPT } from "./chatgpt-connector";
import { ChatGPTBridge } from "./chatgpt-bridge";
import { MemoryGuard, type MemorySample } from "./memory-guard";
import {
  memoryCaptureSchema,
  emergencyDraftSchema,
  type MemoryCapture,
} from "./memory-resume-protocol";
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
let researchRuntime: ResearchRuntime | undefined;
let researchNetwork: ResearchNetwork;
let libraryIntake: LibraryIntake | undefined;
function intakeFileKey(library_id: string, id: string, file: string) {
  return digest({ workspace, library_id, id, file });
}
function selectedLibraryFiles(): Set<string> {
  const file = path.join(
    app.getPath("userData"),
    "library-selected-files.json",
  );
  if (!fs.existsSync(file)) return new Set();
  if (fs.statSync(file).size > 1024 * 1024)
    throw Error("LIMIT: 資料ファイルの許可記録上限です");
  const data = JSON.parse(fs.readFileSync(file, "utf8"));
  if (
    data.schema_version !== 1 ||
    !Array.isArray(data.entries) ||
    data.entries.some(
      (id: any) => typeof id !== "string" || !/^[a-f0-9]{64}$/.test(id),
    )
  )
    throw Error("SCHEMA: 資料ファイルの許可記録を確認してください");
  return new Set(data.entries);
}
function approveLibraryFile(library_id: string, id: string, file: string) {
  const entries = selectedLibraryFiles();
  entries.add(intakeFileKey(library_id, id, file));
  if (entries.size > 12000)
    throw Error("LIMIT: 資料ファイルの許可記録上限です");
  const target = path.join(
      app.getPath("userData"),
      "library-selected-files.json",
    ),
    temporary = target + ".tmp";
  try {
    fs.writeFileSync(
      temporary,
      JSON.stringify({ schema_version: 1, entries: [...entries] }),
      { mode: 0o600 },
    );
    fs.renameSync(temporary, target);
  } finally {
    fs.rmSync(temporary, { force: true });
  }
}
function forgetLibraryFile(library_id: string, id: string, file?: string) {
  if (!file) return;
  try {
    const entries = selectedLibraryFiles();
    entries.delete(intakeFileKey(library_id, id, file));
    const target = path.join(
        app.getPath("userData"),
        "library-selected-files.json",
      ),
      temporary = target + ".tmp";
    try {
      fs.writeFileSync(
        temporary,
        JSON.stringify({ schema_version: 1, entries: [...entries] }),
        { mode: 0o600 },
      );
      fs.renameSync(temporary, target);
    } finally {
      fs.rmSync(temporary, { force: true });
    }
  } catch {
    notify("research.runtime.error", {
      message:
        "取り込み済み資料の許可記録を整理できませんでした。資料は保存済みです。",
    });
  }
}
let updater: AppUpdater;
let exportTools: ExportToolsSettings;
let researchBrowser: ResearchBrowser | undefined;
let nativeSpeech: NativeSpeech | undefined;
const detachedResearch = new Set<BrowserWindow>();

function researchSearchKey(): string {
  const file = path.join(app.getPath("userData"), "research-search.enc");
  if (!fs.existsSync(file)) return "";
  if (
    !safeStorage.isEncryptionAvailable() ||
    (process.platform === "linux" &&
      safeStorage.getSelectedStorageBackend() === "basic_text")
  )
    throw Error("AUTH: 検索キーの暗号化ストレージを利用できません");
  try {
    return safeStorage.decryptString(fs.readFileSync(file));
  } catch {
    throw Error("AUTH: 検索キーを設定し直してください");
  }
}
async function researchCredentials(raw: unknown, ensure: () => void) {
  const config = connectionSchema.parse(raw);
  ensure();
  if (config.provider === "mock") return { key: "" };
  if (config.provider === "openai") {
    const key = providerSecret();
    if (!key) throw Error("AUTH: AI接続でAPIキーを設定してください");
    return {
      key,
      contextIdentity: createHash("sha256").update(key).digest("hex"),
    };
  }
  if (config.provider === "local") {
    const endpoint = new URL(config.endpoint || "http://127.0.0.1:11434/v1");
    if (
      endpoint.protocol !== "http:" ||
      !["localhost", "127.0.0.1", "[::1]"].includes(endpoint.hostname) ||
      endpoint.username ||
      endpoint.password ||
      endpoint.hash ||
      endpoint.search
    )
      throw Error(
        "NETWORK: ローカルモデルは認証を含まないループバックURLのみです",
      );
    return {
      key: "local",
      endpoint: endpoint.href,
      contextIdentity: endpoint.href,
    };
  }
  await chatgptAuth.restore();
  ensure();
  const account = chatgptAuth.status().account?.id;
  if (!account || !chatgptAuth.status().planUsageEnabled)
    throw Error("AUTH: AI接続でChatGPTプラン利用を有効にしてください");
  const models = await chatgptConnector.client.listModels();
  ensure();
  if (!models.some((m) => m.slug === config.model))
    throw Error("MODEL: このアカウントで利用できるモデルを選択してください");
  const verify = () => {
    ensure();
    if (
      chatgptAuth.status().account?.id !== account ||
      !chatgptAuth.status().planUsageEnabled
    )
      throw Error("AUTH: 調査中にAI接続が変わりました");
  };
  verify();
  const bridge = await new ChatGPTBridge(
    chatgptConnector.client,
    config.model,
    verify,
  ).start();
  try {
    verify();
    return {
      key: bridge.key,
      endpoint: bridge.endpoint,
      bridge,
      contextIdentity: digest({ provider: "chatgpt", account }),
    };
  } catch (e) {
    bridge.close();
    throw e;
  }
}
async function importLibrary(raw: unknown) {
  const request = z
    .object({
      library_id: uuid,
      source_kind: z
        .enum([
          "official",
          "wiki",
          "analysis",
          "forum",
          "fanwork",
          "user",
          "unknown",
        ])
        .default("user"),
    })
    .strict()
    .parse(raw);
  const owner = core,
    root = workspace;
  await rpc("library.location", { library_id: request.library_id }, "main");
  const choice = await dialog.showOpenDialog(win, {
    properties: ["openFile", "multiSelections"],
    filters: [
      {
        name: "資料 (TXT / Markdown / DOCX)",
        extensions: ["txt", "md", "docx"],
      },
    ],
  });
  if (choice.canceled) return { sources: [], cancelled: true };
  if (choice.filePaths.length > 16)
    throw Error("LIMIT: 一度の取り込みは16ファイルまでです");
  const sources = [];
  const failures = [];
  const entries = [];
  for (const file of choice.filePaths) {
    if (core !== owner || workspace !== root)
      throw Error("STALE: 資料庫の環境が変わりました");
    const id = await libraryIntake!.enqueue(request.library_id, {
      kind: "file",
      file_path: file,
      title: path.basename(file).slice(0, 150),
      source_kind: request.source_kind,
    });
    approveLibraryFile(request.library_id, id, file);
    entries.push({ file, id });
  }
  for (const { file, id } of entries) {
    if (core !== owner || workspace !== root)
      throw Error("STALE: 資料庫の環境が変わりました");
    try {
      sources.push(await libraryIntake!.run(request.library_id, id));
    } catch (e) {
      failures.push({
        title: path.basename(file),
        error: String(e instanceof Error ? e.message : e).slice(0, 1800),
      });
    }
  }
  notify("library.changed", { library_id: request.library_id });
  void researchRuntime
    ?.ingestChanged(request.library_id)
    .catch((e) =>
      notify("research.runtime.error", { message: String(e.message) }),
    );
  return { sources, failures };
}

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
let harnessRegistry: HarnessRegistry | undefined;
let apiProfileRegistry: ApiProfileRegistry | undefined;
let dshCredentialResolver: DshCredentialResolver | undefined;
let lastDshSyncInfo: {
  found: boolean;
  path: string;
  syncedCount: number;
  defaultModel: { provider?: string; model?: string; reasoningEffort?: string } | null;
} = { found: false, path: "", syncedCount: 0, defaultModel: null };
let chimeraConfigStore: ChimeraConfigStore | undefined;
let localApiServer: LocalApiServer | undefined;
let activeHarnessHostId = BUILTIN_PI_HARNESS_ID;
let activeHttpHarnessAbort: AbortController | undefined;
let activeCliHarnessChild: ChildProcess | undefined;
let activeChimeraRun: {
  runId: string;
  controller: AbortController;
  children: Set<ChildProcess>;
} | null = null;
const apiRunListeners = new Map<string, (event: Record<string, unknown>) => void>();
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
const patchSchema = z
  .object({
    start: z.number().int().nonnegative(),
    end: z.number().int().nonnegative(),
    text: z.string().max(64 * 1024),
    before: z
      .string()
      .max(64 * 1024)
      .optional(),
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
    claims: z
      .array(
        z
          .object({
            category: z.enum([
              "quote",
              "interpretation",
              "contradiction",
              "question",
            ]),
            claim: z.string().max(2048),
            evidence_ids: z.array(z.string().uuid()).max(32),
            uncertainty: z.string().max(512),
            suggested_action: z.string().max(1024),
          })
          .strict(),
      )
      .max(16)
      .optional(),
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
const pending = new PendingRPC();
const artifacts = new Map<string, string>();
const activePlugins = new Map<string, any>();
const pluginHosts = new Set<ChildProcess>();
const pluginBridge = new PluginBridge();
let pluginCancelEpoch = 0;
const pluginRuns = new Set<string>();
let selfCare: SelfCareLoop;
export let hardwareRuntime: HardwareRuntime;
let hardwareTimer: NodeJS.Timeout | undefined;
let hardwareMaintenance = false;
const boundaryMaintenance = new BoundaryMaintenance();
const reclamationMetrics = new ReclamationLedger();
const taskSourceResources = new TaskSourceResources({
  context: (p) => rawRPC("writing_task.sources.get", p),
  check: (p) => rawRPC("sources.check", p),
  read: (p) => rawRPC("sources.read", p),
  changed: (active) => {
    researchBrowser?.setTaskSources(
      active?.project_id ?? null,
      active?.references.map((s) => s.url) ?? [],
    );
    notify("task.sources.protection", {
      project_id: active?.project_id,
      task_id: active?.task_id,
      step_id: active?.step_id,
      verified: active?.verified ?? false,
    });
  },
  epoch: () => reclamationMetrics.epoch,
  operation: (row, epoch) => reclamationMetrics.operation(row, epoch),
  retrieval: (row, epoch) => reclamationMetrics.retrieval(row, epoch),
});
boundaryMaintenance.register((budget) => taskSourceResources.trim(budget));
boundaryMaintenance.register(async (budget) =>
  researchBrowser
    ? researchBrowser.trim(60000, budget)
    : { released: 0, releasedEstimatedBytes: 0, attempted: 0 },
);
let hardwareClosing = false;
const hardwareAdmission = new AdmissionLedger();
const hardwareExportGate = new BoundedGate(1, 4);
let hardwareAdmissionAbort = new AbortController();
function configureAdmission() {
  if (!hardwareRuntime) return;
  const settings = hardwareRuntime.effective(),
    sample = memoryGuard.getState().sample;
  hardwareExportGate.configure(settings.exportJobs);
  const baseline = sample?.complete
    ? sample.totalBytes
    : settings.softTargetMiB * 1024 ** 2;
  let availableBudget = 512 * 1024 ** 2;
  try {
    availableBudget = Math.floor(os.freemem() / 2);
  } catch {
    /* Unknown availability keeps one conservative reservation. */
  }
  hardwareAdmission.configure(
    Math.min(4, settings.exportJobs + 1),
    Math.max(
      512 * 1024 ** 2,
      Math.min(
        2048 * 1024 ** 2,
        availableBudget,
        settings.softTargetMiB * 1024 ** 2 - baseline,
      ),
    ),
  );
}
async function acquireHardware(bytes: number) {
  configureAdmission();
  const abort = new AbortController();
  const cancel = () => abort.abort();
  hardwareAdmissionAbort.signal.addEventListener("abort", cancel, {
    once: true,
  });
  const timer = setTimeout(cancel, 15000);
  try {
    return await hardwareAdmission.acquire(bytes, abort.signal);
  } finally {
    clearTimeout(timer);
    hardwareAdmissionAbort.signal.removeEventListener("abort", cancel);
  }
}
async function acquireHardwareExport() {
  configureAdmission();
  const signal = new AbortController();
  const cancel = () => signal.abort();
  hardwareAdmissionAbort.signal.addEventListener("abort", cancel, {
    once: true,
  });
  const timer = setTimeout(cancel, 15000);
  try {
    return await hardwareExportGate.acquire(signal.signal);
  } finally {
    clearTimeout(timer);
    hardwareAdmissionAbort.signal.removeEventListener("abort", cancel);
  }
}
function trackHardwareExport(
  owner: ChildProcess,
  id: string,
  release: () => void,
) {
  let finished = false,
    timer: NodeJS.Timeout | undefined;
  const finish = () => {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
    owner.removeListener("close", finish);
    release();
  };
  owner.once("close", finish);
  const poll = async () => {
    if (finished) return;
    try {
      if (core === owner) {
        const status = await rawRPC(
          "export.status",
          { job_id: id },
          "ui",
          2000,
        );
        if (["succeeded", "failed", "cancelled"].includes(status.state)) {
          finish();
          return;
        }
      }
    } catch {
      /* Retain reservation until terminal state or owner close is confirmed. */
    }
    if (!finished) {
      timer = setTimeout(poll, 1000);
      timer.unref();
    }
  };
  void poll();
}
function createHardwareRuntime() {
  const value = <T>(read: () => T, fallback: T): T => {
    try {
      return read();
    } catch {
      return fallback;
    }
  };
  const display = value(() => screen.getPrimaryDisplay(), null);
  const graphics = value(() => {
    const g = app.getGPUFeatureStatus();
    return JSON.stringify({
      compositing: g.gpu_compositing || "unknown",
      rasterization: g.rasterization || "unknown",
      webgl: g.webgl || "unknown",
    });
  }, "unknown").slice(0, 256);
  const store = new HardwareProfileStore(
    app.getPath("userData"),
    {
      platform: process.platform,
      arch: process.arch,
      cpu: value(() => os.cpus()[0]?.model || "unknown", "unknown").slice(
        0,
        160,
      ),
      parallelism: Math.max(
        1,
        Math.min(
          1024,
          value(() => os.availableParallelism(), 1),
        ),
      ),
      ramBytes: value(() => os.totalmem() || null, null),
      availableBytes: value(() => os.freemem(), null),
      processConstraintBytes: value(
        () => process.constrainedMemory() || null,
        null,
      ),
      graphics,
      displayKey: digest({
        graphics,
        scale: display?.scaleFactor ?? null,
        width: display?.size.width ?? null,
        height: display?.size.height ?? null,
      }),
    },
    {
      app: app.getVersion(),
      electron: process.versions.electron,
      fixture: "ja-retrieval-v1",
    },
  );
  if (!fs.existsSync(store.file)) {
    try {
      store.commit(store.get(), store.get().profile_revision);
    } catch {
      store.notices.push(
        "端末設定を保存できないため、今回だけ初期値を使います",
      );
    }
  }
  const changed = () => {
    if (!hardwareRuntime) return;
    notify("hardware-state", hardwareRuntime.status());
    void configureHardwareCore().catch(() => {});
  };
  const calibration = new HardwareCalibration(store, {
    changed,
    activityFresh: () => hardwareRuntime.activityFresh(),
    safe: () =>
      !closing &&
      hardwareRuntime.safe() &&
      !careBusy() &&
      !selfCare.getState().running &&
      hardwareAdmission.stats().active === 0 &&
      !researchBrowser?.hasProtected() &&
      !memoryGuard.isLocked(),
    conditions: () => hardwareRuntime.conditions(),
    executable: process.execPath,
    worker: path.join(__dirname, "hardware-calibration-worker.mjs"),
    core: corePath,
    tools,
  });
  hardwareRuntime = new HardwareRuntime(store, calibration, changed);
  try {
    store.beginBoot();
  } catch {
    store.notices.push(
      "端末設定の起動確認を保存できません。初期値で続行します",
    );
  }
  hardwareRuntime.power(value(() => powerMonitor.isOnBatteryPower(), null));
  const power = () =>
    hardwareRuntime.power(value(() => powerMonitor.isOnBatteryPower(), null));
  powerMonitor.on("on-ac", power);
  powerMonitor.on("on-battery", power);
  powerMonitor.on("speed-limit-change", (details) =>
    hardwareRuntime.power(
      value(() => powerMonitor.isOnBatteryPower(), null),
      details.limit,
    ),
  );
  powerMonitor.on("suspend", () =>
    calibration.cancel("端末の休止に合わせて調整を中止しました"),
  );
  powerMonitor.on("resume", () => {
    calibration.cancel("復帰後の再調整は手動で開始してください");
    power();
  });
  screen.on("display-metrics-changed", () =>
    calibration.cancel("表示環境が変わったため設定を保持しました"),
  );
  let automaticAttempted = store.get().state !== "provisional";
  hardwareTimer = setInterval(() => {
    const sample = memoryGuard.getState().sample;
    void boundaryMaintenance.tick(
      () =>
        store.get().enabled &&
        hardwareRuntime.canBackground() &&
        !careBusy() &&
        !hardwareMaintenance &&
        !selfCare.getState().running &&
        !calibration.status().running &&
        !nativeSpeech?.status().playing &&
        !researchBrowser?.hasProtected(),
      () => {
        const current = memoryGuard.getState().sample;
        return current?.complete ? current.totalBytes : null;
      },
    );
    hardwareRuntime.observe(
      sample?.complete ? sample.totalBytes : null,
      value(() => os.freemem(), null),
    );
    if (
      !automaticAttempted &&
      store.get().enabled &&
      hardwareRuntime.canBackground() &&
      !careBusy() &&
      !memoryGuard.isLocked()
    ) {
      automaticAttempted = true;
      try {
        calibration.start();
      } catch {
        /* Author activity always wins. */
      }
    }
    const target = hardwareRuntime.effective().softTargetMiB * 1024 ** 2;
    if (
      !hardwareMaintenance &&
      store.get().enabled &&
      selfCare.getState().config.enabled &&
      sample?.complete &&
      sample.totalBytes > target &&
      hardwareRuntime.canBackground() &&
      !careBusy()
    ) {
      hardwareMaintenance = true;
      void rendererHealth(true, true)
        .then(async (health) => {
          if (
            !health.busy &&
            !health.composing &&
            hardwareRuntime.canBackground()
          ) {
            await researchBrowser?.trim(
              hardwareRuntime.effective().reclaimIdleMs,
            );
            await rpc("runtime.trim_memory", {});
          }
        })
        .catch(() => {})
        .finally(() => {
          hardwareMaintenance = false;
        });
    }
  }, 20000);
  hardwareTimer.unref();
}
async function configureHardwareCore() {
  configureAdmission();
  if (hardwareRuntime && core)
    await rpc(
      "runtime.configure",
      { export_jobs: hardwareRuntime.effective().exportJobs },
      "main",
      2000,
    );
}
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
const memoryRecoveryRPC = new Set([
  "recovery.ensure",
  "memory.resume.capture",
  "memory.resume.list",
]);
let memoryIncidentId: string | undefined,
  memoryWasLocked = false;
let memoryCaptureTask: Promise<void> | undefined;
let memoryCaptureFailed = false;
const memoryCaptures = new Map<
  string,
  {
    resolve: (report: MemoryCapture) => void;
    timer: NodeJS.Timeout;
    owner: ChildProcess | null;
    root: string;
    bytes: number;
    documents: Set<string>;
  }
>();
function protectedRecoveryRPC(
  method: string,
  params: object,
  timeoutMs = 5000,
) {
  return rawRPC(method, params, "ui", timeoutMs, true);
}
async function captureMemoryResume() {
  if (memoryCaptureTask) return memoryCaptureTask;
  const incident = memoryIncidentId,
    owner = core,
    root = workspace;
  if (!incident || !memoryGuard.isLocked()) return;
  if (!owner) {
    memoryCaptureFailed = true;
    notify("memory-resume.changed", {});
    return;
  }
  const active = piHarness.current();
  const stage =
    active?.profile === "author"
      ? {
          project_id: active.projectId,
          session_id: active.sessionId,
          run_id: active.id,
          ...(piContexts.get(active.id)?.task?.data?.id
            ? { task_id: piContexts.get(active.id)!.task.data.id }
            : {}),
        }
      : null;
  memoryCaptureTask = (async () => {
    const request_id = randomUUID();
    const report = await new Promise<MemoryCapture>((resolve) => {
      const timer = setTimeout(() => {
        memoryCaptures.delete(request_id);
        resolve({
          request_id,
          drafts: [],
          omitted: 0,
          composing: false,
          partial: true,
        });
      }, 5000);
      memoryCaptures.set(request_id, {
        resolve,
        timer,
        owner,
        root,
        bytes: 0,
        documents: new Set(),
      });
      notify("memory-capture-request", { request_id });
    });
    if (core !== owner || workspace !== root) return;
    await protectedRecoveryRPC("memory.resume.capture", {
      id: incident,
      drafts: report.drafts,
      omitted: report.omitted,
      composing: report.composing,
      partial: report.partial,
      stage,
    });
    memoryCaptureFailed = false;
    notify("memory-resume.changed", {});
  })()
    .catch(() => {
      memoryCaptureFailed = true;
      notify("memory-resume.changed", {});
    })
    .finally(() => {
      memoryCaptureTask = undefined;
    });
  return memoryCaptureTask;
}
const memoryAllowedSystem = new Set([
  "memory.capture.draft",
  "memory.capture.complete",
  "memory.resume.status",
  "memory.resume.refresh",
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
  "research.browser.hide",
  "speech.stop",
  "speech.status",
  "hardware.status",
  "resources.reclamation.status",
  "resources.reclamation.report",
  "research.source.view.close",
  "research.task_sources.clear",
  "research.task_sources.status",
  "hardware.activity",
  "hardware.cancel",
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
    changed: (state) => {
      if (state.locked && !memoryWasLocked) {
        memoryIncidentId = randomUUID();
        memoryCaptureFailed = false;
      }
      memoryWasLocked = state.locked;
      if (state.sample) reclamationMetrics.observe(state.sample);
      if (state.sample?.complete)
        hardwareRuntime?.calibration.observeResident(state.sample.totalBytes);
      notify("memory-state", state);
    },
    settled: (file, after, actions) =>
      finishMemoryDiagnostic(memoryLogsDirectory(), file, after, actions),
    pause: async () => {
      hardwareAdmissionAbort.abort();
      hardwareAdmissionAbort = new AbortController();
      hardwareRuntime?.calibration.cancel("メモリ保護のため調整を中止しました");
      // Ordered IPC: the lock event arrives before this nonce-protected report.
      await captureMemoryResume();
      await rendererHealth().catch(() => undefined);
    },
    diagnostics: async () => ({
      renderer: await rendererHealth(),
      main: process.memoryUsage(),
      research: researchRuntime?.health(),
      pendingRequests: pending.size,
      pendingBytes: pending.bytes,
      artifactEntries: artifacts.size,
      piActive: piBusy,
      piQueuedFrames: piQueue.frames,
      piQueuedBytes: piQueue.bytes,
      resumeTicket: {
        failed: memoryCaptureFailed,
        capturing: !!memoryCaptureTask,
      },
      pluginHosts: pluginHosts.size,
      openWindows: BrowserWindow.getAllWindows().length,
      researchBrowser: researchBrowser?.stats(),
      speech: nativeSpeech?.status(),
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
      researchBrowser?.cleanup(true);
      taskSourceResources.clearCache();
      nativeSpeech?.dispose();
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
    pendingBytes: pending.bytes,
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
  if (cleanMemory && researchBrowser && (await researchBrowser.trim()).released)
    actions.push("research-tabs");
  if (cleanMemory && core) {
    const trim = await rpc("runtime.trim_memory", {});
    if (trim.released_reference_documents) actions.push("reference-index");
  }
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
function notify(event: string, data: any) {
  if (win && !win.isDestroyed())
    win.webContents.send("novel:event", { event, data });
}
const detachedWindows = new Map<
  string,
  { win: BrowserWindow; kind: string; title: string; nodeId?: string }
>();
let detachedSnapshot: Record<string, any> = {};
function notifyDetached(event: string, data: any) {
  for (const entry of detachedWindows.values()) {
    if (!entry.win.isDestroyed())
      entry.win.webContents.send("novel:event", { event, data });
  }
}
function closeAllDetachedWindows() {
  for (const entry of detachedWindows.values()) {
    if (!entry.win.isDestroyed()) entry.win.close();
  }
  detachedWindows.clear();
}
function stopCore() {
  libraryIntake?.stop();
  researchRuntime?.interrupt();
  pluginCancelEpoch++;
  pluginBridge.clear();
  for (const host of pluginHosts) host.kill();
  taskSourceResources.reset();
  reclamationMetrics.reset();
  boundaryMaintenance.reset();
  notify("bridge.reset", { metrics_epoch: reclamationMetrics.epoch });
  nativeSpeech?.dispose();
  stopPi("CORE_STOPPED: Coreの接続を切り替えました");
  carePlans.clear();
  updateCareAI();
  core?.kill();
  core = null;
  pending.rejectAll(new Error("CORE_STOPPED: Coreを再接続してください"));
}
function startCore(root: string) {
  if (!path.isAbsolute(root)) throw new Error("PATH");
  if (workspace && path.resolve(root) !== path.resolve(workspace)) {
    if (researchBrowser?.hasProtected())
      throw new Error(
        "STATE: 資料ページの入力・取り込み確認を完了して閉じてから執筆フォルダーを変更してください",
      );
    researchBrowser?.dispose();
  }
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
      if (res.error) pending.reject(res.id, new Error(res.error.message));
      else pending.resolve(res.id, res.result);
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
    libraryIntake?.stop();
    researchRuntime?.interrupt();
    core = null;
    stopPi("CORE_STOPPED: Coreが停止したためPiを中止しました");
    carePlans.clear();
    updateCareAI();
    pending.rejectAll(new Error("CORE_STOPPED: 未保存の文書を維持しています"));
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
  void configureHardwareCore().catch(() => {});
  void configureExportCore().catch(() =>
    notify("diagnostic", { message: "変換ツール設定をCoreへ反映できませんでした" }),
  );
  if (researchRuntime)
    void researchRuntime
      .load()
      .catch((e) =>
        notify("research.runtime.error", { message: String(e.message) }),
      );
}
async function configureExportCore() {
  let libreoffice: string | null = null;
  try { libreoffice = exportTools.configuredPath(); } catch { /* The settings panel offers explicit recovery. */ }
  await rpc("export.configure", { libreoffice }, "main");
}
function rpc(
  method: string,
  params: object = {},
  actor = "ui",
  timeoutMs?: number,
): Promise<any> {
  const metricStartedAt = Date.now(),
    metricBegun = performance.now(),
    metricEpoch = reclamationMetrics.epoch;
  const recordIndexRead = (outcome: "succeeded" | "failed") => {
    if (
      !["links.backlinks", "mentions.query", "collections.query"].includes(
        method,
      )
    )
      return;
    reclamationMetrics.retrieval(
      {
        kind: "core-index",
        started_at: metricStartedAt,
        finished_at: Math.max(metricStartedAt, Date.now()),
        duration_ms: performance.now() - metricBegun,
        bytes: null,
        byte_basis: "unknown",
        reacquired: false,
        outcome,
      },
      metricEpoch,
    );
  };
  if (method !== "export.submit" || !hardwareRuntime)
    return rawRPC(method, params, actor, timeoutMs).then(
      (result) => {
        if (
          ["runtime.trim_memory", "runtime.release_memory"].includes(method)
        ) {
          const count =
            (result.released_reference_documents ?? 0) +
            (result.released_metadata_documents ?? 0);
          if (count)
            reclamationMetrics.operation(
              {
                kind: "core-index",
                reason: "core-trim",
                started_at: metricStartedAt,
                finished_at: Math.max(metricStartedAt, Date.now()),
                attempted: count,
                confirmed: count,
                estimated_before_bytes: null,
                estimated_after_bytes: null,
                failed: false,
              },
              metricEpoch,
            );
        }
        recordIndexRead("succeeded");
        const resourceProject = (params as any).project_id;
        if (typeof resourceProject === "string") {
          if (
            method.startsWith("writing_task.") &&
            !["writing_task.get", "writing_task.list"].includes(method)
          )
            void taskSourceResources.refresh(
              resourceProject,
              (params as any).task_id,
            );
          else if (
            [
              "research.set",
              "sources.clip.create",
              "sources.clip.ensure",
              "node.delete",
            ].includes(method)
          )
            void taskSourceResources.refresh(resourceProject);
        }
        const reason = ["document.write", "ai.apply"].includes(method)
          ? "saved"
          : [
                "writing_task.update",
                "writing_task.finish",
                "writing_task.settle",
                "node.delete",
              ].includes(method)
            ? "step"
            : undefined;
        if (reason) {
          boundaryMaintenance.boundary(reason);
          notify("bridge.boundary", { reason });
        }
        return result;
      },
      (error) => {
        recordIndexRead("failed");
        throw error;
      },
    );
  return (async () => {
    const owner = core;
    if (!owner) throw Error("CORE_STOPPED: Coreに再接続してください");
    const exportRelease = await acquireHardwareExport();
    let reservationRelease: (() => void) | undefined;
    const release = () => {
      reservationRelease?.();
      exportRelease();
    };
    try {
      reservationRelease = await acquireHardware(512 * 1024 ** 2);
      if (core !== owner)
        throw Error("STALE: 処理待ちの間に執筆フォルダーが変わりました");
      await configureHardwareCore();
      if (core !== owner)
        throw Error("STALE: 実行枠の確認中に執筆フォルダーが変わりました");
      const result = await rawRPC(method, params, actor, timeoutMs);
      trackHardwareExport(owner, result.job_id, release);
      return result;
    } catch (error) {
      release();
      throw error;
    }
  })();
}
async function rawRPC(
  method: string,
  params: object = {},
  actor = "ui",
  timeoutMs?: number,
  protectedRecovery = false,
): Promise<any> {
  if (protectedRecovery && (actor !== "ui" || !memoryRecoveryRPC.has(method)))
    throw new Error("PERMISSION: 保護中の退避経路は限定されています");
  const stoppingResearch =
    actor === "main" &&
    ((method === "library.state.read" &&
      ["runtime", "job"].includes((params as any).key)) ||
      (method === "library.state.write" &&
        (((params as any).key === "runtime" &&
          (params as any).data?.config?.enabled === false) ||
          ((params as any).key === "job" &&
            ["queued", "paused", "cancelled"].includes(
              (params as any).data?.state,
            )))));
  if (
    memoryGuard?.isLocked() &&
    !stoppingResearch &&
    (actor !== "ui" || (!memoryAllowedRPC.has(method) && !protectedRecovery))
  )
    throw new Error("MEMORY_LIMIT: メモリ保護のため新しい処理を停止しています");
  if (!core?.stdin?.writable) throw new Error("CORE_STOPPED: 再接続が必要です");
  if (pending.size >= 128) throw new Error("BUSY: Coreの処理待ちが多すぎます");
  const id = randomUUID();
  const line =
    JSON.stringify({ api_version: "1.0", id, token, actor, method, params }) +
    "\n";
  const deadline =
    timeoutMs ??
    (method.startsWith("backup.") ||
    method.startsWith("document.import_docx") ||
    method === "library.import_docx_file"
      ? 150_000
      : 30_000);
  return pending.request(id, line, deadline, (payload) =>
    core!.stdin!.write(payload),
  );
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
function detachedSender(event: Electron.IpcMainInvokeEvent) {
  let matched: BrowserWindow | undefined;
  for (const entry of detachedWindows.values()) {
    if (
      !entry.win.isDestroyed() &&
      event.sender === entry.win.webContents &&
      event.senderFrame === entry.win.webContents.mainFrame
    ) {
      matched = entry.win;
      break;
    }
  }
  if (!matched) throw new Error("SENDER: 信頼されない子ウィンドウIPC");
  const rawUrl = event.senderFrame?.url;
  if (!rawUrl) throw new Error("ORIGIN: 信頼されない送信元");
  let base = "";
  try {
    const parsed = new URL(rawUrl);
    base = `${parsed.origin}${parsed.pathname}`;
  } catch {
    throw new Error("ORIGIN: 信頼されない送信元");
  }
  const expected = new URL(
    pathToFileURL(path.join(__dirname, "renderer/index.html")).href,
  );
  const expectedBase = `${expected.origin}${expected.pathname}`;
  const devBase = process.env.NOVEL_DEV_URL
    ? (() => {
        const u = new URL(process.env.NOVEL_DEV_URL + "/");
        return `${u.origin}${u.pathname}`;
      })()
    : "";
  if (base !== expectedBase && (!devBase || base !== devBase))
    throw new Error("ORIGIN: 信頼されない送信元");
}
function trustedPath(file: string) {
  return trustedPathWithin(workspace, file);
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
function ensureSafeStorageAvailable() {
  if (
    !safeStorage.isEncryptionAvailable() ||
    (process.platform === "linux" &&
      safeStorage.getSelectedStorageBackend() === "basic_text")
  ) {
    throw new Error("AUTH: 安全なOSストレージを利用できません");
  }
}
function apiProfileKeyPath(profileId: string): string {
  const digestHex = createHash("sha256")
    .update(profileId)
    .digest("hex")
    .slice(0, 24);
  return path.join(app.getPath("userData"), "api-profile-keys", `${digestHex}.enc`);
}
function hasApiProfileKey(profileId: string): boolean {
  try {
    return fs.existsSync(apiProfileKeyPath(profileId));
  } catch {
    return false;
  }
}
function readApiProfileKey(profileId: string): string {
  const file = apiProfileKeyPath(profileId);
  if (!fs.existsSync(file)) return "";
  ensureSafeStorageAvailable();
  return safeStorage.decryptString(fs.readFileSync(file));
}
function writeApiProfileKey(profileId: string, key: string) {
  ensureSafeStorageAvailable();
  const target = apiProfileKeyPath(profileId);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  writeProviderKey(target, key, (value) => safeStorage.encryptString(value));
}
function removeApiProfileKey(profileId: string) {
  fs.rmSync(apiProfileKeyPath(profileId), { force: true });
}
function vaultRefKeyPath(ref: string): string {
  const digestHex = createHash("sha256")
    .update(`ref:${ref.trim()}`)
    .digest("hex")
    .slice(0, 24);
  return path.join(app.getPath("userData"), "credential-refs", `${digestHex}.enc`);
}
function readVaultRef(ref: string): string {
  const file = vaultRefKeyPath(ref);
  if (!fs.existsSync(file)) return "";
  ensureSafeStorageAvailable();
  return safeStorage.decryptString(fs.readFileSync(file));
}
function writeVaultRef(ref: string, value: string) {
  ensureSafeStorageAvailable();
  const target = vaultRefKeyPath(ref);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  writeProviderKey(target, value, (v) => safeStorage.encryptString(v));
}
function removeVaultRef(ref: string) {
  fs.rmSync(vaultRefKeyPath(ref), { force: true });
}
function resolveProfileCredential(
  prof: ApiProfile,
): { key: string; source?: "profile" | CredentialSource; masked?: string } {
  const perProfile = readApiProfileKey(prof.id);
  if (perProfile) {
    return {
      key: perProfile,
      source: "profile",
      masked: maskSecretValue(perProfile),
    };
  }
  const route = prof.providerRoute;
  const ref =
    prof.apiKeyEnv || (route ? DSH_PROVIDER_CATALOG[route]?.apiKeyEnv : undefined);
  const auto = dshCredentialResolver?.resolve(ref, route);
  if (auto) {
    return {
      key: auto.value,
      source: auto.source,
      masked: maskSecretValue(auto.value),
    };
  }
  return { key: "" };
}
function syncDshProfilesFromDisk() {
  const dshHome = process.env.DSH_HOME || path.join(os.homedir(), ".dsh");
  const dshPatchPath = path.join(dshHome, "profiles", "desktop", "cordis.patch.yml");
  if (!fs.existsSync(dshPatchPath)) {
    lastDshSyncInfo = {
      found: false,
      path: dshPatchPath,
      syncedCount: 0,
      defaultModel: null,
    };
    return lastDshSyncInfo;
  }
  try {
    const yamlText = fs.readFileSync(dshPatchPath, "utf8");
    const parsed = parseDshCordisYaml(yamlText);
    const defaultModel = parseDshDefaultModel(yamlText);
    const res = apiProfileRegistry?.syncFromDsh(parsed, defaultModel);
    lastDshSyncInfo = {
      found: true,
      path: dshPatchPath,
      syncedCount: res?.syncedCount ?? parsed.length,
      defaultModel,
    };
  } catch {
    lastDshSyncInfo = {
      found: true,
      path: dshPatchPath,
      syncedCount: 0,
      defaultModel: null,
    };
  }
  return lastDshSyncInfo;
}
function decorateApiProfileState(st?: ReturnType<ApiProfileRegistry["getState"]>) {
  const base = st ||
    apiProfileRegistry?.getState() || {
      schema_version: 1 as const,
      activeId: "",
      profiles: [],
    };
  const collectedRefs = new Set<string>(COMMON_CREDENTIAL_REFS);
  for (const prof of base.profiles) {
    if (prof.apiKeyEnv) collectedRefs.add(prof.apiKeyEnv);
  }
  return {
    ...base,
    protocols: DSH_API_PROTOCOLS,
    presets: DSH_PROVIDER_PRESETS,
    dshSync: lastDshSyncInfo,
    credentials: dshCredentialResolver
      ? dshCredentialResolver.describeMany([...collectedRefs])
      : [],
    profiles: base.profiles.map((prof) => {
      const resolved = resolveProfileCredential(prof);
      return {
        ...prof,
        hasKey: Boolean(resolved.key) || isLoopbackApiUrl(prof.baseUrl),
        ...(resolved.source ? { keySource: resolved.source } : {}),
        ...(resolved.masked ? { keyMasked: resolved.masked } : {}),
      };
    }),
  };
}

function resolveCrunchRef(ref: string): string {
  return dshCredentialResolver?.resolve(ref)?.value || "";
}

function describeCrunchCredentials() {
  return dshCredentialResolver
    ? dshCredentialResolver.describeMany([...CRUNCH_CREDENTIAL_REFS])
    : [];
}

function crunchProjectRoot(workspaceRoot: string, projectId: string): string {
  if (!workspaceRoot || !workspaceRoot.trim()) {
    throw new Error("PATH: ワークスペースが開かれていません");
  }
  const cleanId = uuid.parse(projectId);
  const projectRoot = path.resolve(workspaceRoot, "projects", cleanId);
  const projectToml = path.join(projectRoot, "project.toml");
  if (!fs.existsSync(projectToml)) {
    throw new Error("NOT_FOUND: 作品が見つかりません");
  }
  return projectRoot;
}

function crunchGlobalDefaultsPath(): string {
  return path.join(app.getPath("userData"), "crunch-global.json");
}

function readCrunchGlobalDefaults(): Partial<
  Pick<CrunchAutomationSettings, "xPost" | "gdrive">
> {
  const file = crunchGlobalDefaultsPath();
  if (!fs.existsSync(file)) return {};
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
    const norm = normalizeCrunchSettings(parsed);
    return { xPost: norm.xPost, gdrive: norm.gdrive };
  } catch {
    return {};
  }
}

function writeCrunchGlobalDefaults(settings: CrunchAutomationSettings) {
  const file = crunchGlobalDefaultsPath();
  const temp = `${file}.${randomUUID()}.tmp`;
  try {
    fs.writeFileSync(
      temp,
      JSON.stringify({ xPost: settings.xPost, gdrive: settings.gdrive }, null, 2),
      "utf8",
    );
    fs.renameSync(temp, file);
  } finally {
    fs.rmSync(temp, { force: true });
  }
}

function readCrunchConfig(
  workspaceRoot: string,
  projectId: string,
): CrunchAutomationSettings {
  const root = crunchProjectRoot(workspaceRoot, projectId);
  const file = path.join(root, ".novel", "crunch-automation.json");
  if (fs.existsSync(file)) {
    try {
      return normalizeCrunchSettings(JSON.parse(fs.readFileSync(file, "utf8")));
    } catch {
      // Fall back to defaults below on corrupt config
    }
  }
  const globalDefs = readCrunchGlobalDefaults();
  const base = defaultCrunchSettings();
  return normalizeCrunchSettings({
    ...base,
    ...(globalDefs.xPost ? { xPost: globalDefs.xPost } : {}),
    ...(globalDefs.gdrive ? { gdrive: globalDefs.gdrive } : {}),
  });
}

function writeCrunchConfig(
  workspaceRoot: string,
  projectId: string,
  rawConfig: unknown,
): CrunchAutomationSettings {
  const root = crunchProjectRoot(workspaceRoot, projectId);
  const normalized = normalizeCrunchSettings(rawConfig);
  const file = path.join(root, ".novel", "crunch-automation.json");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${randomUUID()}.tmp`;
  try {
    fs.writeFileSync(temp, JSON.stringify(normalized, null, 2), "utf8");
    fs.renameSync(temp, file);
  } finally {
    fs.rmSync(temp, { force: true });
  }
  writeCrunchGlobalDefaults(normalized);
  return normalized;
}

type CrunchLogsStore = {
  xLogs: XPostLogEntry[];
  syncLogs: GDriveSyncSummary[];
};

function crunchLogsPath(): string {
  return path.join(app.getPath("userData"), "crunch-logs.json");
}

function readCrunchLogs(): CrunchLogsStore {
  const file = crunchLogsPath();
  if (!fs.existsSync(file)) return { xLogs: [], syncLogs: [] };
  try {
    const raw = JSON.parse(fs.readFileSync(file, "utf8"));
    return {
      xLogs: Array.isArray(raw?.xLogs) ? raw.xLogs.slice(0, 50) : [],
      syncLogs: Array.isArray(raw?.syncLogs) ? raw.syncLogs.slice(0, 50) : [],
    };
  } catch {
    return { xLogs: [], syncLogs: [] };
  }
}

function writeCrunchLogs(store: CrunchLogsStore) {
  const file = crunchLogsPath();
  const temp = `${file}.${randomUUID()}.tmp`;
  try {
    fs.writeFileSync(
      temp,
      JSON.stringify(
        {
          xLogs: store.xLogs.slice(0, 50),
          syncLogs: store.syncLogs.slice(0, 50),
        },
        null,
        2,
      ),
      "utf8",
    );
    fs.renameSync(temp, file);
  } finally {
    fs.rmSync(temp, { force: true });
  }
}

function appendCrunchXLog(entry: XPostLogEntry): XPostLogEntry[] {
  const store = readCrunchLogs();
  const next = [entry, ...store.xLogs].slice(0, 50);
  writeCrunchLogs({ ...store, xLogs: next });
  return next;
}

function appendCrunchSyncLog(summary: GDriveSyncSummary): GDriveSyncSummary[] {
  const store = readCrunchLogs();
  const next = [summary, ...store.syncLogs].slice(0, 50);
  writeCrunchLogs({ ...store, syncLogs: next });
  return next;
}
function findCliExecutable(command: string): string | null {
  const clean = command.trim();
  if (!clean || /[\r\n\0]/.test(clean)) return null;
  const exts =
    process.platform === "win32"
      ? ["", ".exe", ".cmd", ".bat"]
      : [""];
  if (path.isAbsolute(clean) || clean.includes("/") || clean.includes("\\")) {
    for (const ext of exts) {
      const candidate = clean.endsWith(ext) ? clean : `${clean}${ext}`;
      try {
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          return candidate;
        }
      } catch {}
    }
    return null;
  }
  const searchDirs: string[] = [];
  const pathEnv = process.env.PATH || process.env.Path || "";
  for (const seg of pathEnv.split(path.delimiter)) {
    if (seg.trim()) searchDirs.push(seg.trim());
  }
  const home = os.homedir();
  searchDirs.push(
    path.join(home, ".local", "bin"),
    path.join(home, ".cargo", "bin"),
    path.join(home, "scoop", "shims"),
  );
  if (process.platform === "win32") {
    if (process.env.APPDATA) searchDirs.push(path.join(process.env.APPDATA, "npm"));
    if (process.env.LOCALAPPDATA) {
      searchDirs.push(
        path.join(process.env.LOCALAPPDATA, "Programs"),
        path.join(process.env.LOCALAPPDATA, "Microsoft", "WindowsApps"),
      );
    }
  }
  for (const dir of searchDirs) {
    for (const ext of exts) {
      const candidate = path.join(dir, `${clean}${ext}`);
      try {
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          return candidate;
        }
      } catch {}
    }
  }
  return null;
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
    evidence?: EvidenceRegistry;
    task?: any;
    reserved?: boolean;
    startedAt?: number;
    question?: any;
    instructions?: number;
    instructionBytes?: number;
    savedFindings?: number;
    submitted?: boolean;
    reviewStep?: number;
    artifactId?: string;
    contextCapacity?: number;
    cancelling?: boolean;
    hostStarted?: boolean;
    worldRevision?: string;
    textSent?: boolean;
  }
>();
type RunOutcome = {
  run_id: string;
  failed: boolean;
  cancelled: boolean;
  waiting: boolean;
  task_id?: string;
  artifact_id?: string;
  findings: any[];
  coverage: any[];
  submitted?: boolean;
};
const outcomes = new Map<string, RunOutcome>();
const outcomeWaiters = new Map<
  string,
  { resolve: (result: RunOutcome) => void; timer: NodeJS.Timeout }[]
>();
let reviewWork:
  { id: string; projectId: string; cancelled: boolean } | undefined;
function runOutcome(
  run: PiRun,
  message: any,
  context = piContexts.get(run.id),
): RunOutcome {
  return {
    run_id: run.id,
    failed: message.type === "error",
    cancelled: !!message.cancelled,
    waiting: !!message.waiting,
    task_id: context?.task?.data.id,
    artifact_id: context?.artifactId,
    findings: context?.evidence?.listFindings() || [],
    coverage: context?.evidence?.coverage() || [],
    submitted: context?.submitted,
  };
}
function publishOutcome(outcome: RunOutcome) {
  outcomes.set(outcome.run_id, outcome);
  while (outcomes.size > 32) outcomes.delete(outcomes.keys().next().value!);
  const waiters = outcomeWaiters.get(outcome.run_id);
  if (waiters) {
    outcomeWaiters.delete(outcome.run_id);
    for (const waiter of waiters) {
      clearTimeout(waiter.timer);
      waiter.resolve(outcome);
    }
  }
}
function completeRun(
  run: PiRun,
  message: any,
  context = piContexts.get(run.id),
) {
  publishOutcome(runOutcome(run, message, context));
}
function waitRun(runId: string) {
  const result = outcomes.get(runId);
  if (result) return Promise.resolve(result);
  if ((outcomeWaiters.get(runId)?.length || 0) >= 4)
    throw new Error("BUSY: 実行結果の待機枠の上限です");
  return new Promise<RunOutcome>((resolve) => {
    const timer = setTimeout(() => {
      const remaining =
        outcomeWaiters.get(runId)?.filter((w) => w.resolve !== resolve) || [];
      if (remaining.length) outcomeWaiters.set(runId, remaining);
      else outcomeWaiters.delete(runId);
      resolve({
        run_id: runId,
        failed: true,
        cancelled: false,
        waiting: false,
        findings: [],
        coverage: [],
      });
    }, 121000);
    outcomeWaiters.set(runId, [
      ...(outcomeWaiters.get(runId) || []),
      { resolve, timer },
    ]);
  });
}
function flushPiText(run: PiRun) {
  const context = piContexts.get(run.id);
  if (!context) return;
  clearTimeout(context.deltaTimer);
  context.deltaTimer = undefined;
  if (!context.delta) return;
  const text = context.delta;
  context.delta = "";
  context.textSent = true;
  if (run.profile === "maintenance") {
    careAI.text += text;
    updateCareAI();
  } else piNotice(run, { type: "text", text });
  if (!run.terminal) reportPiProgress(run);
}
function piNotice(run: PiRun, message: any) {
  const payload = {
    ...message,
    run_id: run.id,
    generation: run.generation,
    session_id: run.sessionId,
    profile: run.profile,
  };
  notify("ai", payload);
  apiRunListeners.get(run.id)?.(payload);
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
  if (reviewWork) reviewWork.cancelled = true;
  activeHttpHarnessAbort?.abort();
  activeHttpHarnessAbort = undefined;
  activeCliHarnessChild?.kill();
  activeCliHarnessChild = undefined;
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
  if (run)
    completeRun(run, {
      type: "error",
      cancelled: reason.startsWith("CANCELLED:"),
    });
  if (run) flushPiText(run);
  clearTimeout(piWatchdog);
  clearTimeout(piIdleTimer);
  piIdleTimer = undefined;
  piWatchdog = undefined;
  for (const context of piContexts.values()) {
    clearTimeout(context.progressTimer);
    context.evidence?.dispose();
  }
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
async function cancelPi() {
  if (reviewWork) reviewWork.cancelled = true;
  const run = piHarness.current(),
    host = pi;
  if (!run) {
    stopPi("CANCELLED: Piの開始準備を中止しました");
    if (core) await rpc("ai.revoke").catch(() => {});
    return { cancelled: true };
  }
  const context = piContexts.get(run.id);
  if (context) context.cancelling = true;
  if (!host || !context?.hostStarted) {
    stopPi("CANCELLED: Piの開始準備を中止しました");
    if (context?.task) {
      const latest = await rpc("writing_task.get", {
        project_id: run.projectId,
        task_id: context.task.data.id,
      });
      const lease = latest.data.leases?.find((l: any) => l.run_id === run.id);
      if (lease && !lease.settled)
        await rpc("writing_task.settle", {
          project_id: run.projectId,
          task_id: latest.data.id,
          revision: latest.revision,
          run_id: run.id,
          outcome: "interrupted",
          actual: {
            turns: 0,
            tools: 0,
            wall_ms: Math.min(
              run.limits.durationMs,
              Math.max(0, Date.now() - (context.startedAt || Date.now())),
            ),
          },
        });
    }
    if (core) await rpc("ai.revoke").catch(() => {});
    return { cancelled: true };
  }
  await rpc("ai.revoke").catch(() => {});
  if (piHarness.current() !== run) return { cancelled: true };
  host.stdin?.write(JSON.stringify({ type: "cancel", run_id: run.id }) + "\n");
  const timer = setTimeout(() => {
    if (piHarness.current() === run)
      stopPi("CANCELLED: Piの中止応答を確認できないため停止しました");
  }, 2000);
  try {
    await waitRun(run.id);
  } finally {
    clearTimeout(timer);
  }
  return { cancelled: true };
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
    claims: proposal.claims,
  };
}
async function recordTask(
  run: PiRun,
  kind: string,
  key: string,
  reference: string,
  stepIndex?: number,
) {
  const context = piContexts.get(run.id);
  if (!context?.task) throw new Error("STATE: 作業記録がありません");
  const latest = await rpc("writing_task.get", {
    project_id: run.projectId,
    task_id: context.task.data.id,
  });
  piHarness.ensure(run);
  context.task = await rpc("writing_task.record", {
    project_id: run.projectId,
    task_id: latest.data.id,
    revision: latest.revision,
    receipt: {
      id: randomUUID(),
      kind,
      key,
      reference,
      ...(latest.data.plan_declared ||
      stepIndex === undefined ||
      stepIndex >= latest.data.steps.length - 1
        ? {}
        : { step_index: stepIndex }),
    },
  });
}
async function persistFindings(run: PiRun) {
  const context = piContexts.get(run.id);
  if (!context?.task || !context.evidence) return;
  const findings = context.evidence.listFindings();
  if ((context.savedFindings || 0) === findings.length && context.artifactId)
    return;
  if (!context.submitted && !findings.length) return;
  const sources: Record<string, string> = {},
    items: any[] = [];
  for (const source of context.evidence.sources())
    sources[source.node_id] = source.revision;
  for (const f of findings) {
    items.push({
      kind: "finding",
      id: f.id,
      category: f.category,
      claim: f.claim,
      evidence_ids: f.evidence_ids,
    });
    if (f.uncertainty)
      items.push({
        kind: "finding_note",
        id: f.id,
        uncertainty: f.uncertainty,
      });
    if (f.suggested_action)
      items.push({
        kind: "finding_action",
        id: f.id,
        suggested_action: f.suggested_action,
      });
  }
  for (const source of context.evidence.sources())
    items.push({ kind: "evidence", source });
  const artifact = await rpc("artifact.create", {
    project_id: run.projectId,
    task_id: context.task.data.id,
    node_ids: run.nodeIds,
    source_revisions: sources,
    kind: "findings",
    items,
  });
  piHarness.ensure(run);
  context.artifactId = artifact.artifact_id;
  context.savedFindings = findings.length;
  await recordTask(
    run,
    "findings",
    run.id + ":" + findings.length,
    artifact.artifact_id,
    context.reviewStep === undefined ? 1 : undefined,
  );
  piNotice(run, { type: "artifact", artifact });
}
async function finishTask(run: PiRun, completed: boolean) {
  const context = piContexts.get(run.id);
  if (!context?.reserved || !context.task) return;
  let persistenceError: unknown;
  try {
    await persistFindings(run);
  } catch (e) {
    persistenceError = e;
  }
  const current = await rpc("writing_task.get", {
    project_id: run.projectId,
    task_id: context.task.data.id,
  });
  context.task = await rpc("writing_task.settle", {
    project_id: run.projectId,
    task_id: current.data.id,
    revision: current.revision,
    run_id: run.id,
    outcome: context.question
      ? "waiting"
      : completed
        ? "completed"
        : "interrupted",
    actual: {
      turns: Math.min(run.turns, run.limits.turns),
      tools: Math.min(run.tools, run.limits.tools),
      wall_ms: Math.min(
        run.limits.durationMs,
        Math.max(0, Date.now() - (context.startedAt || Date.now())),
      ),
    },
  });
  context.reserved = false;
  if (completed && !context.question && context.artifactId)
    await recordTask(
      run,
      context.reviewStep === undefined ? "findings" : "review",
      "complete:" + run.id,
      context.artifactId,
      context.reviewStep === undefined ? 2 : context.reviewStep,
    );
  piNotice(run, {
    type: "task",
    task_id: current.data.id,
    task_revision: context.task.revision,
    budget: context.task.data.budget,
    state: context.task.data.state,
  });
  if (persistenceError)
    piNotice(run, {
      type: "instruction-error",
      message:
        "途中結果の保存を確認できません。予算は精算し、原稿を保持しました。",
    });
}
function toolResult(run: PiRun, result: any) {
  piHarness.ensure(run);
  piHarness.result(run, result);
  reportPiProgress(run);
  return {
    ...result,
    run_budget: {
      remaining_model_turns: run.limits.turns - run.turns,
      remaining_tools: run.limits.tools - run.tools,
      remaining_seconds: Math.max(
        0,
        Math.floor((run.expiresAt - Date.now()) / 1000),
      ),
    },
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
          "query_library",
          "read_library_note",
          "read_library_source",
          "ask_author",
          "submit_findings",
          "propose_memory",
          ...(run.mode === "structure"
            ? ["declare_plan", "update_task_step"]
            : []),
          "describe_artifact",
          "read_artifact_page",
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
  const context = piContexts.get(run.id);
  if (context?.cancelling)
    throw new Error("CANCELLED: 著者が実行を中止しました");
  if (context?.question && run.profile === "author")
    throw new Error(
      "WAITING: 著者の回答を待っています。新しい提案は作れません",
    );
  if (
    ["library.query", "library.read_note", "library.read_source"].includes(
      message.method,
    )
  ) {
    if (run.profile !== "author")
      throw Error("PERMISSION: 執筆相談専用の資料参照です");
    const b = await rpc("world_branch.get", { project_id: run.projectId });
    piHarness.ensure(run);
    if (!b.data.library_id || b.revision !== context?.worldRevision)
      throw Error("STALE: 採用設定が変わりました。相談を再開してください");
    const library_id = b.data.library_id;
    if (message.method === "library.query") {
      const args = z
        .object({
          project_id: uuid,
          query: z.string().max(500).default(""),
          offset: z.number().int().min(0).max(10000).default(0),
        })
        .strict()
        .parse(p);
      const found = await rpc("library.catalog", {
        library_id,
        query: args.query,
        offset: args.offset,
      });
      piHarness.ensure(run);
      return {
        notes: found.notes.slice(0, 10),
        sources: found.sources.slice(0, 10),
        total: found.total,
        source_total: found.source_total,
        kind: "reference_candidates_not_adopted_premises",
      };
    }
    const args = z
      .object({
        project_id: uuid,
        id: uuid,
        start: z.number().int().min(0).default(0),
      })
      .strict()
      .parse(p);
    const source = message.method === "library.read_source";
    const result = await rpc(
      source ? "library.source.read" : "library.note.read",
      { library_id, [source ? "source_id" : "note_id"]: args.id },
    );
    piHarness.ensure(run);
    const content = source ? result.content : result.data.content;
    const chars = Array.from(content as string);
    const start = Math.min(args.start, chars.length);
    const excerpt = chars.slice(start, start + 3000).join("");
    return {
      library_id,
      id: args.id,
      title: source ? result.title : result.data.title,
      revision: source ? result.content_hash : result.revision,
      content: excerpt,
      source_kind: result.source_kind,
      nature: result.data?.nature,
      sources: result.data?.sources,
      url: result.url,
      range: {
        start,
        end: Math.min(start + 3000, chars.length),
        total: chars.length,
        unit: "codepoint",
      },
      complete: start + 3000 >= chars.length,
      kind: "reference_material_not_adopted_premises",
    };
  }
  const revision = async (nodeId: string) =>
    (
      await rpc("document.check", {
        project_id: run.projectId,
        node_id: nodeId,
      })
    ).revision;
  if (
    run.profile === "author" &&
    ["writing_task.declare", "writing_task.step"].includes(message.method)
  ) {
    if (run.mode !== "structure" || !context?.task)
      throw new Error("PERMISSION: 作業計画は構成モードで行います");
    const latest = await rpc("writing_task.get", {
      project_id: run.projectId,
      task_id: context.task.data.id,
    });
    piHarness.ensure(run);
    if (message.method === "writing_task.declare") {
      const request = z
        .object({
          project_id: uuid,
          steps: z
            .array(
              z
                .object({
                  title: z.string().min(1).max(160),
                  kind: z.enum(["read", "verify", "propose"]),
                  node_ids: z.array(uuid).min(1).max(32),
                })
                .strict(),
            )
            .min(1)
            .max(31),
        })
        .strict()
        .parse(p);
      context.task = await rpc("writing_task.declare", {
        project_id: run.projectId,
        task_id: latest.data.id,
        revision: latest.revision,
        steps: request.steps,
      });
    } else {
      const request = z
        .object({
          project_id: uuid,
          step_id: uuid,
          state: z.enum(["pending", "running", "done"]),
          evidence_ids: z.array(uuid).max(32),
        })
        .strict()
        .parse(p);
      const step = latest.data.steps.find((s: any) => s.id === request.step_id);
      if (
        !step ||
        step.kind === "author_review" ||
        step.id === latest.data.steps.at(-1).id
      )
        throw new Error("PERMISSION: 著者の確認はAIが更新できません");
      if (request.state === "done") {
        const sources = await context.evidence!.verify(
          request.evidence_ids,
          revision,
        );
        if (
          step.node_ids?.some(
            (id: string) => !sources.some((s) => s.nodeId === id),
          )
        )
          throw new Error("EVIDENCE: 手順の対象を取得した根拠が不足しています");
      }
      piHarness.ensure(run);
      context.task = await rpc("writing_task.update", {
        project_id: run.projectId,
        task_id: latest.data.id,
        revision: latest.revision,
        change: {
          step_id: request.step_id,
          state: request.state,
          evidence_refs: request.evidence_ids,
          operation_id: randomUUID(),
          budget_delta: { turns: 0, tools: 0, wall_ms: 0 },
        },
      });
    }
    piHarness.ensure(run);
    piNotice(run, {
      type: "task",
      task_id: context.task.data.id,
      task_revision: context.task.revision,
      state: context.task.data.state,
    });
    return toolResult(run, {
      task_id: context.task.data.id,
      steps: context.task.data.steps
        .filter(
          (s: any) =>
            !s.node_ids ||
            s.node_ids.every((id: string) => run.nodeIds.includes(id)),
        )
        .slice(0, 8)
        .map((s: any) => ({
          id: s.id,
          title: String(s.title).slice(0, 60),
          kind: s.kind,
          state: s.state,
        })),
      omitted_steps: Math.max(0, context.task.data.steps.length - 8),
      author_review_required: true,
    });
  }
  if (run.profile === "author" && message.method === "writing_task.ask") {
    const question = z
      .object({
        project_id: uuid,
        question: z.string().min(1).max(4096),
        options: z.array(z.string().max(512)).max(8),
        reason: z.string().min(1).max(2048),
      })
      .strict()
      .parse(p);
    const task = context?.task;
    if (!task) throw new Error("STATE: 今回のAI作業がありません");
    const latest = await rpc("writing_task.get", {
      project_id: run.projectId,
      task_id: task.data.id,
    });
    piHarness.ensure(run);
    const saved = await rpc("writing_task.ask", {
      project_id: run.projectId,
      task_id: task.data.id,
      revision: latest.revision,
      question: {
        id: randomUUID(),
        question: question.question,
        options: question.options,
        reason: question.reason,
      },
    });
    piHarness.ensure(run);
    context!.task = saved;
    context!.question = saved.data.question;
    piNotice(run, {
      type: "question",
      task_id: task.data.id,
      task_revision: saved.revision,
      question: saved.data.question,
    });
    return toolResult(run, {
      question_id: saved.data.question.id,
      state: "waiting",
      instruction:
        "著者の回答を待って正常な会話境界で終了してください。新しい提案や取得をしません。",
    });
  }
  if (run.profile === "author" && message.method === "findings.submit") {
    const request = z
      .object({
        project_id: uuid,
        findings: z
          .array(
            z
              .object({
                category: z.enum([
                  "quote",
                  "interpretation",
                  "contradiction",
                  "question",
                ]),
                claim: z.string().max(2048),
                evidence_ids: z.array(uuid).max(32),
                uncertainty: z.string().max(512),
                suggested_action: z.string().max(1024),
              })
              .strict(),
          )
          .max(32),
      })
      .strict()
      .parse(p);
    if (!context?.evidence) throw new Error("EVIDENCE: 根拠の管理がありません");
    const findings = await context.evidence.submit(request.findings, revision);
    piHarness.ensure(run);
    context.submitted = true;
    await persistFindings(run);
    piHarness.ensure(run);
    piNotice(run, {
      type: "findings",
      findings: context.evidence.listFindings(),
      coverage: context.evidence.coverage(),
    });
    return toolResult(run, {
      finding_ids: findings.map((f) => f.id),
      state: "recorded",
      meaning_validation:
        "出典・版・範囲と引用の一致を検査しました。解釈の正しさは著者が確認します。",
    });
  }
  if (
    run.profile === "author" &&
    message.method === "writing.memory.candidate"
  ) {
    if (context?.reviewStep !== undefined)
      throw new Error("PERMISSION: 独立レビューは記憶候補を変更しません");
    const request = z
      .object({
        project_id: uuid,
        kind: z.enum(["style", "decision", "constraint"]),
        value: z.string().min(1).max(8192),
        node_ids: z.array(uuid).min(1).max(32),
        evidence_ids: z.array(uuid).min(1).max(32),
      })
      .strict()
      .parse(p);
    if (!context?.evidence || !context.task)
      throw new Error("STATE: 記憶候補の作業がありません");
    if (request.node_ids.some((id) => !run.nodeIds.includes(id)))
      throw new Error("PERMISSION: 記憶の対象は今回の許可範囲内です");
    const sources = await context.evidence.verify(
      request.evidence_ids,
      revision,
    );
    piHarness.ensure(run);
    const state = await rpc("writing.memory.list", {
      project_id: run.projectId,
    });
    piHarness.ensure(run);
    const mid = randomUUID();
    await rpc("writing.memory.propose", {
      project_id: run.projectId,
      revision: state.revision,
      entry: {
        id: mid,
        kind: request.kind,
        value: request.value,
        scope: request.node_ids,
        source_refs: [
          ...new Map(
            sources.map((s) => [
              s.nodeId,
              { node_id: s.nodeId, revision: s.revision },
            ]),
          ).values(),
        ],
      },
    });
    await recordTask(run, "memory", mid, mid);
    piNotice(run, { type: "memory-candidate", memory_id: mid });
    return toolResult(run, {
      memory_id: mid,
      status: "candidate",
      requires_author_decision: true,
    });
  }
  if (
    run.profile === "author" &&
    ["artifact.describe", "artifact.read_page"].includes(message.method)
  ) {
    const request = z
      .object({
        project_id: uuid,
        artifact_id: uuid,
        page: z.number().int().min(0).max(4095).optional(),
      })
      .strict()
      .parse(p);
    if (!context?.task) throw new Error("STATE: 成果物の作業がありません");
    return toolResult(
      run,
      await rpc(message.method, {
        ...request,
        task_id: context.task.data.id,
        node_ids: run.nodeIds,
      }),
    );
  }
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
      params = { ...piProposalSchema.parse(params), session_id: run.sessionId };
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
          max_bytes: z.number().int().min(512).max(4096).optional(),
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
        .object({
          project_id: uuid,
          focus_node_id: uuid.optional(),
          query: z.string().max(1000).optional(),
        })
        .strict()
        .parse(p);
    else if (method === "ai.propose") {
      params = { ...piProposalSchema.parse(p), session_id: run.sessionId };
      if (params.claims?.length) {
        if (!context?.evidence)
          throw new Error("EVIDENCE: 根拠の管理がありません");
        await context.evidence.submit(params.claims, revision);
        piHarness.ensure(run);
        params = {
          ...params,
          claims: context.evidence.listFindings().slice(-params.claims.length),
        };
        piNotice(run, {
          type: "findings",
          findings: context.evidence.listFindings(),
          coverage: context.evidence.coverage(),
        });
      }
    } else throw new Error("PERMISSION: 未登録のPiツールです");
    if (method === "ai.propose" && context?.task) {
      params = {
        ...params,
        task_id: context.task.data.id,
        operation_key: createHash("sha256")
          .update(
            JSON.stringify({
              node_id: params.node_id,
              revision: params.base_revision,
              after: params.after,
              patches: params.patches,
            }),
          )
          .digest("hex"),
      };
    }
    piHarness.ensure(run);
    result = await rpc(method, params, "pi");
  }
  if (method === "ai.propose") proposal = result;
  try {
    piHarness.ensure(run);
    if (context?.cancelling)
      throw new Error("CANCELLED: 著者が実行を中止しました");
  } catch (error) {
    if (proposal?.id && !proposal.replayed)
      await rpc("ai.reject", { proposal_id: proposal.id }).catch(() => {});
    throw error;
  }
  if (method === "document.read") {
    const available =
      context?.contextCapacity === undefined
        ? 4096
        : Math.max(512, Math.floor(context.contextCapacity / 2));
    const excerpt = sceneExcerpt(
      result.content,
      params.start || 0,
      Math.min(params.max_bytes || 4096, available),
    );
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
    if (context?.evidence) {
      const evidence = context.evidence.register(
        params.node_id,
        result.revision,
        excerpt.range.start,
        excerpt.range.end,
        excerpt.complete,
        excerpt.content,
      );
      result = { ...result, ...evidence };
      piNotice(run, { type: "context-read", run_id: run.id, evidence });
      await recordTask(
        run,
        "read",
        run.id + ":" + params.node_id,
        result.revision,
        context.reviewStep === undefined ? 0 : undefined,
      );
      piHarness.ensure(run);
      piNotice(run, {
        type: "coverage",
        coverage: context.evidence.coverage(),
      });
    }
  } else if (method === "search" && Array.isArray(result)) {
    const scope = {
      document_count: params.node_id ? 1 : run.nodeIds.length,
      complete: result.length < 50,
    };
    result = { ...boundedSearchResults(result), query: params.query, scope };
  } else if (method === "research.context") {
    piNotice(run, {
      type: "context-map",
      run_id: run.id,
      selection_reasons: result.selection_reasons || [],
      selection_summary: result.selection_summary,
      omitted: result.omitted,
      stale: result.stale,
      memory_revision: result.writing_memory?.memory_revision,
      writing_memory: result.writing_memory
        ? {
            accepted_count: result.writing_memory.accepted.length,
            stale_count: result.writing_memory.stale_count,
            stale_ids: result.writing_memory.stale_ids,
          }
        : undefined,
      map_is_body_evidence: false,
    });
  } else if (method === "ai.propose") {
    result = proposalMetadata(proposal);
  }
  if (result && typeof result === "object" && !Array.isArray(result))
    result = {
      ...result,
      run_budget: {
        remaining_model_turns: run.limits.turns - run.turns,
        remaining_tools: run.limits.tools - run.tools,
        remaining_seconds: Math.max(
          0,
          Math.floor((run.expiresAt - Date.now()) / 1000),
        ),
      },
    };
  piHarness.result(run, result);
  if (proposal) {
    await recordTask(
      run,
      "proposal",
      params.operation_key || proposal.id,
      proposal.id,
      2,
    );
    piHarness.ensure(run);
    piNotice(run, { type: "proposal", proposal });
  }
  reportPiProgress(run);
  return result;
}
async function piMessage(host: ChildProcess, message: any) {
  if (pi !== host) return;
  let run: PiRun;
  let terminalOutcome: RunOutcome | undefined;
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
  if (message.type === "context-size" && run.profile === "author") {
    const sizes = z
      .object({
        header_bytes: z.number().int().min(0).max(1048576),
        conversation_bytes: z.number().int().min(0).max(2097152),
        limit_bytes: z.number().int().min(1).max(1000000),
      })
      .parse(message);
    const context = piContexts.get(run.id);
    if (context)
      context.contextCapacity = Math.max(
        0,
        sizes.limit_bytes -
          sizes.header_bytes -
          sizes.conversation_bytes -
          2000,
      );
    piNotice(run, { type: "context-size", ...sizes });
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
    const cancelled = piContexts.get(run.id)?.cancelling;
    if (cancelled) message = { ...message, type: "done", cancelled: true };
    const ctx = piContexts.get(run.id);
    if (
      message.type === "done" &&
      typeof message.text === "string" &&
      message.text &&
      ctx &&
      !ctx.textSent
    ) {
      ctx.delta = (ctx.delta || "") + message.text;
    }
    flushPiText(run);
    if (run.profile === "author")
      await finishTask(
        run,
        message.type === "done" && !message.cancelled && !message.waiting,
      );
    terminalOutcome = runOutcome(run, message);
    piContexts.get(run.id)?.evidence?.dispose();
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
    }, hardwareRuntime?.effective().piIdleMs ?? 15_000);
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
  if (terminalOutcome) publishOutcome(terminalOutcome);
}
function startPi(custom?: CustomHarnessConfig | null) {
  if (memoryGuard?.isLocked()) throw new Error("MEMORY_LIMIT");
  const targetId = custom?.id || BUILTIN_PI_HARNESS_ID;
  if (pi && activeHarnessHostId !== targetId) {
    const old = pi;
    pi = null;
    old.kill();
  }
  if (pi) return pi;
  activeHarnessHostId = targetId;
  const allowedEnvironment: NodeJS.ProcessEnv = custom
    ? {}
    : { ELECTRON_RUN_AS_NODE: "1" };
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
    ...(custom
      ? [
          "USERPROFILE",
          "HOME",
          "HOMEDRIVE",
          "HOMEPATH",
          "APPDATA",
          "LOCALAPPDATA",
          "XDG_CONFIG_HOME",
          "XDG_DATA_HOME",
        ]
      : []),
  ])
    if (process.env[name]) allowedEnvironment[name] = process.env[name];
  if (custom) {
    if (custom.env) Object.assign(allowedEnvironment, custom.env);
    const apiStatus = localApiServer?.status();
    if (apiStatus?.running) {
      allowedEnvironment.DOVEL_API_URL = apiStatus.baseUrl;
      allowedEnvironment.DOVEL_API_TOKEN = apiStatus.token;
    }
  }
  const host = custom
    ? spawn(custom.command || "", custom.args || [], {
        cwd: custom.cwd || undefined,
        windowsHide: true,
        env: allowedEnvironment,
        stdio: ["pipe", "pipe", "pipe"],
      })
    : spawn(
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
        .then(() =>
          piMessage(
            host,
            custom ? normalizeHarnessFrame(message, piHarness.current()) : message,
          ),
        )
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
    void queue.finally(() => {
      if (pi !== host) return;
      if (piHarness.current())
        stopPi("HOST_STOPPED: Piが停止しました。保存済み会話から再開できます");
      else pi = null;
    });
  });
  return host;
}

async function runHttpHarness(
  harness: CustomHarnessConfig,
  run: PiRun,
  payload: Record<string, unknown>,
) {
  const controller = new AbortController();
  activeHttpHarnessAbort = controller;
  const finishCleanly = async (
    kind: "done" | "error" | "cancelled",
    errorMessage?: string,
  ) => {
    if (activeHttpHarnessAbort === controller) {
      activeHttpHarnessAbort = undefined;
    }
    if (piHarness.current() !== run) return;
    flushPiText(run);
    await finishTask(run, kind === "done").catch(() => {});
    const outcome = runOutcome(
      run,
      kind === "error"
        ? { type: "error", message: errorMessage }
        : { type: "done", cancelled: kind === "cancelled" },
    );
    piContexts.get(run.id)?.evidence?.dispose();
    await rpc("ai.revoke").catch(() => {});
    reportPiProgress(run, piProgress(run, kind));
    piHarness.finish(run);
    piBusy = false;
    piContexts.delete(run.id);
    clearTimeout(piWatchdog);
    piWatchdog = undefined;
    if (kind === "error") {
      piNotice(run, { type: "error", message: errorMessage || "HTTPハーネスエラー" });
    } else {
      piNotice(run, { type: "done", cancelled: kind === "cancelled" });
    }
    publishOutcome(outcome);
  };

  try {
    run.phase = `自前HTTPハーネス (${harness.name}) へ送信`;
    reportPiProgress(run);
    const timeout = setTimeout(() => controller.abort(), harness.timeoutMs || 120_000);
    let response: Response;
    try {
      response = await fetch(harness.url!, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...harness.headers,
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timeout);
    }
    piHarness.ensure(run);
    if (!response.ok) {
      const bodyText = await response.text().catch(() => "");
      throw new Error(
        `NETWORK: HTTP ${response.status} ${bodyText.slice(0, 300)}`.trim(),
      );
    }

    const handleFrame = async (frame: any) => {
      if (!frame || typeof frame !== "object" || piHarness.current() !== run) return;
      if (typeof frame.phase === "string" && frame.phase) {
        run.phase = frame.phase.slice(0, 80);
        reportPiProgress(run);
      }
      if ((frame.type === "delta" || frame.type === "text") && typeof frame.text === "string") {
        const ctx = piContexts.get(run.id);
        if (ctx) {
          ctx.delta = (ctx.delta || "") + frame.text;
          flushPiText(run);
        }
      } else if (frame.type === "proposal" || frame.patches) {
        const proposalInput = frame.proposal || frame;
        if (run.projectId && proposalInput?.node_id && Array.isArray(proposalInput?.patches)) {
          const saved = await rpc("ai.propose", {
            ...proposalInput,
            project_id: run.projectId,
            session_id: run.sessionId,
            mode: run.mode,
          });
          piNotice(run, { type: "proposal", proposal: saved });
        }
      } else if (frame.type === "error") {
        throw new Error(String(frame.message || "HTTPハーネスがエラーを返しました"));
      }
    };

    const contentType = response.headers.get("content-type") || "";
    if (
      (contentType.includes("ndjson") || contentType.includes("event-stream")) &&
      response.body
    ) {
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        piHarness.ensure(run);
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() || "";
        for (const rawLine of lines) {
          const line = rawLine.replace(/^data:\s*/i, "").trim();
          if (!line || line === "[DONE]") continue;
          try {
            await handleFrame(JSON.parse(line));
          } catch (err) {
            if (err instanceof SyntaxError) continue;
            throw err;
          }
        }
      }
      const tail = buffer.replace(/^data:\s*/i, "").trim();
      if (tail && tail !== "[DONE]") {
        try {
          await handleFrame(JSON.parse(tail));
        } catch {}
      }
    } else {
      const data: any = await response.json();
      piHarness.ensure(run);
      const reply =
        typeof data?.text === "string"
          ? data.text
          : typeof data?.reply === "string"
            ? data.reply
            : typeof data?.content === "string"
              ? data.content
              : "";
      if (reply) {
        await handleFrame({ type: "text", text: reply });
      }
      if (Array.isArray(data?.proposals)) {
        for (const prop of data.proposals) {
          await handleFrame({ type: "proposal", proposal: prop });
        }
      }
    }

    await finishCleanly("done");
  } catch (err) {
    if (controller.signal.aborted || piHarness.current() !== run) {
      await finishCleanly("cancelled");
      return;
    }
    await finishCleanly(
      "error",
      err instanceof Error ? err.message : String(err),
    );
  }
}

async function runCliHarness(
  harness: CustomHarnessConfig,
  run: PiRun,
  payload: {
    prompt: string;
    mode?: string;
    model?: string;
    documents?: Array<{ id: string; title: string; content: string }>;
    bridge_api?: { base_url: string; token: string };
  },
) {
  let tempPromptFile = "";
  let child: ChildProcess | undefined;
  let aborted = false;

  const finishCleanly = async (
    kind: "done" | "error" | "cancelled",
    errorMessage?: string,
  ) => {
    if (tempPromptFile) {
      fs.rmSync(tempPromptFile, { force: true });
      tempPromptFile = "";
    }
    if (child && activeCliHarnessChild === child) {
      activeCliHarnessChild = undefined;
    }
    if (piHarness.current() !== run) return;
    flushPiText(run);
    await finishTask(run, kind === "done").catch(() => {});
    const outcome = runOutcome(
      run,
      kind === "error"
        ? { type: "error", message: errorMessage }
        : { type: "done", cancelled: kind === "cancelled" },
    );
    piContexts.get(run.id)?.evidence?.dispose();
    await rpc("ai.revoke").catch(() => {});
    reportPiProgress(run, piProgress(run, kind));
    piHarness.finish(run);
    piBusy = false;
    piContexts.delete(run.id);
    clearTimeout(piWatchdog);
    piWatchdog = undefined;
    if (kind === "error") {
      piNotice(run, {
        type: "error",
        message: errorMessage || `CLIハーネス (${harness.name}) エラー`,
      });
    } else {
      piNotice(run, { type: "done", cancelled: kind === "cancelled" });
    }
    publishOutcome(outcome);
  };

  try {
    run.phase = `CLIハーネス (${harness.name}) を起動中`;
    reportPiProgress(run);
    const promptDoc = buildCliPromptDocument({
      prompt: payload.prompt,
      mode: payload.mode,
      documents: payload.documents,
      bridgeUrl: payload.bridge_api?.base_url,
    });
    const delivery = harness.promptDelivery || "file";
    if (delivery === "file") {
      tempPromptFile = path.join(os.tmpdir(), `dovel-cli-${run.id}.md`);
      fs.writeFileSync(tempPromptFile, promptDoc, "utf8");
    }

    const projectDir = workspace || process.cwd();
    const vars: Record<string, string> = {
      prompt: promptDoc,
      prompt_file: tempPromptFile,
      project_dir: projectDir,
      workspace: projectDir,
      model: String(payload.model || ""),
      mode: String(payload.mode || ""),
    };
    const resolvedArgs = resolveCliArgs(harness.args || [], vars);
    const rawCwd = harness.cwd ? resolveCliTemplate(harness.cwd, vars) : projectDir;
    const resolvedCwd =
      rawCwd && fs.existsSync(rawCwd) && fs.statSync(rawCwd).isDirectory()
        ? rawCwd
        : undefined;

    const env: NodeJS.ProcessEnv = {};
    const baseKeys = [
      "PATH",
      "Path",
      "SystemRoot",
      "WINDIR",
      "TEMP",
      "TMP",
      "TMPDIR",
      "LANG",
      "LC_ALL",
      "HTTP_PROXY",
      "HTTPS_PROXY",
      "ALL_PROXY",
      "NO_PROXY",
      "NODE_EXTRA_CA_CERTS",
      "SSL_CERT_FILE",
      "SSL_CERT_DIR",
    ];
    const hostKeys = [
      "USERPROFILE",
      "HOME",
      "HOMEDRIVE",
      "HOMEPATH",
      "APPDATA",
      "LOCALAPPDATA",
      "XDG_CONFIG_HOME",
      "XDG_DATA_HOME",
      "VIBE_HOME",
      "MISTRAL_API_KEY",
      "DEEPSEEK_API_KEY",
      "OPENAI_API_KEY",
      "ANTHROPIC_API_KEY",
      "GEMINI_API_KEY",
      "GOOGLE_API_KEY",
      "OPENROUTER_API_KEY",
    ];
    for (const k of [...baseKeys, ...(harness.passHostEnv !== false ? hostKeys : [])]) {
      if (process.env[k]) env[k] = process.env[k];
    }
    if (harness.passHostEnv !== false && dshCredentialResolver) {
      for (const ref of COMMON_CREDENTIAL_REFS) {
        if (!env[ref]) {
          const res = dshCredentialResolver.resolve(ref);
          if (res?.value) env[ref] = res.value;
        }
      }
    }
    if (harness.env) Object.assign(env, harness.env);
    if (payload.bridge_api) {
      env.DOVEL_API_URL = payload.bridge_api.base_url;
      env.DOVEL_API_TOKEN = payload.bridge_api.token;
    }

    const rawCmd = harness.command || "";
    const resolvedCmd = findCliExecutable(rawCmd) || rawCmd;
    const isWinBatch =
      process.platform === "win32" && /\.(?:cmd|bat)$/i.test(resolvedCmd);

    child = spawn(resolvedCmd, resolvedArgs, {
      cwd: resolvedCwd,
      windowsHide: true,
      shell: isWinBatch,
      env,
      stdio: ["pipe", "pipe", "pipe"],
    });
    activeCliHarnessChild = child;

    if (delivery === "stdin") {
      child.stdin?.write(promptDoc, "utf8");
    }
    child.stdin?.end();

    const outputMode = harness.outputMode || "text";
    let stdoutBuf = "";
    let stderrBuf = "";
    let cliError = "";
    let lineQueue = Promise.resolve();

    const processLine = (line: string) => {
      if (piHarness.current() !== run) return;
      const parsed = parseCliOutputLine(line, outputMode);
      if (!parsed) return;
      if (parsed.error) {
        cliError = parsed.error;
        return;
      }
      if (parsed.phase) {
        run.phase = parsed.phase.slice(0, 80);
        reportPiProgress(run);
      }
      if (parsed.text) {
        const ctx = piContexts.get(run.id);
        if (ctx) {
          ctx.delta = (ctx.delta || "") + parsed.text;
          flushPiText(run);
        }
      }
    };

    child.stdout?.on("data", (chunk: Buffer) => {
      stdoutBuf += chunk.toString("utf8");
      const lines = stdoutBuf.split("\n");
      stdoutBuf = lines.pop() || "";
      lineQueue = lineQueue.then(() => {
        for (const l of lines) processLine(l);
      });
    });

    child.stderr?.on("data", (chunk: Buffer) => {
      if (stderrBuf.length < 4096) {
        stderrBuf += chunk.toString("utf8");
      }
    });

    const timeoutTimer = setTimeout(() => {
      aborted = true;
      child?.kill();
    }, harness.timeoutMs || 300_000);

    await new Promise<void>((resolve, reject) => {
      child!.once("error", (err: NodeJS.ErrnoException) => {
        clearTimeout(timeoutTimer);
        if (err.code === "ENOENT") {
          reject(
            new Error(
              `NOT_FOUND: CLIコマンド「${rawCmd}」が見つかりません。PATHに追加するか、AIハーネス管理の「参照...」から実行ファイル（例: vibe.exe）を指定してください。`,
            ),
          );
        } else {
          reject(err);
        }
      });
      child!.once("exit", async (code) => {
        clearTimeout(timeoutTimer);
        await lineQueue;
        if (stdoutBuf.trim()) {
          processLine(stdoutBuf);
        }
        if (aborted || piHarness.current() !== run) {
          resolve();
          return;
        }
        if (cliError) {
          reject(new Error(cliError));
          return;
        }
        if (code && code !== 0) {
          const errDetail = stderrBuf.trim().slice(0, 400);
          reject(
            new Error(
              `CLI_ERROR: ${harness.name} が終了コード ${code} で終了しました${errDetail ? `: ${errDetail}` : ""}`,
            ),
          );
          return;
        }
        resolve();
      });
    });

    if (aborted || piHarness.current() !== run) {
      await finishCleanly(aborted ? "error" : "cancelled", aborted ? "TIMEOUT: CLIハーネスがタイムアウトしました" : undefined);
      return;
    }
    await finishCleanly("done");
  } catch (err) {
    if (piHarness.current() !== run) {
      await finishCleanly("cancelled");
      return;
    }
    await finishCleanly(
      "error",
      err instanceof Error ? err.message : String(err),
    );
  }
}

function getChimeraRunStore(projectId: string): ChimeraRunStore {
  if (!workspace) throw new Error("STATE: ワークスペースが未選択です");
  const safeProjId = uuid.parse(projectId);
  const runsDir = trustedPathWithin(
    workspace,
    path.join(workspace, safeProjId, ".novel", "chimera-runs"),
  );
  return new ChimeraRunStore(runsDir);
}

function abortActiveChimeraRun() {
  if (!activeChimeraRun) return;
  activeChimeraRun.controller.abort();
  for (const child of activeChimeraRun.children) {
    try {
      child.kill();
    } catch {}
  }
}

function sleepAbortable(ms: number, signal: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new Error("CANCELLED: 実行が中止されました"));
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error("CANCELLED: 実行が中止されました"));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

async function runCliForChimera(
  harness: CustomHarnessConfig,
  systemPrompt: string,
  userPrompt: string,
  signal: AbortSignal,
  timeoutMs: number,
  activeSet: Set<ChildProcess>,
): Promise<string> {
  if (signal.aborted) throw new Error("CANCELLED: 実行が中止されました");
  const fullPrompt = `${systemPrompt}\n\n${userPrompt}`;
  let tempPromptFile = "";
  const delivery = harness.promptDelivery || "file";
  if (delivery === "file") {
    tempPromptFile = path.join(os.tmpdir(), `dovel-chimera-${randomUUID()}.md`);
    fs.writeFileSync(tempPromptFile, fullPrompt, "utf8");
  }
  const projectDir = workspace || process.cwd();
  const vars: Record<string, string> = {
    prompt: fullPrompt,
    prompt_file: tempPromptFile,
    project_dir: projectDir,
    workspace: projectDir,
    model: "",
    mode: "chimera",
  };
  const resolvedArgs = resolveCliArgs(harness.args || [], vars);
  const rawCwd = harness.cwd ? resolveCliTemplate(harness.cwd, vars) : projectDir;
  const resolvedCwd =
    rawCwd && fs.existsSync(rawCwd) && fs.statSync(rawCwd).isDirectory()
      ? rawCwd
      : undefined;

  const env: NodeJS.ProcessEnv = {};
  const keys = [
    "PATH",
    "Path",
    "SystemRoot",
    "WINDIR",
    "TEMP",
    "TMP",
    "TMPDIR",
    "LANG",
    "LC_ALL",
    "HTTP_PROXY",
    "HTTPS_PROXY",
    "ALL_PROXY",
    "NO_PROXY",
    "NODE_EXTRA_CA_CERTS",
    "SSL_CERT_FILE",
    "SSL_CERT_DIR",
    ...(harness.passHostEnv !== false
      ? [
          "USERPROFILE",
          "HOME",
          "HOMEDRIVE",
          "HOMEPATH",
          "APPDATA",
          "LOCALAPPDATA",
          "XDG_CONFIG_HOME",
          "XDG_DATA_HOME",
          "VIBE_HOME",
          "MISTRAL_API_KEY",
          "DEEPSEEK_API_KEY",
          "OPENAI_API_KEY",
          "ANTHROPIC_API_KEY",
          "GEMINI_API_KEY",
          "GOOGLE_API_KEY",
          "OPENROUTER_API_KEY",
        ]
      : []),
  ];
  for (const k of keys) {
    if (process.env[k]) env[k] = process.env[k];
  }
  if (harness.passHostEnv !== false && dshCredentialResolver) {
    for (const ref of COMMON_CREDENTIAL_REFS) {
      if (!env[ref]) {
        const res = dshCredentialResolver.resolve(ref);
        if (res?.value) env[ref] = res.value;
      }
    }
  }
  if (harness.env) Object.assign(env, harness.env);
  const apiStatus = localApiServer?.status();
  if (apiStatus?.running) {
    env.DOVEL_API_URL = apiStatus.baseUrl;
    env.DOVEL_API_TOKEN = apiStatus.token;
  }

  const rawCmd = harness.command || "";
  const resolvedCmd = findCliExecutable(rawCmd) || rawCmd;
  const isWinBatch =
    process.platform === "win32" && /\.(?:cmd|bat)$/i.test(resolvedCmd);

  try {
    const child = spawn(resolvedCmd, resolvedArgs, {
      cwd: resolvedCwd,
      windowsHide: true,
      shell: isWinBatch,
      env,
      stdio: ["pipe", "pipe", "pipe"],
    });
    activeSet.add(child);
    if (delivery === "stdin") {
      child.stdin?.write(fullPrompt, "utf8");
    }
    child.stdin?.end();

    const outputMode = harness.outputMode || "text";
    let stdoutBuf = "";
    let stderrBuf = "";
    let cliError = "";
    let collected = "";
    let timedOut = false;

    const processLine = (line: string) => {
      const parsed = parseCliOutputLine(line, outputMode);
      if (!parsed) return;
      if (parsed.error) cliError = parsed.error;
      if (parsed.text) collected += parsed.text;
    };

    child.stdout?.on("data", (chunk: Buffer) => {
      stdoutBuf += chunk.toString("utf8");
      const lines = stdoutBuf.split("\n");
      stdoutBuf = lines.pop() || "";
      for (const l of lines) processLine(l);
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      if (stderrBuf.length < 4096) stderrBuf += chunk.toString("utf8");
    });

    const onAbort = () => {
      try {
        child.kill();
      } catch {}
    };
    signal.addEventListener("abort", onAbort, { once: true });
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        child.kill();
      } catch {}
    }, timeoutMs);

    try {
      await new Promise<void>((resolve, reject) => {
        child.once("error", (err: NodeJS.ErrnoException) => {
          if (err.code === "ENOENT") {
            reject(
              new Error(
                `NOT_FOUND: CLIコマンド「${rawCmd}」が見つかりません。AIハーネス管理で実行ファイルを指定してください`,
              ),
            );
          } else {
            reject(err);
          }
        });
        child.once("exit", (code) => {
          if (stdoutBuf.trim()) processLine(stdoutBuf);
          if (signal.aborted) {
            reject(new Error("CANCELLED: 実行が中止されました"));
            return;
          }
          if (timedOut) {
            reject(new Error("TIMEOUT: CLIワーカーがタイムアウトしました"));
            return;
          }
          if (cliError) {
            reject(new Error(cliError));
            return;
          }
          if (code && code !== 0) {
            reject(
              new Error(
                `CLI_ERROR: ${harness.name} が終了コード ${code} で終了 (${stderrBuf.trim().slice(0, 300)})`,
              ),
            );
            return;
          }
          resolve();
        });
      });
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
      activeSet.delete(child);
    }
    return collected.trim();
  } finally {
    if (tempPromptFile) fs.rmSync(tempPromptFile, { force: true });
  }
}

async function invokeChimeraEndpointOnce(
  endpoint: ChimeraRoleEndpoint,
  systemPrompt: string,
  userPrompt: string,
  signal: AbortSignal,
  timeoutMs: number,
  activeSet: Set<ChildProcess>,
): Promise<string> {
  if (signal.aborted) throw new Error("CANCELLED: 実行が中止されました");
  if (endpoint.kind === "dsh_profile") {
    const prof = apiProfileRegistry?.getById(endpoint.profileId);
    if (!prof) {
      throw new Error("AUTH: 指定された DSH互換APIプロファイルが見つかりません");
    }
    const { key } = resolveProfileCredential(prof);
    if (!key && !isLoopbackApiUrl(prof.baseUrl)) {
      throw new Error(`AUTH: プロファイル「${prof.name}」のAPIキーを設定してください`);
    }
    return callDshProtocolOnce(prof, key, systemPrompt, userPrompt, {
      maxTokens: Math.min(8192, prof.maxTokens || 4096),
      timeoutMs,
    });
  }
  if (endpoint.kind === "openai") {
    const k = providerSecret();
    if (!k) throw new Error("AUTH: OpenAI APIキーが未設定です");
    return callDshProtocolOnce(
      {
        id: "chimera-openai",
        name: "OpenAI",
        api: "openai-completions",
        baseUrl: "https://api.openai.com/v1",
        model: endpoint.model || "gpt-4.1-mini",
      },
      k,
      systemPrompt,
      userPrompt,
      { maxTokens: 4096, timeoutMs },
    );
  }
  if (endpoint.kind === "local") {
    const url = new URL(endpoint.endpoint || "http://127.0.0.1:11434/v1");
    if (
      !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
      url.protocol !== "http:"
    ) {
      throw new Error("NETWORK: ローカルURLが不正です");
    }
    return callDshProtocolOnce(
      {
        id: "chimera-local",
        name: "Local",
        api: "openai-completions",
        baseUrl: url.href,
        model: endpoint.model || "qwen2.5:14b",
      },
      "local",
      systemPrompt,
      userPrompt,
      { maxTokens: 4096, timeoutMs },
    );
  }
  if (endpoint.kind === "harness") {
    const h = harnessRegistry?.getById(endpoint.harnessId);
    if (!h) {
      throw new Error("NOT_FOUND: 指定されたカスタムハーネスが見つかりません");
    }
    if (h.kind === "cli") {
      return runCliForChimera(h, systemPrompt, userPrompt, signal, timeoutMs, activeSet);
    }
    if (h.kind === "http") {
      const ac = new AbortController();
      const onAbort = () => ac.abort();
      signal.addEventListener("abort", onAbort, { once: true });
      const t = setTimeout(() => ac.abort(), timeoutMs);
      try {
        const res = await fetch(h.url!, {
          method: "POST",
          headers: { "Content-Type": "application/json", ...h.headers },
          body: JSON.stringify({ prompt: `${systemPrompt}\n\n${userPrompt}`, mode: "chimera" }),
          signal: ac.signal,
        });
        if (!res.ok) {
          const errTxt = await res.text().catch(() => "");
          throw new Error(`HTTP ${res.status} ${errTxt.slice(0, 200)}`);
        }
        const data: any = await res.json();
        return String(data?.text || data?.reply || data?.content || "").trim();
      } finally {
        clearTimeout(t);
        signal.removeEventListener("abort", onAbort);
      }
    }
    throw new Error("SCHEMA: Chimera の並列ワーカーは CLI または HTTP ハーネスを選択してください");
  }
  throw new Error("STATE: heuristic エンドポイントは直接呼び出し対象外です");
}

async function invokeChimeraWithRetry(
  endpoint: ChimeraRoleEndpoint,
  systemPrompt: string,
  userPrompt: string,
  signal: AbortSignal,
  timeoutMs: number,
  maxRateLimitRetries: number,
  activeSet: Set<ChildProcess>,
  onRetry: (attempt: number, waitMs: number, errMsg: string) => Promise<void>,
): Promise<string> {
  let attempt = 0;
  while (true) {
    try {
      return await invokeChimeraEndpointOnce(
        endpoint,
        systemPrompt,
        userPrompt,
        signal,
        timeoutMs,
        activeSet,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const cls = classifyChimeraFailure(msg);
      if (cls === "RATE_LIMIT_429" && attempt < maxRateLimitRetries && !signal.aborted) {
        const waitMs = computeBackoffMs(attempt);
        attempt++;
        await onRetry(attempt, waitMs, msg);
        await sleepAbortable(waitMs, signal);
        continue;
      }
      throw err;
    }
  }
}

async function landChimeraRun(
  projectId: string,
  state: ChimeraRunState,
  store: ChimeraRunStore,
): Promise<ChimeraRunState> {
  if (!state.manifest) throw new Error("STATE: マニフェストがありません");
  if (piBusy || piHarness.current()) {
    throw new Error("BUSY: 通常のAIアシスタント実行中は着地処理を行えません");
  }
  const existingTargetIds = [
    ...new Set(
      state.manifest.tasks
        .map((t) => t.target_node_id)
        .filter((id) => id && !id.startsWith("new:")),
    ),
  ];

  let granted = false;
  if (existingTargetIds.length > 0) {
    await rpc("ai.grant", { project_id: projectId, node_ids: existingTargetIds });
    granted = true;
  }

  try {
    for (const task of state.manifest.tasks) {
      const rt = state.tasks[task.id];
      if (!rt || rt.status === "LANDED") continue;
      if (!rt.output || !rt.output.trim()) continue;

      if (task.target_node_id.startsWith("new:")) {
        const title = task.target_node_id.slice(4).trim() || task.title;
        const created = await rpc("node.create", {
          project_id: projectId,
          kind: "scene",
          title,
          content: rt.output,
          parent: "",
        });
        rt.created_node_id = created?.id;
        rt.status = "LANDED";
      } else {
        const doc = await rpc("document.read", {
          project_id: projectId,
          node_id: task.target_node_id,
        });
        const opKey = createHash("sha256")
          .update(`${state.run_id}:${task.id}:${rt.rework_count}`)
          .digest("hex");
        const proposal = await rpc(
          "ai.propose",
          {
            project_id: projectId,
            node_id: task.target_node_id,
            base_revision: doc.revision,
            after: rt.output,
            reason: `[Chimera 囲い] ${task.title}`,
            session_id: state.run_id,
            task_id: state.run_id,
            operation_key: opKey,
          },
          "pi",
        );
        rt.proposal_id = proposal?.id;
        rt.status = "LANDED";
        if (proposal) {
          notify("chimera.proposal", { project_id: projectId, proposal });
        }
      }
    }
    state.board.push({
      ts: Date.now(),
      phase: "landing",
      level: "ok",
      message: "完了タスクを差分提案・下書きノードとして安全に着地しました。",
    });
    await store.save(state);
    notify("chimera.state", state);
    return state;
  } finally {
    if (granted) {
      await rpc("ai.revoke").catch(() => {});
    }
  }
}

async function executeChimeraRun(params: {
  projectId: string;
  goal?: string;
  selectedNodeIds?: string[];
  planOnly?: boolean;
  resumeRunId?: string;
}) {
  if (activeChimeraRun) {
    throw new Error("BUSY: 別の Chimera ランがすでに実行中です");
  }
  const config = chimeraConfigStore?.get() || defaultChimeraConfigForMain();
  const store = getChimeraRunStore(params.projectId);

  let state: ChimeraRunState;
  if (params.resumeRunId) {
    const loaded = store.load(params.resumeRunId);
    if (!loaded) throw new Error("NOT_FOUND: 再開対象のランが見つかりません");
    state = loaded;
    state.board.push({
      ts: Date.now(),
      phase: "resume",
      level: "info",
      message: "--resume: 保存済み state.json から未完了タスクのみ再開します。",
    });
  } else {
    const goal = String(params.goal || "").trim();
    if (!goal) throw new Error("SCHEMA: ゴール指示を入力してください");
    state = {
      schema_version: 1,
      run_id: `run-${Date.now()}-${randomUUID().slice(0, 6)}`,
      project_id: params.projectId,
      goal,
      status: "PLANNING",
      phase: "作品コンテキスト収集中",
      created_at: Date.now(),
      updated_at: Date.now(),
      tasks: {},
      counters: {
        replan_count: 0,
        landing_reworks: 0,
        rate_limit_retries: 0,
        same_error_streak: 0,
      },
      board: [
        {
          ts: Date.now(),
          phase: "init",
          level: "info",
          message: `Chimera ランを開始しました (同時並列=${config.guardrails.maxConcurrency}, リワーク上限=${config.guardrails.maxReworkRounds})`,
        },
      ],
    };
  }

  const controller = new AbortController();
  const children = new Set<ChildProcess>();
  activeChimeraRun = { runId: state.run_id, controller, children };

  const pushBoard = async (
    phase: string,
    level: "info" | "warn" | "error" | "ok",
    message: string,
  ) => {
    state.phase = phase;
    state.board.push({ ts: Date.now(), phase, level, message });
    if (state.board.length > 200) state.board = state.board.slice(-200);
    await store.save(state);
    notify("chimera.state", state);
  };

  await store.save(state);
  notify("chimera.state", state);

  void (async () => {
    try {
      const structure = await rpc("project.structure", {
        project_id: params.projectId,
      });
      const allNodes: Array<{
        id: string;
        kind: string;
        title: string;
        parent: string;
        order: number;
      }> = structure?.nodes || [];
      const validNodeIds = new Set(allNodes.map((n) => n.id));
      const worldCtx = await rpc("world_branch.context", {
        project_id: params.projectId,
      }).catch(() => null);
      const worldPremises: string[] = Array.isArray(worldCtx?.premises)
        ? worldCtx.premises.map((p: any) => String(p?.text || p?.title || p || ""))
        : [];

      const docNodes = allNodes.filter(
        (n) => !["part", "chapter"].includes(n.kind),
      );
      const targetFilter =
        params.selectedNodeIds && params.selectedNodeIds.length > 0
          ? new Set(params.selectedNodeIds)
          : null;
      const targetCandidates = targetFilter
        ? docNodes.filter((n) => targetFilter.has(n.id))
        : docNodes.filter((n) => n.kind === "scene" || n.kind === "note");
      const settingNodes = docNodes.filter((n) =>
        ["character", "world", "term", "reference", "note"].includes(n.kind),
      );

      const readDocsPool = [...targetCandidates, ...settingNodes].slice(0, 24);
      const loadedDocsMap = new Map<
        string,
        { id: string; title: string; kind: string; content: string }
      >();
      await Promise.all(
        readDocsPool.map(async (n) => {
          const d = await rpc("document.read", {
            project_id: params.projectId,
            node_id: n.id,
          }).catch(() => null);
          if (d) {
            loadedDocsMap.set(n.id, {
              id: n.id,
              title: String(d.title || n.title),
              kind: n.kind,
              content: String(d.content || ""),
            });
          }
        }),
      );

      const contextPacket = buildNovelContextPacket({
        projectName: params.projectId,
        nodes: allNodes,
        worldPremises,
        docs: [...loadedDocsMap.values()],
      });

      // Phase 1 & 2: Step 3 Planner + Step 4 Plan Review (skip if resuming with validated manifest)
      if (!state.manifest) {
        let feedback: string | undefined;
        while (true) {
          controller.signal.throwIfAborted();
          state.status = "PLANNING";
          await pushBoard("planning", "info", "Step 3 Planner: タスク分割マニフェストを生成中...");

          let draft: ChimeraManifest;
          if (config.planner.kind === "heuristic") {
            draft = buildHeuristicManifest(state.goal, targetCandidates, settingNodes);
          } else {
            const { system, user } = buildPlannerPrompt(state.goal, contextPacket, feedback);
            const rawPlan = await invokeChimeraWithRetry(
              config.planner,
              system,
              user,
              controller.signal,
              config.guardrails.taskTimeoutMs,
              config.guardrails.maxRateLimitRetries,
              children,
              async (attempt, waitMs, errMsg) => {
                state.counters.rate_limit_retries++;
                await pushBoard(
                  "planning",
                  "warn",
                  `Planner 429 バックオフ (${attempt}回目, ${waitMs}ms待機): ${errMsg.slice(0, 120)}`,
                );
              },
            );
            draft = parsePlannerResponse(
              rawPlan,
              state.goal,
              targetCandidates.map((n) => n.id),
            );
          }

          let validation = validateChimeraManifest(draft, validNodeIds);
          if (!validation.valid) {
            await pushBoard(
              "planning",
              "warn",
              `マニフェスト機械検証エラー (${validation.hardErrors.join(" / ")}): 自動補正再試行`,
            );
            if (config.planner.kind !== "heuristic" && !feedback) {
              feedback = validation.hardErrors.join("\n");
              continue;
            }
            draft = buildHeuristicManifest(state.goal, targetCandidates, settingNodes);
            validation = validateChimeraManifest(draft, validNodeIds);
          }

          state.status = "REVIEWING_PLAN";
          await pushBoard("plan_review", "info", "Step 4 Plan Supervisor: 分割案を作品構造と照合中...");

          if (config.supervisor.kind === "heuristic") {
            state.plan_review = {
              decision: "APPROVE",
              summary: "ローカル構造検証を通過した計画を承認しました",
              edits_made: [],
              replan_reason: null,
            };
          } else {
            const { system, user } = buildPlanReviewPrompt(
              state.goal,
              draft,
              validation,
              contextPacket,
            );
            const rawReview = await invokeChimeraWithRetry(
              config.supervisor,
              system,
              user,
              controller.signal,
              config.guardrails.taskTimeoutMs,
              config.guardrails.maxRateLimitRetries,
              children,
              async (attempt, waitMs, errMsg) => {
                state.counters.rate_limit_retries++;
                await pushBoard(
                  "plan_review",
                  "warn",
                  `Supervisor 429 バックオフ (${attempt}回目, ${waitMs}ms待機): ${errMsg.slice(0, 120)}`,
                );
              },
            );
            state.plan_review = parsePlanReviewResponse(rawReview);
          }

          if (state.plan_review.decision === "REJECT") {
            throw new Error(`SUPERVISOR_REJECT: 計画監督が分割案を却下 (${state.plan_review.summary})`);
          }
          if (state.plan_review.decision === "REPLAN") {
            if (state.counters.replan_count >= config.guardrails.maxReplanCount) {
              throw new Error(
                `SUPERVISOR_REJECT: REPLAN 回数上限 (${config.guardrails.maxReplanCount}) に達しました`,
              );
            }
            state.counters.replan_count++;
            feedback = state.plan_review.replan_reason || "計画の再分割が必要です";
            await pushBoard("plan_review", "warn", `REPLAN 要求: ${feedback}`);
            continue;
          }
          if (
            state.plan_review.decision === "APPROVE_WITH_EDITS" &&
            state.plan_review.manifest
          ) {
            const editedVal = validateChimeraManifest(state.plan_review.manifest, validNodeIds);
            if (editedVal.valid) {
              draft = state.plan_review.manifest;
            }
          }

          state.manifest = draft;
          for (const task of draft.tasks) {
            state.tasks[task.id] = {
              id: task.id,
              title: task.title,
              target_node_id: task.target_node_id,
              status: "PENDING",
              attempts: 0,
              rework_count: 0,
            };
          }
          await pushBoard(
            "planned",
            "ok",
            `計画確定 (${draft.tasks.length}タスク): ${state.plan_review.summary}`,
          );
          break;
        }

        if (params.planOnly) {
          state.status = "PLANNED";
          await store.save(state);
          notify("chimera.state", state);
          return;
        }
      }

      const manifest = state.manifest!;
      const runSingleWorkerTask = async (
        taskId: string,
        reworkFeedback?: string,
      ) => {
        const task = manifest.tasks.find((t) => t.id === taskId)!;
        const rt = state.tasks[taskId];
        rt.status = "RUNNING";
        rt.attempts++;
        rt.started_at = Date.now();
        await store.save(state);
        notify("chimera.state", state);

        let targetDoc: { id: string; title: string; content: string } | null = null;
        if (!task.target_node_id.startsWith("new:")) {
          const d = await rpc("document.read", {
            project_id: params.projectId,
            node_id: task.target_node_id,
          }).catch(() => null);
          if (d) {
            targetDoc = {
              id: task.target_node_id,
              title: String(d.title || task.title),
              content: String(d.content || ""),
            };
          }
        }
        const readDocs: Array<{ id: string; title: string; content: string }> = [];
        for (const rid of task.reads) {
          const cached = loadedDocsMap.get(rid);
          if (cached) {
            readDocs.push(cached);
          } else {
            const d = await rpc("document.read", {
              project_id: params.projectId,
              node_id: rid,
            }).catch(() => null);
            if (d) {
              readDocs.push({
                id: rid,
                title: String(d.title || rid),
                content: String(d.content || ""),
              });
            }
          }
        }

        const { system, user } = buildWorkerTaskPrompt(
          state.goal,
          task,
          readDocs,
          targetDoc,
          reworkFeedback ? rt.output : undefined,
          reworkFeedback,
        );

        let outputText = "";
        if (config.worker.kind === "heuristic") {
          const base = targetDoc?.content || "";
          outputText = base
            ? `${base}\n\n<!-- Chimera 補足 (${task.title}): ${task.objective} -->`
            : `# ${task.title}\n\n（目標: ${task.objective}）`;
        } else {
          outputText = await invokeChimeraWithRetry(
            config.worker,
            system,
            user,
            controller.signal,
            config.guardrails.taskTimeoutMs,
            config.guardrails.maxRateLimitRetries,
            children,
            async (attempt, waitMs, errMsg) => {
              state.counters.rate_limit_retries++;
              await pushBoard(
                "running",
                "warn",
                `Worker [${taskId}] 429 バックオフ (${attempt}回目, ${waitMs}ms待機): ${errMsg.slice(0, 120)}`,
              );
            },
          );
        }

        rt.output = outputText;
        rt.status = "COMPLETED";
        rt.finished_at = Date.now();
        rt.last_error = undefined;
        rt.failure_class = undefined;
        state.counters.same_error_streak = 0;
        await store.save(state);
        notify("chimera.state", state);
      };

      const executeTaskPool = async (taskIds: string[], reworkReasons?: Record<string, string>) => {
        let cursor = 0;
        let lastErrSig = "";
        const concurrency = Math.max(1, Math.min(4, config.guardrails.maxConcurrency));

        const workerLoop = async (slot: number) => {
          if (slot > 0 && config.guardrails.launchJitterMs > 0) {
            await sleepAbortable(
              Math.round(Math.random() * config.guardrails.launchJitterMs),
              controller.signal,
            );
          }
          while (true) {
            controller.signal.throwIfAborted();
            const idx = cursor++;
            if (idx >= taskIds.length) return;
            const tid = taskIds[idx];
            const feedbackMsg = reworkReasons?.[tid];
            if (feedbackMsg) {
              state.tasks[tid].rework_count++;
            }
            try {
              await runSingleWorkerTask(tid, feedbackMsg);
              await pushBoard("running", "ok", `タスク [${tid}] 完了`);
            } catch (err) {
              const msg = err instanceof Error ? err.message : String(err);
              const cls = classifyChimeraFailure(msg);
              const rt = state.tasks[tid];
              rt.status = "FAILED";
              rt.last_error = msg;
              rt.failure_class = cls;
              rt.finished_at = Date.now();
              const sig = `${cls}:${msg.slice(0, 60)}`;
              state.counters.same_error_streak =
                sig === lastErrSig ? state.counters.same_error_streak + 1 : 1;
              lastErrSig = sig;
              await pushBoard("running", "error", `タスク [${tid}] 失敗 (${cls}): ${msg}`);
              if (state.counters.same_error_streak >= config.guardrails.maxSameErrorStreak) {
                throw new Error(
                  `GUARDRAIL_STOP: 同一エラーが ${state.counters.same_error_streak} 回連続したため停止しました (${msg})`,
                );
              }
              throw err;
            }
          }
        };

        await Promise.all(
          Array.from({ length: Math.min(concurrency, taskIds.length) }, (_, i) =>
            workerLoop(i),
          ),
        );
      };

      // Phase 3: Run pending/failed tasks level by level
      state.status = "RUNNING";
      const levels = computeExecutionLevels(manifest);
      for (let li = 0; li < levels.length; li++) {
        const todoIds = levels[li]
          .filter((t) => {
            const st = state.tasks[t.id]?.status;
            return st !== "COMPLETED" && st !== "LANDED";
          })
          .map((t) => t.id);
        if (!todoIds.length) continue;
        await pushBoard(
          "running",
          "info",
          `レベル ${li + 1}/${levels.length} を実行開始 (${todoIds.join(", ")})`,
        );
        await executeTaskPool(todoIds);
      }

      // Phase 4: Landing Supervisor & SPEC-REWORK loop
      const validIds = new Set(manifest.tasks.map((t) => t.id));
      while (true) {
        controller.signal.throwIfAborted();
        state.status = "SUPERVISING";
        await pushBoard("supervising", "info", "着地監督: 生成結果の品質と整合性を検品中...");

        const outputs = manifest.tasks.map((t) => ({
          id: t.id,
          title: t.title,
          target_node_id: t.target_node_id,
          output: state.tasks[t.id]?.output || "",
        }));

        if (config.supervisor.kind === "heuristic") {
          const empties = outputs.filter((o) => !o.output.trim()).map((o) => o.id);
          state.landing_verdict = empties.length
            ? {
                verdict: "REJECT",
                summary: `空の出力があります (${empties.join(", ")})`,
                reject_tasks: empties,
                invalid_task_ids: [],
                rework_reasons: Object.fromEntries(
                  empties.map((id) => [id, "空ではない本文テキストを出力してください"]),
                ),
              }
            : {
                verdict: "APPROVE",
                summary: "全タスクの出力を確認し、着地を承認しました。",
                reject_tasks: [],
                invalid_task_ids: [],
                rework_reasons: {},
              };
        } else {
          const { system, user } = buildLandingSupervisorPrompt(
            state.goal,
            manifest,
            outputs,
            worldPremises.join("\n"),
          );
          const rawVerdict = await invokeChimeraWithRetry(
            config.supervisor,
            system,
            user,
            controller.signal,
            config.guardrails.taskTimeoutMs,
            config.guardrails.maxRateLimitRetries,
            children,
            async (attempt, waitMs, errMsg) => {
              state.counters.rate_limit_retries++;
              await pushBoard(
                "supervising",
                "warn",
                `Landing Supervisor 429 バックオフ (${attempt}回目, ${waitMs}ms待機): ${errMsg.slice(0, 120)}`,
              );
            },
          );
          state.landing_verdict = parseLandingVerdict(rawVerdict, validIds);
        }

        if (state.landing_verdict.invalid_task_ids.length > 0) {
          await pushBoard(
            "supervising",
            "warn",
            `無効な差し戻しIDを除外: ${state.landing_verdict.invalid_task_ids.join(", ")}`,
          );
        }

        if (state.landing_verdict.verdict === "APPROVE") {
          await pushBoard("supervising", "ok", `監督承認 (APPROVE): ${state.landing_verdict.summary}`);
          break;
        }

        const reworkIds = state.landing_verdict.reject_tasks;
        if (
          !reworkIds.length ||
          state.counters.landing_reworks >= config.guardrails.maxReworkRounds
        ) {
          throw new Error(
            `SUPERVISOR_REJECT: ${state.landing_verdict.summary} (reworks=${state.counters.landing_reworks})`,
          );
        }

        state.counters.landing_reworks++;
        state.status = "REWORKING";
        await pushBoard(
          "rework",
          "warn",
          `構造化リワーク R${state.counters.landing_reworks}: 対象 [${reworkIds.join(", ")}] — ${state.landing_verdict.summary}`,
        );
        await executeTaskPool(reworkIds, state.landing_verdict.rework_reasons);
      }

      // Phase 5: Safe Landing into Novel IDE Proposals / New Scene Nodes
      state.status = "LANDING";
      if (config.guardrails.autoLandMode === "proposal") {
        await pushBoard("landing", "info", "差分提案・下書きへ着地中...");
        await landChimeraRun(params.projectId, state, store);
      }
      state.status = "APPROVED";
      await pushBoard("done", "ok", "Chimera 囲いランが承認・完了しました。");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const cls = classifyChimeraFailure(msg);
      state.status = cls === "CANCELLED" ? "CANCELLED" : "FAILED";
      state.last_error = msg;
      state.failure_class = cls;
      state.phase = state.status === "CANCELLED" ? "中止済み" : `失敗 (${cls})`;
      state.board.push({
        ts: Date.now(),
        phase: "end",
        level: state.status === "CANCELLED" ? "warn" : "error",
        message: msg,
      });
      await store.save(state);
      notify("chimera.state", state);
    } finally {
      if (activeChimeraRun?.runId === state.run_id) {
        activeChimeraRun = null;
      }
    }
  })();

  return { started: true, run_id: state.run_id, state };
}

function defaultChimeraConfigForMain() {
  return chimeraConfigStore!.get();
}
type PiStartOptions = {
  reviewPass?: "orthography" | "perspective" | "causality";
  passesLeft?: number;
  withoutCheckpoint?: boolean;
  reviewStep?: number;
};
async function startPiRun(
  p: any,
  profile: "author" | "maintenance",
  options?: PiStartOptions,
) {
  if (piBusy || piHarness.current() || (reviewWork && !options?.reviewPass))
    throw new Error("BUSY: Piは処理中です");
  clearTimeout(piIdleTimer);
  piIdleTimer = undefined;
  if (memoryGuard.isLocked()) throw new Error("MEMORY_LIMIT");
  if (profile === "maintenance" && selfCare.getState().running)
    throw new Error("BUSY: 点検の完了を待ってください");
  // Claim the request before authentication or Core RPC can yield. Cancellation
  // invalidates this owner even before a PiHarness run has been registered.
  const preparation = ++piGeneration,
    owner = core,
    root = workspace;
  piBusy = true;
  const ensurePreparation = () => {
    if (preparation !== piGeneration || core !== owner || workspace !== root)
      throw new Error("CANCELLED: AI作業の準備を中止しました");
    if (memoryGuard.isLocked()) throw new Error("MEMORY_LIMIT");
  };
  try {
    return await startPreparedPiRun(p, profile, ensurePreparation, options);
  } finally {
    // An old request can finish after its replacement has already started.
    if (preparation === piGeneration && !piHarness.current()) {
      piBusy = false;
      piToolRegistry.clear();
    }
  }
}
async function startPreparedPiRun(
  p: any,
  profile: "author" | "maintenance",
  ensurePreparation: () => void,
  options?: PiStartOptions,
) {
  const input = z
    .object({
      project_id: uuid.optional(),
      node_ids: z.array(uuid).min(1).max(128).optional(),
      focus_node_id: uuid.optional(),
      session_id: uuid.optional(),
      task_id: uuid.optional(),
      prompt: z.string().min(1).max(20_000),
      mode: z
        .enum(["proofread", "critique", "consistency", "structure", "generate"])
        .default("critique"),
      provider: z.enum(["mock", "openai", "local", "chatgpt", "custom_api"]),
      model: z.string().min(1).max(200),
      reasoning_effort: reasoningEffortSchema.optional(),
      endpoint: z.string().max(2048).optional(),
      api_profile_id: z.string().max(80).optional(),
      harness_id: z.string().max(80).optional(),
      consented: z.literal(true),
    })
    .parse(p);
  if (profile === "author" && (!input.project_id || !input.node_ids))
    throw new Error("SCHEMA: 作品と原稿を指定してください");
  const preResolvedHarness =
    profile === "author" && !options?.reviewPass
      ? input.harness_id
        ? harnessRegistry?.getById(input.harness_id)
        : harnessRegistry?.getActive()
      : null;
  let key = "";
  let chatgptProfile: string | undefined;
  let customApiProfile: ApiProfile | null = null;
  if (!preResolvedHarness && input.provider === "openai") {
    key = providerSecret();
    if (!key) throw new Error("AUTH: OpenAI APIキーを設定してください");
  }
  if (!preResolvedHarness && input.provider === "chatgpt") {
    await chatgptAuth.restore();
    ensurePreparation();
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
    ensurePreparation();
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
  if (!preResolvedHarness && input.provider === "local") {
    const url = new URL(input.endpoint || "http://127.0.0.1:11434/v1");
    if (
      !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
      url.protocol !== "http:" ||
      url.username ||
      url.password ||
      url.hash ||
      url.search
    )
      throw new Error(
        "NETWORK: ローカルモデルは認証を含まないループバックURLのみです",
      );
    input.endpoint = url.href;
  }
  if (!preResolvedHarness && input.provider === "custom_api") {
    customApiProfile =
      (input.api_profile_id
        ? apiProfileRegistry?.getById(input.api_profile_id)
        : null) ||
      apiProfileRegistry?.getActive() ||
      null;
    if (!customApiProfile) {
      throw new Error(
        "AUTH: DSH互換カスタムAPIプロファイルを作成・選択してください",
      );
    }
    key = resolveProfileCredential(customApiProfile).key;
    if (!key && !isLoopbackApiUrl(customApiProfile.baseUrl)) {
      throw new Error(
        `AUTH: プロファイル「${customApiProfile.name}」のAPIキーを設定してください`,
      );
    }
    input.endpoint = customApiProfile.baseUrl;
    input.model = customApiProfile.model;
  }
  const nodeIds = profile === "author" ? [...new Set(input.node_ids)] : [];
  if (
    profile === "author" &&
    input.focus_node_id &&
    !nodeIds.includes(input.focus_node_id)
  )
    throw new Error("PERMISSION: 焦点場面は選択した原稿の範囲内です");
  ensurePreparation();
  let writingMemoryRevision =
    profile === "author"
      ? (await rpc("writing.memory.revision", { project_id: input.project_id }))
          .revision
      : undefined;
  ensurePreparation();
  const agentTools: any[] = [];
  piToolRegistry.clear();
  if (profile === "author")
    for (const manifest of listExecutablePlugins()) {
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
  let taskState: any,
    runLimits = { ...piBudgets[profile] };
  if (profile === "author") {
    await rpc("milestone.recover", { project_id: input.project_id });
    ensurePreparation();
    await rpc("session.branch.recover", { project_id: input.project_id });
    ensurePreparation();
    const memory = await rpc("writing.memory.preflight", {
      project_id: input.project_id,
      node_ids: nodeIds,
      ...(input.focus_node_id ? { focus_node_id: input.focus_node_id } : {}),
    });
    ensurePreparation();
    writingMemoryRevision = memory.memory_revision;
    if (input.task_id) {
      taskState = await rpc("writing_task.get", {
        project_id: input.project_id,
        task_id: input.task_id,
      });
      ensurePreparation();
      if (!taskState.data) throw new Error("NOT_FOUND: AI作業がありません");
      taskState = await rpc("writing_task.resume", {
        project_id: input.project_id,
        task_id: input.task_id,
        revision: taskState.revision,
        node_ids: nodeIds,
      });
    } else {
      taskState = await rpc("writing_task.plan", {
        project_id: input.project_id,
        task_id: randomUUID(),
        parent_session_id: sessionId,
        scope: nodeIds,
        goal: input.prompt,
        steps: [
          "対象の原稿を取得",
          "根拠を点検",
          "結果・提案を整理",
          "著者が比較",
        ],
      });
    }
    ensurePreparation();
    runLimits = {
      ...runLimits,
      turns: 10 - taskState.data.budget.turns,
      tools: 32 - taskState.data.budget.tools,
      durationMs: 120000 - taskState.data.budget.wall_ms,
    };
    if (options?.passesLeft) {
      runLimits = {
        ...runLimits,
        turns: Math.ceil(runLimits.turns / options.passesLeft),
        tools: Math.ceil(runLimits.tools / options.passesLeft),
        durationMs: Math.ceil(runLimits.durationMs / options.passesLeft),
      };
    }
  }
  const worldContext =
    profile === "author"
      ? await rpc("world_branch.context", { project_id: input.project_id })
      : undefined;
  ensurePreparation();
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
        writing_memory_revision: writingMemoryRevision,
        world_revision: worldContext?.revision,
        review_pass: options?.reviewPass,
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
    limits: runLimits,
  });
  piBusy = true;
  piContexts.set(run.id, {
    revision: "",
    task: taskState,
    startedAt: Date.now(),
    reviewStep: options?.reviewStep,
    evidence:
      profile === "author"
        ? new EvidenceRegistry(run.id, input.project_id!, nodeIds)
        : undefined,
  });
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
      const context = piContexts.get(run.id)!;
      context.task = await rpc("writing_task.reserve", {
        project_id: input.project_id,
        task_id: taskState.data.id,
        revision: taskState.revision,
        run_id: run.id,
        limits: {
          turns: run.limits.turns,
          tools: run.limits.tools,
          wall_ms: run.limits.durationMs,
        },
      });
      piHarness.ensure(run);
      context.reserved = true;
      piNotice(run, {
        type: "task",
        task_id: context.task.data.id,
        task_revision: context.task.revision,
      });
      await rpc("ai.grant", {
        project_id: input.project_id,
        node_ids: nodeIds,
      });
      piHarness.ensure(run);
      if (options?.withoutCheckpoint) {
        piContexts.get(run.id)!.revision = (
          await rpc("session.checkpoint.revision", {
            project_id: input.project_id,
            session_id: sessionId,
          })
        ).revision;
      } else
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
    const artifactHandles =
      profile === "author" && !options?.reviewPass
        ? await rpc("artifact.list", {
            project_id: input.project_id,
            task_id: piContexts.get(run.id)!.task.data.id,
            node_ids: nodeIds,
          })
        : undefined;
    const reviewContext = options?.reviewPass
      ? await rpc(
          "research.context",
          { project_id: input.project_id, focus_node_id: input.focus_node_id },
          "pi",
        )
      : undefined;
    piHarness.ensure(run);
    const checkpoint =
      !options?.withoutCheckpoint &&
      previous?.context_key === contextKey &&
      previous.profile === profile
        ? previous
        : undefined;
    if (previous && !checkpoint && profile === "author")
      piNotice(run, {
        type: "context-reset",
        message:
          "対象・モード・接続先が変わったため、AIの文脈を新しくしました。表示用の会話履歴は保持しています。",
      });
    if (profile === "author")
      piContexts.get(run.id)!.worldRevision = worldContext?.revision;
    const activeHarness = preResolvedHarness;
    if (activeHarness?.kind === "http" || activeHarness?.kind === "cli") {
      if (piContexts.get(run.id)?.cancelling)
        throw new Error("CANCELLED: Piの開始準備を中止しました");
      piContexts.get(run.id)!.hostStarted = true;
      const docs = await Promise.all(
        nodeIds.slice(0, 32).map(async (nid) => {
          const d = await rpc("document.read", {
            project_id: input.project_id,
            node_id: nid,
          });
          return {
            id: nid,
            title: d.title,
            revision: d.revision,
            content: String(d.content || "").slice(0, 64 * 1024),
          };
        }),
      );
      const apiStatus = localApiServer?.status();
      if (activeHarness.kind === "cli") {
        void runCliHarness(activeHarness, run, {
          prompt: input.prompt,
          mode: input.mode,
          model: input.model,
          documents: docs,
          ...(apiStatus?.running
            ? { bridge_api: { base_url: apiStatus.baseUrl, token: apiStatus.token } }
            : {}),
        });
      } else {
        void runHttpHarness(activeHarness, run, {
          type: "prompt",
          ...input,
          profile,
          world_context: worldContext,
          node_ids: nodeIds,
          documents: docs,
          session_id: sessionId,
          run_id: run.id,
          generation: run.generation,
          context_key: contextKey,
          run_limits: run.limits,
          task_id: piContexts.get(run.id)?.task?.data.id,
          artifact_handles: artifactHandles,
          checkpoint,
          ...(apiStatus?.running
            ? { bridge_api: { base_url: apiStatus.baseUrl, token: apiStatus.token } }
            : {}),
        });
      }
      return { started: true, run_id: run.id, session_id: sessionId, profile };
    }
    const host = startPi(activeHarness);
    if (input.provider === "chatgpt") {
      const bridge = await new ChatGPTBridge(
        chatgptConnector.client,
        input.model,
        () => piHarness.ensure(run),
      ).start();
      try {
        piHarness.ensure(run);
        chatgptBridge = bridge;
        input.endpoint = bridge.endpoint;
        key = bridge.key;
      } catch (error) {
        bridge.close();
        throw error;
      }
    }
    if (piContexts.get(run.id)?.cancelling)
      throw new Error("CANCELLED: Piの開始準備を中止しました");
    piContexts.get(run.id)!.hostStarted = true;
    const apiStatus = activeHarness ? localApiServer?.status() : undefined;
    host.stdin!.write(
      JSON.stringify({
        type: "prompt",
        ...input,
        ...(customApiProfile
          ? {
              api_protocol: customApiProfile.api,
              headers: customApiProfile.headers,
              context_window: customApiProfile.contextWindow,
              max_tokens: customApiProfile.maxTokens,
              reasoning: customApiProfile.reasoning,
            }
          : {}),
        profile,
        world_context: worldContext,
        node_ids: nodeIds,
        session_id: sessionId,
        run_id: run.id,
        generation: run.generation,
        context_key: contextKey,
        run_limits: run.limits,
        task_id: piContexts.get(run.id)?.task?.data.id,
        artifact_handles: artifactHandles,
        review_pass: options?.reviewPass,
        ...(options?.reviewPass
          ? { agent_tools: [] }
          : { agent_tools: agentTools }),
        ...(options?.reviewPass
          ? {
              prompt:
                input.prompt +
                "\n\n今回の許可範囲の資料データ（本文取得の根拠ではありません）：" +
                JSON.stringify(reviewContext),
            }
          : {}),
        key,
        checkpoint,
        ...(apiStatus?.running
          ? { bridge_api: { base_url: apiStatus.baseUrl, token: apiStatus.token } }
          : {}),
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
async function startReview(p: any) {
  const input = z
    .object({
      project_id: uuid,
      node_ids: z.array(uuid).min(1).max(128),
      focus_node_id: uuid.optional(),
      session_id: uuid.optional(),
      prompt: z.string().min(1).max(4000),
      provider: z.enum(["mock", "openai", "local", "chatgpt", "custom_api"]),
      model: z.string().min(1).max(200),
      reasoning_effort: reasoningEffortSchema.optional(),
      endpoint: z.string().max(2048).optional(),
      harness_id: z.string().max(80).optional(),
      consented: z.literal(true),
      passes: z
        .array(z.enum(["orthography", "perspective", "causality"]))
        .min(1)
        .max(3),
    })
    .strict()
    .parse(p);
  if (reviewWork || piBusy || piHarness.current())
    throw new Error("BUSY: AIの処理中です");
  if (new Set(input.passes).size !== input.passes.length)
    throw new Error("SCHEMA: 点検の観点が重複しています");
  const mine = {
    id: randomUUID(),
    projectId: input.project_id,
    cancelled: false,
  };
  reviewWork = mine;
  let state: any;
  const logicalSession = input.session_id || randomUUID();
  try {
    state = await rpc("writing_task.plan", {
      project_id: input.project_id,
      task_id: randomUUID(),
      scope: input.node_ids,
      goal: input.prompt,
      steps: [
        ...input.passes.map(
          (pass) =>
            ({
              orthography: "表記・文体",
              perspective: "人物の知識・視点",
              causality: "時間・因果",
            })[pass],
        ),
        "著者が比較",
      ],
    });
  } catch (e) {
    reviewWork = undefined;
    throw e;
  }
  const results: any[] = [];
  notify("review.state", {
    id: mine.id,
    project_id: mine.projectId,
    task_id: state.data.id,
    busy: true,
    passes: input.passes,
    results,
  });
  void (async () => {
    try {
      for (let i = 0; i < input.passes.length; i++) {
        if (mine.cancelled)
          throw new Error("CANCELLED: 直列レビューを中止しました");
        for (const [nid, revision] of Object.entries(
          state.data.source_revisions,
        )) {
          const current = await rpc("document.check", {
            project_id: input.project_id,
            node_id: nid,
          });
          if (current.revision !== revision)
            throw new Error(
              "CONFLICT: 点検中に原稿が更新されました。前の結果を保持し、最新の範囲で再開してください",
            );
        }
        if (mine.cancelled)
          throw new Error("CANCELLED: 直列レビューを中止しました");
        const started = await startPiRun(
          {
            ...input,
            task_id: state.data.id,
            session_id: logicalSession,
            mode: "critique",
          },
          "author",
          {
            reviewPass: input.passes[i],
            passesLeft: input.passes.length - i,
            withoutCheckpoint: true,
            reviewStep: i,
          },
        );
        const outcome = await waitRun(started.run_id);
        results.push({ pass: input.passes[i], ...outcome });
        notify("review.state", {
          id: mine.id,
          project_id: mine.projectId,
          task_id: state.data.id,
          busy: true,
          passes: input.passes,
          results: [...results],
        });
        if (
          outcome.failed ||
          outcome.cancelled ||
          outcome.waiting ||
          !outcome.submitted ||
          !outcome.coverage.length
        )
          throw new Error(
            outcome.waiting
              ? "WAITING: 著者の回答が必要です。質問と結果を保存して待機します"
              : "MODEL: この観点の点検を完了できませんでした",
          );
      }
      notify("review.state", {
        id: mine.id,
        project_id: mine.projectId,
        task_id: state.data.id,
        busy: false,
        passes: input.passes,
        results: [...results],
        note: "同じモデルによる複数の指摘は事実の証明ではありません。出典と不確実性を著者が比較してください。",
      });
    } catch (e: any) {
      notify("review.state", {
        id: mine.id,
        project_id: mine.projectId,
        task_id: state.data.id,
        busy: false,
        passes: input.passes,
        results: [...results],
        error: e.message,
      });
    } finally {
      if (reviewWork === mine) reviewWork = undefined;
    }
  })();
  return { started: true, review_id: mine.id, task_id: state.data.id };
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
  exportTools = new ExportToolsSettings(path.join(app.getPath("userData"), "export-tools.json"));
  harnessRegistry = new HarnessRegistry(path.join(app.getPath("userData"), "harness-config.json"));
  apiProfileRegistry = new ApiProfileRegistry(path.join(app.getPath("userData"), "api-profiles.json"));
  dshCredentialResolver = new DshCredentialResolver({
    getWorkspace: () => workspace,
    readVaultRef,
  });
  syncDshProfilesFromDisk();
  chimeraConfigStore = new ChimeraConfigStore(path.join(app.getPath("userData"), "chimera-config.json"));
  localApiServer = new LocalApiServer(path.join(app.getPath("userData"), "local-api.json"), {
    version: app.getVersion(),
    rpc: (method, params) => rpc(method, params || {}, "user"),
    getHarnesses: () => harnessRegistry?.getState(),
    getAiStatus: () => ({
      busy: piBusy || !!piHarness.current(),
      active_run_id: piHarness.current()?.id || null,
      active_harness_id: harnessRegistry?.getActive()?.id || BUILTIN_PI_HARNESS_ID,
    }),
    stopAi: async () => {
      stopPi("CANCELLED: ローカルAPIから停止しました");
      if (core) await rpc("ai.revoke").catch(() => {});
      return { stopped: true };
    },
    runAi: async (req, onEvent) => {
      if (!req || typeof req.project_id !== "string" || typeof req.prompt !== "string") {
        throw new Error("SCHEMA: project_id と prompt は必須です");
      }
      let nodeIds = Array.isArray(req.node_ids) ? req.node_ids : [];
      if (!nodeIds.length) {
        const structure = await rpc("project.structure", { project_id: req.project_id });
        nodeIds = (structure?.nodes || [])
          .filter((n: any) => !["part", "chapter"].includes(n.kind))
          .map((n: any) => n.id)
          .slice(0, 32);
      }
      if (!nodeIds.length) {
        throw new Error("SCHEMA: 対象となる文書が見つかりません");
      }
      let resolveRun!: (v: any) => void;
      let rejectRun!: (e: Error) => void;
      const donePromise = new Promise<any>((res, rej) => {
        resolveRun = res;
        rejectRun = rej;
      });
      let accText = "";
      let activeRunId = "";
      const tempListener = (ev: Record<string, unknown>) => {
        onEvent?.(ev);
        if (ev.type === "text" && typeof ev.text === "string") accText += ev.text;
        if (ev.type === "done" || ev.type === "error") {
          if (activeRunId) apiRunListeners.delete(activeRunId);
          resolveRun({
            run_id: activeRunId,
            session_id: String(ev.session_id || req.session_id || ""),
            text: accText,
            ...(ev.type === "error" ? { error: String(ev.message || "") } : {}),
            ...(ev.cancelled ? { cancelled: true } : {}),
          });
        }
      };
      try {
        const started = await startPiRun(
          {
            project_id: req.project_id,
            node_ids: nodeIds,
            focus_node_id: req.focus_node_id || nodeIds[0],
            session_id: req.session_id,
            prompt: req.prompt,
            mode: req.mode || "critique",
            provider: req.provider || "mock",
            model: req.model || "custom",
            endpoint: req.endpoint,
            api_profile_id: (req as any).api_profile_id,
            harness_id: req.harness_id,
            consented: true,
          },
          "author",
        );
        activeRunId = started.run_id;
        apiRunListeners.set(activeRunId, tempListener);
        if (!piHarness.current() || piHarness.current()?.id !== activeRunId) {
          apiRunListeners.delete(activeRunId);
          resolveRun({
            run_id: activeRunId,
            session_id: started.session_id,
            text: accText,
          });
        }
      } catch (err) {
        if (activeRunId) apiRunListeners.delete(activeRunId);
        rejectRun(err instanceof Error ? err : new Error(String(err)));
      }
      return donePromise;
    },
  });
  await localApiServer.init();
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
  researchBrowser = new ResearchBrowser(win, notify, __dirname, {
    epoch: () => reclamationMetrics.epoch,
    operation: (row, epoch) => reclamationMetrics.operation(row, epoch),
    retrieval: (row, epoch) => reclamationMetrics.retrieval(row, epoch),
  });
  nativeSpeech = new NativeSpeech(tools, (method, p) => rpc(method, p), notify);
  win.on("closed", () => {
    researchBrowser?.dispose();
    closeAllDetachedWindows();
  });
  win.on("close", (event) => {
    if (!closing) {
      event.preventDefault();
      notify("before-close", {});
    }
  });
  selfCare = createSelfCare();
  memoryGuard = createMemoryGuard();
  createHardwareRuntime();
  researchNetwork = new ResearchNetwork(__dirname, () => researchSearchKey());
  libraryIntake = new LibraryIntake({
    rpc,
    owner: () => core,
    available: () =>
      !!core && !switching && !closing && !memoryGuard.isLocked(),
    network: researchNetwork,
    importText: async (file, library_id, id) => {
      if (!selectedLibraryFiles().has(intakeFileKey(library_id, id, file)))
        throw Error(
          "FILE_PERMISSION: この端末で選んだ資料を確認できません。「ファイルを取り込む」から選択し直してください",
        );
      return path.extname(file).toLowerCase() === ".docx"
        ? (
            await rpc(
              "library.import_docx_file",
              { library_id, file_path: file },
              "main",
            )
          ).content
        : libraryImportText(file);
    },
    changed: (library_id) => notify("library.changed", { library_id }),
    completed: forgetLibraryFile,
    ingested: (library_id) => {
      void researchRuntime
        ?.ingestChanged(library_id)
        .catch((e) =>
          notify("research.runtime.error", { message: String(e.message) }),
        );
    },
  });
  const intakeRecovery = setInterval(
    () =>
      void libraryIntake
        ?.recover()
        .catch((e) =>
          notify("research.runtime.error", { message: String(e.message) }),
        ),
    3000,
  );
  intakeRecovery.unref();
  researchRuntime = new ResearchRuntime({
    rpc,
    directory: __dirname,
    workspace: () => workspace,
    emit: notify,
    available: () =>
      !!core && !switching && !closing && !memoryGuard.isLocked(),
    credentials: researchCredentials,
    network: researchNetwork,
  });
  if (core)
    void researchRuntime
      .load()
      .catch((e) =>
        notify("research.runtime.error", { message: String(e.message) }),
      );
  ipcMain.handle(
    "novel:call",
    async (event, method: string, params: unknown) => {
      sender(event);
      if (!schemas[method]) throw new Error("METHOD: 許可されていません");
      const parsed = schemas[method].parse(params);
      if (method === "project.structure") {
        for (const operation of [
          "milestone.recover",
          "session.branch.recover",
        ]) {
          try {
            await rpc(operation, parsed);
          } catch (error) {
            notify("writing.recovery.warning", {
              project_id: (parsed as any).project_id,
              message: String(error).slice(0, 1200),
            });
          }
        }
      }
      if (
        [
          "writing.memory.decide",
          "knowledge.save",
          "knowledge.remove",
          "scene.transform.apply",
          "scene.transform.undo",
        ].includes(method) &&
        piHarness.current()?.projectId === (parsed as any).project_id
      )
        await cancelPi();
      if (method === "ai.revoke")
        stopPi("PERMISSION: 原稿の読取許可を取り消しました");
      if (method === "writing_task.cancel" && piHarness.current()) {
        const active = piHarness.current()!;
        if (
          piContexts.get(active.id)?.task?.data.id === (parsed as any).task_id
        )
          stopPi("CANCELLED: AI作業と質問を取り消しました");
      }
      const result = await rpc(method, parsed);
      if (
        [
          "library.create",
          "library.ingest",
          "library.note.write",
          "library.note.move",
          "library.note.restore",
        ].includes(method)
      ) {
        notify("library.changed", { library_id: (parsed as any).library_id });
        if (method === "library.ingest") {
          await libraryIntake!.recordText((parsed as any).library_id, result);
          void researchRuntime
            ?.ingestChanged((parsed as any).library_id)
            .catch((e) =>
              notify("research.runtime.error", { message: String(e.message) }),
            );
        }
      }
      if (method === "world_branch.save") {
        notify("world_branch.changed", {
          project_id: (parsed as any).project_id,
        });
        const run = piHarness.current();
        if (run?.projectId === (parsed as any).project_id)
          stopPi("STALE: 作品の採用設定が変わりました");
      }
      if (method === "world_branch.setting")
        notify("project.changed", { project_id: (parsed as any).project_id });
      if (method === "document.write" || method === "node.update")
        void researchRuntime
          ?.manuscriptSaved(
            (parsed as any).project_id,
            (parsed as any).node_id,
            result.revision,
          )
          .catch(() => {});

      if (["scene.transform.apply", "scene.transform.undo"].includes(method)) {
        const projectId = (parsed as any).project_id;
        notify("project.changed", { project_id: projectId });
        notify("story.sources.changed", { project_id: projectId });
        notify("dependencies.changed", { project_id: projectId });
        notify("annotations.changed", { project_id: projectId });
        void nativeSpeech?.stop();
      }
      if (method === "ai.apply")
        notify("workbench.records.changed", { project_id: result.project_id });
      if (
        [
          "metadata.schema.set",
          "metadata.update",
          "collections.save",
          "collections.delete",
          "bridge.state.set",
          "origins.record",
        ].includes(method)
      )
        notify("workbench.records.changed", {
          project_id: (parsed as any).project_id,
        });
      if (["writing.goals.set", "revision.progress.record"].includes(method))
        notify("writing.progress.changed", {
          project_id: (parsed as any).project_id,
        });
      if (
        [
          "node.create",
          "node.update",
          "node.reorder",
          "node.delete",
          "research.set",
          "milestone.restore",
          "history.restore",
          "series.adopt",
        ].includes(method)
      )
        notify("story.sources.changed", {
          project_id: (parsed as any).project_id,
        });
      if (method === "desk.save")
        notify("desk.changed", { project_id: (parsed as any).project_id });
      if (
        method === "extension.proposal.decide" ||
        method === "extension.proposal.interrupt"
      ) {
        const projectId = (parsed as any).project_id;
        notify("extension.proposals.changed", { project_id: projectId });
        notify("annotations.changed", { project_id: projectId });
        notify("dependencies.changed", { project_id: projectId });
      }
      if (method === "writing_task.sources.update")
        notify("task.sources.changed", {
          project_id: (parsed as any).project_id,
          task_id: (parsed as any).task_id,
        });
      if (method === "node.delete") {
        const projectId = (parsed as any).project_id;
        if (!result.replayed && result.changed_documents?.length) {
          const structure = await rpc("project.structure", {
            project_id: projectId,
          });
          const byPath = new Map<string, any>(
            structure.nodes.map((node: any) => [node.path, node]),
          );
          for (const change of result.changed_documents) {
            const node = byPath.get(change.path);
            if (!node) continue;
            notify("document.saved", {
              project_id: projectId,
              node_id: node.id,
              revision: change.after,
            });
            nativeSpeech?.changed(projectId, node.id, change.after);
          }
        }
        for (const id of result.removed || [])
          nativeSpeech?.changed(projectId, id, "");
        notify("annotations.changed", { project_id: projectId });
        notify("dependencies.changed", {
          project_id: projectId,
          operation_id: result.operation_id,
        });
      }
      if (method === "memory.resume.acknowledge")
        notify("memory-resume.changed", {});
      if (method === "research.resume.finish")
        notify("research.resume.changed", {
          project_id: (parsed as any).project_id,
        });
      if (
        [
          "annotations.upsert",
          "annotations.resolve",
          "annotations.reanchor",
          "annotations.defer",
          "annotations.track",
        ].includes(method)
      )
        notify("annotations.changed", {
          project_id: (parsed as any).project_id,
        });
      if (method === "speech.dictionary.set") {
        notify("speech.dictionary.changed", {
          project_id: (parsed as any).project_id,
          revision: result.revision,
        });
        nativeSpeech?.dictionaryChanged(
          (parsed as any).project_id,
          result.revision,
        );
      }
      if (method === "document.write" || method === "ai.apply")
        notify("document.saved", {
          project_id: (parsed as any).project_id,
          node_id: (parsed as any).node_id,
          revision: result.revision,
        });
      if (method === "document.write")
        nativeSpeech?.changed(
          (parsed as any).project_id,
          (parsed as any).node_id,
          result.revision,
        );
      if (method === "ai.apply" && nativeSpeech?.status().playing)
        void nativeSpeech.stop();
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
      if (
        ["planning.save", "node.create", "node.update", "node.reorder", "node.delete"].includes(
          method,
        ) &&
        workspace &&
        typeof (parsed as any)?.project_id === "string"
      ) {
        try {
          const projectId = (parsed as any).project_id as string;
          const now = Date.now();
          let label = "";
          let detail: string | undefined;
          let nodeId: string | undefined = (parsed as any).node_id;
          let nodeTitle: string | undefined;
          let nodeKind: string | undefined;
          if (method === "planning.save") {
            const data = (parsed as any).data || {};
            const cards = Array.isArray(data.cards) ? data.cards.length : 0;
            const eventsCount = Array.isArray(data.events) ? data.events.length : 0;
            const scenes = Array.isArray(data.scene_cards) ? data.scene_cards.length : 0;
            const links = Array.isArray(data.links) ? data.links.length : 0;
            label = `プロット・構成ボードを更新 (カード${cards} / 場面${scenes})`;
            detail = `時系列${eventsCount} · 接続${links}`;
          } else if (method === "node.create") {
            nodeId = result?.id || nodeId;
            nodeTitle = (parsed as any).title;
            nodeKind = (parsed as any).kind;
            label = `構成ノードを作成: ${nodeTitle || "無題"}`;
            detail = nodeKind;
          } else if (method === "node.update") {
            nodeTitle = (parsed as any).title;
            label = nodeTitle ? `構成ノードを更新: ${nodeTitle}` : "構成ノードを更新";
          } else if (method === "node.reorder") {
            label = "構成・場面の並び順を変更";
          } else if (method === "node.delete") {
            label = "構成ノードを削除";
          }
          if (label) {
            appendMakingEvents(workspace, projectId, [
              {
                id: randomUUID(),
                ts: now,
                projectId,
                kind: "plot_action",
                area: "planning",
                label,
                ...(nodeId ? { nodeId } : {}),
                ...(nodeTitle ? { nodeTitle } : {}),
                ...(nodeKind ? { nodeKind } : {}),
                ...(detail ? { detail } : {}),
              },
            ]);
          }
        } catch {
          // Passive logging must never interfere with core RPC calls
        }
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
      case "research_job.status": {
        const { library_id } = z.object({ library_id: uuid }).strict().parse(p);
        await researchRuntime!.load();
        return {
          ...researchRuntime!.status(library_id),
          usage: await researchRuntime!.usage(),
        };
      }
      case "research_job.usage": {
        z.object({}).strict().parse(p);
        await researchRuntime!.load();
        return researchRuntime!.usage();
      }
      case "research_job.history": {
        const { library_id, offset } = z
          .object({
            library_id: uuid,
            offset: z.number().int().min(0).max(10000).default(0),
          })
          .strict()
          .parse(p);
        return researchRuntime!.history(library_id, offset);
      }
      case "research_job.configure": {
        const { library_id, config } = z
          .object({ library_id: uuid, config: researchConfigSchema })
          .strict()
          .parse(p);
        await researchRuntime!.load();
        return researchRuntime!.configure(library_id, config);
      }
      case "research_job.start": {
        const { library_id, task, project_id } = z
          .object({
            library_id: uuid,
            task: z.string().min(1).max(4000),
            project_id: uuid.optional(),
          })
          .strict()
          .parse(p);
        if (project_id) {
          const branch = await rpc("world_branch.get", { project_id });
          if (branch.data.library_id !== library_id)
            throw Error("SCOPE: 作品の資料庫を確認してください");
        }
        return researchRuntime!.start(library_id, task, project_id);
      }
      case "research_job.pause": {
        const { library_id } = z.object({ library_id: uuid }).strict().parse(p);
        const state = researchRuntime!.status(library_id);
        return researchRuntime!.configure(library_id, {
          ...state.config,
          enabled: false,
        });
      }
      case "research_job.cancel":
      case "research_job.resume": {
        const { library_id, id } = z
          .object({ library_id: uuid, id: uuid })
          .strict()
          .parse(p);
        return action.endsWith("cancel")
          ? researchRuntime!.cancel(library_id, id)
          : researchRuntime!.resume(library_id, id);
      }
      case "library.fetch": {
        const { library_id, url, source_kind } = z
          .object({
            library_id: uuid,
            url: z.string().url().max(4096),
            source_kind: z.enum([
              "official",
              "wiki",
              "analysis",
              "forum",
              "fanwork",
              "user",
              "unknown",
            ]),
          })
          .strict()
          .parse(p);
        const target = webURL(url);
        return libraryIntake!.create(library_id, {
          kind: "url",
          url: target.href,
          title: target.hostname,
          source_kind,
        });
      }
      case "library.inbox.retry": {
        const { library_id, id } = z
          .object({ library_id: uuid, id: uuid })
          .strict()
          .parse(p);
        return libraryIntake!.run(library_id, id);
      }
      case "library.import":
        return importLibrary(p);
      case "export.tools.status":
        z.object({}).strict().parse(p);
        return exportTools.status();
      case "export.tools.choose": {
        z.object({}).strict().parse(p);
        const selected = await dialog.showOpenDialog(win, {
          title: "LibreOfficeの実行ファイルを選択",
          properties: ["openFile"],
          ...(process.platform === "win32" ? { filters: [{ name: "LibreOffice", extensions: ["com", "exe"] }] } : {}),
        });
        if (selected.canceled || !selected.filePaths[0]) return null;
        return exportTools.update(selected.filePaths[0], (libreoffice) =>
          rpc("export.configure", { libreoffice }, "main"));
      }
      case "export.tools.reset":
        z.object({}).strict().parse(p);
        return exportTools.update(null, (libreoffice) =>
          rpc("export.configure", { libreoffice }, "main"));
      case "research.search_key.status":
        z.object({}).strict().parse(p);
        return {
          configured: fs.existsSync(path.join(app.getPath("userData"), "research-search.enc")),
          secure: safeStorage.isEncryptionAvailable() &&
            !(process.platform === "linux" && safeStorage.getSelectedStorageBackend() === "basic_text"),
        };
      case "research.search_key.set": {
        const { key } = z
          .object({ key: z.string().trim().min(1).max(4096).regex(/^[!-~]+$/) })
          .strict()
          .parse(p);
        const file = path.join(app.getPath("userData"), "research-search.enc");
        if (
          !safeStorage.isEncryptionAvailable() ||
          (process.platform === "linux" &&
            safeStorage.getSelectedStorageBackend() === "basic_text")
        )
          throw Error("AUTH: OSの暗号化ストレージを利用できません");
        await researchRuntime?.suspendAll();
        writeProviderKey(file, key, (value) => safeStorage.encryptString(value));
        return { configured: true };
      }
      case "research.search_key.remove":
        z.object({}).strict().parse(p);
        await researchRuntime?.suspendAll();
        fs.rmSync(path.join(app.getPath("userData"), "research-search.enc"), { force: true });
        return { configured: false };
      case "hardware.status":
        return {
          metrics_epoch: reclamationMetrics.epoch,
          ...hardwareRuntime.status(),
          admission: hardwareAdmission.stats(),
          maintenance: boundaryMaintenance.status(),
        };
      case "resources.reclamation.status":
        return reclamationMetrics.status();
      case "resources.reclamation.report":
        return reclamationMetrics.report(p);
      case "hardware.activity":
        hardwareRuntime.report(p);
        return { recorded: true };
      case "hardware.calibrate":
        z.object({ mode: z.literal("quick") })
          .strict()
          .parse(p);
        return hardwareRuntime.calibration.start();
      case "hardware.cancel":
        z.object({}).strict().parse(p);
        return hardwareRuntime.calibration.cancel();
      case "hardware.reset": {
        const request = z
          .object({ expected_profile_revision: z.number().int().nonnegative() })
          .strict()
          .parse(p);
        hardwareRuntime.calibration.cancel("設定を初期値に戻しました");
        await hardwareRuntime.calibration.settled();
        hardwareRuntime.store.reset(request.expected_profile_revision);
        notify("hardware-state", hardwareRuntime.status());
        await configureHardwareCore();
        return hardwareRuntime.status();
      }
      case "hardware.override": {
        const request = z
          .object({
            values: overrideSchema,
            expected_profile_revision: z.number().int().nonnegative(),
            enabled: z.boolean().optional(),
          })
          .strict()
          .parse(p);
        hardwareRuntime.calibration.cancel("端末設定を変更しました");
        await hardwareRuntime.calibration.settled();
        hardwareRuntime.store.override(
          request.values,
          request.expected_profile_revision,
          request.enabled,
        );
        notify("hardware-state", hardwareRuntime.status());
        await configureHardwareCore();
        return hardwareRuntime.status();
      }
      case "review.run":
        return startReview(p);
      case "review.cancel":
        if (reviewWork) reviewWork.cancelled = true;
        return cancelPi();
      case "ai.checkpoint.status": {
        const request = z
          .object({ project_id: uuid, session_id: uuid })
          .strict()
          .parse(p);
        const saved = await rpc("session.checkpoint.read", request);
        validateCheckpoint(saved.data);
        return { revision: saved.revision, branchable: true };
      }
      case "ai.branch": {
        const request = z
          .object({
            project_id: uuid,
            parent_id: uuid,
            checkpoint_revision: revisionSchema,
            label: z.string().min(1).max(256),
          })
          .strict()
          .parse(p);
        if (piHarness.current()?.sessionId === request.parent_id)
          throw new Error("BUSY: 完了した会話から分岐してください");
        const saved = await rpc("session.checkpoint.read", {
          project_id: request.project_id,
          session_id: request.parent_id,
        });
        if (saved.revision !== request.checkpoint_revision)
          throw new Error("CONFLICT: 分岐元の会話が更新されています");
        validateCheckpoint(saved.data);
        return rpc("session.branch", { ...request, session_id: randomUUID() });
      }
      case "pi.steer":
      case "pi.follow_up": {
        const request = z
          .object({
            run_id: uuid,
            text: z.string().min(1).max(4096),
            kind: z.literal("content"),
          })
          .strict()
          .parse(p);
        const run = piHarness.current();
        if (
          !run ||
          run.id !== request.run_id ||
          run.profile !== "author" ||
          !pi
        )
          throw new Error("STALE_RUN: 途中指示の送信先が失効しました");
        piHarness.ensure(run);
        const context = piContexts.get(run.id)!;
        if (context.question)
          throw new Error("WAITING: 著者の回答を待っています");
        const bytes = Buffer.byteLength(request.text);
        if (
          bytes > 4096 ||
          (context.instructions || 0) >= 8 ||
          (context.instructionBytes || 0) + bytes > 8192
        )
          throw new Error(
            "BUDGET: 途中指示は1件4 KiB・1実行8件・合計8 KiBまでです",
          );
        context.instructions = (context.instructions || 0) + 1;
        context.instructionBytes = (context.instructionBytes || 0) + bytes;
        const id = randomUUID();
        pi.stdin!.write(
          JSON.stringify({
            type: action === "pi.steer" ? "steer" : "follow-up",
            run_id: run.id,
            generation: run.generation,
            instruction_id: id,
            text: request.text,
          }) + "\n",
        );
        return { queued: true, instruction_id: id, run_id: run.id };
      }
      case "speech.voices":
        return nativeSpeech?.voices();
      case "speech.status":
        return nativeSpeech?.status();
      case "speech.play":
        return nativeSpeech?.play(p);
      case "speech.course.play":
        return nativeSpeech?.playCourse(p);
      case "speech.mark":
        return nativeSpeech?.mark(p);
      case "speech.confirm":
        return nativeSpeech?.confirm(p);
      case "speech.pause":
        return nativeSpeech?.pause();
      case "speech.resume":
        return nativeSpeech?.resume();
      case "speech.stop":
        return nativeSpeech?.stop();
      case "speech.previous":
        return nativeSpeech?.paragraph(-1);
      case "speech.next":
        return nativeSpeech?.paragraph(1);
      case "research.browser.open":
        return researchBrowser?.open(p);
      case "research.task_sources.activate":
        return taskSourceResources.activate(p);
      case "research.task_sources.clear":
        z.object({}).strict().parse(p);
        taskSourceResources.deactivate();
        return { cleared: true };
      case "research.task_sources.status":
        return taskSourceResources.status();
      case "research.source.view.open":
        return taskSourceResources.open(p);
      case "research.source.view.close":
        taskSourceResources.close(
          z.object({ view_id: uuid }).strict().parse(p).view_id,
        );
        return { closed: true };
      case "research.browser.list":
        return researchBrowser?.list(p);
      case "research.browser.bounds":
        return researchBrowser?.bounds(p);
      case "research.browser.close":
        return researchBrowser?.close(
          p,
          z.boolean().optional().parse(p.discard_form) || false,
        );
      case "research.browser.capture":
        return researchBrowser?.capture(p);
      case "research.browser.reader": {
        const release = await acquireHardware(128 * 1024 ** 2);
        try {
          return await researchBrowser?.capture(p, true);
        } finally {
          release();
        }
      }
      case "research.browser.discard": {
        researchBrowser?.releaseCapture(z.string().uuid().parse(p.capture_id));
        return { discarded: true };
      }
      case "research.resume.open": {
        const request = z
          .object({ project_id: uuid, id: uuid })
          .strict()
          .parse(p);
        if (researchBrowser?.hasProtected())
          throw Error(
            "BUSY: 表示中の資料への入力・取り込みを先に保存または破棄してください",
          );
        const saved = await rpc("research.resume.get", request);
        const url = researchURL(saved.item.url);
        notify("research.resume.navigate", { ...request, url });
        return { prepared: true };
      }
      case "research.browser.clip":
      case "research.browser.pause": {
        if (!researchBrowser) throw new Error("NOT_READY: 資料ブラウザー");
        const pause = action === "research.browser.pause";
        const task_id = z.string().uuid().optional().parse(p.task_id);
        const capture = researchBrowser.confirmed(p);
        const pauseTarget = {
          project_id: capture.project_id,
          tab_id: capture.tab_id,
          generation: capture.generation,
        };
        if (pause) researchBrowser.preparePause(pauseTarget);
        const quote =
          Buffer.byteLength(capture.quote) > 65536
            ? Array.from(capture.quote).slice(0, 16000).join("")
            : capture.quote;
        const source = {
          id: capture.id,
          url: capture.url,
          title: capture.title,
          retrieved_at: capture.retrieved_at,
          quote,
          selector: { type: "TextQuoteSelector", exact: quote },
          content_hash: createHash("sha256").update(quote).digest("hex"),
          source_type: capture.source_type,
        };
        const saved = await rpc(
          pause ? "sources.clip.ensure" : "sources.clip.create",
          {
            project_id: capture.project_id,
            revision: z.string().max(64).parse(p.research_revision),
            source,
            ...(capture.markdown ? { markdown: capture.markdown } : {}),
          },
        );
        if (pause) {
          const snapshot = await rpc("research.resume.list", {
            project_id: capture.project_id,
          });
          const ticket = await rpc("research.resume.create", {
            project_id: capture.project_id,
            id: capture.id,
            source_id: capture.id,
            revision: snapshot.revision,
            research_revision: saved._revision,
            ...(task_id ? { task_id } : {}),
          });
          // Recheck saved material before closing. A failed later step leaves the
          // capture and tab available so the same save/pause can be retried.
          await rpc("research.resume.get", {
            project_id: capture.project_id,
            id: capture.id,
          });
          const closed = await researchBrowser.pause(pauseTarget);
          researchBrowser.releaseCapture(capture.id);
          notify("research.changed", { project_id: capture.project_id });
          notify("research.resume.changed", { project_id: capture.project_id });
          return { saved: true, resume: ticket.item, ...closed };
        }
        researchBrowser.releaseCapture(capture.id);
        notify("research.changed", { project_id: capture.project_id });
        return saved;
      }
      case "research.browser.hide":
        researchBrowser?.hideAll();
        return { hidden: true };
      case "research.browser.stats":
        return researchBrowser?.stats();
      case "research.browser.back":
      case "research.browser.forward":
      case "research.browser.navigate":
      case "research.browser.reload":
      case "research.browser.stop":
      case "research.browser.find":
      case "research.browser.stopFind":
      case "research.browser.external":
      case "research.browser.pin":
        return researchBrowser?.action(action.split(".").at(-1)!, p);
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
      case "memory.resume.status":
        return {
          ...(await protectedRecoveryRPC("memory.resume.list", {}, 2000)),
          failed: memoryCaptureFailed,
          capturing: !!memoryCaptureTask,
        };
      case "memory.resume.refresh":
        if (memoryGuard.isLocked()) await captureMemoryResume();
        return { failed: memoryCaptureFailed, capturing: !!memoryCaptureTask };
      case "memory.capture.draft": {
        const input = emergencyDraftSchema.parse(p),
          request = memoryCaptures.get(input.request_id);
        if (
          !request ||
          request.owner !== core ||
          request.root !== workspace ||
          !memoryGuard.isLocked()
        )
          throw Error("STALE: 保護中の退避要求は期限切れです");
        const bytes = Buffer.byteLength(input.content),
          key = input.project_id + ":" + input.node_id;
        if (
          bytes > 20_000_000 ||
          request.bytes + bytes > 64 * 1024 ** 2 ||
          request.documents.size >= 32 ||
          request.documents.has(key)
        )
          throw Error("LIMIT: 保護中の退避予算を超えています");
        request.bytes += bytes;
        request.documents.add(key);
        const { request_id, ...draft } = input;
        return protectedRecoveryRPC("recovery.ensure", draft);
      }
      case "memory.capture.complete": {
        const report = memoryCaptureSchema.parse(p),
          request = memoryCaptures.get(report.request_id);
        if (!request || request.owner !== core || request.root !== workspace)
          throw Error("STALE: 保護中の退避要求は期限切れです");
        memoryCaptures.delete(report.request_id);
        clearTimeout(request.timer);
        request.resolve(report);
        return { recorded: true };
      }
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
        if (detachedResearch.size >= 3)
          throw new Error("LIMIT: 資料ウィンドウは3件までです");
        const browser = new BrowserWindow({
          parent: win,
          width: 1000,
          height: 800,
          title: "Web資料",
          webPreferences: {
            sandbox: true,
            contextIsolation: true,
            nodeIntegration: false,
            partition: "novel-research-detached-v1",
          },
        });
        detachedResearch.add(browser);
        browser.once("closed", () => detachedResearch.delete(browser));
        browser.webContents.session.setPermissionCheckHandler(() => false);
        browser.webContents.session.setDevicePermissionHandler(() => false);
        browser.webContents.session.removeAllListeners("will-download");
        browser.webContents.session.on("will-download", (event) =>
          event.preventDefault(),
        );
        browser.webContents.session.setPermissionRequestHandler(
          (_wc, _permission, callback) => callback(false),
        );
        browser.webContents.session.webRequest.onBeforeRequest(
          (details, callback) => {
            try {
              const u = new URL(details.url);
              callback({
                cancel:
                  !["http:", "https:"].includes(u.protocol) ||
                  !!u.username ||
                  !!u.password,
              });
            } catch {
              callback({ cancel: true });
            }
          },
        );
        browser.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
        const safeNavigation = (event: Electron.Event, next: string) => {
          try {
            const u = new URL(next);
            if (
              !["http:", "https:"].includes(u.protocol) ||
              u.username ||
              u.password
            )
              event.preventDefault();
          } catch {
            event.preventDefault();
          }
        };
        browser.webContents.on("will-navigate", safeNavigation);
        browser.webContents.on("will-redirect", safeNavigation);
        browser.webContents.on("will-frame-navigate", (event) =>
          safeNavigation(event, event.url),
        );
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
          await researchRuntime?.shutdown();
          startCore(selected.filePaths[0]);
          return { root: workspace };
        } finally {
          switching = false;
        }
      }
      case "core.restart":
        await researchRuntime?.shutdown();
        startCore(workspace);
        return { connected: true };
      case "close":
        await researchRuntime?.shutdown();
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
        await researchRuntime?.suspendAll();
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
        await researchRuntime?.suspendAll();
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
        await researchRuntime?.suspendAll();
        if (chatgptAuth.status().connectorInstalled) {
          stopPi("CANCELLED: ChatGPTからサインアウトしました");
          if (core) await rpc("ai.revoke");
        }
        return chatgptAuth.signOut();
      case "auth.set": {
        const { key } = z.object({
          key: z.string().trim().min(1).max(4096).regex(/^[!-~]+$/),
        }).strict().parse(p);
        if (
          !safeStorage.isEncryptionAvailable() ||
          (process.platform === "linux" &&
            safeStorage.getSelectedStorageBackend() === "basic_text")
        )
          throw new Error("AUTH: 安全なOSストレージを利用できません");
        stopPi("CANCELLED: モデルの接続設定を変更しました");
        await researchRuntime?.suspendAll();
        if (core) await rpc("ai.revoke");
        writeProviderKey(
          path.join(app.getPath("userData"), "provider.enc"),
          key,
          (value) => safeStorage.encryptString(value),
        );
        return { configured: true };
      }
      case "auth.signout":
        await researchRuntime?.suspendAll();
        stopPi("CANCELLED: サインアウトしました");
        fs.rmSync(path.join(app.getPath("userData"), "provider.enc"), {
          force: true,
        });
        if (core) await rpc("ai.revoke");
        return {};
      case "ai.models":
        z.object({ provider: z.literal("openai") }).strict().parse(p);
        return openAIModelOptions();
      case "ai.reasoning-options": {
        const input = z.object({
          provider: z.enum(["mock", "local", "openai", "chatgpt", "custom_api"]),
          model: z.string().max(200),
        }).parse(p);
        return reasoningOptions(input.provider, input.model);
      }
      case "ai.send":
        if (reviewWork) throw new Error("BUSY: 直列レビューの処理中です");
        return startPiRun(p, "author");
      case "ai.cancel":
        return cancelPi();
      case "ai.stop":
        stopPi("CANCELLED: Piを停止しました");
        if (core) await rpc("ai.revoke");
        return {};
      case "harness.get":
        return harnessRegistry?.getState();
      case "harness.save": {
        const saved = harnessRegistry?.save(p);
        return { saved, state: harnessRegistry?.getState() };
      }
      case "harness.delete": {
        const id = z.string().min(1).max(80).parse(p.id);
        if (activeHarnessHostId === id && !piBusy && !piHarness.current() && pi) {
          pi.kill();
          pi = null;
          activeHarnessHostId = BUILTIN_PI_HARNESS_ID;
        }
        return harnessRegistry?.delete(id);
      }
      case "harness.select": {
        const id = z.string().min(1).max(80).parse(p.id);
        if (!piBusy && !piHarness.current() && pi) {
          pi.kill();
          pi = null;
          activeHarnessHostId = BUILTIN_PI_HARNESS_ID;
        }
        return harnessRegistry?.select(id);
      }
      case "harness.detectCli": {
        const names = ["vibe", "claude", "codex", "node", "python", "uv"];
        return names.map((cliName) => {
          const foundPath = findCliExecutable(cliName);
          return { name: cliName, found: Boolean(foundPath), path: foundPath || "" };
        });
      }
      case "harness.pickCommand": {
        const picked = await dialog.showOpenDialog(win, {
          title: "実行コマンド・スクリプトを選択",
          properties: ["openFile"],
          filters: [
            {
              name: "実行ファイル / スクリプト",
              extensions: ["exe", "cmd", "bat", "mjs", "js", "py", "ps1"],
            },
            { name: "すべてのファイル", extensions: ["*"] },
          ],
        });
        return {
          cancelled: picked.canceled,
          path: picked.canceled ? "" : picked.filePaths[0] || "",
        };
      }
      case "harness.test": {
        const target = p?.id
          ? harnessRegistry?.getById(String(p.id))
          : p;
        if (!target || typeof target !== "object") {
          throw new Error("SCHEMA: テスト対象のハーネスを指定してください");
        }
        if ((target as any).kind === "http") {
          const url = String((target as any).url || "");
          const startedAt = Date.now();
          const ac = new AbortController();
          const timer = setTimeout(() => ac.abort(), 5000);
          try {
            const res = await fetch(url, {
              method: "OPTIONS",
              headers: (target as any).headers || {},
              signal: ac.signal,
            }).catch(() => fetch(url, { method: "GET", signal: ac.signal }));
            return {
              ok: res.status < 500,
              status: res.status,
              ms: Date.now() - startedAt,
              message: `HTTP ${res.status} (${Date.now() - startedAt} ms)`,
            };
          } finally {
            clearTimeout(timer);
          }
        }
        const rawCmd = String((target as any).command || "");
        if (!rawCmd) throw new Error("SCHEMA: 実行コマンドを指定してください");
        const resolvedCmd = findCliExecutable(rawCmd) || rawCmd;
        const startedAt = Date.now();
        const isCli = (target as any).kind === "cli";
        const probeArgs = isCli ? ["--version"] : ["--help"];
        const isWinBatch =
          process.platform === "win32" && /\.(?:cmd|bat)$/i.test(resolvedCmd);
        return await new Promise((resolve) => {
          const rawCwd =
            typeof (target as any).cwd === "string"
              ? resolveCliTemplate((target as any).cwd, {
                  project_dir: workspace || process.cwd(),
                  workspace: workspace || process.cwd(),
                })
              : undefined;
          const probeCwd =
            rawCwd && fs.existsSync(rawCwd) && fs.statSync(rawCwd).isDirectory()
              ? rawCwd
              : undefined;
          const probe = spawn(resolvedCmd, probeArgs, {
            cwd: probeCwd,
            windowsHide: true,
            shell: isWinBatch,
            stdio: ["ignore", "pipe", "pipe"],
          });
          let out = "";
          probe.stdout?.on("data", (d: Buffer) => {
            if (out.length < 512) out += d.toString("utf8");
          });
          probe.stderr?.on("data", (d: Buffer) => {
            if (out.length < 512) out += d.toString("utf8");
          });
          const timer = setTimeout(() => {
            probe.kill();
            resolve({
              ok: true,
              ms: Date.now() - startedAt,
              message: `プロセス起動を確認: ${resolvedCmd} (${Date.now() - startedAt} ms)`,
            });
          }, isCli ? 3000 : 800);
          probe.once("error", (err: NodeJS.ErrnoException) => {
            clearTimeout(timer);
            resolve({
              ok: false,
              ms: Date.now() - startedAt,
              message:
                err.code === "ENOENT"
                  ? `見つかりません: 「${rawCmd}」。PATHまたはフルパスを確認してください`
                  : `起動失敗: ${err.message}`,
            });
          });
          probe.once("exit", (code) => {
            clearTimeout(timer);
            const firstLine = out.trim().split(/\r?\n/)[0]?.slice(0, 80) || "";
            resolve({
              ok: code === 0 || !isCli,
              ms: Date.now() - startedAt,
              message: `コマンド応答を確認 (${resolvedCmd}, exit ${code ?? 0}${firstLine ? `, "${firstLine}"` : ""}, ${Date.now() - startedAt} ms)`,
            });
          });
        });
      }
      case "api_profile.list":
        return decorateApiProfileState();
      case "api_profile.save": {
        if (!apiProfileRegistry) throw new Error("STATE: APIレジストリ未初期化");
        const { apiKey, ...rest } = (p || {}) as Record<string, unknown>;
        const saved = apiProfileRegistry.save(rest);
        if (typeof apiKey === "string" && apiKey.trim()) {
          writeApiProfileKey(saved.id, apiKey.trim());
        }
        const decorated = decorateApiProfileState(apiProfileRegistry.getState());
        return {
          saved:
            decorated.profiles.find((prof) => prof.id === saved.id) || {
              ...saved,
              hasKey: hasApiProfileKey(saved.id),
            },
          state: decorated,
        };
      }
      case "api_profile.delete": {
        const id = z.string().min(1).max(80).parse(p.id);
        removeApiProfileKey(id);
        const st = apiProfileRegistry?.delete(id);
        return st ? decorateApiProfileState(st) : null;
      }
      case "api_profile.select": {
        const id = z.string().max(80).parse(p.id ?? "");
        const st = apiProfileRegistry?.select(id);
        return st ? decorateApiProfileState(st) : null;
      }
      case "api_profile.key.set": {
        const input = z
          .object({
            id: z.string().min(1).max(80),
            key: z.string().trim().min(1).max(4096),
          })
          .strict()
          .parse(p);
        if (!apiProfileRegistry?.getById(input.id)) {
          throw new Error("NOT_FOUND: APIプロファイルが見つかりません");
        }
        writeApiProfileKey(input.id, input.key);
        return { configured: true, state: decorateApiProfileState() };
      }
      case "api_profile.key.remove": {
        const id = z.string().min(1).max(80).parse(p.id);
        removeApiProfileKey(id);
        return { configured: false, state: decorateApiProfileState() };
      }
      case "api_profile.test": {
        const id = z.string().min(1).max(80).parse(p.id);
        const prof = apiProfileRegistry?.getById(id);
        if (!prof) throw new Error("NOT_FOUND: APIプロファイルが見つかりません");
        const resolved = resolveProfileCredential(prof);
        const key = resolved.key;
        if (!key && !isLoopbackApiUrl(prof.baseUrl)) {
          return {
            ok: false,
            ms: 0,
            message: `APIキーが未設定です。${prof.apiKeyEnv ? `共通キー (${prof.apiKeyEnv}) または` : ""}プロファイルの編集からキーを登録してください。`,
          };
        }
        const startedAt = Date.now();
        try {
          const reply = await callDshProtocolOnce(
            prof,
            key,
            "You are a minimal connectivity check.",
            "Reply with OK.",
            { maxTokens: 24, timeoutMs: 20_000 },
          );
          return {
            ok: true,
            ms: Date.now() - startedAt,
            message: `${prof.api} 応答成功 (${Date.now() - startedAt} ms, ${resolved.source || "no-key"}): ${reply.trim().slice(0, 80) || "OK"}`,
          };
        } catch (err) {
          return {
            ok: false,
            ms: Date.now() - startedAt,
            message: err instanceof Error ? err.message : String(err),
          };
        }
      }
      case "api_profile.syncDsh": {
        syncDshProfilesFromDisk();
        return decorateApiProfileState();
      }
      case "credentials.list": {
        return decorateApiProfileState().credentials;
      }
      case "credentials.set": {
        const input = z
          .object({
            ref: z.string().regex(CREDENTIAL_REF_RE),
            value: z.string().trim().min(1).max(4096),
          })
          .strict()
          .parse(p);
        writeVaultRef(input.ref, input.value);
        return decorateApiProfileState();
      }
      case "credentials.unset": {
        const input = z
          .object({ ref: z.string().regex(CREDENTIAL_REF_RE) })
          .strict()
          .parse(p);
        removeVaultRef(input.ref);
        return decorateApiProfileState();
      }
      case "api_profile.importDsh": {
        const dshPatchPath = path.join(
          os.homedir(),
          ".dsh",
          "profiles",
          "desktop",
          "cordis.patch.yml",
        );
        if (!fs.existsSync(dshPatchPath)) {
          return { found: false, path: dshPatchPath, profiles: [] };
        }
        const yamlText = fs.readFileSync(dshPatchPath, "utf8");
        const parsed = parseDshCordisYaml(yamlText);
        return { found: true, path: dshPatchPath, profiles: parsed };
      }
      case "ai.organizeHierarchy": {
        const input = z
          .object({
            project_id: uuid.optional(),
            source_node_id: uuid.optional(),
            content: z.string().max(500_000),
            title: z.string().max(200).optional(),
            granularity: z.enum(["flat", "standard", "detailed"]).default("flat"),
            instruction: z.string().max(2000).optional(),
            use_ai: z.boolean().default(true),
            provider: z
              .enum(["mock", "local", "openai", "chatgpt", "custom_api"])
              .default("mock"),
            model: z.string().max(200).optional(),
            endpoint: z.string().max(2048).optional(),
            api_profile_id: z.string().max(80).optional(),
          })
          .parse(p);
        const sourceTitle = input.title?.trim() || "プロット";
        const granularity = input.granularity as HierarchyGranularity;
        if (!input.use_ai || input.provider === "mock") {
          return analyzeDocumentHeuristic(sourceTitle, input.content, {
            granularity,
            instruction: input.instruction,
          });
        }
        const { system, user } = buildHierarchyPrompt(sourceTitle, input.content, {
          granularity,
          instruction: input.instruction,
        });
        try {
          let rawReply = "";
          if (input.provider === "custom_api") {
            const prof =
              (input.api_profile_id
                ? apiProfileRegistry?.getById(input.api_profile_id)
                : null) ||
              apiProfileRegistry?.getActive() ||
              null;
            if (!prof) {
              throw new Error("DSH互換APIプロファイルが未選択です");
            }
            const k = resolveProfileCredential(prof).key;
            if (!k && !isLoopbackApiUrl(prof.baseUrl)) {
              throw new Error(`プロファイル「${prof.name}」のAPIキーが未設定です`);
            }
            rawReply = await callDshProtocolOnce(prof, k, system, user, {
              maxTokens: Math.min(8192, prof.maxTokens || 4096),
              timeoutMs: 90_000,
            });
          } else if (input.provider === "openai") {
            const k = providerSecret();
            if (!k) throw new Error("OpenAI APIキーが未設定です");
            rawReply = await callDshProtocolOnce(
              {
                id: "openai-tmp",
                name: "OpenAI",
                api: "openai-completions",
                baseUrl: "https://api.openai.com/v1",
                model: input.model || "gpt-4.1-mini",
              },
              k,
              system,
              user,
              { maxTokens: 4096, timeoutMs: 90_000 },
            );
          } else if (input.provider === "local") {
            const url = new URL(input.endpoint || "http://127.0.0.1:11434/v1");
            if (
              !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
              url.protocol !== "http:"
            ) {
              throw new Error("ローカルURLが不正です");
            }
            rawReply = await callDshProtocolOnce(
              {
                id: "local-tmp",
                name: "Local",
                api: "openai-completions",
                baseUrl: url.href,
                model: input.model || "gpt-4.1-mini",
              },
              "local",
              system,
              user,
              { maxTokens: 4096, timeoutMs: 90_000 },
            );
          } else if (input.provider === "chatgpt") {
            await chatgptAuth.restore();
            if (!chatgptAuth.status().planUsageEnabled) {
              throw new Error("ChatGPTログインが無効です");
            }
            const chosenModel = input.model || "gpt-5";
            const ac = new AbortController();
            const timer = setTimeout(() => ac.abort(), 90_000);
            try {
              const payload = {
                model: chosenModel,
                instructions: system,
                input: [{ role: "user", content: user }],
                store: false,
                stream: true,
              };
              let collected = "";
              await chatgptConnector.client.withResponse(
                payload as any,
                async (upstream: any) => {
                  if (!upstream.ok || !upstream.body) {
                    throw new Error(`ChatGPT HTTP ${upstream.status}`);
                  }
                  const reader = upstream.body.getReader();
                  const decoder = new TextDecoder();
                  let buf = "";
                  while (true) {
                    const { done, value } = await reader.read();
                    if (done) break;
                    buf += decoder.decode(value, { stream: true });
                    const parts = buf.split(/\r?\n\r?\n/);
                    buf = parts.pop() || "";
                    for (const frame of parts) {
                      const dataLine = frame
                        .split(/\r?\n/)
                        .find((l) => l.startsWith("data:"))
                        ?.slice(5)
                        .trim();
                      if (!dataLine || dataLine === "[DONE]") continue;
                      try {
                        const ev = JSON.parse(dataLine);
                        if (
                          ev.type === "response.output_text.delta" &&
                          typeof ev.delta === "string"
                        ) {
                          collected += ev.delta;
                        }
                      } catch {}
                    }
                  }
                },
                ac.signal,
              );
              rawReply = collected;
            } finally {
              clearTimeout(timer);
            }
          }
          return parseAiHierarchyResponse(rawReply);
        } catch (err) {
          const fallback = analyzeDocumentHeuristic(sourceTitle, input.content, {
            granularity,
            instruction: input.instruction,
          });
          const reason = err instanceof Error ? err.message : String(err);
          return {
            ...fallback,
            warnings: [
              `AI生成に失敗したためローカル自動判定で案を作成しました (${reason.slice(0, 120)})`,
              ...fallback.warnings,
            ],
          };
        }
      }
      case "chimera.config.get":
        return chimeraConfigStore?.get();
      case "chimera.config.save":
        return chimeraConfigStore?.save(p);
      case "chimera.runs.list": {
        const projectId = uuid.parse(p?.project_id);
        const store = getChimeraRunStore(projectId);
        const runs = store.list();
        return {
          runs,
          metrics: computeChimeraMetrics(runs),
          active_run_id: activeChimeraRun?.runId || null,
        };
      }
      case "chimera.run.start": {
        const input = z
          .object({
            project_id: uuid,
            goal: z.string().trim().min(1).max(20_000),
            node_ids: z.array(uuid).max(128).optional(),
            plan_only: z.boolean().optional(),
          })
          .parse(p);
        return await executeChimeraRun({
          projectId: input.project_id,
          goal: input.goal,
          selectedNodeIds: input.node_ids,
          planOnly: input.plan_only,
        });
      }
      case "chimera.run.resume": {
        const input = z
          .object({
            project_id: uuid,
            run_id: z.string().min(4).max(80),
          })
          .parse(p);
        return await executeChimeraRun({
          projectId: input.project_id,
          resumeRunId: input.run_id,
        });
      }
      case "chimera.run.cancel": {
        abortActiveChimeraRun();
        return { cancelled: true };
      }
      case "chimera.run.land": {
        const input = z
          .object({
            project_id: uuid,
            run_id: z.string().min(4).max(80),
          })
          .parse(p);
        const store = getChimeraRunStore(input.project_id);
        const loaded = store.load(input.run_id);
        if (!loaded) throw new Error("NOT_FOUND: ランが見つかりません");
        const updated = await landChimeraRun(input.project_id, loaded, store);
        return { state: updated };
      }
      case "api.server.status":
        return localApiServer?.status();
      case "api.server.configure": {
        const input = z
          .object({
            enabled: z.boolean().optional(),
            port: z.number().int().min(1024).max(65535).optional(),
          })
          .strict()
          .parse(p || {});
        return await localApiServer?.configure(input);
      }
      case "api.server.rotateToken":
        return localApiServer?.rotateToken();
      case "plugins.list":
        return listPlugins().map((manifest) => ({
          ...manifest,
          bundled: isBundledPlugin(manifest.plugin_id),
        }));
      case "plugins.activate": {
        const info = listPlugins().find((m) => m.plugin_id === p.plugin_id);
        if (!info) throw new Error("NOT_FOUND: plugin");
        if (isUIPlugin(info)) throw new Error("PERMISSION: UI専用拡張は設定画面から適用してください");
        stopPi("PERMISSION: Pluginの許可を変更しました");
        const grant = info.api_version.startsWith("1.1.")
          ? bridgeGrantSchema.parse({
              id: randomUUID(),
              project_id: p.project_id,
              node_ids: p.node_ids || [],
              domains: p.domains || [],
              proposal_kinds: p.proposal_kinds || [],
              records: p.records || {},
              disclosure: p.disclosure || {},
            })
          : {
              project_id:
                p.project_id === undefined
                  ? undefined
                  : uuid.parse(p.project_id),
              node_ids: z
                .array(uuid)
                .max(10000)
                .parse(p.node_ids || []),
            };
        const owner = core;
        activePlugins.set(info.plugin_id, grant);
        pluginBridge.clear(info.plugin_id);
        try {
          await rpc("plugin.install", { manifest: info, grant });
          if (core !== owner || activePlugins.get(info.plugin_id) !== grant)
            throw new Error("CANCELLED: 拡張の許可が変更されました");
        } catch (error) {
          if (activePlugins.get(info.plugin_id) === grant)
            activePlugins.delete(info.plugin_id);
          throw error;
        }
        return info;
      }
      case "plugins.deactivate":
        stopPi("PERMISSION: Pluginの許可を取り消しました");
        activePlugins.delete(p.plugin_id);
        pluginBridge.clear(p.plugin_id);
        return rpc("plugin.deactivate", {
          plugin_id: z.string().parse(p.plugin_id),
        });
      case "plugins.search": {
        const manifest = listExecutablePlugins().find((m) => m.plugin_id === p.plugin_id);
        if (!manifest?.search_providers?.length)
          throw new Error("PERMISSION: Search Provider");
        return runPlugin(p.plugin_id, {
          method: "search",
          args: { query: z.string().max(1000).parse(p.query) },
        });
      }
      case "plugins.export": {
        const manifest = listExecutablePlugins().find((m) => m.plugin_id === p.plugin_id);
        const provider = manifest?.export_providers?.find(
          (e) => e.id === p.provider_id,
        );
        if (!provider) throw new Error("PERMISSION: Export Provider");
        return runPlugin(p.plugin_id, {
          method: "export.submit",
          args: { format: provider.format, preset: provider.preset || {} },
        });
      }
      case "plugins.run": {
        const input = z
          .object({
            plugin_id: z.string().max(100),
            command_id: z.string().max(200).optional(),
          })
          .strict()
          .parse(p);
        if (
          input.command_id &&
          !listExecutablePlugins()
            .find((m) => m.plugin_id === input.plugin_id)
            ?.commands?.some((c) => c.id === input.command_id)
        )
          throw new Error("PERMISSION: 宣言されていない拡張コマンドです");
        return runPlugin(
          input.plugin_id,
          undefined,
          undefined,
          input.command_id ? { command_id: input.command_id } : undefined,
        );
      }
      case "plugins.bridge.action": {
        const input = z
          .object({
            plugin_id: z.string().max(100),
            token: uuid,
            view_id: z.string().max(100),
            row_id: z.string().max(100).optional(),
            action_id: z.string().max(100),
            fields: z.record(z.unknown()).optional(),
          })
          .strict()
          .parse(p);
        const context = pluginExecution(input.plugin_id);
        const result = await pluginBridge.action(
          input,
          context.grant as BridgeGrant,
          context.native,
          context.ensure,
        );
        context.ensure();
        if (result.invocation)
          return {
            result: await runPlugin(
              input.plugin_id,
              undefined,
              context.ensure,
              result.invocation,
            ),
          };
        return result;
      }
      case "plugins.bridge.continue": {
        const input = z
          .object({ plugin_id: z.string().max(100), token: uuid })
          .strict()
          .parse(p);
        return runPlugin(
          input.plugin_id,
          undefined,
          undefined,
          undefined,
          input.token,
        );
      }
      case "plugins.cancel":
        pluginCancelEpoch++;
        pluginBridge.clear();
        for (const host of pluginHosts) host.kill();
        return { cancelled: true };
      case "plugins.project.reset": {
        z.object({}).strict().parse(p);
        pluginCancelEpoch++;
        pluginBridge.clear();
        const ids = [...activePlugins.keys()];
        activePlugins.clear();
        for (const host of pluginHosts) host.kill();
        for (const id of ids) await rpc("plugin.deactivate", { plugin_id: id });
        return { cleared: true };
      }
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
        const moduleFile = isWasmPlugin(validated) ? path.join(source, validated.entry) : undefined;
        if (moduleFile && (
          fs.lstatSync(moduleFile).isSymbolicLink() ||
          !fs.statSync(moduleFile).isFile() ||
          fs.statSync(moduleFile).size > 2000000
        )) throw new Error("PATH: WASM");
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
          if (isWasmPlugin(validated)) {
            fs.copyFileSync(moduleFile!, path.join(staging, validated.entry));
            await rpc("plugin.install", { manifest: validated });
            await rpc("plugin.deactivate", { plugin_id: validated.plugin_id });
          }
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
        if (isBundledPlugin(id)) throw new Error("PERMISSION: 同梱拡張は削除できません");
        const installed = listPlugins().find((manifest) => manifest.plugin_id === id);
        if (installed && isWasmPlugin(installed)) await rpc("plugin.uninstall", { plugin_id: id });
        activePlugins.delete(id);
        pluginBridge.clear(id);
        fs.rmSync(path.join(app.getPath("userData"), "plugins", id), {
          recursive: true,
          force: true,
        });
        return {};
      }
      case "window.openDetached": {
        const parsed = z
          .object({
            kind: z.enum(["reference", "preview", "scratchpad", "outline"]),
            title: z.string().min(1).max(80),
            width: z.number().int().min(360).max(2000).optional(),
            height: z.number().int().min(280).max(1600).optional(),
            node_id: z.string().min(1).max(128).optional(),
            direction: z.enum(["horizontal", "vertical"]).optional(),
          })
          .strict()
          .parse(p);
        const dedupKey = `${parsed.kind}:${parsed.node_id || ""}`;
        for (const [existingId, entry] of detachedWindows.entries()) {
          if (
            `${entry.kind}:${entry.nodeId || ""}` === dedupKey &&
            !entry.win.isDestroyed()
          ) {
            if (entry.win.isMinimized()) entry.win.restore();
            entry.win.focus();
            return { id: existingId, count: detachedWindows.size };
          }
        }
        if (detachedWindows.size >= 6)
          throw new Error("LIMIT: 別ウィンドウは同時に6個まで開けます");
        const id = randomUUID();
        const child = new BrowserWindow({
          width: parsed.width ?? 680,
          height: parsed.height ?? 760,
          minWidth: 380,
          minHeight: 320,
          title: `${parsed.title} — Novel IDE`,
          backgroundColor: "#12151c",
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
        child.setMenuBarVisibility(false);
        child.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
        child.webContents.on("will-navigate", (e) => e.preventDefault());
        child.webContents.on("will-attach-webview", (e) => e.preventDefault());
        detachedWindows.set(id, {
          win: child,
          kind: parsed.kind,
          title: parsed.title,
          nodeId: parsed.node_id,
        });
        child.on("closed", () => {
          detachedWindows.delete(id);
          notify("detached:count", { count: detachedWindows.size });
        });
        const query = {
          detached: id,
          kind: parsed.kind,
          node: parsed.node_id || "",
          direction: parsed.direction || "horizontal",
        };
        if (process.env.NOVEL_DEV_URL) {
          const u = new URL(process.env.NOVEL_DEV_URL);
          for (const [k, v] of Object.entries(query)) u.searchParams.set(k, v);
          await child.loadURL(u.href);
        } else {
          await child.loadFile(path.join(__dirname, "renderer/index.html"), {
            query,
          });
        }
        notify("detached:count", { count: detachedWindows.size });
        return { id, count: detachedWindows.size };
      }
      case "window.syncDetached": {
        const snapshot = z.record(z.unknown()).parse(p);
        if (JSON.stringify(snapshot).length > 2_000_000)
          throw new Error("LIMIT: 同期データサイズ上限です");
        detachedSnapshot = snapshot;
        notifyDetached("detached:sync", detachedSnapshot);
        return { ok: true, count: detachedWindows.size };
      }
      case "window.listDetached": {
        z.object({}).strict().parse(p);
        return {
          windows: [...detachedWindows.entries()].map(([id, entry]) => ({
            id,
            kind: entry.kind,
            title: entry.title,
            nodeId: entry.nodeId,
          })),
        };
      }
      case "window.closeDetached": {
        const { id } = z
          .object({ id: z.string().min(1).max(128).optional() })
          .strict()
          .parse(p);
        if (id) {
          const entry = detachedWindows.get(id);
          if (entry && !entry.win.isDestroyed()) entry.win.close();
          detachedWindows.delete(id);
        } else {
          closeAllDetachedWindows();
        }
        notify("detached:count", { count: detachedWindows.size });
        return { count: detachedWindows.size };
      }
      case "making.append": {
        const { project_id, events } = z
          .object({
            project_id: uuid,
            events: z.array(z.unknown()).max(200),
          })
          .strict()
          .parse(p);
        const sanitized = events
          .map((item) => sanitizeMakingEvent(item, project_id))
          .filter((item): item is NonNullable<typeof item> => item !== null);
        return appendMakingEvents(workspace, project_id, sanitized);
      }
      case "making.read": {
        const { project_id } = z.object({ project_id: uuid }).strict().parse(p);
        return readMakingEvents(workspace, project_id);
      }
      case "making.export": {
        const { project_id, project_name } = z
          .object({
            project_id: uuid,
            project_name: z.string().max(200).optional(),
          })
          .strict()
          .parse(p);
        const { events } = readMakingEvents(workspace, project_id);
        const safeName = (project_name || "novel-making")
          .replace(/[\\/:*?"<>|]/g, "_")
          .trim() || "novel-making";
        const selected = await dialog.showSaveDialog(win, {
          title: "執筆統計・メイキングログを書き出し",
          defaultPath: `${safeName}-making.json`,
          filters: [
            { name: "Novel IDE Making JSON", extensions: ["json"] },
            { name: "JSON Lines", extensions: ["jsonl"] },
          ],
        });
        if (selected.canceled || !selected.filePath) return null;
        const output = selected.filePath.toLowerCase().endsWith(".jsonl")
          ? events.map((ev) => JSON.stringify(ev)).join("\n") +
            (events.length ? "\n" : "")
          : serializeMakingArchive(events, {
              projectId: project_id,
              projectName: project_name,
            });
        fs.writeFileSync(selected.filePath, output, "utf8");
        return {
          path: selected.filePath,
          count: events.length,
          bytes: Buffer.byteLength(output, "utf8"),
        };
      }
      case "making.import": {
        const { project_id, mode } = z
          .object({
            project_id: uuid,
            mode: z.enum(["merge", "replace"]).default("merge"),
          })
          .strict()
          .parse(p);
        const selected = await dialog.showOpenDialog(win, {
          title: "執筆統計・メイキングログをインポート",
          properties: ["openFile"],
          filters: [{ name: "Making / Stats JSON", extensions: ["json", "jsonl"] }],
        });
        if (selected.canceled || !selected.filePaths[0]) return null;
        const filePath = selected.filePaths[0];
        const stat = fs.statSync(filePath);
        if (stat.size > MAX_IMPORT_BYTES) {
          throw new Error("LIMIT: インポートファイルは25MiB以内にしてください");
        }
        const rawText = fs.readFileSync(filePath, "utf8");
        const parsedImport = parseMakingImport(rawText, project_id);
        const current = readMakingEvents(workspace, project_id).events;
        const nextEvents =
          mode === "replace"
            ? parsedImport.events
            : mergeMakingEvents(current, parsedImport.events);
        replaceMakingEvents(workspace, project_id, nextEvents);
        return {
          path: filePath,
          format: parsedImport.format,
          imported: parsedImport.events.length,
          total: nextEvents.length,
          mode,
          events: nextEvents,
        };
      }
      case "making.clear": {
        const { project_id } = z.object({ project_id: uuid }).strict().parse(p);
        return replaceMakingEvents(workspace, project_id, []);
      }
      case "crunch.config.get": {
        const { project_id } = z.object({ project_id: uuid }).strict().parse(p);
        const config = readCrunchConfig(workspace, project_id);
        const logs = readCrunchLogs();
        return {
          config,
          credentials: describeCrunchCredentials(),
          detectedDrives: detectGoogleDriveFolders(),
          xLogs: logs.xLogs,
          syncLogs: logs.syncLogs,
        };
      }
      case "crunch.config.save": {
        const { project_id, config } = z
          .object({ project_id: uuid, config: z.unknown() })
          .strict()
          .parse(p);
        const saved = writeCrunchConfig(workspace, project_id, config);
        return {
          config: saved,
          credentials: describeCrunchCredentials(),
        };
      }
      case "crunch.x.openIntent": {
        const { text } = z
          .object({ text: z.string().min(1).max(1000) })
          .strict()
          .parse(p);
        const intentUrl = buildXIntentUrl(text);
        await shell.openExternal(intentUrl);
        return { ok: true, intentUrl };
      }
      case "crunch.x.post": {
        const input = z
          .object({
            project_id: uuid,
            event: z.enum([
              "milestone",
              "interval",
              "sprint_start",
              "sprint_success",
              "sprint_fail",
              "deadline_clear",
              "deadline_overdue",
              "manual",
            ]),
            text: z.string().min(1).max(1000),
            metrics: z.record(z.string(), z.unknown()).optional(),
            dry_run: z.boolean().optional(),
            manual: z.boolean().optional(),
          })
          .strict()
          .parse(p);
        const cfg = readCrunchConfig(workspace, input.project_id);
        const logs = readCrunchLogs();
        if (!input.manual && !input.dry_run) {
          const guard = evaluateAutoPostGuard(logs.xLogs, {
            cooldownSec: cfg.xPost.cooldownSec,
            maxPerDay: cfg.xPost.maxPerDay,
            text: input.text,
            nowMs: Date.now(),
          });
          if (!guard.allowed) {
            return {
              blocked: true,
              reason: guard.reason,
              result: {
                ok: false,
                mode: cfg.xPost.mode,
                text: input.text,
                weightedLength: 0,
                error: guard.reason,
              },
              xLogs: logs.xLogs,
            };
          }
        }
        const result = await postToX({
          mode: cfg.xPost.mode,
          text: input.text,
          event: input.event,
          metrics: input.metrics as any,
          dryRun: input.dry_run,
          credentials: {
            apiKey: resolveCrunchRef("X_API_KEY"),
            apiSecret: resolveCrunchRef("X_API_SECRET"),
            accessToken: resolveCrunchRef("X_ACCESS_TOKEN"),
            accessTokenSecret: resolveCrunchRef("X_ACCESS_TOKEN_SECRET"),
            oauth2AccessToken: resolveCrunchRef("X_OAUTH2_ACCESS_TOKEN"),
            webhookUrl: resolveCrunchRef("X_WEBHOOK_URL"),
          },
        });
        if (result.ok && result.mode === "intent" && result.intentUrl && !input.dry_run) {
          await shell.openExternal(result.intentUrl);
        }
        const nextLogs = input.dry_run
          ? logs.xLogs
          : appendCrunchXLog({
              id: randomUUID(),
              ts: Date.now(),
              event: input.event,
              mode: result.mode,
              ok: result.ok,
              tweetId: result.tweetId,
              text: result.text,
              ...(result.error ? { error: result.error } : {}),
            });
        return { result, xLogs: nextLogs };
      }
      case "crunch.gdrive.detect": {
        z.object({}).strict().parse(p);
        return detectGoogleDriveFolders();
      }
      case "crunch.gdrive.pickFolder": {
        z.object({}).strict().parse(p);
        const selected = await dialog.showOpenDialog(win, {
          title: "Google Drive 同期先フォルダを選択",
          properties: ["openDirectory", "createDirectory"],
        });
        if (selected.canceled || !selected.filePaths[0]) return null;
        return { path: selected.filePaths[0] };
      }
      case "crunch.gdrive.openFolder": {
        const { folder_path } = z
          .object({ folder_path: z.string().min(1).max(600) })
          .strict()
          .parse(p);
        const resolved = path.resolve(folder_path);
        if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
          throw new Error("NOT_FOUND: フォルダが見つかりません");
        }
        const openErr = await shell.openPath(resolved);
        if (openErr) throw new Error(openErr);
        return { ok: true, path: resolved };
      }
      case "crunch.gdrive.oauthStart": {
        const input = z
          .object({
            client_id: z.string().max(400).optional(),
            client_secret: z.string().max(400).optional(),
          })
          .strict()
          .parse(p);
        if (input.client_id && input.client_id.trim()) {
          writeVaultRef("GDRIVE_CLIENT_ID", input.client_id.trim());
        }
        if (input.client_secret && input.client_secret.trim()) {
          writeVaultRef("GDRIVE_CLIENT_SECRET", input.client_secret.trim());
        }
        const clientId =
          input.client_id?.trim() || resolveCrunchRef("GDRIVE_CLIENT_ID");
        const clientSecret =
          input.client_secret?.trim() || resolveCrunchRef("GDRIVE_CLIENT_SECRET");
        const tokens = await startGoogleOAuthLoopback({
          clientId,
          clientSecret: clientSecret || undefined,
          openUrl: async (url) => {
            await shell.openExternal(url);
          },
        });
        writeVaultRef("GDRIVE_ACCESS_TOKEN", tokens.accessToken);
        if (tokens.refreshToken) {
          writeVaultRef("GDRIVE_REFRESH_TOKEN", tokens.refreshToken);
        }
        return {
          connected: true,
          credentials: describeCrunchCredentials(),
        };
      }
      case "crunch.gdrive.oauthDisconnect": {
        z.object({}).strict().parse(p);
        removeVaultRef("GDRIVE_ACCESS_TOKEN");
        removeVaultRef("GDRIVE_REFRESH_TOKEN");
        return {
          connected: false,
          credentials: describeCrunchCredentials(),
        };
      }
      case "crunch.gdrive.sync": {
        const input = z
          .object({
            project_id: uuid,
            project_name: z.string().max(200).optional(),
            override_mode: z.enum(["local_folder", "google_api"]).optional(),
          })
          .strict()
          .parse(p);
        const projectRoot = crunchProjectRoot(workspace, input.project_id);
        const cfg = readCrunchConfig(workspace, input.project_id);
        const mode = input.override_mode || cfg.gdrive.mode;
        const projectName = input.project_name?.trim() || input.project_id;
        let summary: GDriveSyncSummary;
        try {
          if (mode === "local_folder") {
            const targetRoot =
              cfg.gdrive.localTargetRoot.trim() ||
              detectGoogleDriveFolders()[0]?.path ||
              "";
            summary = await syncLocalGoogleDriveFolder({
              projectRoot,
              projectName,
              targetRoot,
              remoteFolderName: cfg.gdrive.remoteFolderName,
              direction: cfg.gdrive.direction,
              deleteRemote: cfg.gdrive.deleteRemote,
              includeMakingLog: cfg.gdrive.includeMakingLog,
            });
          } else {
            let accessToken = resolveCrunchRef("GDRIVE_ACCESS_TOKEN");
            const refreshToken = resolveCrunchRef("GDRIVE_REFRESH_TOKEN");
            const clientId = resolveCrunchRef("GDRIVE_CLIENT_ID");
            const clientSecret = resolveCrunchRef("GDRIVE_CLIENT_SECRET");
            if (!accessToken && refreshToken && clientId) {
              const refreshed = await refreshGoogleAccessToken({
                clientId,
                clientSecret: clientSecret || undefined,
                refreshToken,
              });
              accessToken = refreshed.accessToken;
              writeVaultRef("GDRIVE_ACCESS_TOKEN", accessToken);
            }
            try {
              summary = await syncGoogleDriveApi({
                projectRoot,
                projectName,
                accessToken,
                remoteFolderName: cfg.gdrive.remoteFolderName,
                direction: cfg.gdrive.direction,
                deleteRemote: cfg.gdrive.deleteRemote,
                includeMakingLog: cfg.gdrive.includeMakingLog,
              });
            } catch (apiErr) {
              const msg = apiErr instanceof Error ? apiErr.message : String(apiErr);
              if (msg.startsWith("AUTH_401:") && refreshToken && clientId) {
                const refreshed = await refreshGoogleAccessToken({
                  clientId,
                  clientSecret: clientSecret || undefined,
                  refreshToken,
                });
                accessToken = refreshed.accessToken;
                writeVaultRef("GDRIVE_ACCESS_TOKEN", accessToken);
                summary = await syncGoogleDriveApi({
                  projectRoot,
                  projectName,
                  accessToken,
                  remoteFolderName: cfg.gdrive.remoteFolderName,
                  direction: cfg.gdrive.direction,
                  deleteRemote: cfg.gdrive.deleteRemote,
                  includeMakingLog: cfg.gdrive.includeMakingLog,
                });
              } else {
                throw apiErr;
              }
            }
          }
        } catch (syncErr) {
          summary = {
            ok: false,
            mode,
            targetPath:
              mode === "local_folder"
                ? cfg.gdrive.localTargetRoot || "未設定"
                : `Google Drive/${cfg.gdrive.remoteFolderName}`,
            syncedAt: Date.now(),
            uploaded: 0,
            downloaded: 0,
            conflicts: 0,
            deleted: 0,
            skipped: 0,
            filesTotal: 0,
            details: [],
            error:
              syncErr instanceof Error ? syncErr.message : String(syncErr),
          };
        }
        const syncLogs = appendCrunchSyncLog(summary);
        return { summary, syncLogs };
      }
      default:
        throw new Error("METHOD: unknown system operation");
    }
  });
  ipcMain.handle(
    "novel:detached",
    async (event, action: string, p: any = {}) => {
      detachedSender(event);
      switch (action) {
        case "snapshot":
          return detachedSnapshot;
        case "jumpLine": {
          const { line } = z
            .object({ line: z.number().int().min(1).max(1_000_000) })
            .strict()
            .parse(p);
          notify("detached:action", { type: "jumpLine", line });
          return { ok: true };
        }
        case "openNode": {
          const { node_id } = z
            .object({ node_id: z.string().min(1).max(128) })
            .strict()
            .parse(p);
          notify("detached:action", { type: "openNode", node_id });
          return { ok: true };
        }
        case "requestReference": {
          const { node_id } = z
            .object({ node_id: z.string().min(1).max(128) })
            .strict()
            .parse(p);
          notify("detached:action", { type: "requestReference", node_id });
          return { ok: true };
        }
        case "updateScratchpad": {
          const { notes } = z
            .object({
              notes: z
                .array(
                  z.object({
                    id: z.string().max(64),
                    title: z.string().max(120),
                    body: z.string().max(50_000),
                    updatedAt: z.number().finite(),
                  }),
                )
                .max(30),
            })
            .strict()
            .parse(p);
          notify("detached:action", { type: "updateScratchpad", notes });
          return { ok: true };
        }
        case "insertText": {
          const { text } = z
            .object({ text: z.string().min(1).max(20_000) })
            .strict()
            .parse(p);
          notify("detached:action", { type: "insertText", text });
          return { ok: true };
        }
        default:
          throw new Error("METHOD: unknown detached action");
      }
    },
  );
  if (process.env.NOVEL_DEV_URL) await win.loadURL(process.env.NOVEL_DEV_URL);
  else await win.loadFile(path.join(__dirname, "renderer/index.html"));
  selfCare.start();
  startMemoryMonitor();
});
function pluginExecution(pluginId: string, parentEnsure?: () => void) {
  const grant = activePlugins.get(pluginId);
  if (!grant) throw new Error("PERMISSION: Pluginを有効化してください");
  const owner = core,
    root = workspace,
    epoch = pluginCancelEpoch;
  const ensure = () => {
    parentEnsure?.();
    if (memoryGuard?.isLocked()) throw new Error("MEMORY_LIMIT");
    if (
      !owner ||
      core !== owner ||
      root !== workspace ||
      epoch !== pluginCancelEpoch ||
      activePlugins.get(pluginId) !== grant
    )
      throw new Error("CANCELLED: 拡張の許可か作品が変更されました");
  };
  ensure();
  const native = async (method: string, args: Record<string, unknown>) => {
    ensure();
    const result = await rpc("plugin.call", {
      plugin_id: pluginId,
      method,
      args: { ...args, project_id: grant.project_id, grant_id: grant.id },
    });
    ensure();
    if (method === "bridge.propose")
      notify("extension.proposals.changed", { project_id: grant.project_id });
    return result;
  };
  return { grant, ensure, native };
}
async function runPlugin(
  plugin_id: string,
  override?: { method: string; args: Record<string, unknown> },
  ensure?: () => void,
  invocation?: { command_id?: string; fields?: Record<string, unknown> },
  continueToken?: string,
) {
  if (pluginRuns.has(plugin_id)) throw new Error("BUSY: この拡張は実行中です");
  pluginRuns.add(plugin_id);
  try {
    return await runPluginInner(
      plugin_id,
      override,
      ensure,
      invocation,
      continueToken,
    );
  } finally {
    pluginRuns.delete(plugin_id);
  }
}
async function runPluginInner(
  plugin_id: string,
  override?: { method: string; args: Record<string, unknown> },
  parentEnsure?: () => void,
  invocation?: { command_id?: string; fields?: Record<string, unknown> },
  continueToken?: string,
) {
  const manifest = listPlugins().find((m) => m.plugin_id === plugin_id);
  if (!manifest) throw new Error("NOT_FOUND: plugin");
  if (isUIPlugin(manifest)) throw new Error("PERMISSION: UI専用拡張はコードを実行しません");
  const execution = pluginExecution(plugin_id, parentEnsure);
  const { grant, ensure } = execution;
  const p = { plugin_id };

  if (!activePlugins.has(p.plugin_id))
    throw new Error("PERMISSION: Pluginを有効化してください");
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
  ensure();
  const configured = allSettings.plugin_settings?.[plugin_id] || {};
  const settings: Record<string, unknown> = Object.create(null);
  for (const [key, spec] of Object.entries(
    manifest.settings?.properties || {},
  )) {
    const value = configured[key] ?? spec.default;
    if (value !== undefined && typeof value !== spec.type)
      throw new Error("SCHEMA: Plugin設定");
    settings[key] = value;
  }
  if (
    manifest.api_version.startsWith("1.1.") &&
    manifest.capabilities.some((cap) => cap.startsWith("bridge."))
  ) {
    if (override && !override.method.startsWith("bridge."))
      throw new Error("PERMISSION: Bridgeの型付き操作を利用してください");
    return pluginBridge.run(
      {
        manifest,
        grant,
        settings,
        ensure,
        native: execution.native,
        invoke: (input) => invokePluginWasm(file, input, plugin_id, ensure),
      },
      invocation,
      continueToken,
    );
  }
  const result = await invokePluginWasm(
    file,
    { api_version: "1.0.0", settings, context },
    plugin_id,
    ensure,
  );
  ensure();
  if (context !== null) return { ...result, data: context };
  if (operation) {
    ensure();
    const data = await rpc("plugin.call", {
      plugin_id,
      method: operation.method,
      args,
    });
    ensure();
    return { ...result, data };
  }
  return result;
}
async function invokePluginWasm(
  file: string,
  value: unknown,
  plugin_id: string,
  ensure: () => void,
) {
  ensure();
  if (pluginHosts.size >= 2)
    throw new Error("BUSY: 他の拡張の実行完了を待ってください");
  const input = JSON.stringify(value);
  if (input.length > 1_000_000) throw new Error("LIMIT: Plugin入力");
  const workerPath = path.join(__dirname, "plugin-host.cjs");
  const host = spawn(process.execPath, [workerPath, file, "--input"], {
    windowsHide: true,
    env: { ELECTRON_RUN_AS_NODE: "1" },
    stdio: ["pipe", "pipe", "pipe"],
  });
  pluginHosts.add(host);
  host.once("exit", () => pluginHosts.delete(host));
  const result: any = await new Promise((resolve, reject) => {
    let out = "";
    let settled = false,
      outputBytes = 0;
    const fail = (error: Error, code?: "PLUGIN_TIMEOUT" | "PLUGIN_CRASH") => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      host.kill();
      if (code) {
        try {
          ensure();
          void rpc("plugin.failure", { plugin_id, code }).catch(() => {});
          if (code === "PLUGIN_CRASH") notify("plugin.crashed", { plugin_id });
        } catch {
          /* A revoked run must not report into a new workspace. */
        }
      }
      reject(error);
    };
    const timer = setTimeout(() => {
      fail(
        new Error("PLUGIN_TIMEOUT: プラグインを停止しました"),
        "PLUGIN_TIMEOUT",
      );
    }, 2000);
    host.stdout?.on("data", (b) => {
      if (settled) return;
      outputBytes += Buffer.byteLength(b);
      if (outputBytes > 100_000) {
        fail(new Error("LIMIT: 拡張の応答が上限を超えました"));
        return;
      }
      out += b;
    });
    host.on("error", (e) => {
      fail(e);
    });
    host.stdin!.on("error", (e) => fail(e));
    host.on("exit", (code) => {
      if (settled) return;
      clearTimeout(timer);
      if (code !== 0) {
        fail(new Error("PLUGIN_CRASH: 例外を隔離しました"), "PLUGIN_CRASH");
        return;
      }
      try {
        const value = JSON.parse(out);
        settled = true;
        resolve(value);
      } catch {
        fail(new Error("PLUGIN: response"));
      }
    });
    host.stdin!.end(input);
  });
  ensure();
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
function listExecutablePlugins() {
  return listPlugins().filter(isWasmPlugin);
}
function isBundledPlugin(id: string) {
  return fs.existsSync(path.join(pluginDirectories()[0], id, "manifest.json"));
}
app.on("window-all-closed", () => app.quit());
app.on("before-quit", (event) => {
  if (!closing && win && !win.isDestroyed()) {
    event.preventDefault();
    notify("before-close", {});
    return;
  }
  closing = true;
  libraryIntake?.stop();
  researchRuntime?.interrupt();
  hardwareAdmissionAbort.abort();
  hardwareAdmissionAbort.abort();
  if (hardwareRuntime?.calibration.status().running && !hardwareClosing) {
    event.preventDefault();
    hardwareClosing = true;
    hardwareRuntime.calibration.cancel("アプリを終了します");
    void hardwareRuntime.calibration.settled().finally(() => app.quit());
    return;
  }
  selfCare?.stop();
  clearInterval(hardwareTimer);
  hardwareRuntime?.calibration.cancel("アプリを終了します");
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
  researchBrowser?.dispose();
  closeAllDetachedWindows();
  void localApiServer?.stop();
  stopCore();
  pi?.kill();
  activeCliHarnessChild?.kill();
  abortActiveChimeraRun();
  for (const host of pluginHosts) host.kill();
});
