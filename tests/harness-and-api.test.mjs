import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  BUILTIN_PI_HARNESS_ID,
  HarnessRegistry,
  normalizeHarnessConfig,
  normalizeHarnessFrame,
} from "../dist/harness-registry.mjs";
import { LocalApiServer } from "../dist/local-api-server.mjs";

test("HarnessRegistry が STDIO / HTTP ハーネスの保存・切替・削除・永続化を正しく行う", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dovel-harness-"));
  const file = path.join(dir, "harness-config.json");
  try {
    const reg = new HarnessRegistry(file);
    assert.equal(reg.getState().activeId, BUILTIN_PI_HARNESS_ID);
    assert.equal(reg.getActive(), null);

    const stdio = reg.save({
      name: "My Node Harness",
      kind: "stdio",
      command: "node",
      args: ["agent.mjs"],
      env: { MY_VAR: "123" },
    });
    assert.equal(stdio.kind, "stdio");
    assert.ok(stdio.id.startsWith("custom:"));

    const httpH = reg.save({
      name: "My Python HTTP",
      kind: "http",
      url: "http://127.0.0.1:8080/dovel",
      headers: { "X-Custom": "abc" },
    });
    assert.equal(httpH.kind, "http");

    reg.select(stdio.id);
    assert.equal(reg.getActive()?.id, stdio.id);

    // Reload from disk
    const reg2 = new HarnessRegistry(file);
    assert.equal(reg2.getState().activeId, stdio.id);
    assert.equal(reg2.getState().harnesses.length, 2);

    // Deleting active resets back to builtin:pi
    const afterDel = reg2.delete(stdio.id);
    assert.equal(afterDel.activeId, BUILTIN_PI_HARNESS_ID);
    assert.equal(afterDel.harnesses.length, 1);

    assert.throws(() =>
      normalizeHarnessConfig({ name: "bad", kind: "http", url: "ftp://example.com" }),
    );
    assert.throws(() =>
      normalizeHarnessConfig({
        name: "bad-auth",
        kind: "http",
        url: "http://user:pass@127.0.0.1:8080/",
      }),
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("normalizeHarnessFrame が最小フレームを PiHarness 互換形式へ補完する", () => {
  const activeRun = {
    id: "run-1",
    generation: 3,
    sessionId: "sess-1",
    profile: "author",
    seq: 4,
  };
  const norm = normalizeHarnessFrame({ type: "delta", text: "こんにちは" }, activeRun);
  assert.equal(norm.type, "text");
  assert.equal(norm.text, "こんにちは");
  assert.equal(norm.run_id, "run-1");
  assert.equal(norm.generation, 3);
  assert.equal(norm.session_id, "sess-1");
  assert.equal(norm.profile, "author");
  assert.equal(norm.seq, 5);
});

test("LocalApiServer が Bearer認証・作品参照・AI実行・ストリーム・提案登録・トークン再生成を処理する", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dovel-api-"));
  const cfg = path.join(dir, "local-api.json");
  const srv = new LocalApiServer(cfg, {
    version: "1.6.1",
    getHarnesses: () => ({ activeId: "builtin:pi", harnesses: [] }),
    getAiStatus: () => ({ busy: false, active_run_id: null }),
    rpc: async (method, params) => {
      if (method === "workspace.list") return [{ id: "p-1", name: "テスト作品" }];
      if (method === "project.structure")
        return { nodes: [{ id: "n-1", kind: "scene", title: "第一話" }] };
      if (method === "document.read")
        return {
          project_id: params?.project_id,
          node_id: params?.node_id,
          revision: "rev-1",
          content: "本文です。",
        };
      if (method === "search.query")
        return { hits: [{ node_id: "n-1", snippet: "本文" }] };
      if (method === "world_branch.context") return { mode: "original", premises: [] };
      if (method === "ai.propose")
        return { id: "prop-1", node_id: params?.node_id, status: "pending" };
      throw new Error(`unexpected rpc ${method}`);
    },
    runAi: async (req, onEvent) => {
      onEvent?.({ type: "text", text: "前半。" });
      onEvent?.({ type: "text", text: `後半(${req.prompt})` });
      return {
        run_id: "run-99",
        session_id: "sess-99",
        text: `前半。後半(${req.prompt})`,
      };
    },
    stopAi: async () => ({ stopped: true }),
  });

  try {
    const status = await srv.configure({ enabled: true, port: 0 });
    assert.equal(status.running, true);
    const { baseUrl, token } = status;

    // 401 without token
    const noAuth = await fetch(`${baseUrl}/v1/health`);
    assert.equal(noAuth.status, 401);

    // 200 with valid Bearer token
    const health = await fetch(`${baseUrl}/v1/health`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(health.status, 200);
    assert.equal((await health.json()).version, "1.6.1");

    const projects = await fetch(`${baseUrl}/v1/projects`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(projects.status, 200);
    assert.equal((await projects.json()).projects[0].id, "p-1");

    const doc = await fetch(`${baseUrl}/v1/projects/p-1/documents/n-1`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(doc.status, 200);
    assert.equal((await doc.json()).content, "本文です。");

    const proposal = await fetch(`${baseUrl}/v1/projects/p-1/proposals`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ node_id: "n-1", patches: [] }),
    });
    assert.equal(proposal.status, 201);
    assert.equal((await proposal.json()).id, "prop-1");

    // Non-streaming AI run
    const aiSync = await fetch(`${baseUrl}/v1/ai/run`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ project_id: "p-1", node_ids: ["n-1"], prompt: "要約" }),
    });
    assert.equal(aiSync.status, 200);
    const aiJson = await aiSync.json();
    assert.equal(aiJson.text, "前半。後半(要約)");

    // Streaming NDJSON AI run
    const aiStream = await fetch(`${baseUrl}/v1/ai/run`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        project_id: "p-1",
        node_ids: ["n-1"],
        prompt: "配信",
        stream: true,
      }),
    });
    assert.equal(aiStream.status, 200);
    const ndjson = (await aiStream.text())
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l));
    assert.equal(ndjson[0].type, "text");
    assert.equal(ndjson.at(-1).type, "result");

    const stopRes = await fetch(`${baseUrl}/v1/ai/stop`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(stopRes.status, 200);

    // Token rotation invalidates previous token
    const rotated = srv.rotateToken();
    const staleRes = await fetch(`${baseUrl}/v1/health`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(staleRes.status, 401);
    const newRes = await fetch(`${baseUrl}/v1/health`, {
      headers: { Authorization: `Bearer ${rotated.token}` },
    });
    assert.equal(newRes.status, 200);
  } finally {
    await srv.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
