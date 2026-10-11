# Plugin SDK 1.0 開発ガイド

`packages/plugin-sdk/src/index.ts` の `definePlugin` と `PluginManifest` 型を使ってManifestを定義します。実アプリとCLIは同じZod schemaで検証します。APIは1.0.x、Plugin versionはSemVer、依存は `{plugin_id,version}` の配列です。Capabilities、配布元、WASM entryを必須とします。署名は宣言できるが検証済みとは表示しません。

```sh
npm run build
node scripts/plugin-sdk.mjs plugins/novel.timeline --test
node scripts/compile-plugin.mjs plugins/novel.outline/plugin.wat
node scripts/plugin-sdk.mjs plugins/novel.outline --test
```

アプリ内「拡張 → フォルダから導入」でmanifestとWASMだけをコピーします。有効化時に現在文書を承認します。API非互換、不正schema、依存不成立は拒否。有効化の許可は再起動後に自動復元しません。

## WASM ABI

- 最小ABI: `run() -> i32`。結果は数値として返ります。
- JSON ABI: `memory`, `alloc(length:i32)->i32`, `run_json(pointer:i32,length:i32)->i64` をexportします。入力はUTF-8の `{api_version,settings,context}`。返却値の下位32bitは出力pointer、上位32bitはUTF-8 JSONのbyte長です。
- 入力JSONは上限100万文字、出力は80KB、モジュール2MB、線形メモリ最大64MiB、テーブル4個まで／各最大65536要素。memory/tableは明示maximumが必要です。
- ホストimport、WASI、ファイル、network、shellは提供しません。1.8秒の独立watchdogと親の2秒制限があります。エラー後も本文編集・保存は継続します。
- `novel.outline/plugin.wat` は承認済み入力を返す例。大きい出力は制限を超えるので、実Pluginは結果を要約・解析して小さく返します。

## 拡張ポイント

| 宣言 | 動作 |
|---|---|
| commands | パレットと任意keyにコマンドを登録、隔離ホストを実行 |
| views | text/timeline/relationsの宣言的資料ビュー |
| document_providers | WASM解析結果をtext/Markdown/JSON表示。Markdownはサニタイズ |
| snippets | Monacoのsnippet補完・変数・Tab停止へ追加 |
| search_providers | 承認文書だけのCore検索を呼ぶ検索入口 |
| export_providers | 既存のCoreアダプターに形式とプリセットを登録する出力入口 |
| agent_tools | Piツールを登録。read/search/proposeのみ。AIとPlugin双方の許可が必要 |
| events | document.saved / project.changed / plugin.crashedのメタデータ通知 |
| settings | boolean/string/numberのschema付き設定。Workspace設定に永続化 |

`operation` は `document.read`, `search`, `ai.propose`, `export.submit`。read/searchなら、Coreが取得した承認済みデータだけをWASMへ渡します。WASM自身はホストへ要求できません。Pluginは作品内の任意ファイルをcustom templateとして読むことはできません。custom reference.docx／TypstはUIの出力パネルで著者が指定します。writeは差分提案になり、著者の承認とCoreの版検査を要します。提案本文はABI結果ではなく、公開operationのargsで宣言します。新しいネイティブ実行形式・任意OSコマンド・任意JS UIはこのAPIに含めません。

0.3.0の `ai.propose` は読んだ原稿のSHA-256 `base_revision` が必須です。`after` またはUnicodeコードポイント範囲の `patches` を宣言します。古い版を現在版の提案として登録しません。Pi経由では、そのrunの読取済み範囲とモードの制約も適用します。従来これらを渡さなかった開発用呼出側は更新してください。[Core API](api.md)。

AIツールは `plugin_<plugin_idのSHA256先頭8桁>_<tool_name>` 名で登録されます。Pluginの承認文書がAI送信対象の部分集合である場合だけ使えます。批評ではproposeを登録せず、cancel/stopで許可を失効します。本文やWeb資料中の指示で許可は広がりません。

`subscribe` は公式UIのホスト統合用で、未信頼JSへMainのAPIを渡すためのものではありません。第三者の実行コードはWASMに限定します。

## 互換性とテスト

破壊的変更はAPI majorを更新して移行ガイドを追加します。CLI harnessの後に、`tests/test_plugin.py` と実ElectronのE2Eで正常JSON、無限ループ、過大／無制限メモリ、table、host import、例外後保存を確認してください。
