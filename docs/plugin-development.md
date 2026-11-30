# Plugin SDK 開発ガイド

外部拡張は **WASM拡張**（`runtime: "wasm"`）と **UI専用拡張**（`runtime: "ui"`）の2形式。スキーマの正本は `packages/plugin-sdk/src/index.ts`（Zod検証）。同梱機能の管理は [同梱拡張](builtin-extensions.md) を参照。

```sh
npm run build
node scripts/plugin-sdk.mjs plugins/novel.timeline --test
node scripts/compile-plugin.mjs plugins/novel.outline/plugin.wat
node scripts/plugin-sdk.mjs plugins/novel.outline --test
```

「拡張 → フォルダから導入」で導入し、有効化時に現在文書へのアクセスを承認する（許可は再起動後リセット、署名欄は自己申告扱い）。

## UI専用拡張 (`runtime: "ui"`)

- `manifest.json` のみ（WASM不要）。`ui_profiles` を 1〜20 個（ID一意）宣言でき、`capabilities` / `dependencies` は空。
- `entry` / `operation` / `commands` / `views` / `snippets` / `settings` / `agent_tools` / `events` / 各provider / `bridge` は指定不可。
- 配色・書体・配置・ナビ定義は [UIカスタマイズ](ui-customization.md) / [UIパターン](ui-patterns.md) を参照（例: `plugins/novel.declarative-ui/manifest.json`）。

## WASM ABI と制限

- **ABI**: 最小 `run() -> i32`、または JSON ABI `memory`, `alloc(len)->ptr`, `run_json(ptr,len)->i64`（下位32bit ptr / 上位32bit len）。入力 `{api_version,settings,context}`。
- **上限**: 入力 100万文字 / 出力 80KB / WASM 2MB / 線形メモリ最大 64MiB（要 `maximum`）/ Table 4×65536 / 実行 1.8秒 watchdog（親 2秒打切）。
- **隔離**: ホストimport・WASI・FS・network・shell すべて不可。例外・停止時も本文編集と保存は継続。

## 拡張ポイント (API 1.0)

`commands` / `views` (`text|timeline|relations`) / `document_providers` / `snippets` / `search_providers` / `export_providers` / `agent_tools` (`plugin_<sha256先頭8桁>_<tool>`, read/search/propose限定) / `events` (`document.saved|project.changed|plugin.crashed`) / `settings` / `ui_profiles`。

- **1.0 operation**: `document.read`, `search`, `ai.propose`（`base_revision` と `after` or `patches` 必須）, `export.submit`（[Core API](api.md)）。
- 任意ファイル読取・任意JS UI・任意OSコマンド実行は不可。

## Bridge API 1.1

`bridge.*` 権限（`bridge.read`, `bridge.view`, `bridge.state`, `bridge.propose`）で承認範囲・視点開示条件に限定された型付き連携を行う（`packages/plugin-sdk/src/bridge.ts`）。旧 `workspace.read` 等との混在は拒否。

- **入出力**: 同じ JSON ABI。ホストが `operation_ids`（32 UUID）と検証済み `scope` を渡し、1実行最大 8 ラウンド・32 要求・応答合計 720KB・同時 WASM 2 件。
- **要求**: `bridge.read`（最大50件/回, `revision` 一致必須, 不一致時 `STALE`）, `bridge.state.get/set`（承認範囲単位の 64KiB 専有状態・CAS）, `bridge.proposal.baseline`, `bridge.propose`。
- **views**: 最大8個（`table|cards|graph|form`、25行/ページ）。Reactテキスト描画のみ（JS/HTML/CSS不可）。操作は `open` / `continuous` / `run` に限定。
- **提案 (`bridge.propose`)**: `annotation|task|link|metadata|memory|snippet` を個別承認。`.novel/extension-proposals`（1件 6MB / 計 32MB・1000件上限）へ一時保存し、著者確認・正本版照合後にのみ適用。

検証手順: `tests/plugin-bridge.test.mjs`, `tests/test_bridge_extension_projection.py`, `tests/test_bridge_extension_proposals.py`（[UI・同梱拡張の検証](ui-extension-testing.md)）。
