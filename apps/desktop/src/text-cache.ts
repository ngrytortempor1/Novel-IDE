import { ResourceRegistry, type TrimBudget } from "./resource-registry";
import type {
  ReclamationOperation,
  ReclamationRetrieval,
} from "./reclamation-metrics";
/** Only reproducible, saved read ranges belong here; visible text and Undo are separate. */
export class TextCache {
  private entries = new Map<string, string>();
  private resources = new ResourceRegistry(32);
  private generation = 0;
  private bytes = 0;
  private releasedKeys = new Map<string, true>();
  constructor(
    private limit = 8,
    private byteLimit = 1024 ** 2,
    private metrics?: {
      epoch?: () => number | undefined;
      operation: (record: ReclamationOperation, epoch?: number) => void;
      retrieval: (record: ReclamationRetrieval, epoch?: number) => void;
    },
  ) {
    this.configure(limit, byteLimit);
  }
  configure(limit: number, byteLimit: number) {
    if (
      !Number.isInteger(limit) ||
      limit < 0 ||
      limit > 16 ||
      !Number.isSafeInteger(byteLimit) ||
      byteLimit < 0 ||
      byteLimit > 1024 ** 2
    )
      throw Error("SCHEMA: 通読cacheの上限");
    this.limit = limit;
    this.byteLimit = byteLimit;
    this.evict();
  }
  get(key: string) {
    const value = this.entries.get(key);
    if (value !== undefined) {
      this.entries.delete(key);
      this.entries.set(key, value);
      this.resources.touch(key, "saved-ranges", this.generation);
    }
    return value;
  }
  private size(key: string, value: string) {
    return (key.length + value.length) * 2;
  }
  private remove(key: string) {
    const value = this.entries.get(key);
    if (value !== undefined) {
      this.bytes -= this.size(key, value);
      this.entries.delete(key);
      this.resources.removed(key);
      this.releasedKeys.delete(key);
      this.releasedKeys.set(key, true);
      while (this.releasedKeys.size > 128)
        this.releasedKeys.delete(this.releasedKeys.keys().next().value!);
    }
  }
  private evict() {
    const before = this.bytes,
      count = this.entries.size,
      started_at = Date.now();
    while (this.entries.size > this.limit || this.bytes > this.byteLimit)
      this.remove(this.entries.keys().next().value!);
    this.recordDrop("capacity", started_at, before, count);
  }
  set(key: string, value: string) {
    if (this.entries.get(key) === value) {
      this.get(key);
      return;
    }
    const before = this.bytes,
      count = this.entries.size,
      started_at = Date.now();
    this.remove(key);
    const bytes = this.size(key, value);
    if (!this.limit || bytes > this.byteLimit) {
      this.recordDrop("capacity", started_at, before, count);
      return;
    }
    while (
      this.entries.size >= this.limit ||
      this.bytes + bytes > this.byteLimit
    )
      this.remove(this.entries.keys().next().value!);
    this.entries.set(key, value);
    this.bytes += bytes;
    this.resources.register({
      id: key,
      owner: "saved-ranges",
      generation: this.generation,
      estimatedBytes: bytes,
      lastUsed: Date.now(),
      reproducible: true,
      pins: new Set(),
      dispose: () => {
        this.remove(key);
        return true;
      },
    });
    this.releasedKeys.delete(key);
    // The newly inserted range is excluded from the disposal count.
    const evicted = Math.max(0, count + 1 - this.entries.size);
    if (evicted)
      this.emitOperation({
        kind: "saved-ranges",
        reason: "capacity",
        started_at,
        finished_at: Math.max(started_at, Date.now()),
        attempted: evicted,
        confirmed: evicted,
        estimated_before_bytes: before,
        estimated_after_bytes: this.bytes,
        failed: false,
      });
  }
  private recordDrop(
    reason: "capacity" | "refresh" | "view-closed",
    started_at: number,
    before: number,
    count: number,
  ) {
    const dropped = Math.max(0, count - this.entries.size);
    if (dropped)
      this.emitOperation({
        kind: "saved-ranges",
        reason,
        started_at,
        finished_at: Math.max(started_at, Date.now()),
        attempted: dropped,
        confirmed: dropped,
        estimated_before_bytes: before,
        estimated_after_bytes: this.bytes,
        failed: false,
      });
  }
  clear(reason: "refresh" | "view-closed" = "refresh") {
    const before = this.bytes,
      count = this.entries.size,
      started_at = Date.now();
    for (const key of [...this.entries.keys()]) this.remove(key);
    this.generation++;
    this.recordDrop(reason, started_at, before, count);
  }
  async trimIdle(budget: TrimBudget, now = Date.now(), idleMs = 30000) {
    const started_at = Date.now(),
      before = this.bytes;
    const epoch = this.metrics?.epoch?.();
    try {
      const result = await this.resources.trim(now, idleMs, 128 * 1024, budget);
      if (result.attempted)
        this.emitOperation(
          {
            kind: "saved-ranges",
            reason: budget.reason ?? "automatic",
            started_at,
            finished_at: Math.max(started_at, Date.now()),
            attempted: result.attempted,
            confirmed: result.released,
            estimated_before_bytes: before,
            estimated_after_bytes: this.bytes,
            failed: false,
          },
          epoch,
        );
      return result;
    } catch (e) {
      this.emitOperation(
        {
          kind: "saved-ranges",
          reason: budget.reason ?? "automatic",
          started_at,
          finished_at: Math.max(started_at, Date.now()),
          attempted: 1,
          confirmed: 0,
          estimated_before_bytes: before,
          estimated_after_bytes: this.bytes,
          failed: true,
        },
        epoch,
      );
      throw e;
    }
  }
  private emitOperation(
    row: ReclamationOperation,
    epoch = this.metrics?.epoch?.(),
  ) {
    try {
      this.metrics?.operation(row, epoch);
    } catch {
      /* Observation cannot interrupt editing. */
    }
  }
  retrieval(
    key: string,
    started_at: number,
    duration_ms: number,
    bytes: number | null,
    outcome: "succeeded" | "failed" | "cancelled",
    epoch?: number,
  ) {
    try {
      this.metrics?.retrieval(
        {
          kind: "saved-ranges",
          started_at,
          finished_at: Math.max(started_at, Date.now()),
          duration_ms,
          bytes,
          byte_basis: "utf16-estimate",
          reacquired: this.releasedKeys.has(key),
          outcome,
        },
        epoch,
      );
    } catch {
      /* Low-priority measurement. */
    }
  }
  stats() {
    return { ...this.resources.stats(), retainedTextEstimateBytes: this.bytes };
  }
}
