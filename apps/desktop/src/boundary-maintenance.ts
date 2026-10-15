import type { TrimBudget } from "./resource-registry";

type Result = {
  released: number;
  releasedEstimatedBytes: number;
  attempted: number;
};
type Port = (budget: TrimBudget) => Promise<Result>;
type Boundary = "saved" | "step" | "view-closed";
type Record = {
  reason: Boundary;
  time: number;
  durationMs: number;
  attempted: number;
  released: number;
  releasedEstimatedBytes: number;
  residentBefore: number | null;
  residentAfter: number | null;
  failed: boolean;
};

/** Small, cooperative batches. A boundary is a hint, never permission to discard
 * authoring state or cancel a job. Owners register reproducible resources only. */
export class BoundaryMaintenance {
  private ports = new Map<object, Port>();
  private pending?: { reason: Boundary; time: number; generation: number };
  private generation = 0;
  private running = false;
  private lastRun = -Infinity;
  private cursor = 0;
  private history: Record[] = [];
  constructor(private now = Date.now) {}

  register(port: Port) {
    if (this.ports.size >= 32) throw Error("LIMIT: 整理対象の上限");
    const identity = {};
    this.ports.set(identity, port);
    return () => this.ports.delete(identity);
  }
  boundary(reason: Boundary) {
    // Coalesce repeated saves, but do not postpone an existing boundary forever.
    const time = this.pending?.time ?? this.now();
    this.pending = { reason, time, generation: ++this.generation };
  }
  reset() {
    this.generation++;
    this.pending = undefined;
    this.history = [];
  }
  status() {
    return {
      pending: !!this.pending,
      running: this.running,
      registered: this.ports.size,
      history: structuredClone(this.history),
    };
  }
  async tick(safe: () => boolean, resident: () => number | null = () => null) {
    const pending = this.pending,
      now = this.now();
    if (
      !pending ||
      this.running ||
      now - pending.time < 2000 ||
      now - this.lastRun < 10000 ||
      !safe()
    )
      return;
    this.running = true;
    this.lastRun = now;
    const started = performance.now();
    const valid = () => this.generation === pending.generation && safe();
    const record: Record = {
      reason: pending.reason,
      time: now,
      durationMs: 0,
      attempted: 0,
      released: 0,
      releasedEstimatedBytes: 0,
      residentBefore: resident(),
      residentAfter: null,
      failed: false,
    };
    try {
      const entries = [...this.ports];
      for (let offset = 0; offset < entries.length; offset++) {
        if (
          !valid() ||
          record.attempted >= 2 ||
          performance.now() - started >= 8
        )
          break;
        const index = (this.cursor + offset) % entries.length;
        const [identity, port] = entries[index];
        if (this.ports.get(identity) !== port) continue;
        const result = await port({
          reason: pending.reason,
          maxResources: 2 - record.attempted,
          maxDurationMs: Math.max(0, 8 - (performance.now() - started)),
          canContinue: () => valid() && this.ports.get(identity) === port,
        });
        record.attempted += result.attempted;
        record.released += result.released;
        record.releasedEstimatedBytes += result.releasedEstimatedBytes;
      }
      if (entries.length) this.cursor = (this.cursor + 1) % entries.length;
    } catch {
      // Keep exception text (which may include paths or manuscript data) private.
      record.failed = true;
    } finally {
      record.durationMs = performance.now() - started;
      record.residentAfter = resident();
      if (this.generation === pending.generation) {
        this.pending = undefined;
        this.history = [...this.history.slice(-31), record];
      }
      this.running = false;
    }
  }
}

// Renderer owners share this instance. Main uses a separate controller and ports.
export const savedCacheMaintenance = new BoundaryMaintenance();
