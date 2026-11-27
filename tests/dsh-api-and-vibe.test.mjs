import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import {
  ApiProfileRegistry,
  DSH_API_PROTOCOLS,
  DSH_PROVIDER_PRESETS,
  callDshProtocolOnce,
  normalizeApiProfile,
  parseDshCordisYaml,
} from "../dist/dsh-api-profiles.mjs";
import {
  HARNESS_PRESETS,
  HarnessRegistry,
  buildCliPromptDocument,
  normalizeHarnessConfig,
  parseCliOutputLine,
  resolveCliArgs,
} from "../dist/harness-registry.mjs";

test("DSH互換4種APIプロトコルと ApiProfileRegistry が非機密保存・検証を正しく行う", () => {
  assert.deepEqual([...DSH_API_PROTOCOLS], [
    "openai-completions",
    "openai-responses",
    "anthropic-messages",
    "google-generative-ai",
    "mistral-conversations",
  ]);
  assert.ok(DSH_PROVIDER_PRESETS.some((p) => p.presetId === "deepseek"));
  assert.ok(DSH_PROVIDER_PRESETS.some((p) => p.presetId === "anthropic"));
  assert.ok(DSH_PROVIDER_PRESETS.some((p) => p.presetId === "google"));

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dovel-dsh-api-"));
  const file = path.join(dir, "api-profiles.json");
  try {
    const reg = new ApiProfileRegistry(file);
    const saved = reg.save({
      name: "DeepSeek V3",
      api: "openai-completions",
      baseUrl: "https://api.deepseek.com/v1/",
      model: "deepseek-chat",
      apiKey: "sk-secret-must-not-be-stored-in-json",
      reasoning: false,
    });
    assert.equal(saved.baseUrl, "https://api.deepseek.com/v1");
    const rawDisk = fs.readFileSync(file, "utf8");
    assert.equal(rawDisk.includes("sk-secret-must-not-be-stored-in-json"), false);

    const claude = reg.save({
      name: "ClaudeGW",
      api: "anthropic-messages",
      baseUrl: "https://api.anthropic.com",
      model: "claude-sonnet-4-20250514",
    });
    reg.select(claude.id);
    assert.equal(reg.getActive()?.id, claude.id);

    const reloaded = new ApiProfileRegistry(file);
    assert.equal(reloaded.getState().profiles.length, 2);
    assert.equal(reloaded.getActive()?.api, "anthropic-messages");

    assert.throws(() =>
      normalizeApiProfile({
        name: "Invalid",
        api: "unknown-proto",
        baseUrl: "https://example.com",
        model: "m",
      }),
    );
    assert.throws(() =>
      normalizeApiProfile({
        name: "EmbeddedCreds",
        api: "openai-completions",
        baseUrl: "https://user:pass@example.com/v1",
        model: "m",
      }),
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("parseDshCordisYaml が cordis.patch.yml 風の設定から非機密モデルだけを抽出する", () => {
  const sampleYaml = `
llm:
  providers:
    mistral-custom:
      api: openai-completions
      baseUrl: https://api.mistral.ai/v1
      apiKey: should-be-ignored
      models:
        - id: devstral-medium-latest
          name: Devstral
          reasoning: false
          contextWindow: 128000
          maxTokens: 8192
    claude-gw:
      api: anthropic-messages
      baseUrl: https://claude.example.com
      model: claude-sonnet-4
`;
  const parsed = parseDshCordisYaml(sampleYaml);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].api, "openai-completions");
  assert.equal(parsed[0].model, "devstral-medium-latest");
  assert.equal("apiKey" in parsed[0], false);
  assert.equal(parsed[1].api, "anthropic-messages");
  assert.equal(parsed[1].model, "claude-sonnet-4");
});

test("callDshProtocolOnce が4つのDSHプロトコルすべてのリクエスト形式・応答を処理できる", async () => {
  const requests = [];
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    requests.push({ url: req.url, headers: req.headers, body });
    res.writeHead(200, { "Content-Type": "application/json" });
    if (req.url === "/v1/chat/completions") {
      res.end(JSON.stringify({ choices: [{ message: { content: "ok-completions" } }] }));
    } else if (req.url === "/v1/responses") {
      res.end(JSON.stringify({ output_text: "ok-responses" }));
    } else if (req.url === "/v1/messages") {
      res.end(JSON.stringify({ content: [{ type: "text", text: "ok-anthropic" }] }));
    } else if (req.url?.includes(":generateContent")) {
      res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: "ok-gemini" }] } }] }));
    } else {
      res.end("{}");
    }
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}/v1`;

  try {
    const r1 = await callDshProtocolOnce(
      { id: "1", name: "C", api: "openai-completions", baseUrl, model: "ds-chat" },
      "key-1",
      "sys",
      "usr",
    );
    assert.equal(r1, "ok-completions");

    const r2 = await callDshProtocolOnce(
      { id: "2", name: "R", api: "openai-responses", baseUrl, model: "gpt-5" },
      "key-2",
      "sys",
      "usr",
    );
    assert.equal(r2, "ok-responses");

    const r3 = await callDshProtocolOnce(
      { id: "3", name: "A", api: "anthropic-messages", baseUrl, model: "claude" },
      "key-3",
      "sys",
      "usr",
    );
    assert.equal(r3, "ok-anthropic");

    const r4 = await callDshProtocolOnce(
      {
        id: "4",
        name: "G",
        api: "google-generative-ai",
        baseUrl: `http://127.0.0.1:${addr.port}/v1beta`,
        model: "gemini-2.5-pro",
      },
      "key-4",
      "sys",
      "usr",
    );
    assert.equal(r4, "ok-gemini");

    assert.equal(requests[0].headers.authorization, "Bearer key-1");
    assert.equal(requests[1].body.instructions, "sys");
    assert.equal(requests[2].headers["x-api-key"], "key-3");
    assert.equal(requests[2].headers["anthropic-version"], "2023-06-01");
    assert.equal(requests[3].headers["x-goog-api-key"], "key-4");
  } finally {
    server.close();
  }
});

test("HarnessRegistry CLI種別・Mistral Vibeプリセット・出力パーサーが動作する", () => {
  const vibePreset = HARNESS_PRESETS.find((p) => p.presetId === "vibe-streaming");
  assert.ok(vibePreset);
  assert.equal(vibePreset.kind, "cli");
  assert.equal(vibePreset.command, "vibe");
  assert.equal(vibePreset.outputMode, "vibe-streaming");

  const norm = normalizeHarnessConfig({
    name: "Mistral Vibe",
    kind: "cli",
    command: "vibe",
    args: ["--prompt-file", "{{prompt_file}}", "--output", "streaming"],
    promptDelivery: "file",
    outputMode: "vibe-streaming",
  });
  assert.equal(norm.kind, "cli");
  assert.equal(norm.promptDelivery, "file");

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dovel-cli-harness-"));
  const file = path.join(dir, "harness-config.json");
  try {
    const reg = new HarnessRegistry(file);
    const saved = reg.save(vibePreset);
    reg.select(saved.id);
    const reloaded = new HarnessRegistry(file);
    assert.equal(reloaded.getActive()?.kind, "cli");
    assert.equal(reloaded.getActive()?.outputMode, "vibe-streaming");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }

  const resolved = resolveCliArgs(vibePreset.args || [], {
    prompt_file: "C:\\tmp\\prompt.md",
    project_dir: "C:\\novel",
  });
  assert.equal(resolved[1], "C:\\tmp\\prompt.md");

  const doc = buildCliPromptDocument({
    prompt: "推敲してください",
    mode: "proofread",
    documents: [{ id: "n1", title: "第一話", content: "雨の夜だった。" }],
  });
  assert.ok(doc.includes("推敲してください"));
  assert.ok(doc.includes("雨の夜だった。"));

  assert.equal(parseCliOutputLine("hello", "text")?.text, "hello\n");
  assert.equal(
    parseCliOutputLine(JSON.stringify({ role: "user", content: "ignored" }), "vibe-streaming"),
    null,
  );
  assert.equal(
    parseCliOutputLine(
      JSON.stringify({ role: "assistant", content: "Vibeの応答" }),
      "vibe-streaming",
    )?.text,
    "Vibeの応答",
  );
  assert.equal(
    parseCliOutputLine(
      JSON.stringify([{ role: "user", content: "x" }, { role: "assistant", content: "JSON配列応答" }]),
      "vibe-streaming",
    )?.text,
    "JSON配列応答",
  );
  assert.equal(
    parseCliOutputLine(
      JSON.stringify({ role: "assistant", tool_calls: [{ id: "1" }] }),
      "vibe-streaming",
    )?.phase,
    "Vibe ツール実行中",
  );
  assert.equal(
    parseCliOutputLine(
      JSON.stringify({ choices: [{ delta: { content: "チャンク" } }] }),
      "json-lines",
    )?.text,
    "チャンク",
  );
});
