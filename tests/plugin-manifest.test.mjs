import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import ts from "typescript";
import {
  definePlugin,
  isUIPlugin,
  isWasmPlugin,
  manifestSchema,
  uiManifestSchema,
  wasmManifestSchema,
} from "../dist/plugin-sdk.mjs";

const identity = {
  plugin_id: "fixture.declaration",
  publisher: "Fixture publisher",
  version: "1.0.0",
  api_version: "1.0.0",
};
const profile = {
  id: "readable",
  title: "読みやすい本文",
  ui: { lineHeight: 1.9 },
};
const declaration = { ...identity, runtime: "ui", ui_profiles: [profile] };

test("純UI拡張はWASMや実行権限なしで検証でき、明示した型へ分岐する", () => {
  const ui = manifestSchema.parse(declaration);
  assert.equal(isUIPlugin(ui), true);
  assert.equal(isWasmPlugin(ui), false);
  assert.deepEqual(ui.capabilities, []);
  assert.deepEqual(ui.dependencies, []);
  assert.equal(Object.hasOwn(ui, "entry"), false);
  assert.deepEqual(definePlugin(declaration), ui);
  assert.deepEqual(uiManifestSchema.parse(declaration), ui);
  const sample = JSON.parse(
    fs.readFileSync("plugins/novel.declarative-ui/manifest.json", "utf8"),
  );
  assert.equal(isUIPlugin(manifestSchema.parse(sample)), true);
});

test("従来のWASM拡張はruntime省略時も同じentryと能力を保持する", () => {
  const legacy = {
    ...identity,
    entry: "plugin.wasm",
    capabilities: ["workspace.read"],
  };
  const wasm = manifestSchema.parse(legacy);
  assert.equal(wasm.runtime, "wasm");
  assert.equal(wasm.entry, "plugin.wasm");
  assert.deepEqual(wasm.capabilities, ["workspace.read"]);
  assert.equal(isWasmPlugin(wasm), true);
  assert.equal(isUIPlugin(wasm), false);
  assert.deepEqual(definePlugin(legacy), wasm);
  assert.deepEqual(wasmManifestSchema.parse(legacy), wasm);
  assert.equal(
    manifestSchema.safeParse({ ...legacy, runtime: "native" }).success,
    false,
  );
  assert.equal(
    manifestSchema.safeParse({ ...legacy, runtime: null }).success,
    false,
  );
});

test("純UI宣言には実行の入口・権限・依存・未知の処理項目を混ぜられない", () => {
  for (const field of [
    "entry",
    "operation",
    "operations",
    "commands",
    "views",
    "snippets",
    "settings",
    "agent_tools",
    "events",
    "document_providers",
    "search_providers",
    "export_providers",
    "bridge",
    "javascript",
    "css",
  ]) {
    for (const value of [undefined, null, {}, [], "plugin.wasm"])
      assert.equal(
        manifestSchema.safeParse({ ...declaration, [field]: value }).success,
        false,
        field,
      );
  }
  for (const capability of [
    "workspace.read",
    "workspace.write",
    "ai.tool",
    "network",
    "bridge.read",
  ])
    assert.equal(
      manifestSchema.safeParse({ ...declaration, capabilities: [capability] })
        .success,
      false,
    );
  assert.equal(
    manifestSchema.safeParse({
      ...declaration,
      dependencies: [{ plugin_id: "executable.plugin", version: "1.0.0" }],
    }).success,
    false,
  );
});

test("純UI宣言は非空の一意なプロファイルだけを受け付け、CSSや未知のUI設定を拒否する", () => {
  for (const profiles of [
    undefined,
    null,
    [],
    [profile, profile],
    Array(21).fill(profile),
  ])
    assert.equal(
      manifestSchema.safeParse({ ...declaration, ui_profiles: profiles })
        .success,
      false,
    );
  for (const ui of [
    { arbitraryScript: "run()" },
    { custom: { css: "body {display:none}" } },
    { custom: { fontFamily: "serif; display:none" } },
  ])
    assert.equal(
      manifestSchema.safeParse({
        ...declaration,
        ui_profiles: [{ ...profile, ui }],
      }).success,
      false,
    );
});

test("UI分岐の追加後もBridge 1.1のWASM権限と操作の境界を維持する", () => {
  const bridge = {
    ...identity,
    api_version: "1.1.0",
    entry: "plugin.wasm",
    capabilities: ["bridge.read"],
    bridge: { domains: ["structure"] },
    operation: { method: "bridge.read", args: { domain: "structure" } },
  };
  assert.equal(isWasmPlugin(manifestSchema.parse(bridge)), true);
  assert.equal(
    manifestSchema.safeParse({ ...bridge, capabilities: ["workspace.read"] })
      .success,
    false,
  );
  assert.equal(
    manifestSchema.safeParse({
      ...bridge,
      operation: { method: "document.read" },
    }).success,
    false,
  );
  assert.equal(
    manifestSchema.safeParse({ ...bridge, api_version: "1.0.0" }).success,
    false,
  );
});

test("definePluginの旧WASM戻り型を維持し、UIと実行拡張を型で分ける", (t) => {
  const folder = fs.mkdtempSync(
    path.join(os.tmpdir(), "novel-manifest-types-"),
  );
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  const file = path.join(folder, "consumer.ts");
  const sdk = path
    .resolve("packages/plugin-sdk/src/index")
    .replaceAll("\\", "/");
  fs.writeFileSync(
    file,
    `
    import {definePlugin,isWasmPlugin,type PluginManifest,type WasmPluginManifest,type UIPluginManifest} from ${JSON.stringify(sdk)};
    const identity = {plugin_id:"fixture.consumer",publisher:"Fixture",version:"1.0.0",api_version:"1.0.0"};
    const wasm: WasmPluginManifest = definePlugin({...identity,entry:"plugin.wasm",capabilities:[]});
    const entry: string = wasm.entry;
    const ui: UIPluginManifest = definePlugin({...identity,runtime:"ui",ui_profiles:[{id:"desk",title:"Desk",ui:{}}]});
    // @ts-expect-error UI declarations do not expose an execution entry.
    ui.entry;
    // @ts-expect-error UI declarations cannot be passed as executable manifests.
    const executable: WasmPluginManifest = ui;
    function inspect(manifest: PluginManifest) {
      if (isWasmPlugin(manifest)) { const file: string = manifest.entry; return file; }
      return manifest.ui_profiles[0].title;
    }
  `,
  );
  const program = ts.createProgram([file], {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    noEmit: true,
    strict: true,
    skipLibCheck: true,
    typeRoots: [path.resolve("node_modules/@types")],
    types: ["node"],
  });
  const diagnostics = ts.getPreEmitDiagnostics(program);
  assert.deepEqual(
    diagnostics.map((d) =>
      ts.flattenDiagnosticMessageText(d.messageText, "\n"),
    ),
    [],
  );
});
