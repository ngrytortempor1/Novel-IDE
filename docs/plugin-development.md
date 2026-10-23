# Plugin SDK 開発ガイド

アプリ付属の任意機能は[同梱拡張](builtin-extensions.md)で管理します。外部拡張は、処理を実行するWASM拡張と、manifestだけで見た目を変更するUI専用拡張を作れます。

`packages/plugin-sdk/src/index.ts` の `definePlugin` と `PluginManifest` 型を使ってManifestを定義します。実アプリとCLIは同じZod schemaで検証します。APIは1.0.x／1.1.x、Plugin versionはSemVer、依存は `{plugin_id,version}` の配列です。WASM拡張は `runtime: "wasm"`・Capabilities・配布元・WASM entryを指定します。旧Manifestのruntime省略はWASMとして扱います。署名は宣言できるが検証済みとは表示しません。

```sh
npm run build
node scripts/plugin-sdk.mjs plugins/novel.timeline --test
node scripts/compile-plugin.mjs plugins/novel.outline/plugin.wat
node scripts/plugin-sdk.mjs plugins/novel.outline --test
```

アプリ内「拡張 → フォルダから導入」で、WASM拡張はmanifestとWASMだけをコピーします。有効化時に現在文書を承認します。API非互換、不正schema、依存不成立は拒否。有効化の許可は再起動後に自動復元しません。

## manifestだけで作るUI拡張

`runtime: "ui"` では `manifest.json` だけを導入します。`ui_profiles` は1〜20個でIDは一意、`capabilities` と `dependencies` は空配列または省略とします。`entry`、`operation`、`commands`、`views`、`snippets`、`settings`、`agent_tools`、`events`、各provider、`bridge` 等の実行拡張項目は空の値でも許可しません。選んだプロファイルを設定画面から適用し、原稿を共有せずに見た目を変更できます。

`plugins/novel.declarative-ui/manifest.json` を編集して始められます。`node scripts/plugin-sdk.mjs plugins/novel.declarative-ui --test` は宣言検証だけを行い、WASMホストを起動しません。実行処理とUI宣言を併せ持つ拡張はWASM形式を使ってください。

`manifestSchema` の検証結果は `PluginManifest = WasmPluginManifest | UIPluginManifest` です。ホスト側は `isWasmPlugin(manifest)`／`isUIPlugin(manifest)` で分岐してから実行項目を読みます。`definePlugin` はWASM入力から従来どおりWASM型を返すオーバーロードを保持し、UI入力からはUI型を返します。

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
| ui_profiles | 設定画面で選んで適用する、配色・書体・配置・ナビゲーションの宣言的UI設定。実行・原稿共有の許可は不要 |

UI拡張の作成と適用、設定画面からの調整は[UIカスタマイズ](ui-customization.md)を参照してください。`plugins/novel.declarative-ui` がWASM不要の同梱例、`plugins/novel.paper-ui` は既存WASM形式の互換例です。上表でUI専用形式が宣言できる拡張ポイントは `ui_profiles` だけです。

API 1.0の `operation` は `document.read`, `search`, `ai.propose`, `export.submit`。read/searchなら、Coreが取得した承認済みデータだけをWASMへ渡します。WASM自身はホストへ要求できません。Pluginは作品内の任意ファイルをcustom templateとして読むことはできません。custom reference.docx／TypstはUIの出力パネルで著者が指定します。writeは差分提案になり、著者の承認とCoreの版検査を要します。提案本文はABI結果ではなく、公開operationのargsで宣言します。新しいネイティブ実行形式・任意OSコマンド・任意JS UIはこのAPIに含めません。API 1.1の型付き要求は後述のBridgeを使います。

0.3.0の `ai.propose` は読んだ原稿のSHA-256 `base_revision` が必須です。`after` またはUnicodeコードポイント範囲の `patches` を宣言します。古い版を現在版の提案として登録しません。Pi経由では、そのrunの読取済み範囲とモードの制約も適用します。従来これらを渡さなかった開発用呼出側は更新してください。[Core API](api.md)。

AIツールは `plugin_<plugin_idのSHA256先頭8桁>_<tool_name>` 名で登録されます。Pluginの承認文書がAI送信対象の部分集合である場合だけ使えます。批評ではproposeを登録せず、cancel/stopで許可を失効します。本文やWeb資料中の指示で許可は広がりません。

`subscribe` は公式UIのホスト統合用で、未信頼JSへMainのAPIを渡すためのものではありません。第三者の実行コードはWASMに限定します。

## 互換性とテスト

破壊的変更はAPI majorを更新して移行ガイドを追加します。CLI harnessの後に、`tests/test_plugin.py` と実ElectronのE2Eで正常JSON、無限ループ、過大／無制限メモリ、table、host import、例外後保存を確認してください。

## Bridge API 1.1

`1.1.x` は承認範囲に限定した読取り、専用状態の保存、著者確認付きの型付き提案を提供します。既存 `1.0.x` は上記の契約を保持します。この節は現行実装の契約と検証方法を説明します。実行済みの検証結果とOS別の受入状況は[製品の確認状況](product-readiness.md)を参照してください。

1.1のmanifestは `bridge.read` / `bridge.view` / `bridge.state` 等の `bridge.*` 権限だけを宣言する。`bridge.domains` は `structure/document/metadata/collections/references/research/series/annotations/progress/tasks/memory/history` から必要な種類を選ぶ。旧 `workspace.read` 等との混在と旧 `document.read` 等の呼出しは拒否し、開示位置付きの許可から旧経路へ迂回させない。未実装の能力は `scope.available` へ出さない。

有効化時に著者が作品、複数文書、情報の種類、任意の開示位置・視点人物を確認する。項目・絞り込み・シリーズ参照・文書に未接続の調査メモ・作品全体の目標は追加の個別承認とする。新しい承認番号を本体が発行し、作品切替・無効化・再起動で実行許可を失効する。本文は保存済み版を読む。

### 入力と応答

同じJSON WASM ABIを使う。型の正本は `packages/plugin-sdk/src/bridge.ts` の `BridgeRunInput` / `BridgeOutput`。入力は `{api_version:"1.1.0",bridge_version:"1.1",run_id,round,operation_ids,settings,scope,invocation,cursor,receipts,budget}`。

- `operation_ids` は本体が用意する32個のUUID。WASMへ乱数・時計・OSを公開しない。要求IDと保存操作IDに異なるUUIDを選び、応答後も必要な再送IDは続行位置や専用状態へ保持する。
- `scope` は承認番号、承認内容の照合値、現在有効な文書ID、欠けた文書ID、開示条件、構成版、使える能力を返す。ファイルパス・資格情報・任意RPCハンドルを含めない。開示位置の文書や視点人物が消えたら範囲を拡大せず停止する。
- `invocation` は宣言済みcommand IDと型を照合した入力欄。`receipts` は直前の要求群の `{id,ok,data|error}`。前の全ページを自動蓄積しないので、拡張は小さな集計・続行位置へ変換する。
- 出力は `{bridge_version:"1.1",requests:[],views:[],message?,continuation?}`。要求を返すと本体が型と許可を照合し、次のWASM起動へ応答を渡す。要求のない出力を最終表示にする。最終表示に `continuation` を付けた場合は著者の「続きの処理を実行」を待ち、自動再実行しない。
- 1起動の80KB出力・64MiBメモリ・2秒親監視を維持し、1実行は最大8ラウンド・32要求、同時WASMは2件。応答は最大720KBで、承認ID・設定の入力サイズも差し引く。応答を収められない操作は実行前に `LIMIT` にする。要求の再送cacheは最大64件・約2MB、表示sessionは最大32件。容量不足時に既存の保存を上書きしたり、古い操作IDを新しい操作として再実行したりしない。

現在の要求は `bridge.read`、`bridge.state.get`、`bridge.state.set`、`bridge.proposal.baseline`、`bridge.propose`。入力に任意メソッドを入れる代理RPCは提供しない。読取り・状態保存の例を以下に示す。提案の要求は後述する。

```json
{"id":"UUID","method":"bridge.read","args":{"domain":"structure","limit":25}}
{"id":"UUID","method":"bridge.state.get","args":{}}
{"id":"UUID","method":"bridge.state.set","args":{"revision":"取得した版（初回は空文字）","operation_id":"別のUUID","data":{"cursor":"続行位置"}}}
```

`bridge.read` は最大50件ずつ `{items:[{token,value,partial}],revision,offset,next_offset,total}` を返す。続きは最初の `revision` を必須にする。構成・本文・関連情報が変われば `STALE`。要約に収まらない本文や項目は `record_token` と `field:["content"]` 等を指定し、同じ版のまま `field_offset` / `field_limit` で取得する。文字位置はUnicodeコードポイント、配列・objectは最大50項目ずつ。既存の参照リンク位置は `range_unit:"utf8"` として保持し、文字単位に読み替えない。要約・知識は `evidence_state` にcurrent/stale/needs_review/missingを付け、未照合の事実を確定扱いにしない。

文書間の関連は既知の参照先すべてが承認範囲内にある記録だけを返す。タスクと執筆方針もscope・出典の全件を確認する。自由記録の個別承認で、範囲外の文書への参照制約を解除しない。研究の未知フィールドをそのまま渡さず、許可した型の項目へ投影する。シリーズは著者が選んだ作品内固定参照を読む。生の保存ファイル・グローバル設定・履歴フォルダー全体は渡さない。

### 表示と限定操作

`views` は最大8個のtable/cards/graph/form。列、スカラー値の行、辺、型付き入力欄、操作をJSONで返す。画面は25行ずつ表示し、関係図には同じページにある両端だけを描く。全文字列をReactのテキストとして表示し、拡張のJS/HTML/CSSを実行しない。

操作は `open {node_id}`、`continuous {node_ids}`、`run {command_id}` の3種類。画面に返した本体発行token・view/row/action IDを照合し、原文・通読は実行時にも現在の開示範囲を照合する。runはmanifestのcommandsと入力欄の種類・必須・選択肢を照合してWASMを起動する。画面から任意node ID・任意commandを差し替えない。再実行・無効化で旧tokenを失効する。

### 小さい状態の保存

保存は作品・拡張ID・承認内容の組合せに固定した専用namespaceを本体が計算する。namespaceを拡張に選ばせない。同じ拡張の全承認範囲合計で64KiBまでで、操作記録の容量も含む。作品全体の32MiB・1000領域の上限も維持する。

通常の本文変更で状態は消さない。承認範囲を狭めると別の保存領域になり、以前の広い承認で保存したデータを読ませない。並べ替えで開示位置より前の文書集合が変わる場合も別領域とし、各要求・続行・表示操作を実際に共有できるID集合の照合値へ固定する。古い広い範囲の応答を狭い範囲の保存へ混ぜない。本文・注釈・工程等の正本として使わず、集計・続行位置・表示設定だけを保存する。CASと永続操作IDで、同じ保存の再送は同じ結果、同じIDの別内容はCONFLICTとなる。再起動後も照合する。

参照一覧と知識・要約の出典照合は、各走査の原稿サイズ合計を128MiBまでとし、上限時は範囲を小分けにするよう返す。知識・要約は実際に照合した本文hashも返し、照合後にもう一度版を確認する。同じ出典を項目ごとに全文読取りし直さず、1回の要求内でhashを再利用する。大きい作品では承認範囲を分割し、性能は対象データで確認する。

`node scripts/plugin-sdk.mjs <拡張フォルダー> --test` は1.1の人工の空scope入力と出力schemaを扱うsandbox検査を行う。実際の作品を読み書きせず、native要求は実行しない。`tests/plugin-bridge.test.mjs` はホスト側の許可・要求・応答の処理、`tests/test_bridge_extension_projection.py` はCoreの共有範囲と投影を検査する。前者はビルド後の `npm run test:node`、後者は `npm test` に含む。実作品のデータや実Electronの操作を使った受入検証は別途行う。

### 著者確認付きの型付き提案

Manifestの `bridge.proposals` と有効化時の `proposal_kinds` に、annotation/task/link/metadata/memory/snippetの必要な種類を個別に宣言・承認する。`bridge.propose` 権限だけで全種類を登録できるようにはしない。提案は作品の `.novel/extension-proposals` に本体が保存し、確定側へはまだ書かない。

要求 `bridge.proposal.baseline {kind}` は提案先のstore版・構成版・実効共有範囲の照合値だけを返す。提案先全体のデータは返さない。`bridge.propose` のargsは `{operation_id,kind,payload,input_versions:{structure_revision,store_revision,source_revisions},reason}`。型 `BridgeProposal` とschema `bridgeProposalSchema` が正本。IDにはホストから受け取ったUUIDを使い、同じ操作IDの同じ内容は元の提案を再利用し、別内容はCONFLICTにする。

注釈は引用と位置単位・本文版を照合してコードポイントへ正規化する。工程は目的・手順・対象文書を検査し、実際のネイティブ工程として準備する。項目は承認したfield IDの一つの値だけを変更し、他の値を保持する。関連は明示IDの文書間・構成カード間に限る。執筆方針はcandidateに追加し、acceptedにはしない。スニペットも呼出語・本文・件数・容量を既存の検査へ通す。原稿や確定設定への直接書込みAPIとしては提供しない。

著者の「拡張から届いた提案を確認」で、変更前後・引用・理由・根拠文書と版を確認する。本体専用 `extension.proposals.list` / `extension.proposal.get` / `extension.proposal.decide` はWASMへ公開しない。承認には表示した提案digest・記録版・`approved:true`を要求し、有効な拡張の版・承認範囲・現在の構成/出典/登録先の版も再照合する。無効化後の登録は拒否し、再起動後は同じ範囲の再承認を必要とする。

本体は承認時と復旧時に型付き差分を正本から再生成し、表示した比較と準備済み内容が一致するかを確認する。保存ファイルのchecksumを作り直しても、表示していない変更を混入させた登録を受け付けない。準備済みのsidecarと承認を結ぶ専用journalから、一件の登録を再開する。登録済みの再送で後の編集を上書きしない。完了情報の容量は提案の受付時に予約する。

途中で別の保存が見つかった場合は現在の保存内容と証拠を保持して停止する。確認画面の `extension.proposal.interrupt` は表示した現在版と明示確認を要求し、中断扱いにするだけで巻き戻さない。中断した提案は自動再適用しない。未知版・破損・容量上限では記録を破棄しない。提案保存は一件6MB、作品内合計32MiB・1000件の上限を持つ。

`tests/test_bridge_extension_proposals.py` は6種類の登録、未承認の拒否、見送り、入力/登録先変更、再送、再起動の前後境界、中断時の保持、準備内容の混入拒否、承認範囲を狭めた後の拒否を検査する。ビルド後の `npm test` に含む。テストで使う固定データによる検証と、実作品での操作・性能の受入は区別する。

複数プロファイルの組み合わせ・任意の説明／分類・新しい表示設定は [使いやすさを組み合わせるUI](ui-patterns.md) を参照してください。
