import { test } from "node:test";
import assert from "node:assert/strict";
import { PendingRPC } from "../dist/pending-rpc.mjs";

test("要求のUTF-8容量を予約し、成功・失敗・重複応答で一度だけ返却する", async () => {
  const queue = new PendingRPC();
  const a = queue.request("a", "𠮷\n", 1000, () => {});
  const b = queue.request("b", "abc", 1000, () => {});
  const failed = assert.rejects(b, /SCHEMA/);
  assert.equal(queue.size, 2);
  assert.equal(queue.bytes, 8);
  queue.resolve("a", { saved: true });
  queue.resolve("a", "duplicate");
  queue.reject("a", Error("late"));
  assert.deepEqual(await a, { saved: true });
  assert.equal(queue.bytes, 3);
  queue.reject("b", Error("SCHEMA"));
  await failed;
  assert.equal(queue.size, 0);
  assert.equal(queue.bytes, 0);
});

test("件数・一要求・合計容量の境界を維持し、拒否した要求を送信しない", async () => {
  const queue = new PendingRPC({
    requests: 2,
    requestBytes: 5,
    pendingBytes: 8,
  });
  const sent = [];
  const a = queue.request("a", "12345", 1000, (line) => sent.push(line));
  await assert.rejects(
    queue.request("large", "123456", 1000, () => assert.fail()),
    /^Error: LIMIT:/,
  );
  await assert.rejects(
    queue.request("sum", "1234", 1000, () => assert.fail()),
    /データ量/,
  );
  const b = queue.request("b", "123", 1000, (line) => sent.push(line));
  await assert.rejects(
    queue.request("count", "", 1000, () => assert.fail()),
    /処理待ちが多すぎ/,
  );
  assert.deepEqual(sent, ["12345", "123"]);
  queue.resolve("a", 1);
  queue.resolve("b", 2);
  assert.deepEqual(await Promise.all([a, b]), [1, 2]);
  assert.equal(queue.bytes, 0);
});

test("送信例外・期限切れ・Core停止・停止後の遅い応答が予約やタイマーを残さない", async () => {
  const queue = new PendingRPC();
  await assert.rejects(
    queue.request("write", "a", 1000, () => {
      throw Error("PIPE");
    }),
    /PIPE/,
  );
  assert.equal(queue.bytes, 0);
  await assert.rejects(
    queue.request("timeout", "日本", 1, () => {}),
    /TIMEOUT/,
  );
  assert.equal(queue.size, 0);
  assert.equal(queue.bytes, 0);
  const a = queue.request("a", "a", 1000, () => {});
  const b = queue.request("b", "b", 1000, () => {});
  const failed = Promise.all([
    assert.rejects(a, /CORE_STOPPED/),
    assert.rejects(b, /CORE_STOPPED/),
  ]);
  queue.rejectAll(Error("CORE_STOPPED"));
  await failed;
  queue.resolve("a", "late");
  queue.reject("b", Error("late"));
  queue.rejectAll(Error("again"));
  assert.equal(queue.bytes, 0);
  const next = queue.request("next", "new", 1000, () => {});
  queue.resolve("next", "ok");
  assert.equal(await next, "ok");
  assert.equal(queue.bytes, 0);
});

test("送信中の即時応答とID重複でも既存要求を上書きしない", async () => {
  const queue = new PendingRPC();
  const a = queue.request("a", "a", 1000, () => {});
  await assert.rejects(
    queue.request("a", "duplicate", 1000, () => assert.fail()),
    /重複/,
  );
  assert.equal(queue.bytes, 1);
  queue.resolve("a", 1);
  await a;
  assert.equal(
    await queue.request("b", "b", 1000, () => queue.resolve("b", 2)),
    2,
  );
  assert.equal(queue.size, 0);
  assert.equal(queue.bytes, 0);
});
