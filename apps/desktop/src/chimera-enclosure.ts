import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";

export type ChimeraRoleEndpoint =
  | { kind: "dsh_profile"; profileId: string }
  | { kind: "harness"; harnessId: string }
  | { kind: "openai"; model: string }
  | { kind: "local"; endpoint: string; model: string }
  | { kind: "heuristic" };

export type ChimeraGuardrails = {
  maxConcurrency: number;
  maxReworkRounds: number;
  maxSameErrorStreak: number;
  maxRateLimitRetries: number;
  launchJitterMs: number;
  maxReplanCount: number;
  taskTimeoutMs: number;
  autoLandMode: "proposal" | "manual";
};

export type ChimeraConfig = {
  schema_version: 1;
  planner: ChimeraRoleEndpoint;
  supervisor: ChimeraRoleEndpoint;
  worker: ChimeraRoleEndpoint;
  guardrails: ChimeraGuardrails;
};

export type ChimeraTask = {
  id: string;
  title: string;
  target_node_id: string;
  depends_on: string[];
  owns: string[];
  reads: string[];
  objective: string;
  requirements: string[];
  constraints: string[];
};

export type ChimeraManifest = {
  schema_version: "1.0";
  goal: string;
  summary?: string;
  tasks: ChimeraTask[];
};

export type ChimeraValidationResult = {
  valid: boolean;
  hardErrors: string[];
  softIssues: string[];
};

export type ChimeraPlanReviewDecision =
  | "APPROVE"
  | "APPROVE_WITH_EDITS"
  | "REPLAN"
  | "REJECT";

export type ChimeraPlanReview = {
  decision: ChimeraPlanReviewDecision;
  summary: string;
  edits_made: string[];
  replan_reason: string | null;
  manifest?: ChimeraManifest;
};

export type ChimeraLandingVerdict = {
  verdict: "APPROVE" | "REJECT";
  summary: string;
  reject_tasks: string[];
  invalid_task_ids: string[];
  rework_reasons: Record<string, string>;
};

export type ChimeraFailureClass =
  | "RATE_LIMIT_429"
  | "QUOTA_EXHAUSTED"
  | "TIMEOUT"
  | "CLI_NOT_FOUND"
  | "AUTH_ERROR"
  | "PARSE_ERROR"
  | "SUPERVISOR_REJECT"
  | "CANCELLED"
  | "HARNESS_ERROR";

export type ChimeraTaskStatus =
  | "PENDING"
  | "RUNNING"
  | "COMPLETED"
  | "FAILED"
  | "LANDED";

export type ChimeraTaskRuntime = {
  id: string;
  title: string;
  target_node_id: string;
  status: ChimeraTaskStatus;
  attempts: number;
  rework_count: number;
  last_error?: string;
  failure_class?: ChimeraFailureClass;
  output?: string;
  proposal_id?: string;
  created_node_id?: string;
  started_at?: number;
  finished_at?: number;
};

export type ChimeraBoardEntry = {
  ts: number;
  phase: string;
  level: "info" | "warn" | "error" | "ok";
  message: string;
};

export type ChimeraRunStatus =
  | "PLANNING"
  | "REVIEWING_PLAN"
  | "PLANNED"
  | "RUNNING"
  | "SUPERVISING"
  | "REWORKING"
  | "LANDING"
  | "APPROVED"
  | "FAILED"
  | "CANCELLED";

export type ChimeraRunState = {
  schema_version: 1;
  run_id: string;
  project_id: string;
  goal: string;
  status: ChimeraRunStatus;
  phase: string;
  created_at: number;
  updated_at: number;
  manifest?: ChimeraManifest;
  plan_review?: ChimeraPlanReview;
  tasks: Record<string, ChimeraTaskRuntime>;
  landing_verdict?: ChimeraLandingVerdict;
  counters: {
    replan_count: number;
    landing_reworks: number;
    rate_limit_retries: number;
    same_error_streak: number;
  };
  board: ChimeraBoardEntry[];
  last_error?: string;
  failure_class?: ChimeraFailureClass;
};

export type ChimeraMetricsSummary = {
  total_runs: number;
  approved_runs: number;
  failed_runs: number;
  cancelled_runs: number;
  approval_rate: number | null;
  total_tasks: number;
  landed_tasks: number;
  task_landing_rate: number | null;
  avg_reworks_per_run: number | null;
  failure_breakdown: Record<string, number>;
};

export function defaultGuardrails(): ChimeraGuardrails {
  return {
    maxConcurrency: 2,
    maxReworkRounds: 2,
    maxSameErrorStreak: 3,
    maxRateLimitRetries: 3,
    launchJitterMs: 800,
    maxReplanCount: 1,
    taskTimeoutMs: 240_000,
    autoLandMode: "proposal",
  };
}

export function defaultChimeraConfig(): ChimeraConfig {
  return {
    schema_version: 1,
    planner: { kind: "heuristic" },
    supervisor: { kind: "heuristic" },
    worker: { kind: "heuristic" },
    guardrails: defaultGuardrails(),
  };
}

function clampInt(raw: unknown, fallback: number, min: number, max: number): number {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return fallback;
  return Math.max(min, Math.min(max, Math.round(raw)));
}

export function normalizeRoleEndpoint(raw: unknown): ChimeraRoleEndpoint {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { kind: "heuristic" };
  }
  const obj = raw as Record<string, unknown>;
  if (obj.kind === "dsh_profile" && typeof obj.profileId === "string" && obj.profileId.trim()) {
    return { kind: "dsh_profile", profileId: obj.profileId.trim().slice(0, 80) };
  }
  if (obj.kind === "harness" && typeof obj.harnessId === "string" && obj.harnessId.trim()) {
    return { kind: "harness", harnessId: obj.harnessId.trim().slice(0, 80) };
  }
  if (obj.kind === "openai") {
    const model = typeof obj.model === "string" && obj.model.trim() ? obj.model.trim().slice(0, 120) : "gpt-4.1-mini";
    return { kind: "openai", model };
  }
  if (obj.kind === "local") {
    const endpoint =
      typeof obj.endpoint === "string" && obj.endpoint.trim()
        ? obj.endpoint.trim().slice(0, 512)
        : "http://127.0.0.1:11434/v1";
    const model =
      typeof obj.model === "string" && obj.model.trim()
        ? obj.model.trim().slice(0, 120)
        : "qwen2.5:14b";
    return { kind: "local", endpoint, model };
  }
  return { kind: "heuristic" };
}

export function normalizeChimeraConfig(raw: unknown): ChimeraConfig {
  const def = defaultChimeraConfig();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return def;
  const obj = raw as Record<string, unknown>;
  const g = (obj.guardrails && typeof obj.guardrails === "object" && !Array.isArray(obj.guardrails)
    ? obj.guardrails
    : {}) as Record<string, unknown>;
  const dg = def.guardrails;
  return {
    schema_version: 1,
    planner: normalizeRoleEndpoint(obj.planner),
    supervisor: normalizeRoleEndpoint(obj.supervisor),
    worker: normalizeRoleEndpoint(obj.worker),
    guardrails: {
      maxConcurrency: clampInt(g.maxConcurrency, dg.maxConcurrency, 1, 4),
      maxReworkRounds: clampInt(g.maxReworkRounds, dg.maxReworkRounds, 0, 5),
      maxSameErrorStreak: clampInt(g.maxSameErrorStreak, dg.maxSameErrorStreak, 1, 5),
      maxRateLimitRetries: clampInt(g.maxRateLimitRetries, dg.maxRateLimitRetries, 0, 5),
      launchJitterMs: clampInt(g.launchJitterMs, dg.launchJitterMs, 0, 5000),
      maxReplanCount: clampInt(g.maxReplanCount, dg.maxReplanCount, 0, 2),
      taskTimeoutMs: clampInt(g.taskTimeoutMs, dg.taskTimeoutMs, 15_000, 600_000),
      autoLandMode: g.autoLandMode === "manual" ? "manual" : "proposal",
    },
  };
}

export class ChimeraConfigStore {
  private config: ChimeraConfig;

  constructor(private filePath: string) {
    this.config = this.load();
  }

  private load(): ChimeraConfig {
    try {
      if (!fs.existsSync(this.filePath)) return defaultChimeraConfig();
      return normalizeChimeraConfig(JSON.parse(fs.readFileSync(this.filePath, "utf8")));
    } catch {
      return defaultChimeraConfig();
    }
  }

  get(): ChimeraConfig {
    return structuredClone(this.config);
  }

  save(raw: unknown): ChimeraConfig {
    this.config = normalizeChimeraConfig(raw);
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.${randomUUID()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.config, null, 2) + "\n", "utf8");
    fs.renameSync(tmp, this.filePath);
    return this.get();
  }
}

function canReach(
  from: string,
  to: string,
  depsMap: Map<string, string[]>,
  visited = new Set<string>(),
): boolean {
  if (from === to) return true;
  if (visited.has(from)) return false;
  visited.add(from);
  for (const dep of depsMap.get(from) || []) {
    if (canReach(dep, to, depsMap, visited)) return true;
  }
  return false;
}

export function validateChimeraManifest(
  manifest: ChimeraManifest,
  validNodeIds?: Set<string>,
): ChimeraValidationResult {
  const hardErrors: string[] = [];
  const softIssues: string[] = [];

  if (!manifest || !Array.isArray(manifest.tasks)) {
    return { valid: false, hardErrors: ["SCHEMA: tasks 配列がありません"], softIssues: [] };
  }
  if (manifest.tasks.length < 1 || manifest.tasks.length > 12) {
    hardErrors.push(`TASK_COUNT: タスク数は 1〜12 件である必要があります（現在 ${manifest.tasks.length} 件）`);
  }

  const seenIds = new Set<string>();
  const taskById = new Map<string, ChimeraTask>();
  for (const t of manifest.tasks) {
    if (!t.id || typeof t.id !== "string" || !/^[a-zA-Z0-9_-]{1,64}$/.test(t.id)) {
      hardErrors.push(`INVALID_TASK_ID: タスクID "${String(t.id)}" が不正です`);
      continue;
    }
    if (seenIds.has(t.id)) {
      hardErrors.push(`DUPLICATE_TASK_ID: タスクID "${t.id}" が重複しています`);
      continue;
    }
    seenIds.add(t.id);
    taskById.set(t.id, t);
    if (!Array.isArray(t.owns) || t.owns.length === 0) {
      hardErrors.push(`EMPTY_OWNS: タスク "${t.id}" の担当対象 (owns) が空です`);
    }
    if (
      validNodeIds &&
      t.target_node_id &&
      !t.target_node_id.startsWith("new:") &&
      !validNodeIds.has(t.target_node_id)
    ) {
      softIssues.push(`UNKNOWN_TARGET_NODE: ${t.id} の対象ノード ${t.target_node_id} が作品構造に見つかりません`);
    }
  }

  const depsMap = new Map<string, string[]>();
  for (const t of manifest.tasks) {
    const cleanDeps: string[] = [];
    for (const d of t.depends_on || []) {
      if (!taskById.has(d)) {
        hardErrors.push(`UNKNOWN_DEPENDENCY: ${t.id} が存在しないタスク "${d}" に依存しています`);
      } else if (d === t.id) {
        hardErrors.push(`SELF_DEPENDENCY: ${t.id} が自分自身に依存しています`);
      } else {
        cleanDeps.push(d);
      }
    }
    depsMap.set(t.id, cleanDeps);
  }

  // Cycle check via Kahn's algorithm
  const inDegree = new Map<string, number>();
  const dependents = new Map<string, string[]>();
  for (const id of taskById.keys()) {
    inDegree.set(id, (depsMap.get(id) || []).length);
    dependents.set(id, []);
  }
  for (const [id, deps] of depsMap.entries()) {
    for (const d of deps) dependents.get(d)?.push(id);
  }
  const q: string[] = [];
  for (const [id, deg] of inDegree.entries()) {
    if (deg === 0) q.push(id);
  }
  let visitedCount = 0;
  while (q.length > 0) {
    const cur = q.shift()!;
    visitedCount++;
    for (const next of dependents.get(cur) || []) {
      const nd = (inDegree.get(next) || 0) - 1;
      inDegree.set(next, nd);
      if (nd === 0) q.push(next);
    }
  }
  if (visitedCount !== taskById.size) {
    hardErrors.push("CYCLE_DETECTED: depends_on に循環依存が存在します");
  }

  // Parallel owns overlap check: two tasks without an ordering path cannot own the same node/resource
  if (hardErrors.length === 0) {
    const tasks = [...taskById.values()];
    for (let i = 0; i < tasks.length; i++) {
      for (let j = i + 1; j < tasks.length; j++) {
        const a = tasks[i];
        const b = tasks[j];
        const ordered = canReach(a.id, b.id, depsMap) || canReach(b.id, a.id, depsMap);
        if (ordered) continue;
        const bOwns = new Set(b.owns);
        const overlap = a.owns.filter((o) => bOwns.has(o));
        if (overlap.length > 0) {
          hardErrors.push(
            `PARALLEL_OWNS_OVERLAP: 並列実行可能な "${a.id}" と "${b.id}" の担当対象 (${overlap.join(", ")}) が重複しています`,
          );
        }
      }
    }
  }

  return {
    valid: hardErrors.length === 0,
    hardErrors,
    softIssues,
  };
}

export function computeExecutionLevels(manifest: ChimeraManifest): ChimeraTask[][] {
  const byId = new Map(manifest.tasks.map((t) => [t.id, t]));
  const inDegree = new Map<string, number>();
  const children = new Map<string, string[]>();
  for (const t of manifest.tasks) {
    const validDeps = (t.depends_on || []).filter((d) => byId.has(d) && d !== t.id);
    inDegree.set(t.id, validDeps.length);
    if (!children.has(t.id)) children.set(t.id, []);
    for (const d of validDeps) {
      if (!children.has(d)) children.set(d, []);
      children.get(d)!.push(t.id);
    }
  }

  const levels: ChimeraTask[][] = [];
  let ready = manifest.tasks
    .filter((t) => (inDegree.get(t.id) || 0) === 0)
    .map((t) => t.id);

  while (ready.length > 0) {
    const currentLevel = ready.map((id) => byId.get(id)!).filter(Boolean);
    levels.push(currentLevel);
    const nextReady: string[] = [];
    for (const id of ready) {
      for (const ch of children.get(id) || []) {
        const rem = (inDegree.get(ch) || 0) - 1;
        inDegree.set(ch, rem);
        if (rem === 0) nextReady.push(ch);
      }
    }
    ready = nextReady;
  }
  return levels;
}

export function buildNovelContextPacket(params: {
  projectName: string;
  nodes: Array<{ id: string; kind: string; title: string; parent: string; order: number }>;
  worldPremises?: string[];
  docs: Array<{ id: string; title: string; kind: string; content: string }>;
  maxBytes?: number;
}): string {
  const maxBytes = params.maxBytes ?? 28_000;
  const sortedNodes = [...params.nodes].sort((a, b) => a.order - b.order);
  const lines: string[] = [
    `作品名: ${params.projectName}`,
    "",
    "--- ノード一覧（id | kind | title | parent） ---",
    ...sortedNodes.map(
      (n) => `${n.id} | ${n.kind} | ${n.title} | ${n.parent || "(root)"}`,
    ),
  ];

  if (params.worldPremises && params.worldPremises.length > 0) {
    lines.push("", "--- 採用済み世界観・前提 ---", ...params.worldPremises.slice(0, 20));
  }

  let packet = lines.join("\n");
  const sortedDocs = [...params.docs].sort((a, b) => a.id.localeCompare(b.id));
  for (const d of sortedDocs) {
    const excerpt = String(d.content || "").slice(0, 4000);
    const block = `\n\n--- 文書 [${d.id}] ${d.title} (${d.kind}) ---\n${excerpt}`;
    if (Buffer.byteLength(packet + block, "utf8") > maxBytes) {
      break;
    }
    packet += block;
  }
  return packet;
}

export function buildPlannerPrompt(
  goal: string,
  contextPacket: string,
  feedback?: string,
): { system: string; user: string } {
  const system = [
    "あなたは小説執筆オーケストレーター（Chimera Step 3 Planner）です。",
    "人間の依頼文と作品コンテキストを受け取り、並列実行可能な執筆・推敲タスクのマニフェスト JSON のみを返してください。",
    "",
    "厳守ルール:",
    "1. Markdown コードブロック以外の説明文を一切書かず、JSON オブジェクト1個のみ出力する。",
    '2. スキーマ: { "schema_version": "1.0", "goal": "...", "summary": "...", "tasks": [ { "id": "t01", "title": "...", "target_node_id": "<実在するnode_id または new:シーン名>", "depends_on": [], "owns": ["<target_node_id>"], "reads": ["<参照すべき設定node_id>"], "objective": "...", "requirements": ["..."], "constraints": ["..."] } ] }',
    "3. tasks は 1〜12 件。id は t01, t02 のような英数字・ハイフン・アンダースコア。",
    "4. depends_on で順序関係がない並列タスク同士は、owns (および target_node_id) を絶対に重複させないこと。",
    "5. target_node_id はコンテキスト内の実在ノードIDを優先し、新規作成が必要な場合のみ 'new:場面タイトル' とすること。",
  ].join("\n");

  const user = [
    `ゴール: ${goal}`,
    feedback ? `前回の分割案への指摘・再分割指示:\n${feedback}` : "",
    "=== 作品コンテキスト ===",
    contextPacket,
  ]
    .filter(Boolean)
    .join("\n\n");

  return { system, user };
}

function extractJsonObject(rawText: string): any {
  const trimmed = String(rawText || "").trim();
  if (!trimmed) throw new Error("SCHEMA: AI応答が空です");
  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  let body = fence ? fence[1].trim() : trimmed;
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start >= 0 && end > start) body = body.slice(start, end + 1);
  return JSON.parse(body);
}

export function parsePlannerResponse(
  rawText: string,
  goal: string,
  fallbackTargetIds: string[],
): ChimeraManifest {
  const parsed = extractJsonObject(rawText);
  const rawTasks = Array.isArray(parsed?.tasks) ? parsed.tasks : [];
  const tasks: ChimeraTask[] = rawTasks.slice(0, 12).map((row: any, idx: number) => {
    const id =
      typeof row?.id === "string" && /^[a-zA-Z0-9_-]{1,64}$/.test(row.id.trim())
        ? row.id.trim()
        : `t${String(idx + 1).padStart(2, "0")}`;
    const targetNodeId =
      typeof row?.target_node_id === "string" && row.target_node_id.trim()
        ? row.target_node_id.trim()
        : fallbackTargetIds[idx % Math.max(1, fallbackTargetIds.length)] || `new:場面 ${idx + 1}`;
    const owns =
      Array.isArray(row?.owns) && row.owns.length > 0
        ? row.owns.filter((x: unknown): x is string => typeof x === "string" && !!x.trim())
        : [targetNodeId];
    return {
      id,
      title:
        typeof row?.title === "string" && row.title.trim()
          ? row.title.trim().slice(0, 120)
          : `タスク ${idx + 1}`,
      target_node_id: targetNodeId,
      depends_on: Array.isArray(row?.depends_on)
        ? row.depends_on.filter((x: unknown): x is string => typeof x === "string")
        : [],
      owns,
      reads: Array.isArray(row?.reads)
        ? row.reads.filter((x: unknown): x is string => typeof x === "string")
        : [],
      objective:
        typeof row?.objective === "string" && row.objective.trim()
          ? row.objective.trim().slice(0, 2000)
          : goal,
      requirements: Array.isArray(row?.requirements)
        ? row.requirements.filter((x: unknown): x is string => typeof x === "string")
        : [],
      constraints: Array.isArray(row?.constraints)
        ? row.constraints.filter((x: unknown): x is string => typeof x === "string")
        : [],
    };
  });

  return {
    schema_version: "1.0",
    goal: typeof parsed?.goal === "string" && parsed.goal.trim() ? parsed.goal : goal,
    summary: typeof parsed?.summary === "string" ? parsed.summary.slice(0, 300) : undefined,
    tasks,
  };
}

export function buildHeuristicManifest(
  goal: string,
  targetNodes: Array<{ id: string; title: string; kind: string }>,
  readOnlyNodes: Array<{ id: string; title: string }>,
): ChimeraManifest {
  const targets =
    targetNodes.length > 0
      ? targetNodes.slice(0, 8)
      : [{ id: "new:新規執筆シーン", title: "新規執筆シーン", kind: "scene" }];
  const readIds = readOnlyNodes.map((r) => r.id).slice(0, 12);
  return {
    schema_version: "1.0",
    goal,
    summary: `対象 ${targets.length} 件に対して段階的タスクを構成`,
    tasks: targets.map((node, idx) => ({
      id: `t${String(idx + 1).padStart(2, "0")}`,
      title: `${node.title} の執筆・改善`,
      target_node_id: node.id,
      depends_on: [],
      owns: [node.id],
      reads: readIds.filter((rid) => rid !== node.id),
      objective: `${goal}（「${node.title}」を担当）`,
      requirements: ["設定・世界観との整合性を保つ", "自然な日本語の小説文体で記述する"],
      constraints: ["担当外ノードの内容を破壊しない"],
    })),
  };
}

export function buildPlanReviewPrompt(
  goal: string,
  manifest: ChimeraManifest,
  validation: ChimeraValidationResult,
  contextPacket: string,
): { system: string; user: string } {
  const system = [
    "あなたは小説執筆オーケストレーターの計画監督（Chimera Step 4 Plan Supervisor）です。",
    "Planner が作成した分割マニフェストを作品構造と照合し、実行可否と必要な補正を判定して JSON のみ返してください。",
    "",
    '出力JSON形式: { "decision": "APPROVE" | "APPROVE_WITH_EDITS" | "REPLAN" | "REJECT", "summary": "...", "edits_made": ["..."], "replan_reason": null | "...", "manifest": <APPROVE_WITH_EDITS時のみ修正後完全manifest> }',
    "注意: parallel owns 重複や循環参照がある場合は必ず REPLAN または APPROVE_WITH_EDITS で解消すること。",
  ].join("\n");

  const user = [
    `ゴール: ${goal}`,
    `機械検証結果: ${JSON.stringify(validation)}`,
    `分割案 (manifest):\n${JSON.stringify(manifest, null, 2)}`,
    `作品コンテキスト:\n${contextPacket.slice(0, 12000)}`,
  ].join("\n\n");

  return { system, user };
}

export function parsePlanReviewResponse(rawText: string): ChimeraPlanReview {
  const parsed = extractJsonObject(rawText);
  const rawDecision = String(parsed?.decision || "APPROVE").toUpperCase();
  const decision: ChimeraPlanReviewDecision = (
    ["APPROVE", "APPROVE_WITH_EDITS", "REPLAN", "REJECT"].includes(rawDecision)
      ? rawDecision
      : "APPROVE"
  ) as ChimeraPlanReviewDecision;

  let editedManifest: ChimeraManifest | undefined;
  if (decision === "APPROVE_WITH_EDITS" && parsed?.manifest) {
    editedManifest = parsePlannerResponse(
      JSON.stringify(parsed.manifest),
      String(parsed.manifest?.goal || ""),
      [],
    );
  }
  return {
    decision,
    summary: typeof parsed?.summary === "string" ? parsed.summary.slice(0, 500) : decision,
    edits_made: Array.isArray(parsed?.edits_made)
      ? parsed.edits_made.filter((x: unknown): x is string => typeof x === "string")
      : [],
    replan_reason:
      typeof parsed?.replan_reason === "string" && parsed.replan_reason.trim()
        ? parsed.replan_reason.trim()
        : null,
    ...(editedManifest ? { manifest: editedManifest } : {}),
  };
}

export function buildWorkerTaskPrompt(
  goal: string,
  task: ChimeraTask,
  readDocs: Array<{ id: string; title: string; content: string }>,
  targetDoc: { id: string; title: string; content: string } | null,
  previousOutput?: string,
  reworkFeedback?: string,
): { system: string; user: string } {
  const system = [
    "あなたは Chimera 囲い配下の実行ワーカーです。",
    "担当ノードの本文執筆・推敲だけを担当し、担当ノードの「変更後の完成テキスト全文」をそのまま出力してください。",
    "余計な前置き、挨拶、Markdownコードフェンス（```）による本文全体の囲みは付けないでください。",
  ].join("\n");

  const parts: string[] = [
    `全体ゴール: ${goal}`,
    `担当タスク [${task.id}]: ${task.title}`,
    `目的: ${task.objective}`,
  ];
  if (task.requirements.length) {
    parts.push(`要件:\n- ${task.requirements.join("\n- ")}`);
  }
  if (task.constraints.length) {
    parts.push(`制約:\n- ${task.constraints.join("\n- ")}`);
  }
  if (reworkFeedback) {
    parts.push(
      `【監督からのリワーク指示（forward-fix）】\n前回の成果はすでに記録されています。以下の指摘点を踏まえ、前回の文章の上に修正を重ねた完成全文を返してください。\n指摘内容: ${reworkFeedback}`,
    );
  }
  if (previousOutput) {
    parts.push(`=== 前回のワーカー出力（リワーク対象） ===\n${previousOutput.slice(0, 24000)}`);
  } else if (targetDoc) {
    parts.push(`=== 現在の対象文書「${targetDoc.title}」(${targetDoc.id}) ===\n${targetDoc.content.slice(0, 24000)}`);
  }
  if (readDocs.length > 0) {
    const refs = readDocs
      .slice(0, 8)
      .map((d) => `### ${d.title} (${d.id})\n${d.content.slice(0, 6000)}`)
      .join("\n\n");
    parts.push(`=== 参照用の設定・関連資料 ===\n${refs}`);
  }

  return { system, user: parts.join("\n\n") };
}

export function buildLandingSupervisorPrompt(
  goal: string,
  manifest: ChimeraManifest,
  taskOutputs: Array<{ id: string; title: string; target_node_id: string; output: string }>,
  worldSummary: string,
): { system: string; user: string } {
  const system = [
    "あなたは Chimera 囲いの着地監督（Landing Supervisor / SPEC-REWORK 準拠）です。",
    "各ワーカーが生成した成果をゴール・要件・世界観と照合し、着地承認するか、問題タスクだけ差し戻すかを判定してください。",
    "",
    '優先出力フォーマット（JSON オブジェクト1個）: { "verdict": "APPROVE" | "REJECT", "summary": "...", "reject_tasks": ["t02"], "rework_reasons": { "t02": "具体的な問題と直し方" } }',
    "ルール: 一部タスクにのみ問題がある場合は verdict: 'REJECT' とし、問題タスクIDだけを reject_tasks に列挙し、rework_reasons に理由と直し方を明記すること。",
  ].join("\n");

  const renderedOutputs = taskOutputs
    .map(
      (t) =>
        `=== タスク [${t.id}] ${t.title} (target: ${t.target_node_id}) ===\n${t.output.slice(0, 12000)}`,
    )
    .join("\n\n");

  const user = [
    `ゴール: ${goal}`,
    `タスク一覧: ${manifest.tasks.map((t) => `${t.id}:${t.title}`).join(", ")}`,
    worldSummary ? `世界観サマリー:\n${worldSummary.slice(0, 4000)}` : "",
    renderedOutputs,
  ]
    .filter(Boolean)
    .join("\n\n");

  return { system, user };
}

export function parseLandingVerdict(
  rawText: string,
  validTaskIds: Set<string>,
): ChimeraLandingVerdict {
  // 1. Try JSON first
  try {
    const parsed = extractJsonObject(rawText);
    const v = String(parsed?.verdict || "").toUpperCase();
    if (v === "APPROVE" || v === "REJECT") {
      const rawRejects: string[] = Array.isArray(parsed.reject_tasks)
        ? parsed.reject_tasks.filter((x: unknown): x is string => typeof x === "string")
        : [];
      const rejectTasks = rawRejects.filter((id) => validTaskIds.has(id));
      const invalidTaskIds = rawRejects.filter((id) => !validTaskIds.has(id));
      const reworkReasons: Record<string, string> = {};
      if (parsed.rework_reasons && typeof parsed.rework_reasons === "object") {
        for (const [k, val] of Object.entries(parsed.rework_reasons)) {
          if (validTaskIds.has(k) && typeof val === "string") {
            reworkReasons[k] = val;
          }
        }
      }
      return {
        verdict: v,
        summary: typeof parsed.summary === "string" ? parsed.summary.slice(0, 500) : v,
        reject_tasks: rejectTasks,
        invalid_task_ids: invalidTaskIds,
        rework_reasons: reworkReasons,
      };
    }
  } catch {
    // Fallback to legacy text directives (VERDICT: / REJECT_TASKS: / REWORK_REASON <id>:)
  }

  const lines = String(rawText || "").replace(/\r\n/g, "\n").split("\n");
  let verdict: "APPROVE" | "REJECT" = "REJECT";
  const rawRejects: string[] = [];
  const reworkReasons: Record<string, string> = {};
  for (const line of lines) {
    const vm = /^\s*VERDICT\s*:\s*(APPROVE|REJECT)\b/i.exec(line);
    if (vm) {
      verdict = vm[1].toUpperCase() as "APPROVE" | "REJECT";
      continue;
    }
    const rm = /^\s*REJECT_TASKS\s*:\s*(.+)$/i.exec(line);
    if (rm) {
      for (const token of rm[1].split(/[,\s]+/).map((s) => s.trim()).filter(Boolean)) {
        rawRejects.push(token);
      }
      continue;
    }
    const reasonMatch = /^\s*REWORK_REASON\s+([a-zA-Z0-9_-]+)\s*:\s*(.+)$/i.exec(line);
    if (reasonMatch && validTaskIds.has(reasonMatch[1])) {
      reworkReasons[reasonMatch[1]] = reasonMatch[2].trim();
    }
  }

  const rejectTasks = rawRejects.filter((id) => validTaskIds.has(id));
  const invalidTaskIds = rawRejects.filter((id) => !validTaskIds.has(id));
  return {
    verdict,
    summary: lines.find((l) => l.trim())?.slice(0, 300) || verdict,
    reject_tasks: rejectTasks,
    invalid_task_ids: invalidTaskIds,
    rework_reasons: reworkReasons,
  };
}

export function classifyChimeraFailure(errMsg: string): ChimeraFailureClass {
  const msg = String(errMsg || "");
  if (/CANCELLED/i.test(msg)) return "CANCELLED";
  if (/SUPERVISOR_REJECT/i.test(msg)) return "SUPERVISOR_REJECT";
  if (/\b429\b|rate[ _-]?limit|too many requests/i.test(msg)) return "RATE_LIMIT_429";
  if (/QUOTA_EXHAUSTED|insufficient_quota|quota exceeded/i.test(msg)) return "QUOTA_EXHAUSTED";
  if (/TIMEOUT|aborted|timed out/i.test(msg)) return "TIMEOUT";
  if (/NOT_FOUND|ENOENT/i.test(msg)) return "CLI_NOT_FOUND";
  if (/\b(?:401|403)\b|AUTH:|APIキー/i.test(msg)) return "AUTH_ERROR";
  if (/JSON|SCHEMA:|PARSE_ERROR/i.test(msg)) return "PARSE_ERROR";
  return "HARNESS_ERROR";
}

export function computeBackoffMs(
  attempt: number,
  baseMs = 2000,
  jitterRatio = 0.25,
  randomFn = Math.random,
): number {
  const exp = Math.min(60_000, baseMs * Math.pow(2, Math.max(0, attempt)));
  const jitter = exp * jitterRatio * (randomFn() * 2 - 1);
  return Math.max(500, Math.round(exp + jitter));
}

export class ChimeraRunStore {
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(private runsDir: string) {}

  private runFile(runId: string): string {
    if (!/^[a-zA-Z0-9_-]{4,80}$/.test(runId)) {
      throw new Error("SCHEMA: 不正な run_id です");
    }
    return path.join(this.runsDir, runId, "state.json");
  }

  save(state: ChimeraRunState): Promise<void> {
    const file = this.runFile(state.run_id);
    const snapshot = structuredClone(state);
    snapshot.updated_at = Date.now();
    this.writeQueue = this.writeQueue.then(() => {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = `${file}.${randomUUID()}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(snapshot, null, 2) + "\n", "utf8");
      fs.renameSync(tmp, file);
    });
    return this.writeQueue;
  }

  load(runId: string): ChimeraRunState | null {
    const file = this.runFile(runId);
    if (!fs.existsSync(file)) return null;
    return JSON.parse(fs.readFileSync(file, "utf8")) as ChimeraRunState;
  }

  list(): ChimeraRunState[] {
    if (!fs.existsSync(this.runsDir)) return [];
    const entries = fs.readdirSync(this.runsDir, { withFileTypes: true });
    const runs: ChimeraRunState[] = [];
    for (const ent of entries) {
      if (!ent.isDirectory()) continue;
      const stateFile = path.join(this.runsDir, ent.name, "state.json");
      if (!fs.existsSync(stateFile)) continue;
      try {
        runs.push(JSON.parse(fs.readFileSync(stateFile, "utf8")) as ChimeraRunState);
      } catch {
        // Ignore damaged state files
      }
    }
    return runs.sort((a, b) => (b.updated_at || b.created_at) - (a.updated_at || a.created_at));
  }
}

export function computeChimeraMetrics(runs: ChimeraRunState[]): ChimeraMetricsSummary {
  const total = runs.length;
  let approved = 0;
  let failed = 0;
  let cancelled = 0;
  let totalTasks = 0;
  let landedTasks = 0;
  let totalReworks = 0;
  const failureBreakdown: Record<string, number> = {};

  for (const r of runs) {
    if (r.status === "APPROVED") approved++;
    else if (r.status === "FAILED") {
      failed++;
      const fc = r.failure_class || "HARNESS_ERROR";
      failureBreakdown[fc] = (failureBreakdown[fc] || 0) + 1;
    } else if (r.status === "CANCELLED") {
      cancelled++;
    }
    totalReworks += r.counters?.landing_reworks || 0;
    const taskList = Object.values(r.tasks || {});
    totalTasks += taskList.length;
    for (const t of taskList) {
      if (t.status === "LANDED" || t.status === "COMPLETED") {
        landedTasks++;
      }
    }
  }

  return {
    total_runs: total,
    approved_runs: approved,
    failed_runs: failed,
    cancelled_runs: cancelled,
    approval_rate: total > 0 ? Number((approved / total).toFixed(4)) : null,
    total_tasks: totalTasks,
    landed_tasks: landedTasks,
    task_landing_rate: totalTasks > 0 ? Number((landedTasks / totalTasks).toFixed(4)) : null,
    avg_reworks_per_run: total > 0 ? Number((totalReworks / total).toFixed(2)) : null,
    failure_breakdown: failureBreakdown,
  };
}
