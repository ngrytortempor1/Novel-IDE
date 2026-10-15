import { z } from "zod";

export const runtimeContextSchema = z.object({
  project_id: z.string().uuid(), task_id: z.string().uuid().optional(),
  node_ids: z.array(z.string().uuid()).max(500),
  tab_ids: z.array(z.string().uuid()).max(8).default([]),
}).strict();

/** B132/B139/B140: use measured pressure and navigation speed; no global knobs. */
export function readingBudget(input: {
  availableBytes: number | null; residentBytes: number | null; softTargetBytes: number;
  reduced: boolean; sceneCount: number; rowsPerSecond: number; cacheChunks: number;
}) {
  const pressure = input.reduced || input.availableBytes === null ||
    input.availableBytes < 512 * 1024 ** 2 ||
    (input.residentBytes !== null && input.residentBytes > input.softTargetBytes);
  const fast = Math.abs(input.rowsPerSecond) > 6;
  return {
    concurrency: pressure || fast ? 1 : 2,
    overscan: pressure || fast || input.sceneCount > 2000 ? 0 : 2,
    cacheChunks: pressure ? Math.min(input.cacheChunks, 2) : input.cacheChunks,
    lightweight: pressure || input.sceneCount > 2000,
  };
}

export type ResumeTicket = {
  time: number; project_id: string; task_id?: string; node_ids: string[];
  draft_ids: string[]; proposal_ids: string[]; stage: string;
  checks: ("drafts" | "revisions" | "questions" | "proposals")[];
};
export class BridgeRuntime {
  private context?: z.infer<typeof runtimeContextSchema>;
  private ticket?: ResumeTicket;
  private retrievals: { kind: string; durationMs: number; bytes: number; time: number }[] = [];
  private waiting = new Map<string, { project_id: string; task_id?: string; reason: string; time: number }>();
  private lastActivity = 0;
  constructor(private now = Date.now) {}
  setContext(value: unknown) {
    this.context = runtimeContextSchema.parse(value);
    return structuredClone(this.context);
  }
  current() { return this.context ? structuredClone(this.context) : undefined; }
  touch() { this.lastActivity = this.now(); }
  idle() { return this.now() - this.lastActivity > 1500; }
  wait(id: string, project_id: string, reason: string, task_id?: string) {
    if (this.waiting.size >= 8) throw Error("BUSY: Bridge待機工程の上限");
    this.waiting.set(id, { project_id, reason, task_id, time: this.now() });
  }
  admitted(id: string) { this.waiting.delete(id); }
  protect(input: Omit<ResumeTicket, "time" | "checks">) {
    // Only IDs go in the ticket. Dirty text remains in the existing durable
    // recovery journal and is never treated as a reproducible cache.
    this.ticket = { ...structuredClone(input), time: this.now(),
      checks: ["drafts", "revisions", "questions", "proposals"] };
    return this.ticket;
  }
  retrieval(kind: string, durationMs: number, bytes: number) {
    if (!Number.isFinite(durationMs) || durationMs < 0 || !Number.isSafeInteger(bytes) || bytes < 0)
      throw Error("SCHEMA: 再取得計測");
    this.retrievals = [...this.retrievals.slice(-63), { kind, durationMs, bytes, time: this.now() }];
  }
  status() {
    return structuredClone({ context: this.context, ticket: this.ticket,
      retrievals: this.retrievals, waiting: [...this.waiting].map(([id, row]) => ({ id, ...row })) });
  }
  reset() { this.context = undefined; this.ticket = undefined; this.waiting.clear(); this.retrievals = []; }
}

/** B149 uses an allowlist, never regex-redaction of arbitrary errors or paths. */
export function diagnosticCard(input: {
  version: string; platform: string; mode: string; locked: boolean;
  pending: number; failedStages: { feature: string; code: string }[];
}) {
  return {
    schema_version: 1, app_version: /^\d+\.\d+\.\d+$/.test(input.version) ? input.version : "unknown",
    platform: ["win32", "darwin", "linux"].includes(input.platform) ? input.platform : "unknown",
    runtime_mode: ["normal", "reduced"].includes(input.mode) ? input.mode : "unknown",
    memory_protection: !!input.locked,
    pending: Number.isSafeInteger(input.pending) && input.pending >= 0 ? input.pending : 0,
    failures: input.failedStages.slice(-30).map(row => ({
      feature: /^B\d{3}$/.test(row.feature) ? row.feature : "unknown",
      code: /^(SCHEMA|STALE|CONFLICT|PERMISSION|LIMIT|BUSY|CANCELLED|TIMEOUT|CORE_STOPPED|MEMORY_LIMIT)$/.test(row.code) ? row.code : "UNKNOWN",
    })),
  };
}
