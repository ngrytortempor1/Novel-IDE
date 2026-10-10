export type CareConfig = {
  enabled: boolean;
  intervalSeconds: number;
  memoryThresholdMiB: number;
};
export const defaultCareConfig: CareConfig = {
  enabled: true,
  intervalSeconds: 60,
  memoryThresholdMiB: 768,
};
export type RendererHealth = {
  ready: boolean;
  busy: boolean;
  composing: boolean;
  openDocuments: number;
  unsavedDocuments: number;
  failedSaves: number;
  conflicts: number;
  documentModels: number;
  closedModels: number;
  closedViewStates: number;
  orphanedDocuments: number;
  previewId: string;
  cleaned: number;
  cacheCleared: boolean;
  documentBufferBytes?: number;
  modelTextCharacters?: number;
  resourceCacheBytes?: number;
  rendererJSHeapBytes?: number;
};
export type CareHealth = {
  coreAlive: boolean;
  coreResponsive: boolean | null;
  busy: boolean;
  pendingRequests: number;
  pendingBytes: number;
  rendererWorkingSetMiB: number | null;
  artifactEntries: number;
  renderer: RendererHealth;
};
export type CareStatus =
  | "idle"
  | "running"
  | "healthy"
  | "repaired"
  | "attention"
  | "deferred"
  | "paused"
  | "error";
export type CareRecord = {
  id: string;
  time: number;
  trigger: "automatic" | "manual";
  status: CareStatus;
  before?: CareHealth;
  after?: CareHealth;
  actions: string[];
  notes: string[];
};
export type CareState = {
  config: CareConfig;
  running: boolean;
  status: CareStatus;
  phase: "idle" | "inspect" | "repair" | "verify";
  consecutiveFailures: number;
  nextRunAt: number | null;
  history: CareRecord[];
  persistenceError: boolean;
};
type Ports = {
  inspect(): Promise<CareHealth>;
  repair(health: CareHealth, cleanMemory: boolean): Promise<string[]>;
  changed(state: CareState): void;
  persist(state: CareState): void;
  now?: () => number;
};
export class SelfCareLoop {
  private state: CareState;
  private timer?: ReturnType<typeof setTimeout>;
  private task?: Promise<CareState>;
  private stopped = true;
  private lastMemoryRepair = -Infinity;
  private now: () => number;

  constructor(
    private ports: Ports,
    config = defaultCareConfig,
    history: CareRecord[] = [],
    failures = 0,
  ) {
    this.now = ports.now || Date.now;
    this.state = {
      config: { ...config },
      running: false,
      status: failures >= 3 ? "paused" : "idle",
      phase: "idle",
      consecutiveFailures: Math.min(3, Math.max(0, failures)),
      nextRunAt: null,
      history: history.slice(0, 32),
      persistenceError: false,
    };
  }
  getState(): CareState {
    return structuredClone(this.state);
  }
  start() {
    this.stopped = false;
    this.schedule();
  }
  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    this.state.nextRunAt = null;
  }
  configure(config: CareConfig) {
    this.state.config = { ...config };
    this.state.consecutiveFailures = 0;
    if (!this.state.running)
      this.state.status = config.enabled ? "idle" : "paused";
    this.schedule();
    this.publish(true);
    return this.getState();
  }
  run(manual = true): Promise<CareState> {
    if (this.task) return this.task;
    if (
      !manual &&
      (!this.state.config.enabled ||
        this.state.consecutiveFailures >= 3 ||
        this.stopped)
    )
      return Promise.resolve(this.getState());
    clearTimeout(this.timer);
    this.state.nextRunAt = null;
    if (manual) this.state.consecutiveFailures = 0;
    this.state.running = true;
    this.state.status = "running";
    this.state.phase = "inspect";
    // Store the promise before any adapter can synchronously reenter run().
    this.task = Promise.resolve()
      .then(() => this.cycle(manual))
      .finally(() => {
        this.task = undefined;
        this.state.running = false;
        this.state.phase = "idle";
        this.schedule();
        this.publish(true);
      })
      .then(() => this.getState());
    this.publish();
    return this.task;
  }
  private async cycle(manual: boolean) {
    const record: CareRecord = {
      id: `${this.now()}-${this.state.history.length}`,
      time: this.now(),
      trigger: manual ? "manual" : "automatic",
      status: "healthy",
      actions: [],
      notes: [],
    };
    try {
      const before = await this.ports.inspect();
      record.before = before;
      if (this.stopped || (!manual && !this.state.config.enabled)) {
        record.status = "paused";
        record.notes.push("自動実行を停止しました");
      } else if (
        before.busy ||
        before.renderer.busy ||
        before.renderer.composing ||
        !before.renderer.ready
      ) {
        record.status = "deferred";
        record.notes.push("入力・保存・処理の完了後に再点検します");
      } else {
        const pressure =
          before.rendererWorkingSetMiB !== null &&
          before.rendererWorkingSetMiB >= this.state.config.memoryThresholdMiB;
        const stale =
          before.renderer.closedModels +
            before.renderer.closedViewStates +
            before.renderer.orphanedDocuments >
            0 || before.artifactEntries > 256;
        const cleanMemory =
          stale ||
          (pressure &&
            (manual || this.now() - this.lastMemoryRepair >= 300_000));
        if (!before.coreAlive || cleanMemory) {
          this.state.phase = "repair";
          this.publish();
          record.actions = await this.ports.repair(before, cleanMemory);
          if (record.actions.includes("memory-cache"))
            this.lastMemoryRepair = this.now();
        }
        this.state.phase = "verify";
        this.publish();
        const after = await this.ports.inspect();
        record.after = after;
        if (!after.coreAlive) {
          // A repair may have been deferred by new input or another active operation.
          if (record.actions.includes("deferred")) record.status = "deferred";
          else throw new Error("CORE_STOPPED");
        } else if (
          after.busy ||
          after.renderer.busy ||
          after.renderer.composing ||
          !after.renderer.ready
        ) {
          record.status = "deferred";
          record.notes.push("新しい操作を優先し、次回もう一度確認します");
        } else if (
          after.coreResponsive === false ||
          after.renderer.failedSaves ||
          after.renderer.conflicts ||
          after.renderer.closedModels ||
          after.renderer.closedViewStates ||
          after.renderer.orphanedDocuments ||
          (after.rendererWorkingSetMiB !== null &&
            after.rendererWorkingSetMiB >= this.state.config.memoryThresholdMiB)
        ) {
          record.status = "attention";
          if (after.renderer.failedSaves)
            record.notes.push(
              "保存失敗の原因を確認し、手動で保存を再試行してください",
            );
          if (after.renderer.conflicts)
            record.notes.push("外部更新との競合を解決してください");
          if (after.coreResponsive === false)
            record.notes.push(
              "Coreの応答を確認できません。実行中の処理を確認してください",
            );
          if (
            after.rendererWorkingSetMiB !== null &&
            after.rendererWorkingSetMiB >= this.state.config.memoryThresholdMiB
          )
            record.notes.push(
              "メモリ使用量が目安を超えています。不要なタブやプレビューを閉じてください",
            );
        } else record.status = record.actions.length ? "repaired" : "healthy";
        this.state.consecutiveFailures = 0;
      }
    } catch {
      if (this.stopped || (!manual && !this.state.config.enabled)) {
        record.status = "paused";
        record.notes.push("点検を停止しました");
      } else {
        this.state.consecutiveFailures++;
        record.status =
          this.state.consecutiveFailures >= 3 ? "paused" : "error";
        record.notes.push(
          this.state.consecutiveFailures >= 3
            ? "復旧・点検が3回続けて失敗したため自動対処を停止しました。原因を確認して手動実行してください"
            : "点検・復旧を完了できませんでした。間隔を延ばして再点検します",
        );
      }
    }
    this.state.status = record.status;
    this.state.history = [record, ...this.state.history].slice(0, 32);
  }
  private schedule() {
    clearTimeout(this.timer);
    if (
      this.stopped ||
      this.state.running ||
      !this.state.config.enabled ||
      this.state.consecutiveFailures >= 3
    ) {
      this.state.nextRunAt = null;
      return;
    }
    const delay = Math.min(
      600_000,
      this.state.config.intervalSeconds *
        1000 *
        2 ** this.state.consecutiveFailures,
    );
    this.state.nextRunAt = this.now() + delay;
    this.timer = setTimeout(() => void this.run(false), delay);
    this.timer.unref?.();
  }
  private publish(persist = false) {
    if (persist) {
      try {
        this.ports.persist(this.getState());
        this.state.persistenceError = false;
      } catch {
        this.state.persistenceError = true;
      }
    }
    this.ports.changed(this.getState());
  }
}

export const careStatusNames: Record<CareStatus, string> = {
  idle: "待機中",
  running: "点検中",
  healthy: "正常",
  repaired: "対処後の確認完了",
  attention: "確認が必要",
  deferred: "操作の完了を待機",
  paused: "自動実行を停止",
  error: "再点検を待機",
};
export const careActionNames: Record<string, string> = {
  "core-restarted": "停止したCoreを再起動",
  "memory-cache": "未使用のキャッシュを整理",
  "closed-documents": "閉じた文書のモデル・表示位置を解放",
  "artifact-cache": "古い出力参照を整理",
  deferred: "新しい操作を優先して対処を延期",
};
