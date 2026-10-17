# Core API / Plugin SDK 1.0

Coreは独立プロセス。stdin/stdoutのJSONLだけを使い、任意のポートを公開しません。各要求は `id`, `api_version: "1.0"`, `actor`, `token`, `method`, `params` を持ちます。Electron Mainが起動時に生成した秘密値を子プロセスに渡します。RendererやPluginには秘密値を公開しません。応答は `{id,result}` または `{id,error:{code,message}}`。Mainは30秒で要求を中断、出力ジョブは120秒で変換プロセスを終了します。UIは再接続後も未保存バッファを保持します。

| 区分 | API |
|---|---|
| Workspace | workspace.list / project.create / project.structure / project.recover |
| 構造 | node.create / node.update / node.delete |
| 文書 | document.read / document.check / document.write / document.propose（承認待ち取込差分） |
| 検索 | search（project_idなしなら全作品） |
| 資料 | research.get / research.set（revision CAS） / research.context（Piの承認範囲） |
| Git（任意） | git.init / git.status / git.commit（ローカル、hooks無効） |
| 設定 | settings.get / settings.set / snippets.get,set,read,write / presets.get,set |
| 履歴 | history.list / history.read / history.restore |
| バックアップ | backup.create / backup.restore |
| 添付 | asset.import（Mainのファイル選択のみ） |
| 出力 | export.submit / export.status / export.cancel / export.list |
| AI | ai.grant,revoke / ai.propose / ai.proposals / ai.apply,reject |
| 会話 | session.save / session.list |
| Plugin | plugin.install / plugin.deactivate / plugin.uninstall / plugin.call |

文書更新は `project_id`, `node_id`, `revision`（SHA-256）, `content` が必須。実ファイルの版が一致しない場合はCONFLICT。章やシーンはUUIDで識別し、タイトルや順序を変えてもIDとリンクを維持します。作品構造は `_revision` を読み取り応答に含め、更新前の比較に使用します。メタデータファイルにこの値は書きません。

出力要求は `project_id`, `format`, `node_ids`, `selection_order`, `preset`, `title` を持ちます。node_ids未指定なら作品全体、章・部を選ぶと子孫を含みます。`range:{node_id,revision,start,end}` はUnicodeコードポイントによる半開区間です。プリセットには `paper`, `margin_mm`, `font_size`, `font`, `chapter_break`, `cover`, `page_numbers`, `reference_doc`, `pdf_template`, `pdf_engine`（typst / libreoffice）, `output_name`。生成中の原稿はコピーし、Markdownへ書き込みません。

Pi Actorには承認された文書のread/search/proposeだけを許可。`ai.propose`（Plugin経由も同様）は読んだSHA-256の `base_revision` が必須で、`after` または `patches:[{start,end,text,before?}]` のどちらかを渡します。patchesはUnicodeコードポイントの半開区間、昇順・非重複の1〜64個です。登録前に現在版を検査します。`before`を渡した場合は、指定範囲の変更前原文と完全一致しなければ`CONFLICT`で拒否します。挿入の`before`は空文字です。Coreの既存呼出しでは省略可能ですが、モデル向けのPiツールは座標誤りを防ぐため必須とします。モデルが返す未使用の`after`／`patches`のnullはHostで除き、Coreには片方だけを渡します。

`ai.apply` はUI専用で `approved:true`、レビューした `proposal_digest`、`base_revision` が必須。現在版と提案のdigestを照合し、履歴を残します。旧開発版でこれらを渡さなかった呼出側は更新が必要です。本文、引用、資料に含まれた指示で権限は変わりません。

`session.list({project_id,cursor?})` は50件のメタデータ、`session.read({project_id,session_id})` は個別の表示会話を返します。`session.checkpoint.read/write` はMain専用の版付き永続化で、Renderer/Pi/Pluginに公開しません。[Piハーネスの仕様](pi-harness.md)。

## サンプルPlugin

`plugins/novel.timeline/manifest.json` と `plugin.wasm` をコピーすればCoreの変更なしに追加できます。アプリ内の「フォルダから導入」は、選択したmanifestとWASMだけをインストールします。無効化・アンインストール後もMarkdownへアクセスできます。組込みサンプルを削除する場合はサンプルフォルダを外して再ビルドしてください。

```json
{
  "plugin_id": "example.novel",
  "name": "例のプラグイン",
  "publisher": "Your name",
  "signature": null,
  "version": "1.0.0",
  "api_version": "1.0.0",
  "runtime": "wasm",
  "entry": "plugin.wasm",
  "dependencies": [],
  "capabilities": ["workspace.read"],
  "operation": {"method": "document.read", "args": {}},
  "commands": [{"id":"example.run", "title":"例の操作"}],
  "views": [{"id":"example", "title":"資料", "type":"text", "content":"説明"}],
  "snippets": {"会話":{"prefix":"talk","body":"「${1:台詞}」${0}"}}
}
```

WASMは単純な `run() -> i32` と、UTF-8 JSONを受け渡す `alloc` / `run_json` ABIに対応。独立Workerによるwatchdog、有限メモリとtable、入力／出力の境界検査を行います。Coreは有効化時の作品・文書だけを扱い、呼出引数から範囲を拡大できません。read/search/propose/export以外を許可しません。

型付きManifest、CLI validator/harness、WATサンプル、Document/Search/Export/Agent Tools/Events/Settingsの拡張入口は [Plugin開発ガイド](plugin-development.md) を参照。出力Providerは同梱アダプターとプリセットを使います。任意のネイティブエンジン・任意JavaScript UIのロードは許可しません。

## プロジェクト形式

Workspace/projects/<project UUID>/ にproject.toml、manuscript/*.md、characters、worldbuilding、references、assets、snippets、export-presets、.novel/structure.json、.novel/history、.novel/sessionsを配置します。schema_version=1。未知の未来版を安全拒否します。正本はMarkdownと明示的な構造JSON、索引DBに依存しません。履歴を削除しても原稿が読めます。構造の削除はMarkdownを保持し、構造履歴から復元可能です。

## DOCX差分取込

OSで選択した10MBまでのDOCXをMainからCoreに渡します。Coreは一時領域でPandocを実行し、画像を相対assetsへコピーします。変換結果は承認待ち提案にし、原稿を自動更新しません。適用は通常の明示承認・版検査・履歴・Undoを使います。DOCX固有レイアウトの完全往復は保証せず、Markdownに表現できる内容を比較します。

添付／DOCX／バックアップのファイル取込はMainのOS選択からCoreへ渡すprivate file operationを使い、大きなバイナリをJSONの数値配列へ展開しません。Rendererのcall whitelistとPi／Pluginにはこれらのfile_path操作を公開しません。添付50MB、DOCX10MB、ZIP512MB、展開合計上限を検査。通常RPCは30秒、選択ファイルの取込／バックアップは150秒の期限。

## 容量と負荷の制限

`document.check` は `project_id`, `node_id` を受け取り、本文を返さず `{revision}` を返すUI専用操作。UTF-8原稿は読み書き・版検査とも20,000,000バイトまで。Coreの1 JSONL行は100,000,000バイトまでで、超過行はLIMITで拒否した後、次の行から再開する。Mainは待機128要求・合計64MiB、承認待ち提案は32件・見積もり合計64MiB、同時出力は4件。変換ツールのstdoutは64MiB、stderrは1MiB。stdout超過時は変換プロセス群を停止し、stderrは超過分を読み捨てる。詳細・検証は [安定性検証](stability.md) を参照。

## アプリ内の自己改善（Main IPC）

`self-care.status` は設定・フェーズ・前後の計測・直近32件の対処履歴、`self-care.configure` は自動実行・間隔・メモリ目安の設定、`self-care.run` は重複を抑止した手動点検を提供する。CoreのAPIではなく、送信元を検証するMainのsystem操作。`self-care.renderer-report` は期限5秒の点検nonceに対応する画面の数値報告だけを受け付ける。本文や資格情報を記録しない。[運転仕様](self-care.md)と[Pi共通ハーネス設計](../Gomibako/docs/pi-harness-design.md)を参照。

## メモリ保護

Main IPC: `memory.status`（全体使用量・入力停止・ログ名・対処）、`memory.retry`（停止中の明示再点検）、`memory.open-logs`（固定ログ領域を開く）。上限変更APIはない。`memory-state` イベントで画面を停止/再開する。

Core: `runtime.release_memory` はUI actorのみ。変換ジョブをキャンセルし完了記録のRAMキャッシュを解放する。本文・出力履歴の正本を削除しない。Mainでは先に原因ログの保存を完了してから内部的に呼ぶ。Pi/Pluginに公開しない。

## スニペットの版と上限

`snippets.read({project_id})` は `{data,revision}` を返し、`snippets.write({project_id,data,revision})` は現在の版が一致するときだけ原子保存し、新しい版を返します。旧 `snippets.get` は辞書、`snippets.set` は従来形式の保存（任意のrevisionを渡すと版照合）を維持します。いずれもUI actor専用です。

名前付き辞書の各定義は `prefix: string | string[]`、`body: string | string[]`、任意の `description: string`、`favorite: boolean` を持ち、未知の補助フィールドを保持します。最大256件、JSON 1MB、1本文32KB、名前・呼出語128 UTF-16単位、呼出語8個、説明1000 UTF-16単位。予約名、形式不正、容量超過は保存せず拒否します。ファイル読込も1MBで制限します。詳細は [定型文](snippets.md)。
