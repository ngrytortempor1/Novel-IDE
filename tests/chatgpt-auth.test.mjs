import { test } from "node:test";
import assert from "node:assert/strict";
import { ChatGPTAuth, ChatGPTAuthError } from "../dist/chatgpt-auth.mjs";

const session = (sharing = false) => ({
  connected: true, sharing,
  account: { id: "profile-a", email: "author@example.com", refresh_token: "SECRET" },
  access_token: "SECRET", id_token: "SECRET", client_id: "private-extra",
});
const connector = (extra = {}) => ({
  restore: async () => session(), signIn: async () => session(true),
  signOut: async () => {}, ...extra,
});

test("未導入では準備状態だけを返し、ログインせず資格情報を受け取らない", async () => {
  const auth = new ChatGPTAuth();
  assert.deepEqual(auth.status(), {
    prepared: true, connectorInstalled: false, busy: false,
    connected: false, planUsageEnabled: false, account: null,
  });
  await assert.rejects(auth.signIn(), /AUTH_NOT_CONFIGURED/);
  assert.deepEqual(await auth.restore(), auth.status());
  assert.equal((await auth.signOut()).connected, false);
});

test("本人確認とプラン利用を区別し、資格情報と未検証の状態を公開しない", async () => {
  const auth = new ChatGPTAuth(connector());
  assert.equal((await auth.restore()).planUsageEnabled, false);
  const result = await auth.signIn();
  assert.equal(result.connected, true);
  assert.equal(result.busy, false);
  assert.equal(result.planUsageEnabled, true);
  assert.equal(JSON.stringify(result).includes("SECRET"), false);
  assert.deepEqual(result.account, { id: "profile-a", email: "author@example.com" });
  for (const invalid of [
    { connected: true, sharing: true, account: null },
    { connected: "true", sharing: true, account: session().account },
  ]) await assert.rejects(new ChatGPTAuth(connector({ signIn: async () => invalid })).signIn(), /AUTH_SESSION/);
  const disconnected = new ChatGPTAuth(connector({ signIn: async () => ({ connected: false, sharing: true, account: null }) }));
  assert.equal((await disconnected.signIn()).planUsageEnabled, false);
});

test("取消後の遅延応答を採用せず、新しい認証へ混ぜない", async () => {
  let resolveOld;
  let calls = 0;
  const auth = new ChatGPTAuth(connector({ signIn: () => ++calls === 1
    ? new Promise(resolve => { resolveOld = resolve; }) : Promise.resolve(session(true)) }));
  const old = auth.signIn();
  await assert.rejects(auth.signIn(), /BUSY/);
  auth.cancel();
  await assert.rejects(old, /CANCELLED/);
  await auth.signIn();
  resolveOld({ connected: false, sharing: false, account: null });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(auth.status().planUsageEnabled, true);
  assert.equal(auth.status().busy, false);
});

test("時間切れは一度停止し、上流の秘密を含む例外を表示しない", async () => {
  let signal;
  const timed = new ChatGPTAuth(connector({ signIn: s => { signal = s; return new Promise(() => {}); } }), 10);
  await assert.rejects(timed.signIn(), /TIMEOUT/);
  assert.equal(signal.aborted, true);
  assert.equal(timed.status().busy, false);
  const failed = new ChatGPTAuth(connector({ signIn: async () => { throw new Error("access_token=SECRET https://callback?code=PRIVATE"); } }));
  await assert.rejects(failed.signIn(), error => error.message.startsWith("AUTH:") && !/SECRET|PRIVATE|callback/.test(error.message));
  const typedFailure = new ChatGPTAuth(connector({ signIn: async () => { throw new ChatGPTAuthError("UPSTREAM", "SECRET"); } }));
  await assert.rejects(typedFailure.signIn(), error => error.message.startsWith("AUTH:") && !error.message.includes("SECRET"));
});

test("失効確認に失敗しても接続を解除し、別の認証情報へ切り替えない", async () => {
  const auth = new ChatGPTAuth(connector({ signOut: async () => { throw new Error("SECRET"); } }));
  await auth.signIn();
  await assert.rejects(auth.signOut(), /AUTH:/);
  assert.equal(auth.status().connected, false);
  assert.equal(auth.status().planUsageEnabled, false);
  assert.equal(auth.status().account, null);
});
