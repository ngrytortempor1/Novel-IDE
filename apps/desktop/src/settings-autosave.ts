/** Serialize workspace settings writes and stop delayed writes at a workspace boundary. */
export class SettingsAutosave<T> {
  private timer: ReturnType<typeof setTimeout> | undefined;
  private paused = true;
  private pending: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly snapshot: () => T,
    private readonly save: (value: T) => Promise<unknown>,
    private readonly failed: (error: unknown) => void,
    private readonly delay = 350,
  ) {}

  suspend() {
    this.paused = true;
    this.cancelTimer();
  }

  resume() {
    this.paused = false;
    this.schedule();
  }

  schedule() {
    this.cancelTimer();
    if (this.paused) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      if (!this.paused) void this.flush().catch(this.failed);
    }, this.delay);
  }

  flush(): Promise<unknown> {
    this.cancelTimer();
    // A failed autosave must not prevent an explicit save/retry at a boundary.
    const work = this.pending.catch(() => {}).then(async () => {
      // Read after earlier writes finish, and include edits made while a slow
      // RPC is running before allowing the caller to switch workspace/close.
      let saved: string;
      do {
        const value = this.snapshot();
        saved = JSON.stringify(value);
        await this.save(value);
      } while (JSON.stringify(this.snapshot()) !== saved);
    });
    this.pending = work;
    return work;
  }

  private cancelTimer() {
    clearTimeout(this.timer);
    this.timer = undefined;
  }
}
