import {
  createChatGPT,
  type ChatGPTClient,
  type SessionState,
} from "../../../vendor/siwc-local/src/index";
import type { ChatGPTConnector } from "./chatgpt-auth";

export class OfficialChatGPTConnector implements ChatGPTConnector {
  constructor(readonly client: ChatGPTClient) {}
  private snapshot(session: SessionState) {
    return {
      connected: session.status === "connected",
      sharing: session.sharing,
      account: session.profileId
        ? { id: session.profileId, email: session.identity?.email ?? null }
        : null,
    };
  }
  async restore(signal: AbortSignal) {
    signal.throwIfAborted();
    return this.snapshot(await this.client.getSession());
  }
  async signIn(
    signal: AbortSignal,
    options?: { newProfile?: boolean; reconsent?: boolean },
  ) {
    return this.snapshot(await this.client.signIn({ ...options, signal }));
  }
  async select(profileId: string, signal: AbortSignal) {
    signal.throwIfAborted();
    return this.snapshot(await this.client.selectProfile(profileId));
  }
  async signOut(signal: AbortSignal) {
    signal.throwIfAborted();
    await this.client.disconnect();
  }
}
export { createChatGPT };
