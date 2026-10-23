import { test } from "node:test";
import assert from "node:assert/strict";
import {
  normalizeReasoningEffort,
  reasoningEffortSchema,
} from "../dist/reasoning-effort.mjs";
import {
  reasoningOptions,
  resolveReasoningEffort,
  openAIModelOptions,
} from "../dist/reasoning-model.mjs";
import { connectionSchema } from "../dist/library-contract.mjs";
import { chatGPTPayload } from "../dist/chatgpt-bridge.mjs";

test("旧設定は標準を使い、不正な推論値を接続設定で拒否する", () => {
  for (const value of [undefined, null, {}, "ultra", 1]) {
    assert.equal(normalizeReasoningEffort(value), "default");
    assert.equal(reasoningEffortSchema.safeParse(value).success, false);
  }
  assert.equal(normalizeReasoningEffort("high"), "high");
  const connection = { provider: "local", model: "test" };
  assert.deepEqual(connectionSchema.parse(connection), connection);
  assert.equal(
    connectionSchema.parse({ ...connection, reasoning_effort: "high" })
      .reasoning_effort,
    "high",
  );
  assert.throws(() =>
    connectionSchema.parse({ ...connection, reasoning_effort: "ultra" }),
  );
  assert.throws(() => resolveReasoningEffort("local", "test", "ultra"));
  assert.throws(() => resolveReasoningEffort("local", "test", null));
});
test("SDKの対応モデルから選択肢を得て、非対応値は標準に戻す", () => {
  assert.deepEqual(reasoningOptions("mock", "mock"), []);
  assert.deepEqual(reasoningOptions("openai", "gpt-4.1-mini"), []);
  assert.deepEqual(reasoningOptions("openai", "unregistered"), []);
  assert.deepEqual(reasoningOptions("openai", "gpt-6.1-sol"), [
    "low",
    "medium",
    "high",
    "xhigh",
    "max",
  ]);
  assert.deepEqual(reasoningOptions("chatgpt", "gpt-6-astra"), [
    "low",
    "medium",
    "high",
    "xhigh",
    "max",
  ]);
  assert.equal(resolveReasoningEffort("openai", "gpt-4.1-mini", "high"), "off");
  assert.equal(resolveReasoningEffort("openai", "gpt-5", "xhigh"), "off");
  assert.equal(resolveReasoningEffort("chatgpt", "gpt-6-astra", "max"), "max");
  assert.equal(resolveReasoningEffort("local", "custom", "high"), "high");
  assert.equal(resolveReasoningEffort("local", "custom", undefined), "off");
});
test("ChatGPTへの変換で推論指定を維持する", () => {
  const body = chatGPTPayload(
    { model: "account-model", input: [], reasoning: { effort: "high" } },
    "account-model",
  );
  assert.deepEqual(body.reasoning, { effort: "high" });
});

test("OpenAIの候補一覧は実行時と同じSDK登録を使い、表示側の変更が能力情報を変えない", () => {
  const options = openAIModelOptions();
  assert.ok(options.length > 0);
  assert.equal(new Set(options.map((item) => item.id)).size, options.length);
  for (const option of options) {
    assert.equal(typeof option.id, "string");
    assert.equal(typeof option.name, "string");
    assert.equal(
      option.reasoning,
      reasoningOptions("openai", option.id).length > 0,
    );
    assert.deepEqual(Object.keys(option).sort(), ["id", "name", "reasoning"]);
  }
  const original = structuredClone(options);
  options[0].id = "modified-by-display";
  options[0].reasoning = !options[0].reasoning;
  options.push({ id: "unregistered", name: "invalid", reasoning: true });
  assert.deepEqual(openAIModelOptions(), original);
});

test("ChatGPTの認識済みモデル系列の別名でも、SDKの最小・最大推論設定を維持する", () => {
  for (const family of ["gpt-6.1-sol", "gpt-6-astra"]) {
    const alias = `${family}-2026-10-01`;
    assert.deepEqual(
      reasoningOptions("chatgpt", alias),
      reasoningOptions("chatgpt", family),
    );
    assert.equal(reasoningOptions("chatgpt", alias).includes("off"), false);
    assert.equal(reasoningOptions("chatgpt", alias).includes("minimal"), false);
    assert.equal(resolveReasoningEffort("chatgpt", alias, "max"), "max");
    assert.equal(resolveReasoningEffort("chatgpt", alias, "xhigh"), "xhigh");
  }
  // A similar but unrelated model name must not inherit this capability map.
  assert.deepEqual(reasoningOptions("chatgpt", "gpt-6.1-solar"), [
    "off",
    "minimal",
    "low",
    "medium",
    "high",
  ]);
});
