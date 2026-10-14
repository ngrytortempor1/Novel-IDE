/** Shared, bounded reservations. Shrinking affects new work and never cancels an active job. */
export class AdmissionLedger {
  private slots = 1;
  private budget = 512 * 1024 ** 2;
  private active = 0;
  private reserved = 0;
  private queue: {
    bytes: number;
    signal?: AbortSignal;
    resolve: (release: () => void) => void;
    reject: (e: Error) => void;
    abort: () => void;
  }[] = [];
  configure(slots: number, budget: number) {
    if (
      !Number.isInteger(slots) ||
      slots < 1 ||
      slots > 4 ||
      !Number.isSafeInteger(budget) ||
      budget < 512 * 1024 ** 2 ||
      budget > 2048 * 1024 ** 2
    )
      throw Error("SCHEMA: 共通の処理枠");
    this.slots = slots;
    this.budget = budget;
    this.drain();
  }
  acquire(bytes: number, signal?: AbortSignal): Promise<() => void> {
    if (!Number.isSafeInteger(bytes) || bytes < 1 || bytes > 512 * 1024 ** 2)
      return Promise.reject(Error("SCHEMA: 処理の予約量"));
    if (signal?.aborted)
      return Promise.reject(Error("CANCELLED: 処理待ちを中止しました"));
    if (
      !this.queue.length &&
      this.active < this.slots &&
      this.reserved + bytes <= this.budget
    )
      return Promise.resolve(this.take(bytes));
    if (this.queue.length >= 4)
      return Promise.reject(Error("BUSY: 処理待ちは4件までです"));
    return new Promise((resolve, reject) => {
      const item = {
        bytes,
        signal,
        resolve,
        reject,
        abort: () => {
          const at = this.queue.indexOf(item);
          if (at >= 0) {
            this.queue.splice(at, 1);
            reject(Error("CANCELLED: 処理待ちを中止しました"));
            this.drain();
          }
        },
      };
      this.queue.push(item);
      signal?.addEventListener("abort", item.abort, { once: true });
    });
  }
  private take(bytes: number) {
    this.active++;
    this.reserved += bytes;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.active--;
      this.reserved -= bytes;
      this.drain();
    };
  }
  private drain() {
    while (
      this.queue.length &&
      this.active < this.slots &&
      this.reserved + this.queue[0].bytes <= this.budget
    ) {
      const next = this.queue.shift()!;
      next.signal?.removeEventListener("abort", next.abort);
      next.resolve(this.take(next.bytes));
    }
  }
  stats() {
    return {
      active: this.active,
      waiting: this.queue.length,
      reserved_bytes: this.reserved,
      slots: this.slots,
      budget_bytes: this.budget,
    };
  }
}
