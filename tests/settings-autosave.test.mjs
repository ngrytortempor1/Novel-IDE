import test from "node:test";
import assert from "node:assert/strict";
const { SettingsAutosave } = await import(process.env.NOVEL_TEST_SETTINGS_AUTOSAVE || "../dist/settings-autosave.mjs");

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

test("切替前に遅い保存を待ち、旧フォルダーの予約保存を新フォルダーへ送らない", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let root = "old", snapshot = { model: "first", effort: "high" };
  const writes = [], started = deferred(), release = deferred(), newSaved = deferred();
  const autosave = new SettingsAutosave(() => snapshot, async (value) => {
    const destination = root;
    if (!writes.length) { started.resolve(); await release.promise; }
    writes.push({ root: destination, value });
    if (destination === "new") newSaved.resolve();
  }, assert.fail);
  autosave.resume();
  t.mock.timers.tick(350);
  await started.promise;
  snapshot = { model: "last-selection", effort: "max" };
  autosave.schedule();
  autosave.suspend();
  let switched = false;
  const boundary = autosave.flush().then(() => { root = "new"; switched = true; });
  t.mock.timers.tick(1000);
  assert.equal(switched, false);
  release.resolve();
  await boundary;
  assert.equal(writes.at(-1).value.model, "last-selection");
  assert.ok(writes.every((write) => write.root === "old"));
  // A render during initialization must not restart the old timer.
  autosave.schedule();
  t.mock.timers.tick(1000);
  await Promise.resolve();
  assert.ok(writes.every((write) => write.root === "old"));
  snapshot = { model: "new-workspace-model", effort: "low" };
  autosave.resume();
  t.mock.timers.tick(350);
  await newSaved.promise;
  assert.deepEqual(writes.at(-1), { root: "new", value: snapshot });
  autosave.suspend();
});

test("保存RPC中の選択変更も確定してから終了・切替を許す", async () => {
  let snapshot = { effort: "low" };
  const started = deferred(), release = deferred(), writes = [];
  const autosave = new SettingsAutosave(() => snapshot, async (value) => {
    writes.push(value);
    if (writes.length === 1) { started.resolve(); await release.promise; }
  }, assert.fail);
  const closing = autosave.flush();
  await started.promise;
  snapshot = { effort: "max" };
  release.resolve();
  await closing;
  assert.deepEqual(writes, [{ effort: "low" }, { effort: "max" }]);
});

test("選択ダイアログの取消後は同じフォルダーへの保存を再開する", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let snapshot = { endpoint: "http://localhost:1234/v1" };
  const writes = [], saved = deferred();
  const autosave = new SettingsAutosave(() => snapshot, async (value) => {
    writes.push(value);
    if (writes.length === 2) saved.resolve();
  }, assert.fail);
  autosave.resume();
  autosave.suspend();
  await autosave.flush();
  autosave.resume();
  snapshot = { endpoint: "http://localhost:5678/v1" };
  autosave.schedule();
  t.mock.timers.tick(350);
  await saved.promise;
  assert.deepEqual(writes.at(-1), snapshot);
  autosave.suspend();
});

test("設定変更直後の終了は350msの待機を残さず保存する", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const snapshot = { provider: "openai", model: "gpt-6.1-sol", effort: "high" }, writes = [];
  const autosave = new SettingsAutosave(() => snapshot, async (value) => { writes.push(value); }, assert.fail);
  autosave.resume();
  await autosave.flush();
  t.mock.timers.tick(1000);
  await Promise.resolve();
  assert.deepEqual(writes, [snapshot]);
});

test("失敗した保存は切替を止め、次の明示保存で最新設定を再試行できる", async () => {
  let attempt = 0, snapshot = { effort: "high" };
  const writes = [];
  const autosave = new SettingsAutosave(() => snapshot, async (value) => {
    if (!attempt++) throw Error("disk full");
    writes.push(value);
  }, assert.fail);
  await assert.rejects(autosave.flush(), /disk full/);
  snapshot = { effort: "low" };
  await autosave.flush();
  assert.deepEqual(writes, [snapshot]);
});
