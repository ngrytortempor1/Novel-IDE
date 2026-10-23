import test from "node:test";
import assert from "node:assert/strict";
import { defaultAIConnection, normalizeAIConnection, localEndpoint } from "../dist/ai-connection-settings.mjs";

test("接続設定はプロバイダーごとのモデルを保持し、資格情報や未知の項目を保存対象にしない", () => {
  const input = { provider: "local", models: { ...defaultAIConnection().models, local: "local-model", openai: "gpt-6.1-sol" }, endpoint: "http://127.0.0.1:1234/v1", key: "not-persisted", token: "not-persisted" };
  assert.deepEqual(normalizeAIConnection(input), { provider: input.provider, models: input.models, endpoint: input.endpoint });
  for (const value of [undefined, null, [], "invalid", { provider: "unknown" }])
    assert.deepEqual(normalizeAIConnection(value), defaultAIConnection());
  assert.equal(normalizeAIConnection({ models: { local: "bad\nmodel" } }).models.local, defaultAIConnection().models.local);
});
test("保存するローカルURLはループバックHTTPだけで、認証情報・クエリ・フラグメントを受け付けない", () => {
  for (const url of ["https://127.0.0.1/v1", "http://remote.example/v1", "http://user:secret@localhost/v1", "http://localhost/v1?key=secret", "http://localhost/v1#secret", "invalid"])
    assert.equal(localEndpoint(url), undefined);
  for (const url of ["http://localhost:11434/v1", "http://127.0.0.1:1234/v1", "http://[::1]:11434/v1"])
    assert.equal(localEndpoint(url), url);
});
