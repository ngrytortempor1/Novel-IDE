import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const { ExportToolsSettings } = await import(
  process.env.NOVEL_TEST_EXPORT_TOOLS_MODULE || "../dist/export-tools.mjs"
);

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "novel-export-tools-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, "device", "export-tools.json");
  const executable = path.join(root, "日本語 空白 soffice.exe");
  fs.writeFileSync(executable, "fixture executable is never launched", {
    mode: 0o700,
  });
  return { root, file, executable, settings: new ExportToolsSettings(file) };
}

test("変換ツールは端末設定に保存し、再生成した設定オブジェクトから復元・自動検出へ戻せる", async (t) => {
  const { file, executable, settings } = fixture(t);
  const applied = [];
  assert.deepEqual(settings.status(), { path: null, available: null });
  const result = await settings.update(executable, async (value) =>
    applied.push(value),
  );
  assert.equal(result.path, fs.realpathSync(executable));
  assert.equal(result.available, true);
  assert.equal(new ExportToolsSettings(file).configuredPath(), result.path);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), {
    version: 1,
    libreoffice: result.path,
  });
  assert.deepEqual(
    await settings.update(null, async (value) => applied.push(value)),
    { path: null, available: null },
  );
  assert.deepEqual(applied, [result.path, null]);
});

test("不正・消失した実行ファイルは報告し、既存設定や壊れたファイルを勝手に上書きしない", async (t) => {
  const { root, file, executable, settings } = fixture(t);
  await settings.update(executable, async () => {});
  const saved = fs.readFileSync(file, "utf8");
  for (const selected of [
    "relative.exe",
    root,
    path.join(root, "missing.exe"),
    "\0",
  ]) {
    await assert.rejects(
      settings.update(selected, async () =>
        assert.fail("invalid path must not reach Core"),
      ),
    );
    assert.equal(fs.readFileSync(file, "utf8"), saved);
  }
  fs.rmSync(executable);
  assert.equal(settings.status().available, false);
  assert.equal(settings.status().path, JSON.parse(saved).libreoffice);
  fs.writeFileSync(file, "{malformed");
  assert.match(settings.status().error, /読み込めません/);
  assert.equal(fs.readFileSync(file, "utf8"), "{malformed");
  await settings.update(null, async () => {});
  assert.equal(settings.configuredPath(), null);
});

test("保存・同期・置換の失敗では端末設定を保持してCoreの実行ファイルも元へ戻す", async (t) => {
  const { file, executable, settings } = fixture(t);
  await settings.update(executable, async () => {});
  const original = fs.readFileSync(file, "utf8");
  for (const fault of ["writeFileSync", "fsyncSync", "renameSync"]) {
    const io = {
      ...fs,
      [fault]() {
        throw Error("fixture write failure");
      },
    };
    const failing = new ExportToolsSettings(file, io);
    const applied = [];
    await assert.rejects(
      failing.update(null, async (value) => applied.push(value)),
      /fixture/,
    );
    assert.equal(fs.readFileSync(file, "utf8"), original);
    assert.deepEqual(applied, [null, settings.configuredPath()]);
    assert.deepEqual(fs.readdirSync(path.dirname(file)), ["export-tools.json"]);
  }
});

test("設定変更の同時実行を拒否し、Coreへの反映失敗でも保存済み設定を保持する", async (t) => {
  const { file, executable, settings } = fixture(t);
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const first = settings.update(executable, async () => gate);
  await assert.rejects(
    settings.update(null, async () => {}),
    /BUSY/,
  );
  release();
  await first;
  const saved = fs.readFileSync(file, "utf8");
  await assert.rejects(
    settings.update(null, async () => {
      throw Error("Core unavailable");
    }),
    /Core unavailable/,
  );
  assert.equal(fs.readFileSync(file, "utf8"), saved);
});
