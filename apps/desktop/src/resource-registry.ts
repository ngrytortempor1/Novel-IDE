/** Resources are released only after disposal acknowledges that they are gone. */
export type Resource = {
  id: string;
  owner: string;
  generation: number;
  estimatedBytes: number;
  lastUsed: number;
  reproducible: boolean;
  pins: Set<string>;
  dispose: () => boolean | Promise<boolean>;
};
export type TrimBudget = {
  reason?: "saved" | "step" | "view-closed";
  maxResources?: number;
  maxDurationMs?: number;
  canContinue?: () => boolean;
  clock?: () => number;
};
export class ResourceRegistry {
  private entries = new Map<string, Resource>();
  private disposing = new Set<Resource>();
  constructor(private maxEntries = 256) {}
  register(resource: Resource) {
    if (this.entries.has(resource.id))
      throw new Error("CONFLICT: 資源IDの重複");
    if (this.entries.size >= this.maxEntries)
      throw new Error("LIMIT: 資源管理の上限");
    if (
      !Number.isSafeInteger(resource.estimatedBytes) ||
      resource.estimatedBytes < 0 ||
      !Number.isFinite(resource.lastUsed)
    )
      throw new Error("SCHEMA: 資源サイズ");
    this.entries.set(resource.id, resource);
  }
  get(id: string, owner: string, generation: number) {
    const resource = this.entries.get(id);
    if (
      !resource ||
      resource.owner !== owner ||
      resource.generation !== generation
    )
      throw new Error("STALE: 資源が無効です");
    return resource;
  }
  touch(id: string, owner: string, generation: number, now = Date.now()) {
    this.get(id, owner, generation).lastUsed = now;
  }
  pin(
    id: string,
    owner: string,
    generation: number,
    reason: string,
    pinned: boolean,
  ) {
    const r = this.get(id, owner, generation);
    if (pinned) r.pins.add(reason);
    else r.pins.delete(reason);
  }
  removed(id: string) {
    this.entries.delete(id);
  }
  async trim(
    now: number,
    idleMs: number,
    targetBytes: number,
    budget: TrimBudget = {},
  ) {
    const maxResources = budget.maxResources ?? Infinity;
    const maxDurationMs = budget.maxDurationMs ?? Infinity;
    if (
      !Number.isFinite(now) ||
      !Number.isFinite(idleMs) ||
      idleMs < 0 ||
      !(targetBytes >= 0) ||
      !(maxResources >= 0) ||
      (maxResources !== Infinity && !Number.isSafeInteger(maxResources)) ||
      !(maxDurationMs >= 0)
    )
      throw new Error("SCHEMA: 整理予算");
    const clock = budget.clock ?? (() => performance.now());
    const started = clock();
    let releasedBytes = 0,
      released = 0,
      attempted = 0;
    const candidates = [...this.entries.values()]
      .filter(
        (r) =>
          r.reproducible &&
          !r.pins.size &&
          !this.disposing.has(r) &&
          now - r.lastUsed >= idleMs,
      )
      .sort((a, b) => a.lastUsed - b.lastUsed || a.id.localeCompare(b.id));
    for (const r of candidates) {
      if (
        releasedBytes >= targetBytes ||
        attempted >= maxResources ||
        clock() - started >= maxDurationMs ||
        budget.canContinue?.() === false
      )
        break;
      // A preceding asynchronous disposal may have yielded to input, a new pin,
      // a fresh read, or a replacement registration with the same ID.
      if (
        this.entries.get(r.id) !== r ||
        !r.reproducible ||
        r.pins.size ||
        this.disposing.has(r) ||
        now - r.lastUsed < idleMs
      )
        continue;
      const generation = r.generation;
      this.disposing.add(r);
      attempted++;
      try {
        if (await r.dispose()) {
          if (
            !this.entries.has(r.id) ||
            (this.entries.get(r.id) === r && r.generation === generation)
          ) {
            if (this.entries.get(r.id) === r) this.removed(r.id);
            released++;
            releasedBytes += r.estimatedBytes;
          }
        }
      } finally {
        this.disposing.delete(r);
      }
    }
    return {
      released,
      releasedEstimatedBytes: releasedBytes,
      remaining: this.entries.size,
      noReclaim: released === 0,
      attempted,
      durationMs: Math.max(0, clock() - started),
    };
  }
  stats() {
    return {
      entries: this.entries.size,
      disposing: this.disposing.size,
      estimatedBytes: [...this.entries.values()].reduce(
        (n, r) => n + r.estimatedBytes,
        0,
      ),
      pinned: [...this.entries.values()].filter((r) => r.pins.size).length,
    };
  }
}
/** The queue itself is bounded. Abort removes a waiter instead of retaining its input. */
export class BoundedGate {
  private active = 0;
  private queue: {
    resolve: (release: () => void) => void;
    reject: (e: Error) => void;
    signal?: AbortSignal;
    abort: () => void;
  }[] = [];
  constructor(
    private concurrency = 1,
    private waitingLimit = 4,
  ) {
    if (concurrency < 1 || waitingLimit < 0) throw new Error("SCHEMA: 処理枠");
  }
  configure(concurrency: number) {
    if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 4)
      throw Error("SCHEMA: 処理枠");
    this.concurrency = concurrency;
    this.drain();
  }
  acquire(signal?: AbortSignal): Promise<() => void> {
    if (signal?.aborted)
      return Promise.reject(new Error("CANCELLED: 中止しました"));
    if (this.active < this.concurrency) {
      this.active++;
      return Promise.resolve(this.release());
    }
    if (this.queue.length >= this.waitingLimit)
      return Promise.reject(new Error("BUSY: 待機処理の上限です"));
    return new Promise((resolve, reject) => {
      const item = {
        resolve,
        reject,
        signal,
        abort: () => {
          const i = this.queue.indexOf(item);
          if (i >= 0) this.queue.splice(i, 1);
          reject(new Error("CANCELLED: 中止しました"));
        },
      };
      signal?.addEventListener("abort", item.abort, { once: true });
      this.queue.push(item);
    });
  }
  private release() {
    let done = false;
    return () => {
      if (done) return;
      done = true;
      this.active--;
      this.drain();
    };
  }
  private drain() {
    while (this.active < this.concurrency && this.queue.length) {
      const next = this.queue.shift()!;
      next.signal?.removeEventListener("abort", next.abort);
      this.active++;
      next.resolve(this.release());
    }
  }
  stats() {
    return { active: this.active, waiting: this.queue.length };
  }
}
