# API別の入口

[Bridge入口](../README.md)

主な接続先ごとに27系統へ分けた。複数APIを共有する案も本文は一か所だけに置き、各案から他系統へリンクする。件数は主配置で数える。

| API系統 | 共有する接続先 | 案数 |
| --- | --- | --- |
| [作業画面・移動](workbench/README.md) | `信頼されたrendererの原稿オープン・タブ/ペイン・表示設定` | 10 |
| [原稿・構造の作成と保存](documents/content/README.md) | `project.structure` / `node.create/update/reorder/delete` / `document.read/check/write` | 1 |
| [注釈・位置追跡](documents/annotations/README.md) | `annotations.list/upsert/resolve/locate/track` | 9 |
| [固定版・履歴・比較](documents/revisions/README.md) | `milestone.create/list/read/restore` / `history.list/read/restore` / `git.init/status/commit` | 9 |
| [逆リンク・別名・言及](documents/references/README.md) | `links.backlinks` / `aliases.get/update` / `mentions.query` / `search` | 8 |
| [DOCX取込み](documents/imports/README.md) | `document.import_docx_file/import_docx/propose` | 2 |
| [バックアップ・復元](documents/recovery/README.md) | `recovery.list/read/write/remove` / `backup.create/restore_file/restore` | 5 |
| [メタデータ・条件集合](documents/metadata/README.md) | `metadata.schema.get/set` / `metadata.update` / `collections.save/query/delete` | 1 |
| [通し原稿・範囲読取り](documents/reading/README.md) | `manuscript.index` / `document.read_range` | 4 |
| [スニペット](documents/snippets/README.md) | `snippets.read/write/set/get` | 1 |
| [調査資料・引用・ブラウザ](research/sources/README.md) | `research.get/set/context` / `sources.clip.create` / `research.browser.*` | 9 |
| [場面カード・構成・伏線](research/structure/README.md) | `research.get/set（scene_cards/cards/links/foreshadows）` | 8 |
| [日付・時系列](research/timeline/README.md) | `timeline.layout/update` / `research.get/set` | 5 |
| [知識・開示境界](research/knowledge/README.md) | `research.context` / `research.get/set（knowledge）` | 4 |
| [要約・更新対象](research/summaries/README.md) | `research.get/set（summaries）` / `research.context` | 3 |
| [シリーズ設定・依存](series/README.md) | `series.view/compare/adopt/dependencies` / `series.entity.get/update` / `series.attach/bindings` | 7 |
| [工程・質問・再開](writing/tasks/README.md) | `writing_task.plan/get/list/update/resume/ask/answer/finish` | 6 |
| [創作方針・採否](writing/memory/README.md) | `writing.memory.list/preflight/propose/decide/context` | 7 |
| [目標・進捗・見積り](writing/progress/README.md) | `writing.goals.get/set` / `writing.progress.query` | 7 |
| [AIの接続・許可範囲](ai/permissions/README.md) | `ai.grant/revoke/proposals/apply/reject` / `Main側のAI接続・認証・送信範囲管理` | 2 |
| [レビュー・再確認](ai/reviews/README.md) | `review.run/cancel` | 3 |
| [AI会話・分岐・チェックポイント](ai/sessions/README.md) | `session.*` / `ai.branch` / `ai.checkpoint.status` / `pi.steer/follow_up` | 3 |
| [根拠・成果物](ai/evidence/README.md) | `artifact.create/list/describe/read_page/gc` / `Main側の根拠ID登録と原文表示` | 1 |
| [読み上げ・発音辞書](speech/README.md) | `speech.voices/status/play/pause/resume/stop/previous/next` / `speech.dictionary.get/set` | 11 |
| [出力・素材・形式変換](exports/README.md) | `export.submit/list/status/cancel` / `presets.get/set` / `asset.import/import_file` | 9 |
| [メモリ・資源・端末・更新](runtime/README.md) | `runtime.trim_memory/release_memory` / `hardware.*` / `memory.*` / `self-care.*` / `update.*` | 13 |
| [プラグイン結果・権限表示](plugins/README.md) | `plugin.install/call/deactivate/uninstall` / `plugins.run/activate/deactivate` | 2 |
