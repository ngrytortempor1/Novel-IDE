import test from "node:test";
import assert from "node:assert/strict";
import { DocumentLoader } from "../apps/desktop/src/document-loader.ts";

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
function fixture() {
  const documents = new Map(),
    reads = [],
    installs = [];
  const loader = new DocumentLoader(
    (id) => documents.get(id),
    (pid, id) => {
      const reply = deferred();
      reads.push({ pid, id, ...reply });
      return reply.promise;
    },
    (id, doc) => {
      installs.push(id);
      documents.set(id, doc);
    },
  );
  return { loader, documents, reads, installs };
}

test("overlapping opens share one disk read and keep the subsequently edited buffer", async () => {
  const f = fixture();
  const first = f.loader.load("p", "a"),
    second = f.loader.load("p", "a");
  await Promise.resolve();
  assert.equal(f.reads.length, 1);
  f.reads[0].resolve({ pid: "p", content: "saved", dirty: false });
  await first;
  const dirty = { pid: "p", content: "new unsaved manuscript", dirty: true };
  f.documents.set("a", dirty);
  await second;
  assert.equal(f.documents.get("a"), dirty);
  assert.deepEqual(f.installs, ["a"]);
  assert.equal(await f.loader.load("p", "a"), dirty);
});

test("a buffer installed by recovery while a read is pending takes precedence", async () => {
  const f = fixture();
  const opened = f.loader.load("p", "a");
  await Promise.resolve();
  const recovered = { pid: "p", content: "recovered manuscript", dirty: true };
  f.documents.set("a", recovered);
  f.reads[0].resolve({ pid: "p", content: "old disk text", dirty: false });
  assert.equal(await opened, recovered);
  assert.equal(f.documents.get("a"), recovered);
  assert.deepEqual(f.installs, []);
});

test("workspace reset invalidates an old reply without evicting a newer read", async () => {
  const f = fixture();
  const old = f.loader.load("p", "a");
  const cancelled = assert.rejects(old, /CANCELLED/);
  await Promise.resolve();
  f.loader.reset();
  const current = f.loader.load("p", "a");
  await Promise.resolve();
  f.reads[0].resolve({ pid: "p", content: "previous workspace" });
  await cancelled;
  const joined = f.loader.load("p", "a");
  await Promise.resolve();
  assert.equal(f.reads.length, 2);
  f.reads[1].resolve({ pid: "p", content: "current workspace" });
  await Promise.all([current, joined]);
  assert.equal(f.documents.get("a").content, "current workspace");
  assert.deepEqual(f.installs, ["a"]);
});

test("a failed read can be retried and colliding project IDs never replace each other", async () => {
  const f = fixture();
  const failed = f.loader.load("p", "a");
  const rejection = assert.rejects(failed, /read failed/);
  await Promise.resolve();
  f.reads[0].reject(new Error("read failed"));
  await rejection;
  const retry = f.loader.load("p", "a"),
    other = f.loader.load("q", "a");
  const collision = assert.rejects(other, /別作品/);
  await Promise.resolve();
  assert.equal(f.reads.length, 3);
  f.reads[1].resolve({ pid: "p", content: "first project" });
  await retry;
  f.reads[2].resolve({ pid: "q", content: "second project" });
  await collision;
  await assert.rejects(f.loader.load("q", "a"), /別作品/);
  assert.equal(f.documents.get("a").content, "first project");
});
