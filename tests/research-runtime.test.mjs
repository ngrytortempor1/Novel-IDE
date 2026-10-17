import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { ResearchRuntime } from "../dist/research-runtime.mjs";

const repo = path.resolve(import.meta.dirname, "..");

test(
  "I08: 子の保存待ちと取消が競合しても子・続きの実行が復活しない",
  { timeout: 45000 },
  async (t) => {
    const f = await fixture(t);
    await f.runtime.configure(f.library.id, config());
    f.admit(false);
    const parent = await f.runtime.enqueue(
      f.library.id,
      "coordinator",
      "取消を検証する親",
    );
    const continuation = await f.runtime.enqueue(
      f.library.id,
      "coordinator",
      "取消を検証する続き",
      { continuation_of: parent.id },
    );
    const persist = f.runtime.persist.bind(f.runtime);
    let entered, release;
    const started = new Promise((r) => (entered = r)),
      gate = new Promise((r) => (release = r));
    f.runtime.persist = async (job) => {
      if (job.task === "保存中の子") {
        entered();
        await gate;
      }
      return persist(job);
    };
    const child = f.runtime.enqueue(f.library.id, "collector", "保存中の子", {
      parent_id: parent.id,
    });
    const rejected = assert.rejects(child, /CANCELLED/);
    await started;
    await f.runtime.cancel(f.library.id, parent.id);
    release();
    await rejected;
    const status = f.runtime.status(f.library.id);
    assert.equal(status.active.length, 0);
    assert.equal(
      status.jobs.find((j) => j.id === continuation.id).state,
      "cancelled",
    );
    assert.equal(
      status.jobs.find((j) => j.task === "保存中の子").state,
      "cancelled",
    );
    await assert.rejects(
      f.runtime.enqueue(f.library.id, "collector", "取消後の子", {
        parent_id: parent.id,
      }),
      /CANCELLED/,
    );
  },
);
const config = (provider = "mock", endpoint) => ({
  enabled: true,
  connection: {
    provider,
    model: provider === "mock" ? "mock" : "synthetic-model",
    ...(endpoint ? { endpoint } : {}),
  },
  model_calls_per_hour: 200,
  searches_per_hour: 60,
});
async function waitFor(read, accept, timeout = 45000) {
  const until = Date.now() + timeout;
  let value;
  while (Date.now() < until) {
    value = await read();
    if (accept(value)) return value;
    await new Promise((resolve) => setTimeout(resolve, 40));
  }
  assert.fail("調査の期限: " + JSON.stringify(value));
}
async function fixture(t, network = {}) {
  const root = fs.mkdtempSync(
    path.join(os.tmpdir(), "novel-research-runtime-"),
  );
  const core = spawn(
    process.env.NOVEL_TEST_CORE ||
      path.join(
        repo,
        "target/release",
        process.platform === "win32" ? "novel-core.exe" : "novel-core",
      ),
    [
      root,
      process.env.NOVEL_TEST_TOOLS ||
        path.join(
          repo,
          process.platform === "win32"
            ? "resources/platforms/win32-x64"
            : "resources",
        ),
    ],
    {
      env: { ...process.env, NOVEL_RPC_TOKEN: "test-token" },
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
    },
  );
  core.stderr.resume();
  const pending = new Map();
  createInterface({ input: core.stdout }).on("line", (line) => {
    const result = JSON.parse(line),
      p = pending.get(result.id);
    if (!p) return;
    pending.delete(result.id);
    result.error
      ? p.reject(Error(result.error.message))
      : p.resolve(result.result);
  });
  const rpc = (method, params = {}, actor = "ui") =>
    new Promise((resolve, reject) => {
      const id = randomUUID();
      pending.set(id, { resolve, reject });
      core.stdin.write(
        JSON.stringify({
          id,
          method,
          params,
          actor,
          token: "test-token",
          api_version: "1.0",
        }) + "\n",
      );
    });
  const events = [],
    pids = new Set(),
    hosts = new Map(),
    bridges = new Set();
  let admitted = true,
    identity,
    credentialsCount = 0;
  const runtime = new ResearchRuntime({
    rpc,
    directory: path.join(repo, "dist"),
    workspace: () => root,
    available: () => admitted,
    emit: (event, data) => {
      events.push({ event, data });
      if (data.library_id)
        for (const a of runtime.status(data.library_id).active)
          if (a.pid) pids.add(a.pid);
      // Track the actual ChildProcess: Windows may reuse a completed PID for
      // another concurrent test. Exit and close belong to this exact child.
      for (const active of runtime.active.values()) {
        const child = active.host;
        if (!hosts.has(child))
          hosts.set(
            child,
            new Promise((resolve) => {
              if (child.exitCode !== null || child.signalCode !== null) {
                if (
                  child.stdout?.closed &&
                  child.stderr?.closed &&
                  child.stdin?.closed
                )
                  return resolve();
              }
              child.once("close", resolve);
            }),
          );
      }
    },
    credentials: async (_connection, ensure) => {
      ensure();
      credentialsCount++;
      const bridge = {
        closed: false,
        close() {
          this.closed = true;
        },
      };
      bridges.add(bridge);
      return { key: "synthetic-key", bridge, contextIdentity: identity };
    },
    network: {
      fetch: async () => {
        throw Error("予期しない取得");
      },
      search: async () => {
        throw Error("予期しない検索");
      },
      ...network,
    },
  });
  t.after(async () => {
    await runtime.shutdown();
    core.kill();
    if (core.exitCode === null && core.signalCode === null)
      await once(core, "exit");
    assert.deepEqual(new Set([...hosts.keys()].map((host) => host.pid)), pids);
    for (const [host, closed] of hosts) {
      let timer;
      try {
        await Promise.race([
          closed,
          new Promise((_, reject) => {
            timer = setTimeout(
              () => reject(Error(`子Host ${host.pid} のcloseを確認できません`)),
              3000,
            );
          }),
        ]);
      } finally {
        clearTimeout(timer);
      }
      assert.ok(
        host.exitCode !== null || host.signalCode !== null,
        `子Host ${host.pid} が終了していません`,
      );
    }
    for (const bridge of bridges) assert.equal(bridge.closed, true);
    fs.rmSync(root, { recursive: true, force: true });
  });
  const library = await rpc("library.create", {
    name: "人工原作の資料庫",
    theme: "甲・港・人工世界",
  });
  await runtime.load();
  return {
    root,
    rpc,
    library,
    runtime,
    events,
    pids,
    credentialsCount: () => credentialsCount,
    identity: (value) => {
      identity = value;
    },
    admit: (value) => {
      admitted = value;
    },
  };
}

test(
  "実Pi SDK: 親から二体へ委譲し、原資料を整理・点検して別Hostの親へ成果を返す",
  { timeout: 65000 },
  async (t) => {
    const f = await fixture(t);
    const source = await f.rpc("library.ingest", {
      library_id: f.library.id,
      id: randomUUID(),
      title: "甲と港",
      source_kind: "official",
      content: "人工原作で甲は港に住む。𠮷😀",
      url: "https://example.org/canon",
    });
    await f.runtime.configure(f.library.id, config());
    const parent = await f.runtime.start(
      f.library.id,
      "甲と港を調べて整理する",
    );
    const children = await waitFor(
      () => f.runtime.status(f.library.id),
      (s) =>
        s.jobs.find((j) => j.id === parent.id)?.state === "done" &&
        s.jobs.filter(
          (j) => j.parent_id === parent.id && j.role === "collector",
        ).length === 2,
    );
    assert.equal(children.jobs.find((j) => j.id === parent.id).state, "done");
    const completed = await waitFor(
      () => f.runtime.status(f.library.id),
      (s) => s.jobs.some((j) => j.continuation_of === parent.id),
    );
    assert.equal(
      completed.jobs.filter(
        (j) =>
          j.parent_id === parent.id &&
          j.role === "collector" &&
          j.state === "done",
      ).length,
      2,
    );
    const notes = await f.rpc("library.catalog", { library_id: f.library.id });
    assert.equal(notes.notes.length, 1);
    const note = await f.rpc("library.note.read", {
      library_id: f.library.id,
      note_id: notes.notes[0].id,
    });
    assert.deepEqual(note.data.sources, [source.id]);
    assert.equal(note.data.content, "人工原作で甲は港に住む。𠮷😀");
    assert.ok(f.pids.size >= 6, "親・収集・整理・点検は独立したHost");
    const checkpoints = await f.rpc(
      "library.state.list",
      { library_id: f.library.id, key: "checkpoint" },
      "main",
    );
    assert.ok(checkpoints.length >= 6);
    assert.equal(
      new Set(checkpoints.map((c) => c.checkpoint.id)).size,
      checkpoints.length,
    );
    assert.ok(checkpoints.every((c) => c.checkpoint.profile === "research"));
    const collectorJobs = f.runtime
      .status(f.library.id)
      .jobs.filter((j) => j.role === "collector" && j.state === "done");
    assert.equal(new Set(collectorJobs.map((j) => j.work_area)).size, 2);
    for (const job of collectorJobs) {
      assert.equal(job.run_limits.durationMs, 120000);
      const manifest = JSON.parse(
        fs.readFileSync(
          path.join(
            f.root,
            "libraries",
            f.library.id,
            job.work_area,
            "artifacts.json",
          ),
          "utf8",
        ),
      );
      assert.equal(manifest.job_id, job.id);
      assert.equal(manifest.library_id, f.library.id);
    }
    await f.runtime.pause(f.library.id);
    const usage = await f.rpc("research.quota.read", {}, "main");
    assert.equal(
      new Set(usage.data.entries.map((e) => e.id)).size,
      usage.data.entries.length,
    );
    assert.ok(usage.data.entries.every((e) => e.count >= 0 && e.count <= 10));
  },
);

function answer(
  res,
  call,
  content = "人工資料の整理を完了。未調査事項は残る。",
) {
  const delta = call
    ? {
        tool_calls: [
          {
            index: 0,
            id: "call-" + randomUUID(),
            type: "function",
            function: { name: call.name, arguments: JSON.stringify(call.args) },
          },
        ],
      }
    : { content };
  const base = {
    id: randomUUID(),
    object: "chat.completion.chunk",
    created: 1,
    model: "synthetic-model",
  };
  res.writeHead(200, { "Content-Type": "text/event-stream" });
  res.end(
    `data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: { role: "assistant", ...delta }, finish_reason: null }] })}\n\ndata: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: {}, finish_reason: call ? "tool_calls" : "stop" }] })}\n\ndata: [DONE]\n\n`,
  );
}
async function provider(t, handle) {
  const requests = [];
  const server = http.createServer((req, res) => {
    let text = "";
    req.on("data", (c) => (text += c));
    req.on("end", () => {
      const body = JSON.parse(text);
      requests.push(body);
      try {
        handle(body, res);
      } catch (e) {
        res.writeHead(500);
        res.end(String(e));
      }
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  return { requests, endpoint: `http://127.0.0.1:${server.address().port}/v1` };
}

test(
  "親Piは自分の子だけを中止でき、別の親のジョブは変更しない",
  { timeout: 65000 },
  async (t) => {
    let foreignId;
    const trace = [];
    const model = await provider(t, (body, res) => {
      const names = new Set(body.tools.map((t) => t.function.name));
      if (!names.has("subagent")) return; // Keep delegated children running until cancelled.
      assert.ok(names.has("subagent_cancel"));
      const calls = new Map(
        body.messages
          .flatMap((m) => m.tool_calls || [])
          .map((c) => [c.id, c.function.name]),
      );
      const results = body.messages
        .filter((m) => m.role === "tool")
        .map((m) => {
          let data;
          try {
            data = JSON.parse(m.content);
          } catch {
            data = { error: m.content };
          }
          return { name: calls.get(m.tool_call_id), data };
        });
      trace.push(results);
      const started = results.find((r) => r.name === "subagent");
      const cancelled = results.filter((r) => r.name === "subagent_cancel");
      let call;
      if (!started)
        call = {
          name: "subagent",
          args: {
            mode: "parallel",
            tasks: [
              { role: "collector", task: "人工の人物調査" },
              { role: "collector", task: "人工の舞台調査" },
            ],
          },
        };
      else if (!cancelled.length)
        call = { name: "subagent_cancel", args: { job_id: foreignId } };
      else if (cancelled.length === 1)
        call = {
          name: "subagent_cancel",
          args: { job_id: started.data.jobs[0].id },
        };
      answer(res, call);
    });
    const f = await fixture(t);
    const foreign = await f.runtime.enqueue(
      f.library.id,
      "verifier",
      "別の親の完了済み点検",
      { state: "done", handoff_complete: true },
    );
    foreignId = foreign.id;
    await f.runtime.configure(f.library.id, config("local", model.endpoint));
    const parent = await f.runtime.start(
      f.library.id,
      "子を中止する人工の依頼",
    );
    const status = await waitFor(
      () => f.runtime.status(f.library.id),
      (s) => s.jobs.find((j) => j.id === parent.id)?.state === "done",
    );
    const results = trace.at(-1).filter((r) => r.name === "subagent_cancel");
    assert.match(JSON.stringify(results[0].data), /PERMISSION/);
    assert.equal(results[1].data.state, "cancelled");
    assert.equal(status.jobs.find((j) => j.id === foreignId).state, "done");
    assert.equal(
      status.jobs.filter(
        (j) => j.parent_id === parent.id && j.state === "cancelled",
      ).length,
      1,
    );
    assert.equal(
      status.jobs.filter(
        (j) =>
          j.parent_id === parent.id && ["queued", "running"].includes(j.state),
      ).length,
      1,
    );
    await f.runtime.cancel(f.library.id, parent.id);
  },
);

test(
  "実Pi SDKと固定検索: 連鎖・出典取得・読取前の書込拒否・親の成果引継ぎ",
  { timeout: 65000 },
  async (t) => {
    let source,
      noteRevision = "";
    const trace = [],
      searches = [],
      fetches = [];
    const model = await provider(t, (body, res) => {
      const names = new Set(body.tools?.map((t) => t.function.name));
      const role = names.has("subagent")
        ? "coordinator"
        : names.has("search_web")
          ? "collector"
          : names.has("write_note")
            ? "librarian"
            : "verifier";
      const calls = new Map();
      for (const m of body.messages)
        if (m.tool_calls)
          for (const c of m.tool_calls) calls.set(c.id, c.function.name);
      const results = body.messages
        .filter((m) => m.role === "tool")
        .map((m) => {
          let data;
          try {
            data = JSON.parse(m.content);
          } catch {
            data = { error: m.content };
          }
          return { name: calls.get(m.tool_call_id), data };
        });
      const seen = (name) => results.filter((r) => r.name === name);
      trace.push({ role, results, body });
      let call;
      if (!seen("list_materials").length)
        call = { name: "list_materials", args: { query: "" } };
      else if (role === "coordinator" && !seen("subagent").length)
        call = {
          name: "subagent",
          args: {
            mode: "chain",
            tasks: [
              { role: "collector", task: "固定資料を取得" },
              { role: "librarian", task: "固定資料の整理" },
              { role: "verifier", task: "固定資料の点検" },
            ],
          },
        };
      else if (role === "collector" && !seen("search_web").length)
        call = { name: "search_web", args: { query: "人工原作 甲 港" } };
      else if (role === "collector" && !seen("fetch_source").length)
        call = {
          name: "fetch_source",
          args: {
            url: "https://example.org/artificial",
            source_kind: "official",
          },
        };
      else if (role === "librarian") {
        source = seen("list_materials")[0].data.sources[0];
        const catalogNote = seen("list_materials")[0].data.notes[0];
        const noteId = catalogNote?.id || source.id;
        if (catalogNote && !seen("read_note").length)
          call = { name: "read_note", args: { note_id: noteId } };
        else if (!seen("write_note").length)
          call = {
            name: "write_note",
            args: {
              note_id: noteId,
              revision: seen("read_note")[0]?.data.revision || "",
              title: "甲の住む港",
              content: "甲は人工の港に住む。",
              folder: "人物/甲",
              tags: ["甲", "港"],
              nature: "statement",
              sources: [source.id],
              links: [],
            },
          };
        else if (!seen("read_source").length)
          call = { name: "read_source", args: { source_id: source.id } };
        else if (seen("write_note").length === 1)
          call = {
            name: "write_note",
            args: {
              note_id: noteId,
              revision: seen("read_note")[0]?.data.revision || "",
              title: "甲の住む港",
              content: "甲は人工の港に住む。",
              folder: "人物/甲",
              tags: ["甲", "港"],
              nature: "statement",
              sources: [source.id],
              links: [],
            },
          };
      }
      answer(res, call);
    });
    const f = await fixture(t, {
      search: async (query) => {
        searches.push(query);
        return {
          query,
          results: [
            {
              title: "人工原作",
              url: "https://example.org/artificial",
              snippet: "甲の情報",
            },
          ],
          kind: "search_snippets_not_evidence",
        };
      },
      fetch: async (url) => {
        fetches.push(url);
        return {
          url,
          title: "人工原作の公式資料",
          content: "甲は人工の港に住む。",
        };
      },
    });
    await f.runtime.configure(f.library.id, config("local", model.endpoint));
    const parent = await f.runtime.start(f.library.id, "人工原作の港を調査");
    const state = await waitFor(
      () => f.runtime.status(f.library.id),
      (s) => s.jobs.some((j) => j.continuation_of === parent.id),
      55000,
    );
    await f.runtime.pause(f.library.id);
    const grouped = state.jobs
      .filter((j) => j.parent_id === parent.id && j.group_id)
      .sort((a, b) => a.created_at - b.created_at);
    assert.equal(grouped.length, 3);
    assert.deepEqual(grouped[1].dependencies, [grouped[0].id]);
    assert.deepEqual(grouped[2].dependencies, [grouped[1].id]);
    assert.ok(
      trace.some((x) =>
        x.results.some((r) => JSON.stringify(r.data).includes("EVIDENCE")),
      ),
      "出典未読の書き込みを拒否",
    );
    assert.equal(searches.length, 1, "同じ検索は資料庫で共有");
    assert.equal(fetches.length, 1, "同じ取得は資料庫で共有");
    const catalog = await f.rpc("library.catalog", {
      library_id: f.library.id,
    });
    assert.equal(catalog.notes.length, 1);
    assert.equal(catalog.sources.length, 1);
    const saved = await f.rpc("library.note.read", {
      library_id: f.library.id,
      note_id: catalog.notes[0].id,
    });
    noteRevision = saved.revision;
    assert.deepEqual(saved.data.sources, [source.id]);
    assert.match(saved.data.path, /^notes\/人物\/甲\//);
    assert.match(noteRevision, /^[a-f0-9]{64}$/);
    assert.ok(
      model.requests.every(
        (r) => !JSON.stringify(r).includes("秘密の原稿本文"),
      ),
    );
    assert.ok(
      state.jobs.find((j) => j.id === parent.id).delivered_children.length >= 3,
    );
  },
);

test(
  "共有利用枠・中止・保存からの再開で二重起動と子の残留を防ぐ",
  { timeout: 30000 },
  async (t) => {
    const model = await provider(t, () => {});
    const f = await fixture(t);
    const second = await f.rpc("library.create", {
      name: "別の資料庫",
      theme: "別世界",
    });
    const cfg = {
      ...config("local", model.endpoint),
      model_calls_per_hour: 10,
    };
    await f.runtime.configure(f.library.id, cfg);
    await f.runtime.configure(second.id, cfg);
    const first = await f.runtime.enqueue(
      f.library.id,
      "collector",
      "停止する人工調査",
    );
    const dependent = await f.runtime.enqueue(
      f.library.id,
      "verifier",
      "連鎖の後続",
      { parent_id: first.id, dependencies: [first.id] },
    );
    await f.runtime.enqueue(second.id, "collector", "共有枠を待つ人工調査");
    await waitFor(
      () => [f.runtime.status(f.library.id), f.runtime.status(second.id)],
      (s) =>
        s[0].active.length === 1 &&
        s[1].jobs.some((j) => j.state === "waiting"),
    );
    await waitFor(
      () => model.requests.length,
      (n) => n === 1,
    );
    await f.runtime.cancel(f.library.id, first.id);
    const stopped = f.runtime.status(f.library.id);
    assert.equal(stopped.active.length, 0);
    assert.equal(
      stopped.jobs.find((j) => j.id === dependent.id).state,
      "cancelled",
    );
    await f.runtime.shutdown();
    const before = await f.rpc("research.quota.read", {}, "main");
    assert.equal(
      before.data.entries.reduce((sum, e) => sum + e.count, 0),
      10,
    );
    await f.runtime.load();
    const after = await f.rpc("research.quota.read", {}, "main");
    assert.deepEqual(after.data, before.data);
    assert.equal(
      f.runtime.status(f.library.id).jobs.find((j) => j.id === first.id).state,
      "cancelled",
    );
    assert.equal(model.requests.length, 1);
  },
);

test(
  "検索未設定は待機へ移し、再起動・接続の復旧後に同じジョブから取得する",
  { timeout: 35000 },
  async (t) => {
    let connected = false,
      searched = 0;
    const model = await provider(t, (body, res) => {
      const collector = body.tools.some(
        (t) => t.function.name === "search_web",
      );
      const calls = body.messages.flatMap((m) => m.tool_calls || []);
      const name = calls.some((c) => c.function.name === "fetch_source")
        ? ""
        : calls.some((c) => c.function.name === "search_web")
          ? "fetch_source"
          : "search_web";
      answer(
        res,
        collector && name
          ? {
              name,
              args:
                name === "search_web"
                  ? { query: "人工原作 甲 港" }
                  : {
                      url: "https://example.org/recovered",
                      source_kind: "official",
                    },
            }
          : undefined,
      );
    });
    const f = await fixture(t, {
      search: async (query) => {
        if (!connected)
          throw Error("SEARCH_NOT_CONFIGURED: 検索接続を設定してください");
        searched++;
        return {
          query,
          results: [
            {
              url: "https://example.org/recovered",
              title: "復旧した資料",
              snippet: "甲の港",
            },
          ],
        };
      },
      fetch: async (url) => ({
        url,
        title: "復旧した資料",
        content: "取得した人工資料",
      }),
    });
    await f.runtime.configure(f.library.id, config("local", model.endpoint));
    const jobs = await Promise.all(
      Array.from({ length: 8 }, () =>
        f.runtime.enqueue(f.library.id, "collector", "人工資料の復旧確認"),
      ),
    );
    assert.equal(
      new Set(jobs.map((j) => j.id)).size,
      1,
      "並行する同じ依頼は一件へ集約",
    );
    const job = jobs[0];
    await waitFor(
      () => f.runtime.status(f.library.id),
      (s) => s.jobs.find((j) => j.id === job.id)?.state === "waiting",
    );
    assert.equal(
      (await f.rpc("library.catalog", { library_id: f.library.id })).sources
        .length,
      0,
    );
    await f.runtime.shutdown();
    await f.runtime.load();
    assert.match(
      f.runtime.status(f.library.id).jobs.find((j) => j.id === job.id).error,
      /SEARCH_NOT_CONFIGURED/,
    );
    connected = true;
    await f.runtime.resume(f.library.id, job.id);
    await waitFor(
      () => f.runtime.status(f.library.id),
      (s) => s.jobs.find((j) => j.id === job.id)?.state === "done",
    );
    await f.runtime.configure(f.library.id, {
      ...config("local", model.endpoint),
      enabled: false,
    });
    const catalog = await f.rpc("library.catalog", {
      library_id: f.library.id,
    });
    assert.equal(catalog.sources.length, 1);
    assert.equal(searched, 1);
    assert.equal(
      f.runtime.status(f.library.id).jobs.filter((j) => j.id === job.id).length,
      1,
    );
    const quota = await f.rpc("research.quota.read", {}, "main");
    assert.equal(
      quota.data.entries
        .filter((e) => e.kind === "search")
        .reduce((n, e) => n + e.count, 0),
      1,
      "未設定時には検索APIを呼んだと記録しない",
    );
  },
);

test("保存を契機とする調査はまとめ、原稿本文を調査キューへ渡さない", async (t) => {
  const f = await fixture(t);
  f.admit(false);
  const project = await f.rpc("project.create", { name: "人工短編" });
  const node = await f.rpc("node.create", {
    project_id: project.id,
    title: "甲と港",
    kind: "scene",
    content: "検索へ送らない秘密の原稿本文",
  });
  const b = await f.rpc("world_branch.get", { project_id: project.id });
  await f.rpc("world_branch.save", {
    project_id: project.id,
    revision: b.revision,
    data: {
      schema_version: 1,
      library_id: f.library.id,
      mode: "original",
      boundary: "",
      premises: [],
      parent: null,
    },
  });
  await f.runtime.configure(f.library.id, config());
  await f.runtime.manuscriptSaved(project.id, node.id, "a".repeat(64));
  for (let i = 0; i < 8; i++)
    await f.runtime.manuscriptSaved(project.id, node.id, String(i).repeat(64));
  const jobs = f.runtime.status(f.library.id).jobs;
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].priority, 1);
  assert.match(jobs[0].task, /甲と港/);
  assert.doesNotMatch(JSON.stringify(jobs), /秘密の原稿本文/);
  assert.equal(f.credentialsCount(), 0);
  const second = await f.rpc("library.create", {
    name: "別資料庫",
    theme: "別",
  });
  await f.runtime.configure(second.id, {
    ...config(),
    model_calls_per_hour: 20,
    searches_per_hour: 12,
  });
  assert.equal(
    f.runtime.status(f.library.id).config.model_calls_per_hour,
    20,
    "上限はワークスペース全体へ適用",
  );
  assert.equal((await f.runtime.usage()).limits.searches_per_hour, 12);
});

test("親の進捗取得は担当する子の参照だけを容量内で返し、資料本文を複製しない", async (t) => {
  const f = await fixture(t);
  f.admit(false);
  await f.runtime.configure(f.library.id, { ...config(), enabled: false });
  const parent = await f.runtime.enqueue(
    f.library.id,
    "coordinator",
    "人工の親",
  );
  for (let i = 0; i < 35; i++) {
    const child = await f.runtime.enqueue(
      f.library.id,
      "librarian",
      `人工の整理 ${i}`,
      { parent_id: parent.id },
    );
    Object.assign(child, {
      summary: "長い人工要約".repeat(1000),
      results: [
        {
          method: "library.note.write",
          data: {
            id: randomUUID(),
            content: "本文を進捗に複製しない".repeat(3000),
            revision: "a".repeat(64),
          },
        },
      ],
    });
  }
  const foreign = await f.runtime.enqueue(
    f.library.id,
    "collector",
    "別の親の担当",
  );
  const result = await f.runtime.tool({ job: parent }, "subagent.status", {});
  assert.ok(result.jobs.length > 0);
  assert.ok(result.omitted > 0);
  assert.ok(Buffer.byteLength(JSON.stringify(result)) < 12000);
  assert.ok(!result.jobs.some((j) => j.id === foreign.id));
  assert.ok(!JSON.stringify(result).includes("本文を進捗に複製しない"));
  assert.ok(
    result.jobs.some((j) =>
      j.results?.some((r) => r.revision === "a".repeat(64)),
    ),
  );
});

test("調査用索引は日本語の大きな分類も容量内でページ化し、全IDへ到達できる", async (t) => {
  const f = await fixture(t);
  f.admit(false);
  await f.runtime.configure(f.library.id, { ...config(), enabled: false });
  const parent = await f.runtime.enqueue(
    f.library.id,
    "coordinator",
    "索引の人工検証",
  );
  const ids = [];
  for (let i = 0; i < 15; i++) {
    const id = randomUUID();
    ids.push(id);
    await f.rpc("library.note.write", {
      library_id: f.library.id,
      note_id: id,
      revision: "",
      title: `人工資料 ${i}`,
      content: "索引では全文と区別する人工本文。".repeat(50),
      folder: "人工分類",
      tags: Array.from(
        { length: 32 },
        (_, n) => `${n}${"大きな分類".repeat(7)}`,
      ),
      nature: "original",
      sources: [],
      links: [],
    });
  }
  // Exercise the read-only tool's pagination independently of Host lifetime.
  const ensure = f.runtime.ensure;
  f.runtime.ensure = () => {};
  const seen = [];
  try {
    let offset = 0;
    for (let page = 0; page < 20; page++) {
      const result = await f.runtime.tool({ job: parent }, "library.catalog", {
        offset,
      });
      assert.ok(Buffer.byteLength(JSON.stringify(result)) < 10000);
      assert.ok(
        result.notes.every(
          (n) => n.excerpt.length <= 120 && n.tags.length <= 8,
        ),
      );
      seen.push(...result.notes.map((n) => n.id));
      if (result.next_offset === null) break;
      assert.ok(result.next_offset > offset);
      offset = result.next_offset;
    }
  } finally {
    f.runtime.ensure = ensure;
  }
  assert.deepEqual([...new Set(seen)].sort(), ids.sort());
});

test("壊れたジョブの再開は拒否し、保存内容を上書きせず保持する", async (t) => {
  const f = await fixture(t);
  f.admit(false);
  await f.runtime.configure(f.library.id, config());
  const job = await f.runtime.enqueue(f.library.id, "collector", "人工の調査");
  await f.runtime.shutdown();
  const saved = await f.rpc(
    "library.state.read",
    { library_id: f.library.id, key: "job", id: job.id },
    "main",
  );
  const invalid = { ...saved.data, role: "shell", state: "running" };
  await f.rpc(
    "library.state.write",
    {
      library_id: f.library.id,
      key: "job",
      id: job.id,
      data: invalid,
      revision: saved.revision,
    },
    "main",
  );
  await assert.rejects(f.runtime.load(), /SCHEMA/);
  const retained = await f.rpc(
    "library.state.read",
    { library_id: f.library.id, key: "job", id: job.id },
    "main",
  );
  assert.deepEqual(retained.data, invalid);
  assert.equal(f.credentialsCount(), 0);
  await assert.rejects(
    f.runtime.load(),
    /SCHEMA/,
    "再度の読込でも不正な記録を実行しない",
  );
});

test(
  "長期調査の完了履歴を退避して、依存先・成果物・チェックポイントを保持する",
  { timeout: 60000 },
  async (t) => {
    const f = await fixture(t);
    f.admit(false);
    await f.runtime.configure(f.library.id, { ...config(), enabled: false });
    await f.runtime.shutdown();
    const rows = [];
    const base = Date.now() - 1000000;
    for (let i = 0; i < 900; i++) {
      const job = {
        schema_version: 1,
        id: randomUUID(),
        library_id: f.library.id,
        role: "collector",
        task: `人工の完了済み調査 ${i}`,
        state: "done",
        priority: 3,
        dependencies: [],
        created_at: base + i * 1000,
        updated_at: base + i * 1000,
        attempts: 1,
        turns: 2,
        tools: 1,
        summary: `人工資料 ${i} を確認した記録`,
        results: [
          { method: "library.source.read", data: { id: randomUUID() } },
        ],
      };
      await f.rpc(
        "library.state.write",
        {
          library_id: f.library.id,
          key: "job",
          id: job.id,
          revision: "",
          data: job,
        },
        "main",
      );
      rows.push(job);
    }
    const checkpoint = { checkpoint: { proof: "退避する会話の人工記録" } };
    await f.rpc(
      "library.state.write",
      {
        library_id: f.library.id,
        key: "checkpoint",
        id: rows[5].id,
        revision: "",
        data: checkpoint,
      },
      "main",
    );
    await f.runtime.load();
    const queued = await f.runtime.enqueue(
      f.library.id,
      "verifier",
      "古い依存先を使う次の調査",
      { dependencies: [rows[0].id] },
    );
    const live = await f.rpc(
      "library.state.list",
      { library_id: f.library.id, key: "job" },
      "main",
    );
    assert.equal(live.length, 601);
    assert.ok(live.some((j) => j.id === rows[0].id));
    const first = await f.runtime.history(f.library.id),
      second = await f.runtime.history(f.library.id, 50);
    assert.equal(first.total, 300);
    assert.equal(first.items.length, 50);
    assert.equal(second.items.length, 50);
    assert.equal(
      new Set([...first.items, ...second.items].map((j) => j.id)).size,
      100,
    );
    const folder = path.join(f.root, "libraries", f.library.id, ".state");
    assert.deepEqual(
      JSON.parse(
        fs.readFileSync(
          path.join(folder, "archive-jobs", rows[5].id + ".json"),
        ),
      ),
      rows[5],
    );
    assert.equal(
      JSON.parse(
        fs.readFileSync(
          path.join(folder, "archive-checkpoints", rows[5].id + ".json"),
        ),
      ).checkpoint.proof,
      checkpoint.checkpoint.proof,
    );
    assert.equal(
      fs.existsSync(path.join(folder, "checkpoint", rows[5].id + ".json")),
      false,
    );
    await f.runtime.shutdown();
    await f.runtime.load();
    assert.deepEqual(
      f.runtime.status(f.library.id).jobs.find((j) => j.id === queued.id)
        .dependencies,
      [rows[0].id],
    );
    assert.equal(f.credentialsCount(), 0);
  },
);

test("完了保存後の中断から整理と親の継続を復旧し、翌日以降の再送でも重複しない", async (t) => {
  const f = await fixture(t);
  f.admit(false);
  await f.runtime.configure(f.library.id, { ...config(), enabled: false });
  const collector = await f.runtime.enqueue(
    f.library.id,
    "collector",
    "人工資料を収集する",
  );
  const parent = await f.runtime.enqueue(
    f.library.id,
    "coordinator",
    "点検結果を待つ親",
  );
  const verifier = await f.runtime.enqueue(
    f.library.id,
    "verifier",
    "完了済みの人工点検",
    { parent_id: parent.id },
  );
  await f.runtime.shutdown();
  const update = async (id, edit) => {
    const params = { library_id: f.library.id, key: "job", id };
    const saved = await f.rpc("library.state.read", params, "main");
    edit(saved.data);
    await f.rpc(
      "library.state.write",
      { ...params, revision: saved.revision, data: saved.data },
      "main",
    );
  };
  for (const job of [collector, parent, verifier])
    await update(job.id, (data) => {
      data.state = "done";
      data.handoff_complete = false;
    });
  await f.runtime.load();
  const first = f.runtime.status(f.library.id).jobs;
  const organized = first.filter(
    (j) => j.role === "librarian" && j.dependencies.includes(collector.id),
  );
  const continued = first.filter((j) => j.continuation_of === parent.id);
  assert.equal(organized.length, 1);
  assert.equal(continued.length, 1);
  assert.ok(
    first
      .filter((j) => [collector.id, parent.id, verifier.id].includes(j.id))
      .every((j) => j.handoff_complete),
  );
  await f.runtime.shutdown();
  for (const job of [collector, parent])
    await update(job.id, (data) => {
      data.handoff_complete = false;
      data.delivered_children = [];
    });
  for (const job of [...organized, ...continued])
    await update(job.id, (data) => {
      data.created_at = Date.now() - 172800000;
    });
  await f.runtime.load();
  const second = f.runtime.status(f.library.id).jobs;
  assert.equal(second.length, first.length);
  assert.equal(second.filter((j) => j.continuation_of === parent.id).length, 1);
  assert.deepEqual(second.find((j) => j.id === parent.id).delivered_children, [
    verifier.id,
  ]);
  assert.equal(f.credentialsCount(), 0, "完了した収集をモデルへ再実行しない");
});

test(
  "実行枠で止まった親を子の待機中に再起動せず、子の完了で続きを予約する",
  { timeout: 15000 },
  async (t) => {
    const f = await fixture(t);
    f.admit(false);
    await f.runtime.configure(f.library.id, config());
    const parent = await f.runtime.enqueue(
      f.library.id,
      "coordinator",
      "実行枠で止まった人工の親",
    );
    const child = await f.runtime.enqueue(
      f.library.id,
      "verifier",
      "再開待ちの人工の子",
      { parent_id: parent.id },
    );
    await f.runtime.shutdown();
    const update = async (id, edit) => {
      const params = { library_id: f.library.id, key: "job", id };
      const saved = await f.rpc("library.state.read", params, "main");
      edit(saved.data);
      await f.rpc(
        "library.state.write",
        { ...params, revision: saved.revision, data: saved.data },
        "main",
      );
    };
    await update(parent.id, (j) => {
      j.state = "waiting";
      j.retry_at = 0;
      j.error = "BUDGET: モデル呼出し回数の上限です";
    });
    await update(child.id, (j) => {
      j.state = "waiting";
      j.retry_at = Date.now() + 3600000;
    });
    f.admit(true);
    await f.runtime.load();
    await new Promise((resolve) => setTimeout(resolve, 3500));
    assert.equal(
      f.credentialsCount(),
      0,
      "子の待機中に親のモデル呼出しを消費しない",
    );
    await f.runtime.configure(f.library.id, { ...config(), enabled: false });
    await f.runtime.shutdown();
    await update(child.id, (j) => {
      j.state = "done";
      j.handoff_complete = false;
    });
    await f.runtime.load();
    assert.equal(
      f.runtime.status(f.library.id).jobs.find((j) => j.id === parent.id).state,
      "paused",
      "著者が一時停止した親は自動で再開しない",
    );
    await f.runtime.configure(f.library.id, config());
    await waitFor(
      () => f.runtime.status(f.library.id),
      (s) =>
        s.jobs.find((j) => j.id === parent.id)?.state === "done" &&
        s.jobs.some((j) => j.continuation_of === parent.id),
      5000,
    );
    await f.runtime.configure(f.library.id, { ...config(), enabled: false });
    const status = f.runtime.status(f.library.id);
    const completed = status.jobs.find((j) => j.id === parent.id);
    assert.equal(completed.state, "done");
    assert.match(completed.error, /BUDGET/);
    assert.match(completed.summary, /アプリによる引継ぎ/);
    assert.equal(
      status.jobs.filter((j) => j.continuation_of === parent.id).length,
      1,
    );
    assert.equal(f.credentialsCount(), 0);
  },
);

test(
  "接続アカウント変更後は保存済みの旧会話を新しい接続へ渡さない",
  { timeout: 65000 },
  async (t) => {
    const f = await fixture(t);
    f.identity("synthetic-account-A");
    await f.runtime.configure(f.library.id, config());
    const job = await f.runtime.enqueue(
      f.library.id,
      "verifier",
      "人工資料の出典を点検する",
    );
    await waitFor(
      () => f.runtime.status(f.library.id),
      (s) => s.jobs.find((j) => j.id === job.id)?.state === "done",
    );
    await f.runtime.configure(f.library.id, { ...config(), enabled: false });
    await f.runtime.shutdown();
    const params = { library_id: f.library.id, id: job.id };
    const prior = await f.rpc(
      "library.state.read",
      { ...params, key: "checkpoint" },
      "main",
    );
    const oldKey = prior.data.checkpoint.context_key;
    const marker = "旧接続の非公開メモ・別接続へ引き継がない";
    prior.data.checkpoint.messages
      .at(-1)
      .content.push({ type: "text", text: marker });
    await f.rpc(
      "library.state.write",
      {
        ...params,
        key: "checkpoint",
        data: prior.data,
        revision: prior.revision,
      },
      "main",
    );
    const saved = await f.rpc(
      "library.state.read",
      { ...params, key: "job" },
      "main",
    );
    saved.data.state = "paused";
    await f.rpc(
      "library.state.write",
      { ...params, key: "job", data: saved.data, revision: saved.revision },
      "main",
    );
    f.identity("synthetic-account-B");
    await f.runtime.load();
    await f.runtime.configure(f.library.id, config());
    await f.runtime.resume(f.library.id, job.id);
    await waitFor(
      () => f.runtime.status(f.library.id),
      (s) => s.jobs.find((j) => j.id === job.id)?.state === "done",
    );
    await f.runtime.configure(f.library.id, { ...config(), enabled: false });
    const next = await f.rpc(
      "library.state.read",
      { ...params, key: "checkpoint" },
      "main",
    );
    assert.notEqual(next.data.checkpoint.context_key, oldKey);
    assert.equal(next.data.checkpoint.profile, "research");
    assert.equal(
      JSON.stringify(next.data.checkpoint.messages).includes(marker),
      false,
    );
  },
);

test(
  "並行する同じ検索・取得を共有し、再起動後も保存済み結果を使う",
  { timeout: 65000 },
  async (t) => {
    let searches = 0,
      fetches = 0;
    const model = await provider(t, (body, res) => {
      const names = new Set(body.tools.map((t) => t.function.name));
      const calls = body.messages
        .flatMap((m) => m.tool_calls || [])
        .map((c) => c.function.name);
      let call;
      if (names.has("subagent") && !calls.includes("subagent"))
        call = {
          name: "subagent",
          args: {
            mode: "parallel",
            tasks: [
              { role: "collector", task: "甲の暮らし" },
              { role: "collector", task: "港の風景" },
            ],
          },
        };
      else if (names.has("search_web") && !calls.includes("search_web"))
        call = { name: "search_web", args: { query: "人工原作 甲 港" } };
      else if (names.has("fetch_source") && !calls.includes("fetch_source"))
        call = {
          name: "fetch_source",
          args: { url: "https://example.org/shared", source_kind: "official" },
        };
      answer(res, call);
    });
    const f = await fixture(t, {
      search: async (query) => {
        searches++;
        await new Promise((r) => setTimeout(r, 500));
        return {
          query,
          results: [
            {
              url: "https://example.org/shared",
              title: "共有する人工資料",
              snippet: "甲の情報",
            },
          ],
        };
      },
      fetch: async (url) => {
        fetches++;
        await new Promise((r) => setTimeout(r, 500));
        return { url, title: "共有する人工資料", content: "甲は港に住む。" };
      },
    });
    const cfg = config("local", model.endpoint);
    await f.runtime.configure(f.library.id, cfg);
    const parent = await f.runtime.start(
      f.library.id,
      "人物と舞台を並列で調べる",
    );
    await waitFor(
      () => f.runtime.status(f.library.id),
      (s) =>
        s.jobs.filter(
          (j) =>
            j.parent_id === parent.id &&
            j.role === "collector" &&
            j.state === "done",
        ).length === 2,
    );
    await f.runtime.configure(f.library.id, { ...cfg, enabled: false });
    await f.runtime.shutdown();
    assert.equal(searches, 1);
    assert.equal(fetches, 1);
    await f.runtime.load();
    const next = await f.runtime.enqueue(
      f.library.id,
      "collector",
      "再起動後の別の調査依頼",
    );
    await f.runtime.configure(f.library.id, cfg);
    await waitFor(
      () => f.runtime.status(f.library.id),
      (s) => s.jobs.find((j) => j.id === next.id)?.state === "done",
    );
    await f.runtime.configure(f.library.id, { ...cfg, enabled: false });
    assert.equal(searches, 1);
    assert.equal(fetches, 1);
    assert.equal(
      (await f.rpc("library.catalog", { library_id: f.library.id })).sources
        .length,
      1,
    );
    assert.equal((await f.runtime.usage()).web_searches, 1);
  },
);
