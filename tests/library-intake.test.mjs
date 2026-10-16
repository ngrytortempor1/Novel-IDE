import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { LibraryIntake } from "../dist/library-intake.mjs";
import { libraryImportText } from "../dist/research-import.mjs";

const repo = path.resolve(import.meta.dirname, "..");
async function fixture(t, fetch) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "novel-intake-"));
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
      windowsHide: true,
      env: { ...process.env, NOVEL_RPC_TOKEN: "test-token" },
      stdio: ["pipe", "pipe", "pipe"],
    },
  );
  core.stderr.resume();
  const pending = new Map();
  createInterface({ input: core.stdout }).on("line", (line) => {
    const r = JSON.parse(line),
      p = pending.get(r.id);
    if (!p) return;
    pending.delete(r.id);
    r.error ? p.reject(Error(r.error.message)) : p.resolve(r.result);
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
  let owner = {};
  const instances = [];
  const create = () => {
    const intake = new LibraryIntake({
      rpc,
      owner: () => owner,
      available: () => true,
      network: { fetch },
      importText: libraryImportText,
      changed: () => {},
      ingested: () => {},
    });
    instances.push(intake);
    return intake;
  };
  t.after(async () => {
    for (const intake of instances) intake.stop();
    core.kill();
    if (core.exitCode === null && core.signalCode === null)
      await once(core, "exit");
    fs.rmSync(root, { recursive: true, force: true });
  });
  const library = await rpc("library.create", {
    name: "人工原作の投入箱",
    theme: "港",
  });
  return {
    root,
    rpc,
    library,
    create,
    replaceOwner: () => {
      owner = {};
    },
  };
}
const urlRequest = {
  kind: "url",
  title: "人工の原資料",
  url: "https://example.org/canon",
  source_kind: "official",
};

test("投入前の記録・取得失敗・明示再開・完了後の再送を実Coreで確認する", async (t) => {
  let succeeds = false,
    calls = 0;
  const f = await fixture(t, async (url) => {
    calls++;
    if (!succeeds) throw Error("NETWORK: 固定した検索失敗");
    return { url, title: "甲の故郷", content: "甲は人工の港に住む。𠮷😀" };
  });
  const intake = f.create();
  await assert.rejects(intake.create(f.library.id, urlRequest), /NETWORK/);
  let list = await f.rpc("library.inbox.list", {
    library_id: f.library.id,
    state: "unfinished",
  });
  assert.equal(list.items.length, 1);
  assert.equal(list.items[0].state, "failed");
  assert.equal(
    (await f.rpc("library.catalog", { library_id: f.library.id })).sources
      .length,
    0,
  );
  succeeds = true;
  const source = await intake.run(f.library.id, list.items[0].id);
  assert.equal(source.id, list.items[0].id);
  list = await f.rpc("library.inbox.list", {
    library_id: f.library.id,
    state: "done",
  });
  assert.equal(list.items.length, 1);
  await f.create().run(f.library.id, list.items[0].id);
  assert.equal(calls, 2, "完了した取込を取得し直さない");
  assert.equal(
    (
      await f.rpc("library.source.read", {
        library_id: f.library.id,
        source_id: source.id,
      })
    ).content,
    "甲は人工の港に住む。𠮷😀",
  );
});

test("中断した投入を再開し、保存済み原資料を再取得・二重保存しない", async (t) => {
  let calls = 0;
  const f = await fixture(t, async (_url, signal) => {
    calls++;
    return new Promise((_resolve, reject) =>
      signal.addEventListener("abort", () => reject(signal.reason), {
        once: true,
      }),
    );
  });
  const intake = f.create(),
    id = await intake.enqueue(f.library.id, urlRequest);
  const running = intake.run(f.library.id, id);
  while (!calls) await new Promise((resolve) => setTimeout(resolve, 10));
  intake.stop();
  await assert.rejects(running, /CANCELLED/);
  f.replaceOwner();
  const original = await f.rpc("library.ingest", {
    library_id: f.library.id,
    id,
    title: "取得が完了した原資料",
    url: urlRequest.url,
    source_kind: "official",
    content: "再取得では失われる版",
    origin: `inbox:${id}`,
  });
  await f.create().recover();
  assert.equal(calls, 1);
  const record = await f.rpc(
    "library.inbox.get",
    { library_id: f.library.id, id },
    "main",
  );
  assert.equal(record.data.state, "done");
  assert.equal(record.data.source_id, original.id);
  assert.equal(
    (await f.rpc("library.catalog", { library_id: f.library.id })).sources
      .length,
    1,
  );
});

test("投入箱のファイルパスはMainに限定し、現在版と未来形式を保護する", async (t) => {
  const f = await fixture(t, async () => {
    throw Error("取得してはいけない");
  });
  const intake = f.create();
  const file = path.join(f.root, "人工の資料.txt");
  fs.writeFileSync(file, "\uFEFF日本語の手元資料。𠮷😀");
  const id = await intake.enqueue(f.library.id, {
    kind: "file",
    title: "手元資料",
    file_path: file,
    source_kind: "user",
  });
  const list = await f.rpc("library.inbox.list", { library_id: f.library.id });
  assert.equal(list.items[0].file_path, undefined);
  const catalog = await f.rpc("library.catalog", { library_id: f.library.id });
  assert.doesNotMatch(JSON.stringify(catalog), /file_path|novel-intake-/);
  for (const actor of ["ui", "pi"])
    await assert.rejects(
      f.rpc("library.inbox.get", { library_id: f.library.id, id }, actor),
      /PERMISSION/,
    );
  const source = await intake.run(f.library.id, id);
  assert.equal(
    (
      await f.rpc("library.source.read", {
        library_id: f.library.id,
        source_id: source.id,
      })
    ).content,
    "日本語の手元資料。𠮷😀",
  );
  const record = await f.rpc(
    "library.inbox.get",
    { library_id: f.library.id, id },
    "main",
  );
  await assert.rejects(
    f.rpc(
      "library.inbox.put",
      {
        library_id: f.library.id,
        id,
        revision: "",
        data: {
          kind: "file",
          title: "変更",
          file_path: file,
          source_kind: "user",
          state: "pending",
        },
      },
      "main",
    ),
    /CONFLICT/,
  );
  const metadata = path.join(
    f.root,
    "libraries",
    f.library.id,
    "inbox",
    id + ".json",
  );
  fs.writeFileSync(
    metadata,
    JSON.stringify({ ...record.data, schema_version: 99 }),
  );
  await assert.rejects(
    f.rpc("library.inbox.list", { library_id: f.library.id }),
    /VERSION/,
  );
  assert.equal(JSON.parse(fs.readFileSync(metadata)).schema_version, 99);
});

test("TXT・Markdownの取込は容量とUTF-8を検査して元ファイルを保持する", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "novel-intake-text-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, "資料.md");
  fs.writeFileSync(file, "# 人工資料\r\n\r\n日本語𠮷😀");
  assert.equal(await libraryImportText(file), "# 人工資料\r\n\r\n日本語𠮷😀");
  fs.writeFileSync(file, Buffer.from([0xff, 0xfe]));
  await assert.rejects(libraryImportText(file));
  assert.deepEqual(fs.readFileSync(file), Buffer.from([0xff, 0xfe]));
  fs.writeFileSync(file, "x".repeat(1024 * 1024 + 1));
  await assert.rejects(libraryImportText(file), /LIMIT/);
  await assert.rejects(libraryImportText(root), /PATH/);
});
