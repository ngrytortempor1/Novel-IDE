export const MEMORY_LIMIT_BYTES = 4 * 1024 ** 3;
export const MEMORY_RESUME_BYTES = 3.5 * 1024 ** 3;
export type MemoryProcess = {
  pid: number;
  parentPid: number;
  residentBytes: number;
  privateBytes: number | null;
  role?: string;
};
export type MemorySample = {
  time: number;
  complete: boolean;
  totalBytes: number;
  growthBytes: number;
  processes: MemoryProcess[];
};
export type MemoryState = {
  limitBytes: number;
  resumeBytes: number;
  locked: boolean;
  phase: "monitoring" | "logging" | "repairing" | "blocked" | "log-error";
  sample: MemorySample | null;
  monitorAvailable: boolean;
  attempts: number;
  logFile: string | null;
  actions: string[];
  message: string;
};
export type MemoryIncident = {
  version: 1;
  time: number;
  limitBytes: number;
  resumeBytes: number;
  before: MemorySample;
  recent: MemorySample[];
  diagnostics: unknown;
  findings: string[];
  actions?: string[];
  after?: MemorySample;
};
type Ports = {
  pause(): Promise<void>;
  diagnostics(): Promise<unknown>;
  writeLog(incident: MemoryIncident): Promise<string>;
  repair(): Promise<string[]>;
  changed(state: MemoryState): void;
  settled?(logFile: string, after: MemorySample, actions: string[]): void;
  now?: () => number;
};

/** Always enabled, independent of optional self-care. No manuscript mutations. */
export class MemoryGuard {
  private state: MemoryState = {
    limitBytes: MEMORY_LIMIT_BYTES,
    resumeBytes: MEMORY_RESUME_BYTES,
    locked: false,
    phase: "monitoring",
    sample: null,
    monitorAvailable: false,
    attempts: 0,
    logFile: null,
    actions: [],
    message: "アプリ全体を1秒間隔で監視しています",
  };
  private recent: MemorySample[] = [];
  private task?: Promise<void>;
  private stopped = false;
  private healthySamples = 0;
  private repairedAt = Infinity;
  private lastAttempt = -Infinity;
  private firstSample?: MemorySample;
  private now: () => number;
  constructor(private ports: Ports) {
    this.now = ports.now || Date.now;
  }
  getState(): MemoryState {
    return structuredClone(this.state);
  }
  isLocked(): boolean {
    return this.state.locked;
  }
  stop() {
    this.stopped = true;
  }
  unavailable() {
    this.state.monitorAvailable = false;
    this.healthySamples = 0;
    this.state.message = this.state.locked
      ? "メモリを再計測できないため入力停止を維持しています"
      : "アプリ全体のメモリを計測できません。監視を再接続しています";
    this.publish();
  }
  accept(sample: MemorySample) {
    if (this.stopped) return;
    // Never use out-of-order/partial/invalid data to release the input lock.
    if (this.state.sample && sample.time <= this.state.sample.time) return;
    if (!Number.isSafeInteger(sample.totalBytes) || sample.totalBytes < 0) {
      this.unavailable();
      return;
    }
    this.state.sample = structuredClone(sample);
    this.state.monitorAvailable = sample.complete;
    this.recent = [...this.recent.slice(-9), structuredClone(sample)];
    if (sample.totalBytes >= MEMORY_LIMIT_BYTES && !this.state.locked) {
      this.state.locked = true;
      this.firstSample = structuredClone(sample);
      this.state.attempts = 0;
      this.healthySamples = 0;
      this.state.phase = "logging";
      this.state.message =
        "4GB上限に達しました。入力を停止して原因ログを保存します";
      this.publish();
      void this.run();
      return;
    }
    if (this.state.locked && !this.task && this.state.phase === "blocked") {
      if (
        sample.complete &&
        sample.time > this.repairedAt &&
        sample.totalBytes <= MEMORY_RESUME_BYTES
      ) {
        this.healthySamples++;
        if (this.healthySamples >= 2) {
          try {
            if (this.state.logFile)
              this.ports.settled?.(
                this.state.logFile,
                sample,
                this.state.actions,
              );
          } catch {
            this.state.actions.push("再計測結果のログ追記は未確認");
          }
          this.state.locked = false;
          this.state.phase = "monitoring";
          this.state.message =
            "使用量が3.5GiB以下に戻ったことを確認し、入力を再開しました";
        }
      } else this.healthySamples = 0;
      if (
        this.state.locked &&
        this.state.attempts < 3 &&
        this.now() - this.lastAttempt >= 5000
      )
        void this.run();
    }
    this.publish();
  }
  retry(): Promise<void> {
    if (!this.state.locked || this.stopped) return Promise.resolve();
    return this.run();
  }
  private run(): Promise<void> {
    if (this.task) return this.task;
    this.task = Promise.resolve()
      .then(() => this.cycle())
      .finally(() => {
        this.task = undefined;
      });
    return this.task;
  }
  private async cycle() {
    if (this.stopped || !this.state.sample) return;
    const before = structuredClone(this.firstSample || this.state.sample);
    this.firstSample = undefined;
    const recent = this.recent.map((s) => ({
      ...structuredClone(s),
      processes: s.processes.slice(0, 16),
    }));
    this.lastAttempt = this.now();
    this.state.attempts++;
    this.state.logFile = null;
    this.state.actions = [];
    this.state.phase = "logging";
    this.healthySamples = 0;
    this.publish();
    try {
      await this.ports.pause();
      if (this.stopped) return;
      let diagnostics: unknown;
      try {
        diagnostics = await this.ports.diagnostics();
      } catch {
        diagnostics = { rendererReport: "unavailable" };
      }
      const incident: MemoryIncident = {
        version: 1,
        time: this.now(),
        limitBytes: MEMORY_LIMIT_BYTES,
        resumeBytes: MEMORY_RESUME_BYTES,
        before,
        recent,
        diagnostics,
        findings: before.processes
          .slice()
          .sort((a, b) => b.residentBytes - a.residentBytes)
          .slice(0, 5)
          .map(
            (p) =>
              `${p.role || "child"}: PID ${p.pid}, resident ${p.residentBytes} bytes`,
          ),
      };
      // A durable diagnostic must exist before any cleanup or process cancellation.
      this.state.logFile = await this.ports.writeLog(incident);
      if (this.stopped) return;
      this.state.phase = "repairing";
      this.state.message =
        "原因ログを保存しました。処理を停止し、未使用メモリを整理しています";
      this.publish();
      this.state.actions = await this.ports.repair();
      this.repairedAt = this.now();
      this.state.phase = "blocked";
      this.state.message =
        "入力停止中です。3.5GiB以下の連続した再計測を待っています";
    } catch {
      // Do not pretend success or expose arbitrary exception text/body to logs.
      this.state.phase = this.state.logFile ? "blocked" : "log-error";
      this.state.message = this.state.logFile
        ? "整理を完了できませんでした。入力を止めたまま再点検してください"
        : "原因ログを保存できませんでした。入力を止めたまま空き容量と権限を確認してください";
      this.repairedAt = Infinity;
    }
    this.publish();
  }
  private publish() {
    if (!this.stopped) this.ports.changed(this.getState());
  }
}
