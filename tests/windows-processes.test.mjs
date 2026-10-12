import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";

const native = process.platform === "win32";
const core = path.resolve(
  process.env.NOVEL_TEST_CORE || "target/release/novel-core.exe",
);
const fixture = path.resolve(
  process.env.NOVEL_TEST_ENGINE || "target/windows-converter.exe",
);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const trace = (message) => {
  if (globalThis.process.env.NOVEL_TEST_TRACE === "1")
    console.error(`[windows-processes] ${message}`);
};
function start(root, tools, env = {}, owner = false) {
  const parent = `import { spawn } from 'node:child_process'; const child=spawn(${JSON.stringify(core)},${JSON.stringify([root, tools])},{windowsHide:true,stdio:'inherit',env:{...process.env,NOVEL_PARENT_PID:String(process.pid)}}); child.on('exit',code=>process.exit(code||0));`;
  const process = spawn(
    owner ? globalThis.process.execPath : core,
    owner ? ["--input-type=module", "-e", parent] : [root, tools],
    {
      windowsHide: true,
      env: {
        ...globalThis.process.env,
        ...env,
        NOVEL_RPC_TOKEN: "windows-tests",
        ...(owner ? { ELECTRON_RUN_AS_NODE: "1" } : {}),
      },
      stdio: ["pipe", "pipe", "pipe"],
    },
  );
  const pending = new Map();
  trace(`started pid=${process.pid}, owner=${owner}`);
  const closed = new Promise((resolve) => process.once("close", resolve));
  let stderr = "";
  process.stderr.on("data", (bytes) => {
    stderr = (stderr + bytes.toString("utf8")).slice(-8192);
  });
  let id = 0;
  createInterface({ input: process.stdout }).on("line", (line) => {
    const message = JSON.parse(line),
      entry = pending.get(message.id);
    if (!entry) return;
    pending.delete(message.id);
    clearTimeout(entry.timer);
    message.error
      ? entry.reject(new Error(message.error.message))
      : entry.resolve(message.result);
  });
  const fail = (error) => {
    for (const entry of pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(error);
    }
    pending.clear();
  };
  process.on("error", fail);
  process.stdin.on("error", fail);
  process.on("exit", (code, signal) => {
    trace(`exited pid=${process.pid}, code=${code}, signal=${signal}`);
    fail(
      new Error(
        `Core exited: code=${code}, signal=${signal}, stderr=${stderr}`,
      ),
    );
  });
  return {
    process,
    rpc(method, params = {}, actor = "ui") {
      return new Promise((resolve, reject) => {
        const key = String(++id);
        const timer = setTimeout(() => {
          pending.delete(key);
          reject(new Error(`RPC timeout: ${method}`));
        }, 15_000);
        pending.set(key, { resolve, reject, timer });
        process.stdin.write(
          JSON.stringify({
            id: key,
            method,
            params,
            token: "windows-tests",
            actor,
            api_version: "1.0",
          }) + "\n",
        );
      });
    },
    async stop() {
      if (process.exitCode === null && process.signalCode === null) {
        process.kill();
      }
      await closed;
      trace(`closed pid=${process.pid}`);
    },
  };
}
async function heartbeat(file) {
  for (let i = 0; i < 100; i++) {
    if (fs.existsSync(file) && fs.statSync(file).size >= 2) return;
    await sleep(50);
  }
  throw new Error("Converter descendant never ran");
}
for (const trigger of ["cancel", "memory-release", "crash", "parent-crash"]) {
  test(
    `Windows Job Object: ${trigger}で変換エンジンと孫プロセスを停止`,
    { skip: !native },
    async () => {
      assert.ok(
        fs.existsSync(fixture),
        "Compile tests/fixtures/windows-converter.c first",
      );
      const root = fs.mkdtempSync(path.join(os.tmpdir(), "日本語 原稿-job-"));
      const tools = path.join(root, "tools");
      fs.mkdirSync(path.join(tools, "bin"), { recursive: true });
      fs.copyFileSync(fixture, path.join(tools, "bin/pandoc.exe"));
      const marker = path.join(root, "heartbeat.txt");
      const client = start(
        path.join(root, "workspace"),
        tools,
        {
          NOVEL_TEST_HEARTBEAT: marker,
        },
        trigger === "parent-crash",
      );
      try {
        const project = await client.rpc("project.create", {
          name: "異常終了から復旧",
        });
        const node = await client.rpc("node.create", {
          project_id: project.id,
          kind: "scene",
          title: "保存成功した原稿",
          content: "　保存済みの日本語。\r\n次の行。",
        });
        const job = await client.rpc("export.submit", {
          project_id: project.id,
          format: "pdf",
          preset: { output_name: "Submission" },
        });
        await heartbeat(marker);
        await assert.rejects(
          client.rpc("export.submit", {
            project_id: project.id,
            format: "pdf",
            preset: { output_name: "submission" },
          }),
          /BUSY/,
        );
        if (trigger === "cancel" || trigger === "memory-release") {
          if (trigger === "memory-release") {
            const result = await client.rpc("runtime.release_memory");
            assert.ok(result.cancelled >= 1);
          } else await client.rpc("export.cancel", { job_id: job.job_id });
          for (let i = 0; i < 100; i++) {
            if (
              (await client.rpc("export.status", { job_id: job.job_id }))
                .state === "cancelled"
            )
              break;
            await sleep(50);
          }
          assert.equal(
            (await client.rpc("export.status", { job_id: job.job_id })).state,
            "cancelled",
          );
          assert.equal(
            (
              await client.rpc("document.read", {
                project_id: project.id,
                node_id: node.id,
              })
            ).content,
            "　保存済みの日本語。\r\n次の行。",
          );
        } else await client.stop();
        await sleep(200);
        const size = fs.statSync(marker).size;
        await sleep(400);
        assert.equal(
          fs.statSync(marker).size,
          size,
          "Descendant kept running after stop",
        );
      } finally {
        await client.stop();
        fs.rmSync(root, { recursive: true, force: true });
      }
    },
  );
}
test(
  "Windows: Converterの大量出力と5件目の並列起動を制限",
  { skip: !native, timeout: 20_000 },
  async () => {
    trace("flood case: begin");
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "日本語 メモリ制限-"));
    const tools = path.join(root, "tools");
    fs.mkdirSync(path.join(tools, "bin"), { recursive: true });
    fs.copyFileSync(fixture, path.join(tools, "bin/pandoc.exe"));
    let client = start(path.join(root, "workspace"), tools, {
      NOVEL_TEST_HEARTBEAT: path.join(root, "heartbeat"),
      NOVEL_TEST_FLOOD: "1",
    });
    try {
      const project = await client.rpc("project.create", {
        name: "メモリ制限",
      });
      const node = await client.rpc("node.create", {
        project_id: project.id,
        kind: "scene",
        title: "本文を保持",
        content: "大量出力でも保存版を保持。",
      });
      const job = await client.rpc("export.submit", {
        project_id: project.id,
        format: "pdf",
        preset: {},
      });
      let status;
      for (let i = 0; i < 200; i++) {
        status = await client.rpc("export.status", { job_id: job.job_id });
        if (status.state === "failed") break;
        await sleep(30);
      }
      assert.equal(status.state, "failed");
      trace("flood case: limit reached");
      assert.match(status.diagnostics.join("\n"), /LIMIT:/);
      assert.equal(
        (
          await client.rpc("document.read", {
            project_id: project.id,
            node_id: node.id,
          })
        ).content,
        "大量出力でも保存版を保持。",
      );
      await client.stop();
      trace("flood case: restart");
      client = start(path.join(root, "workspace"), tools, {
        NOVEL_TEST_HEARTBEAT: path.join(root, "heartbeat"),
      });
      const jobs = [];
      for (let i = 0; i < 4; i++)
        jobs.push(
          await client.rpc("export.submit", {
            project_id: project.id,
            format: "pdf",
            preset: { output_name: `blocked${i}` },
          }),
        );
      await assert.rejects(
        client.rpc("export.submit", {
          project_id: project.id,
          format: "pdf",
          preset: { output_name: "fifth" },
        }),
        /BUSY:/,
      );
      for (const job of jobs)
        await client.rpc("export.cancel", { job_id: job.job_id });
      for (const job of jobs) {
        for (let i = 0; i < 200; i++) {
          if (
            (await client.rpc("export.status", { job_id: job.job_id }))
              .state === "cancelled"
          )
            break;
          await sleep(30);
        }
        assert.equal(
          (await client.rpc("export.status", { job_id: job.job_id })).state,
          "cancelled",
        );
      }
      trace("flood case: parallel jobs cancelled");
    } finally {
      await client.stop();
      trace("flood case: cleanup begin");
      // Windows image mappings and scanner handles can outlive process exit.
      // Keep cleanup bounded without discarding any lifecycle assertion.
      await fs.promises.rm(root, {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 50,
      });
      trace("flood case: cleanup complete");
    }
  },
);
test(
  "Windows: junctionで作品外へ抜ける原稿パスを拒否",
  { skip: !native },
  async (t) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "junction-"));
    const workspace = path.join(root, "workspace");
    const external = path.join(root, "outside");
    fs.mkdirSync(external);
    fs.writeFileSync(path.join(external, "private.md"), "作品外の本文");
    const client = start(workspace, root);
    try {
      const project = await client.rpc("project.create", {
        name: "junction拒否",
      });
      const node = await client.rpc("node.create", {
        project_id: project.id,
        kind: "scene",
        title: "原稿",
        content: "本文",
      });
      const directory = path.join(workspace, "projects", project.id);
      try {
        fs.symlinkSync(
          external,
          path.join(directory, "manuscript/junction"),
          "junction",
        );
      } catch (error) {
        if (process.env.NOVEL_TEST_WINE && error.code === "ENOTSUP") {
          t.skip(
            "Wine filesystem does not implement NTFS junctions; native Windows check remains required",
          );
          return;
        }
        throw error;
      }
      const structureFile = path.join(directory, ".novel/structure.json"),
        structure = JSON.parse(fs.readFileSync(structureFile, "utf8"));
      structure.nodes.find((n) => n.id === node.id).path =
        "manuscript/junction/private.md";
      fs.writeFileSync(structureFile, JSON.stringify(structure));
      await assert.rejects(
        client.rpc("document.read", {
          project_id: project.id,
          node_id: node.id,
        }),
        /PATH/,
      );
      // Do not traverse a junction during cleanup on the test machine.
      fs.unlinkSync(path.join(directory, "manuscript/junction"));
    } finally {
      await client.stop();
      fs.rmSync(root, { recursive: true, force: true });
    }
  },
);

test(
  "Windows: Pi SDK模擬HostがCoreへ提案し、承認前の原稿を維持",
  { skip: !native, timeout: 30_000 },
  async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "日本語-pi-"));
    const client = start(path.join(root, "workspace"), root);
    let host;
    try {
      const project = await client.rpc("project.create", {
        name: "Piの承認",
      });
      const node = await client.rpc("node.create", {
        project_id: project.id,
        kind: "scene",
        title: "原稿",
        content: "　承認前の本文。",
      });
      await client.rpc("ai.grant", {
        project_id: project.id,
        node_ids: [node.id],
      });
      host = spawn(
        process.execPath,
        [path.resolve(process.env.NOVEL_TEST_PI_HOST || "dist/pi-host.mjs")],
        {
          windowsHide: true,
          env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
          stdio: ["pipe", "pipe", "pipe"],
        },
      );
      let proposal,
        errors = "";
      host.stderr.on("data", (b) => {
        errors += b;
      });
      const done = new Promise((resolve, reject) => {
        host.on("error", reject);
        host.on("exit", () => reject(new Error(`Pi Host exited: ${errors}`)));
        createInterface({ input: host.stdout }).on("line", async (line) => {
          try {
            const message = JSON.parse(line);
            if (message.type === "error") reject(new Error(message.message));
            if (message.type === "tool") {
              const result = await client.rpc(
                message.method,
                message.params,
                "pi",
              );
              host.stdin.write(
                JSON.stringify({
                  type: "tool-result",
                  id: message.id,
                  result,
                }) + "\n",
              );
            }
            if (message.type === "proposal") proposal = message.proposal;
            if (message.type === "done") resolve();
          } catch (error) {
            reject(error);
          }
        });
      });
      host.stdin.write(
        JSON.stringify({
          type: "prompt",
          provider: "mock",
          mode: "proofread",
          prompt: "校正を提案",
          project_id: project.id,
          node_ids: [node.id],
        }) + "\n",
      );
      await done;
      assert.ok(proposal?.id);
      assert.equal(
        (
          await client.rpc("document.read", {
            project_id: project.id,
            node_id: node.id,
          })
        ).content,
        "　承認前の本文。",
      );
      await client.rpc("ai.apply", {
        proposal_id: proposal.id,
        approved: true,
        proposal_digest: proposal.digest,
        base_revision: proposal.revision,
      });
      assert.match(
        (
          await client.rpc("document.read", {
            project_id: project.id,
            node_id: node.id,
          })
        ).content,
        /模擬修正提案/,
      );
    } finally {
      host?.kill();
      await client.stop();
      fs.rmSync(root, { recursive: true, force: true });
    }
  },
);
test(
  "Windows: WASM HostのWorkerで日本語JSON ABIを往復",
  { skip: !native, timeout: 10_000 },
  async () => {
    const context = {
      context: { content: "　日本語と結合文字：é。\r\n次の行。" },
      settings: { compact: true },
    };
    const host = spawn(
      process.execPath,
      [
        path.resolve(
          process.env.NOVEL_TEST_PLUGIN_HOST || "dist/plugin-host.cjs",
        ),
        path.resolve(
          process.env.NOVEL_TEST_PLUGIN || "plugins/novel.outline/plugin.wasm",
        ),
        "--input",
      ],
      {
        windowsHide: true,
        env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
        stdio: ["pipe", "pipe", "pipe"],
      },
    );
    try {
      let output = "",
        errors = "";
      host.stdout.on("data", (b) => {
        output += b;
      });
      host.stderr.on("data", (b) => {
        errors += b;
      });
      const ended = new Promise((resolve, reject) => {
        host.on("error", reject);
        host.on("exit", (code) =>
          code === 0 ? resolve() : reject(new Error(errors)),
        );
      });
      host.stdin.end(JSON.stringify(context));
      await ended;
      assert.deepEqual(JSON.parse(output).value, context);
    } finally {
      host.kill();
    }
  },
);
