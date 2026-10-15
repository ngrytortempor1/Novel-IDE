import { z } from "zod";
import type { MemorySample } from "./memory-guard";

const integer = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const kind = z.enum([
  "saved-ranges",
  "browser",
  "reader",
  "core-index",
  "source-display",
]);
export const reclamationOperationSchema = z
  .object({
    kind,
    reason: z.enum([
      "saved",
      "step",
      "view-closed",
      "closed",
      "refresh",
      "capacity",
      "automatic",
      "core-trim",
    ]),
    started_at: integer,
    finished_at: integer,
    attempted: integer.max(10000),
    confirmed: integer.max(10000),
    estimated_before_bytes: integer.nullable(),
    estimated_after_bytes: integer.nullable(),
    failed: z.boolean(),
  })
  .strict()
  .refine((v) => v.finished_at >= v.started_at && v.confirmed <= v.attempted);
export const reclamationRetrievalSchema = z
  .object({
    kind,
    started_at: integer,
    finished_at: integer,
    duration_ms: z.number().finite().nonnegative().max(86400000),
    bytes: integer.max(64 * 1024 ** 2).nullable(),
    byte_basis: z.enum(["utf16-estimate", "ipc-bytes", "unknown"]),
    reacquired: z.boolean(),
    outcome: z.enum(["succeeded", "failed", "cancelled"]),
  })
  .strict()
  .refine((v) => v.finished_at >= v.started_at);
export const reclamationReportSchema = z
  .object({
    epoch: integer,
    operations: z.array(reclamationOperationSchema).max(8),
    retrievals: z.array(reclamationRetrievalSchema).max(16),
    dropped_operations: integer,
    dropped_retrievals: integer,
  })
  .strict();
export type ReclamationOperation = z.infer<typeof reclamationOperationSchema>;
export type ReclamationRetrieval = z.infer<typeof reclamationRetrievalSchema>;

type Observation = {
  time: number;
  total_bytes: number;
  processes: {
    pid: number;
    parent_pid: number;
    resident_bytes: number;
    role: string;
  }[];
  omitted_processes: number;
};
type Operation = ReclamationOperation & {
  id: string;
  before: Observation | null;
  after: { delay_ms: number; sample: Observation | null }[];
};
const roles = new Set([
  "Main",
  "Core",
  "Tab",
  "GPU",
  "Renderer",
  "Browser",
  "Memory monitor",
  "Pi host",
  "Plugin",
  "Speech",
]);

/** Attribution is temporal, never proof that a drop in RSS was caused by a trim.
 * All retention is bounded; no manuscript identifiers, text, URLs or errors. */
export class ReclamationLedger {
  private scope = 0;
  private sequence = 0;
  private frames: Observation[] = [];
  private operations: Operation[] = [];
  private retrievals: (ReclamationRetrieval & {
    temporal_operation_id: string | null;
  })[] = [];
  private lastFrame = -Infinity;
  private resetAt = -Infinity;
  private incomplete = 0;
  private droppedOperations = 0;
  private droppedRetrievals = 0;
  constructor(private now = Date.now) {}
  get epoch() {
    return this.scope;
  }
  reset() {
    this.scope++;
    this.sequence = 0;
    this.frames = [];
    this.operations = [];
    this.retrievals = [];
    this.lastFrame = -Infinity;
    this.resetAt = this.now();
    this.incomplete = 0;
    this.droppedOperations = 0;
    this.droppedRetrievals = 0;
  }
  observe(sample: MemorySample) {
    if (
      !Number.isSafeInteger(sample.time) ||
      sample.time < this.resetAt ||
      sample.time <= this.lastFrame ||
      sample.time > this.now()
    )
      return;
    this.lastFrame = sample.time;
    if (
      !sample.complete ||
      !Number.isSafeInteger(sample.totalBytes) ||
      sample.totalBytes < 0
    ) {
      this.incomplete++;
      return;
    }
    const selected = sample.processes
      .filter(
        (p) =>
          Number.isSafeInteger(p.pid) &&
          p.pid > 0 &&
          Number.isSafeInteger(p.parentPid) &&
          p.parentPid >= 0 &&
          Number.isSafeInteger(p.residentBytes) &&
          p.residentBytes >= 0,
      )
      .sort((a, b) => b.residentBytes - a.residentBytes)
      .slice(0, 16);
    const frame: Observation = {
      time: sample.time,
      total_bytes: sample.totalBytes,
      processes: selected.map((p) => ({
        pid: p.pid,
        parent_pid: p.parentPid,
        resident_bytes: p.residentBytes,
        role: roles.has(p.role ?? "") ? p.role! : "Other",
      })),
      omitted_processes: Math.max(0, sample.processes.length - selected.length),
    };
    this.frames = [...this.frames.slice(-59), frame];
    for (const operation of this.operations) this.collect(operation, frame);
  }
  private collect(operation: Operation, frame: Observation) {
    if (operation.after.some((point) => point.sample?.time === frame.time))
      return;
    for (const point of operation.after) {
      const target = operation.finished_at + point.delay_ms;
      if (
        !point.sample &&
        frame.time >= target &&
        frame.time <= target + 5000
      ) {
        point.sample = frame;
        break;
      }
    }
  }
  operation(value: ReclamationOperation, epoch = this.scope) {
    if (epoch !== this.scope) return;
    const result = reclamationOperationSchema.safeParse(value);
    if (
      !result.success ||
      result.data.finished_at > this.now() + 1000 ||
      result.data.started_at < this.now() - 86400000
    ) {
      this.droppedOperations++;
      return;
    }
    const operation: Operation = {
      ...result.data,
      id: `${this.scope}.${++this.sequence}`,
      before:
        [...this.frames]
          .reverse()
          .find(
            (frame) =>
              frame.time <= value.started_at &&
              value.started_at - frame.time <= 5000,
          ) ?? null,
      after: [1000, 5000, 15000].map((delay_ms) => ({
        delay_ms,
        sample: null,
      })),
    };
    for (const frame of this.frames) this.collect(operation, frame);
    this.operations = [...this.operations.slice(-31), operation];
    for (const row of this.retrievals)
      row.temporal_operation_id = this.related(row);
  }
  private related(row: ReclamationRetrieval) {
    if (!row.reacquired) return null;
    return (
      this.operations
        .filter(
          (op) =>
            op.kind === row.kind &&
            op.confirmed > 0 &&
            op.finished_at <= row.started_at &&
            row.started_at - op.finished_at <= 120000,
        )
        .sort((a, b) => b.finished_at - a.finished_at)[0]?.id ?? null
    );
  }
  retrieval(value: ReclamationRetrieval, epoch = this.scope) {
    if (epoch !== this.scope) return;
    const result = reclamationRetrievalSchema.safeParse(value);
    if (
      !result.success ||
      result.data.finished_at > this.now() + 1000 ||
      result.data.started_at < this.now() - 86400000
    ) {
      this.droppedRetrievals++;
      return;
    }
    this.retrievals = [
      ...this.retrievals.slice(-63),
      { ...result.data, temporal_operation_id: this.related(result.data) },
    ];
  }
  report(value: unknown) {
    const result = reclamationReportSchema.safeParse(value);
    if (!result.success) return { recorded: false, reason: "SCHEMA" };
    const report = result.data;
    if (report.epoch !== this.scope)
      return { recorded: false, reason: "STALE" };
    // Renderer reports its own ranges only; native Reader/browser/process data
    // come from Main instrumentation, not from plugin or DOM declarations.
    if (
      report.operations.some((r) => r.kind !== "saved-ranges") ||
      report.retrievals.some((r) => r.kind !== "saved-ranges")
    )
      return { recorded: false, reason: "PERMISSION" };
    this.droppedOperations += report.dropped_operations;
    this.droppedRetrievals += report.dropped_retrievals;
    report.operations.forEach((op) => this.operation(op));
    report.retrievals.forEach((r) => this.retrieval(r));
    return { recorded: true };
  }
  status() {
    return structuredClone({
      epoch: this.scope,
      operations: this.operations,
      retrievals: this.retrievals,
      incomplete_samples: this.incomplete,
      dropped_operations: this.droppedOperations,
      dropped_retrievals: this.droppedRetrievals,
    });
  }
}

/** Low-priority renderer instrumentation must never delay authoring. */
export class RendererReclamationQueue {
  private scope: number | undefined;
  private operations: ReclamationOperation[] = [];
  private retrievals: ReclamationRetrieval[] = [];
  private lostOperations = 0;
  private lostRetrievals = 0;
  private sending = false;
  get epoch() {
    return this.scope;
  }
  reset(epoch: number) {
    if (!Number.isSafeInteger(epoch) || epoch < 0) return;
    if (epoch === this.scope) return;
    this.scope = epoch;
    this.operations = [];
    this.retrievals = [];
    this.lostOperations = 0;
    this.lostRetrievals = 0;
  }
  operation(row: ReclamationOperation, epoch = this.scope) {
    if (epoch === undefined || epoch !== this.scope) return;
    if (this.operations.length >= 32) {
      this.lostOperations++;
      return;
    }
    this.operations.push(row);
  }
  retrieval(row: ReclamationRetrieval, epoch = this.scope) {
    if (epoch === undefined || epoch !== this.scope) return;
    if (this.retrievals.length >= 64) {
      this.lostRetrievals++;
      return;
    }
    this.retrievals.push(row);
  }
  async flush(send: (packet: unknown) => Promise<{ recorded: boolean }>) {
    if (
      this.sending ||
      this.scope === undefined ||
      (!this.operations.length &&
        !this.retrievals.length &&
        !this.lostOperations &&
        !this.lostRetrievals)
    )
      return;
    const epoch = this.scope,
      operations = this.operations.splice(0, 8),
      retrievals = this.retrievals.splice(0, 16);
    const dropped_operations = this.lostOperations,
      dropped_retrievals = this.lostRetrievals;
    this.lostOperations = 0;
    this.lostRetrievals = 0;
    this.sending = true;
    try {
      const result = await send({
        epoch,
        operations,
        retrievals,
        dropped_operations,
        dropped_retrievals,
      });
      if (!result.recorded) throw Error("METRICS");
    } catch {
      if (this.scope === epoch) {
        this.lostOperations += operations.length + dropped_operations;
        this.lostRetrievals += retrievals.length + dropped_retrievals;
      }
    } finally {
      this.sending = false;
    }
  }
}
export const rendererReclamationMetrics = new RendererReclamationQueue();
