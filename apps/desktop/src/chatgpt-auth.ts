import { z } from "zod";

// Main-only port. The official DevKit owns identity validation and credentials.
export interface ChatGPTConnector {
  restore(signal: AbortSignal): Promise<unknown>;
  signIn(
    signal: AbortSignal,
    options?: { newProfile?: boolean; reconsent?: boolean },
  ): Promise<unknown>;
  select?(profileId: string, signal: AbortSignal): Promise<unknown>;
  signOut(signal: AbortSignal): Promise<void>;
}

const accountSchema = z.object({
  id: z.string().min(1).max(256),
  email: z.string().email().max(320).nullable(),
});
const sessionSchema = z
  .object({
    connected: z.boolean(),
    sharing: z.boolean(),
    account: accountSchema.nullable(),
  })
  .refine((value) => !value.connected || value.account !== null);
type Session = z.infer<typeof sessionSchema>;

export class ChatGPTAuthError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(`${code}: ${message}`);
  }
}

export class ChatGPTAuth {
  private session: Session | null = null;
  private controller?: AbortController;
  private generation = 0;
  private busy = false;

  constructor(
    private readonly connector?: ChatGPTConnector,
    private readonly timeoutMs = 120_000,
  ) {
    if (!Number.isFinite(timeoutMs) || timeoutMs < 1)
      throw new Error("Invalid authentication timeout");
  }

  status() {
    const connected = this.session?.connected === true;
    return {
      prepared: true,
      connectorInstalled: !!this.connector,
      busy: this.busy,
      connected,
      planUsageEnabled: connected && this.session?.sharing === true,
      account:
        connected && this.session?.account
          ? { id: this.session.account.id, email: this.session.account.email }
          : null,
    };
  }

  cancel() {
    this.generation++;
    this.controller?.abort(
      new ChatGPTAuthError("CANCELLED", "認証を中止しました"),
    );
    this.controller = undefined;
    this.busy = false;
    return this.status();
  }

  async restore() {
    if (!this.connector) return this.status();
    return this.run((signal) => this.connector!.restore(signal));
  }

  async signIn(options?: { newProfile?: boolean; reconsent?: boolean }) {
    return this.run((signal) => this.connector!.signIn(signal, options));
  }

  async select(profileId: string) {
    return this.run((signal) => this.connector!.select!(profileId, signal));
  }

  async signOut() {
    this.cancel();
    // Stop considering the account connected even if remote revocation fails.
    this.session = null;
    if (!this.connector) return this.status();
    return this.run(async (signal) => {
      await this.connector!.signOut(signal);
      return { connected: false, sharing: false, account: null };
    });
  }

  private async run(request: (signal: AbortSignal) => Promise<unknown>) {
    if (!this.connector)
      throw new ChatGPTAuthError(
        "AUTH_NOT_CONFIGURED",
        "Sign in with ChatGPTの接続部は未導入です",
      );
    if (this.busy) throw new ChatGPTAuthError("BUSY", "認証処理が進行中です");
    const generation = ++this.generation;
    const controller = new AbortController();
    this.controller = controller;
    this.busy = true;
    const timeout = setTimeout(
      () =>
        controller.abort(
          new ChatGPTAuthError("TIMEOUT", "認証が時間切れになりました"),
        ),
      this.timeoutMs,
    );
    let onAbort!: () => void;
    const cancelled = new Promise<never>((_, reject) => {
      onAbort = () => reject(controller.signal.reason);
      controller.signal.addEventListener("abort", onAbort, { once: true });
    });
    try {
      const work = Promise.resolve()
        .then(() => {
          controller.signal.throwIfAborted();
          return request(controller.signal);
        })
        .catch(() => {
          if (controller.signal.aborted) throw controller.signal.reason;
          throw new ChatGPTAuthError("AUTH", "ChatGPTの認証処理に失敗しました");
        });
      const result = await Promise.race([work, cancelled]);
      if (controller.signal.aborted || generation !== this.generation)
        throw new ChatGPTAuthError("CANCELLED", "認証を中止しました");
      const validated = sessionSchema.safeParse(result);
      if (!validated.success)
        throw new ChatGPTAuthError(
          "AUTH_SESSION",
          "認証状態を確認できませんでした",
        );
      // Zod strips unknown fields; status projects only account metadata.
      this.session = validated.data;
      this.busy = false;
      return this.status();
    } catch (error) {
      if (error instanceof ChatGPTAuthError) throw error;
      // Provider errors may contain callback URLs/tokens; do not expose them.
      throw new ChatGPTAuthError("AUTH", "ChatGPTの認証処理に失敗しました");
    } finally {
      clearTimeout(timeout);
      controller.signal.removeEventListener("abort", onAbort);
      if (generation === this.generation) {
        this.controller = undefined;
        this.busy = false;
      }
    }
  }
}
