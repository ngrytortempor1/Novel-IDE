import { z } from "zod";
import { ResourceRegistry, type TrimBudget } from "./resource-registry";
import type {
  ReclamationOperation,
  ReclamationRetrieval,
} from "./reclamation-metrics";

const uuid = z.string().uuid(),
  revision = z.string().regex(/^[a-f0-9]{64}$/);
export const taskSourceSelectionSchema = z
  .object({
    project_id: uuid,
    task_id: uuid,
    step_id: uuid,
    task_revision: revision,
    reference_revision: z.string().max(64),
  })
  .strict();
export const sourceViewSchema = z
  .object({
    project_id: uuid,
    source_id: uuid,
    source_revision: revision,
    view_id: uuid,
  })
  .strict();
const contextSchema = z.object({
  task_id: uuid,
  step_id: uuid,
  task_revision: revision,
  revision: z.string().max(64),
  step_active: z.boolean(),
  references: z
    .array(
      z.object({
        source_id: uuid,
        source_revision: revision,
        current: z.boolean(),
        url: z.string().max(4096),
      }),
    )
    .max(32),
});
type Target = { project_id: string; task_id: string; step_id: string };
type SourceKey = {
  project_id: string;
  source_id: string;
  source_revision: string;
};
type Active = Target & {
  task_revision: string;
  reference_revision: string;
  verified: boolean;
  references: { source_id: string; source_revision: string; url: string }[];
};
type Entry = SourceKey & {
  key: string;
  value: any;
  bytes: number;
  pins: Set<string>;
  used: number;
};
type Ports = {
  context(p: Target): Promise<unknown>;
  check(p: SourceKey): Promise<{ source_revision: string }>;
  read(
    p: SourceKey,
  ): Promise<{
    source_revision: string;
    source: unknown;
    markdown: string | null;
  }>;
  changed(active: Active | null): void;
  epoch?: () => number;
  operation?: (row: ReclamationOperation, epoch?: number) => void;
  retrieval?: (row: ReclamationRetrieval, epoch?: number) => void;
  now?: () => number;
};

/** Main owns bodies and pins. Core remains authoritative for every source read. */
export class TaskSourceResources {
  private resources = new ResourceRegistry(16);
  private entries = new Map<string, Entry>();
  private views = new Map<string, string>();
  private pending = new Map<string, symbol>();
  private released = new Set<string>();
  private active: Active | null = null;
  private generation = 0;
  private selection = 0;
  private bytes = 0;
  private now: () => number;
  constructor(private ports: Ports) {
    this.now = ports.now ?? Date.now;
  }
  private key(p: SourceKey) {
    return `${p.project_id}/${p.source_id}@${p.source_revision}`;
  }
  private matches(entry: SourceKey) {
    return (
      !!this.active &&
      this.active.project_id === entry.project_id &&
      this.active.references.some(
        (s) =>
          s.source_id === entry.source_id &&
          s.source_revision === entry.source_revision,
      )
    );
  }
  private publish() {
    for (const entry of this.entries.values()) {
      if (this.matches(entry)) entry.pins.add("writing_task");
      else entry.pins.delete("writing_task");
    }
    this.ports.changed(this.active ? structuredClone(this.active) : null);
  }
  private accept(target: Target, value: unknown) {
    const state = contextSchema.parse(value);
    if (state.task_id !== target.task_id || state.step_id !== target.step_id)
      throw Error("STALE: 工程の資料参照が変わりました");
    this.active = state.step_active
      ? {
          ...target,
          task_revision: state.task_revision,
          reference_revision: state.revision,
          verified: true,
          references: state.references
            .filter((s) => s.current)
            .map(({ source_id, source_revision, url }) => ({
              source_id,
              source_revision,
              url,
            })),
        }
      : null;
    this.publish();
  }
  async activate(value: unknown) {
    const request = taskSourceSelectionSchema.parse(value),
      sequence = ++this.selection;
    const target = {
      project_id: request.project_id,
      task_id: request.task_id,
      step_id: request.step_id,
    };
    const state = contextSchema.parse(await this.ports.context(target));
    if (sequence !== this.selection)
      throw Error("STALE: 作業対象が変わりました");
    if (
      state.task_revision !== request.task_revision ||
      state.revision !== request.reference_revision ||
      !state.step_active ||
      state.references.some((s) => !s.current)
    )
      throw Error("STALE: 工程または資料の版を確認し直してください");
    this.accept(target, state);
    return this.status();
  }
  async refresh(projectId: string, taskId?: string) {
    if (
      !this.active ||
      this.active.project_id !== projectId ||
      (taskId && this.active.task_id !== taskId)
    )
      return;
    const { project_id, task_id, step_id } = this.active,
      sequence = ++this.selection;
    this.active.verified = false;
    try {
      const state = await this.ports.context({ project_id, task_id, step_id });
      if (sequence === this.selection)
        this.accept({ project_id, task_id, step_id }, state);
    } catch {
      // Keep previously protected cache references until the source is verified.
      // Reads still require a fresh Core check, and never trust this old body.
    }
  }
  deactivate() {
    this.selection++;
    this.active = null;
    this.publish();
  }
  private record(
    reason: ReclamationOperation["reason"],
    started: number,
    before: number,
    attempted: number,
    confirmed: number,
    epoch = this.ports.epoch?.(),
  ) {
    try {
      this.ports.operation?.(
        {
          kind: "source-display",
          reason,
          started_at: started,
          finished_at: Math.max(started, this.now()),
          attempted,
          confirmed,
          estimated_before_bytes: before,
          estimated_after_bytes: this.bytes,
          failed: false,
        },
        epoch,
      );
    } catch {}
  }
  private remove(key: string) {
    const entry = this.entries.get(key);
    if (!entry) return false;
    this.entries.delete(key);
    this.resources.removed(key);
    this.bytes -= entry.bytes;
    this.released.add(key);
    while (this.released.size > 64)
      this.released.delete(this.released.values().next().value!);
    return true;
  }
  private makeRoom(bytes: number) {
    if (bytes > 4 * 1024 ** 2) return false;
    const started = this.now(),
      before = this.bytes;
    let dropped = 0;
    for (const entry of [...this.entries.values()].sort(
      (a, b) => a.used - b.used,
    )) {
      if (this.entries.size < 8 && this.bytes + bytes <= 8 * 1024 ** 2) break;
      if (entry.pins.size) continue;
      if (this.remove(entry.key)) dropped++;
    }
    if (dropped) this.record("capacity", started, before, dropped, dropped);
    return this.entries.size < 8 && this.bytes + bytes <= 8 * 1024 ** 2;
  }
  async open(value: unknown) {
    const request = sourceViewSchema.parse(value),
      { view_id, ...source } = request;
    if (this.pending.has(view_id) || this.views.has(view_id))
      throw Error("CONFLICT: 資料表示の操作IDを使い直せません");
    if (this.pending.size + this.views.size >= 8)
      throw Error("LIMIT: 同時の資料表示は8件までです");
    const token = Symbol(),
      generation = this.generation,
      key = this.key(source),
      started = this.now(),
      begun = performance.now(),
      epoch = this.ports.epoch?.();
    this.pending.set(view_id, token);
    let outcome: ReclamationRetrieval["outcome"] = "failed",
      measuredBytes: number | null = null;
    const reacquired = this.released.has(key);
    const valid = () =>
      generation === this.generation && this.pending.get(view_id) === token;
    try {
      const checked = await this.ports.check(source);
      if (!valid()) throw Error("CANCELLED: 資料の表示を終了しました");
      if (checked.source_revision !== source.source_revision)
        throw Error("STALE: 資料の版が変わっています");
      let entry = this.entries.get(key),
        data = entry?.value;
      if (!entry) {
        data = await this.ports.read(source);
        if (!valid()) throw Error("CANCELLED: 資料の表示を終了しました");
        if (data.source_revision !== source.source_revision)
          throw Error("STALE: 取得中に資料が変わっています");
        const bytes = JSON.stringify(data).length * 2;
        if (this.makeRoom(bytes)) {
          entry = {
            ...source,
            key,
            value: data,
            bytes,
            pins: new Set(),
            used: this.now(),
          };
          if (this.matches(entry)) entry.pins.add("writing_task");
          for (const [id, viewKey] of this.views)
            if (viewKey === key) entry.pins.add(`view:${id}`);
          this.entries.set(key, entry);
          this.bytes += bytes;
          const retained = entry;
          this.resources.register({
            id: key,
            owner: source.project_id,
            generation: this.generation,
            estimatedBytes: bytes,
            lastUsed: entry.used,
            reproducible: true,
            pins: entry.pins,
            dispose: () =>
              this.entries.get(key) === retained && this.remove(key),
          });
          this.released.delete(key);
        }
      }
      if (entry) {
        entry.used = this.now();
        entry.pins.add(`view:${view_id}`);
        this.resources.touch(
          key,
          source.project_id,
          this.generation,
          entry.used,
        );
      }
      this.views.set(view_id, key);
      outcome = "succeeded";
      measuredBytes = entry?.bytes ?? JSON.stringify(data).length * 2;
      return { view_id, retained: !!entry, material: structuredClone(data) };
    } catch (e) {
      if (!valid()) outcome = "cancelled";
      throw e;
    } finally {
      if (this.pending.get(view_id) === token) this.pending.delete(view_id);
      try {
        this.ports.retrieval?.(
          {
            kind: "source-display",
            started_at: started,
            finished_at: Math.max(started, this.now()),
            duration_ms: performance.now() - begun,
            bytes: measuredBytes,
            byte_basis: "utf16-estimate",
            reacquired,
            outcome,
          },
          epoch,
        );
      } catch {}
    }
  }
  close(viewId: string) {
    uuid.parse(viewId);
    this.pending.delete(viewId);
    const key = this.views.get(viewId);
    if (key) this.entries.get(key)?.pins.delete(`view:${viewId}`);
    this.views.delete(viewId);
  }
  async trim(budget: TrimBudget = {}, idleMs = 30000) {
    const started = this.now(),
      before = this.bytes,
      epoch = this.ports.epoch?.();
    const result = await this.resources.trim(
      this.now(),
      idleMs,
      Infinity,
      budget,
    );
    if (result.attempted)
      this.record(
        budget.reason ?? "automatic",
        started,
        before,
        result.attempted,
        result.released,
        epoch,
      );
    return result;
  }
  clearCache() {
    const started = this.now(),
      before = this.bytes,
      count = this.entries.size;
    this.generation++;
    this.pending.clear();
    for (const key of [...this.entries.keys()]) this.remove(key);
    this.bytes = 0;
    this.resources = new ResourceRegistry(16);
    if (count) this.record("automatic", started, before, count, count);
  }
  reset() {
    this.generation++;
    this.selection++;
    this.active = null;
    this.views.clear();
    this.pending.clear();
    this.released.clear();
    this.entries.clear();
    this.bytes = 0;
    this.resources = new ResourceRegistry(16);
    this.publish();
  }
  status() {
    return {
      active: this.active ? structuredClone(this.active) : null,
      entries: this.entries.size,
      retained_estimate_bytes: this.bytes,
      views: this.views.size,
      pending: this.pending.size,
    };
  }
}
