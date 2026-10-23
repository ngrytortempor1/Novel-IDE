import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { build } from "esbuild";

const repository = fileURLToPath(new URL("../", import.meta.url));
let root;
before(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "novel-plugin-sdk-cli-"));
  fs.mkdirSync(path.join(root, "scripts"));
  fs.mkdirSync(path.join(root, "another working directory"));
  fs.copyFileSync(
    path.join(repository, "scripts/plugin-sdk.mjs"),
    path.join(root, "scripts/plugin-sdk.mjs"),
  );
  // Use the actual SDK source without replacing a concurrent desktop build.
  await build({
    entryPoints: [path.join(repository, "packages/plugin-sdk/src/index.ts")],
    bundle: true,
    platform: "node",
    format: "esm",
    outfile: path.join(root, "dist/plugin-sdk.mjs"),
  });
});
after(() => fs.rmSync(root, { recursive: true, force: true }));
const uiManifest = {
  plugin_id: "test.custom-ui",
  publisher: "CLI fixture",
  version: "1.0.0",
  api_version: "1.0.0",
  runtime: "ui",
  capabilities: [],
  ui_profiles: [{ id: "compact", title: "小さな配置", ui: { density: "compact" } }],
};
function manifest(name, value) {
  const folder = path.join(root, name);
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, "manifest.json"), JSON.stringify(value));
  return folder;
}
function validate(folder) {
  return spawnSync(process.execPath, [path.join(root, "scripts/plugin-sdk.mjs"), folder, "--test"], {
    cwd: path.join(root, "another working directory"),
    encoding: "utf8",
    timeout: 5000,
  });
}

test("UI専用拡張のCLI検証はmanifestだけで完了し、WASM Hostを必要としない", () => {
  const folder = manifest("日本語 UI", uiManifest);
  assert.equal(fs.existsSync(path.join(root, "dist/plugin-host.cjs")), false);
  const result = validate(folder);
  assert.equal(result.status, 0, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.equal(report.valid, true);
  assert.equal(report.runtime, "ui");
  assert.equal(report.ui_profile_count, 1);
  assert.equal(report.declaration_only, true);
  assert.equal(report.sandbox_only, undefined);
  assert.equal(report.native_requests_executed, false);
  assert.deepEqual(fs.readdirSync(folder), ["manifest.json"]);
});

test("UI専用拡張へ実行ファイルや原稿の権限を紛れ込ませるとCLIも拒否する", () => {
  for (const extra of [{ entry: "plugin.wasm" }, { capabilities: ["workspace.read"] }]) {
    const result = validate(manifest("invalid-ui", { ...uiManifest, ...extra }));
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Plugin validation failed:/);
    assert.equal(result.stdout.trim(), "");
  }
});

test("従来のWASM拡張はruntime省略時も実sandboxで検証し、壊れたモジュールを拒否する", async () => {
  await build({
    entryPoints: [path.join(repository, "apps/desktop/src/plugin-host.ts")],
    bundle: true,
    platform: "node",
    format: "cjs",
    outfile: path.join(root, "dist/plugin-host.cjs"),
  });
  const legacy = JSON.parse(fs.readFileSync(path.join(repository, "plugins/novel.timeline/manifest.json"), "utf8"));
  delete legacy.runtime;
  const folder = manifest("legacy-wasm", legacy);
  const binary = path.join(folder, legacy.entry);
  fs.copyFileSync(path.join(repository, "plugins/novel.timeline", legacy.entry), binary);
  const result = validate(folder);
  assert.equal(result.status, 0, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.equal(report.runtime, "wasm");
  assert.equal(report.sandbox_only, true);
  assert.equal(report.declaration_only, undefined);
  assert.equal(report.native_requests_executed, false);
  fs.writeFileSync(binary, "invalid WASM");
  const invalid = validate(folder);
  assert.equal(invalid.status, 1);
  assert.match(invalid.stderr, /WASM sandbox test failed/);
});
