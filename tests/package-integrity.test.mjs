import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { verifyBundledDirectory } from "../scripts/package-integrity.mjs";

test("同梱リソースは全拡張のWASM・manifest・出力テンプレートの欠落と改変を検出する", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "novel-package-resources-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const source = path.join(root, "source");
  const packaged = path.join(root, "packaged");
  const resources = {
    "plugins/新しい拡張/manifest.json": Buffer.from('{"name":"拡張"}'),
    "plugins/新しい拡張/plugin.wasm": Buffer.from([0, 97, 115, 109, 1, 0, 0, 0]),
    "templates/export/reference.docx": Buffer.from([80, 75, 3, 4]),
  };
  for (const [file, bytes] of Object.entries(resources)) {
    fs.mkdirSync(path.dirname(path.join(source, file)), { recursive: true });
    fs.writeFileSync(path.join(source, file), bytes);
  }
  const reset = () => {
    fs.rmSync(packaged, { recursive: true, force: true });
    fs.cpSync(source, packaged, { recursive: true });
  };
  reset();
  assert.deepEqual(Object.keys(verifyBundledDirectory(source, packaged)).sort(), Object.keys(resources).sort());
  for (const file of Object.keys(resources)) {
    fs.writeFileSync(path.join(packaged, file), "stale payload");
    assert.throws(() => verifyBundledDirectory(source, packaged), /"changed":\[".+"\]/);
    reset();
    fs.rmSync(path.join(packaged, file));
    assert.throws(() => verifyBundledDirectory(source, packaged), /"missing":\[".+"\]/);
    reset();
  }
  fs.writeFileSync(path.join(packaged, "obsolete-plugin.wasm"), "old plugin");
  assert.throws(() => verifyBundledDirectory(source, packaged), /"extra":\["obsolete-plugin.wasm"\]/);
});

test("空のビルド入力を一致として扱わず、リンク先の外部ファイルも検証対象にしない", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "novel-package-boundary-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const source = path.join(root, "source");
  const packaged = path.join(root, "packaged");
  fs.mkdirSync(source);
  fs.mkdirSync(packaged);
  assert.throws(() => verifyBundledDirectory(source, packaged), /Empty package resource source/);
  fs.writeFileSync(path.join(source, "manifest.json"), "{}");
  fs.writeFileSync(path.join(packaged, "manifest.json"), "{}");
  // Directory junctions require no symlink privilege on the Windows CI runner.
  fs.symlinkSync(source, path.join(packaged, "outside"), process.platform === "win32" ? "junction" : "dir");
  assert.throws(() => verifyBundledDirectory(source, packaged), /Unsupported package resource/);
});
