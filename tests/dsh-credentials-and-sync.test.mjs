import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import {
  DshCredentialResolver,
  maskSecretValue,
  parseDotEnv,
  parseDshCredentialsYaml,
} from "../dist/dsh-credentials.mjs";
import {
  ApiProfileRegistry,
  callDshProtocolOnce,
  parseDshCordisYaml,
  parseDshDefaultModel,
} from "../dist/dsh-api-profiles.mjs";

test("parseDshCredentialsYaml と DshCredentialResolver が5段階の優先順位で自動解決する", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dovel-cred-resolver-"));
  const dshHome = path.join(dir, "dsh-home");
  const wsDir = path.join(dir, "ws");
  fs.mkdirSync(dshHome, { recursive: true });
  fs.mkdirSync(wsDir, { recursive: true });

  try {
    fs.writeFileSync(
      path.join(dshHome, ".credentials.yaml"),
      `version: 1
refs:
  MISTRAL_API_KEY: msk-from-dsh-yaml-9999
records:
  llm-pi-ai/customgw:
    kind: api-key
    key: gw-secret-record-7777
`,
      "utf8",
    );
    fs.writeFileSync(path.join(wsDir, ".env"), "OPENAI_API_KEY=sk-ws-env-2222\n", "utf8");
    fs.writeFileSync(path.join(dshHome, ".env"), "GEMINI_API_KEY=gm-dsh-env-3333\nOPENAI_API_KEY=sk-should-lose\n", "utf8");

    const vault = new Map([["ANTHROPIC_API_KEY", "ant-vault-key-1111"]]);
    const resolver = new DshCredentialResolver({
      dshHome,
      getWorkspace: () => wsDir,
      readVaultRef: (ref) => vault.get(ref) || "",
      processEnv: { DEEPSEEK_API_KEY: "ds-proc-env-4444" },
    });

    assert.deepEqual(resolver.resolve("ANTHROPIC_API_KEY"), {
      value: "ant-vault-key-1111",
      source: "novel-vault",
    });
    assert.deepEqual(resolver.resolve("MISTRAL_API_KEY"), {
      value: "msk-from-dsh-yaml-9999",
      source: "dsh-credentials",
    });
    assert.deepEqual(resolver.resolve(undefined, "customgw"), {
      value: "gw-secret-record-7777",
      source: "dsh-credentials",
    });
    assert.deepEqual(resolver.resolve("DEEPSEEK_API_KEY"), {
      value: "ds-proc-env-4444",
      source: "env",
    });
    assert.deepEqual(resolver.resolve("OPENAI_API_KEY"), {
      value: "sk-ws-env-2222",
      source: "workspace-env",
    });
    assert.deepEqual(resolver.resolve("GEMINI_API_KEY"), {
      value: "gm-dsh-env-3333",
      source: "dsh-env",
    });

    const info = resolver.describe("MISTRAL_API_KEY");
    assert.equal(info.configured, true);
    assert.equal(info.source, "dsh-credentials");
    assert.equal(info.masked, maskSecretValue("msk-from-dsh-yaml-9999"));
    assert.equal("value" in info, false);

    // Invalid YAML error must NEVER quote secret content
    assert.throws(
      () => parseDshCredentialsYaml("refs:\n  MISTRAL_API_KEY: [unclosed-secret-token-xyz"),
      (err) => !String(err).includes("unclosed-secret-token-xyz"),
    );

    const envMap = parseDotEnv("export FOO=\"bar-baz\"\n# comment\nBAR=qux # trailing");
    assert.equal(envMap.get("FOO"), "bar-baz");
    assert.equal(envMap.get("BAR"), "qux");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("parseDshCordisYaml / parseDshDefaultModel / syncFromDsh が実DSH設定と GLM-5.3 / DeepSeek V4.1 Flash を自動同期する", () => {
  const realStylePatch = `
- id: llm-pi-ai
  name: "@deepseek-ai/dsh-llm-pi-ai"
  config:
    providers:
      mistral:
        models:
          - id: codestral-latest
            name: Codestral (latest)
            contextWindow: 256000
            maxTokens: 4096
          - id: zai-glm-5-3
            name: GLM-5.3
            contextWindow: 1048576
            maxTokens: 131072
          - id: deepseek-v4-1-flash-1017
            name: deepseek-v4-1-flash-1017
            contextWindow: 1000000
            maxTokens: 256000
            reasoningEfforts:
              off: none
              high: high
        apiKeyEnv: MISTRAL_API_KEY
        reasoning: high
- id: agent-default-model
  name: "@deepseek-ai/dsh-agent-default-model"
  config:
    provider: mistral
    model: deepseek-v4-1-flash-1017
    reasoningEffort: max
`;

  const parsed = parseDshCordisYaml(realStylePatch);
  assert.equal(parsed.length, 3);
  const glm = parsed.find((p) => p.model === "zai-glm-5-3");
  const dsFlash = parsed.find((p) => p.model === "deepseek-v4-1-flash-1017");
  assert.ok(glm);
  assert.equal(glm.api, "mistral-conversations");
  assert.equal(glm.baseUrl, "https://api.mistral.ai");
  assert.equal(glm.apiKeyEnv, "MISTRAL_API_KEY");
  assert.equal(glm.providerRoute, "mistral");

  assert.ok(dsFlash);
  assert.equal(dsFlash.reasoning, true);

  const defModel = parseDshDefaultModel(realStylePatch);
  assert.deepEqual(defModel, {
    provider: "mistral",
    model: "deepseek-v4-1-flash-1017",
    reasoningEffort: "max",
  });

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dovel-dsh-sync-"));
  try {
    const reg = new ApiProfileRegistry(path.join(dir, "api-profiles.json"));
    const manual = reg.save({
      name: "Manual Custom",
      api: "openai-completions",
      baseUrl: "http://127.0.0.1:11434/v1",
      model: "llama3",
      source: "manual",
    });
    // Select empty so sync chooses DSH default if cleared, or verify manual remains intact
    reg.select("");
    const syncRes = reg.syncFromDsh(parsed, defModel);
    assert.equal(syncRes.syncedCount, 3);
    assert.equal(syncRes.state.profiles.some((p) => p.id === manual.id), true);
    assert.equal(syncRes.state.activeId, "dsh:mistral:deepseek-v4-1-flash-1017");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("callDshProtocolOnce が mistral-conversations プロトコルを正しく処理できる", async () => {
  let seenPath = "";
  let seenModel = "";
  const server = http.createServer(async (req, res) => {
    seenPath = req.url || "";
    const chunks = [];
    for await (const c of req) chunks.push(c);
    seenModel = JSON.parse(Buffer.concat(chunks).toString("utf8")).model;
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ choices: [{ message: { content: "ok-mistral-glm53" } }] }));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  try {
    const text = await callDshProtocolOnce(
      {
        id: "m1",
        name: "GLM-5.3",
        api: "mistral-conversations",
        baseUrl: `http://127.0.0.1:${addr.port}`,
        model: "zai-glm-5-3",
      },
      "msk-test",
      "sys",
      "usr",
    );
    assert.equal(seenPath, "/v1/chat/completions");
    assert.equal(seenModel, "zai-glm-5-3");
    assert.equal(text, "ok-mistral-glm53");
  } finally {
    server.close();
  }
});
