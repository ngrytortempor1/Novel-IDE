# Core API / Plugin SDK 1.0

Core は stdin/stdout JSONL の独立プロセス（認証トークン検証・RPC上限 30秒 / 出力ジョブ 120秒）。要求 `{id, api_version:"1.0", actor, token, method, params}`、応答 `{id, result}` または `{id, error:{code, message}}`。

| 区分 | 主なメソッド |
|---|---|
| Workspace / 構造 | `workspace.list`, `project.{create,structure,recover}`, `node.{create,update,delete}` |
| 文書 / 検索 / 資料 | `document.{read,check,write,propose}`, `search`, `research.{get,set,context}` |
| Git / 設定 / 履歴 | `git.{init,status,commit}`, `settings.{get,set}`, `snippets.{get,set,read,write}`, `presets.{get,set}`, `history.{list,read,restore}` |
| 分岐 / 保守 / 添付 | `world_branch.{plan,fork,get,lineage,diff}`, `backup.{create,restore}`, `asset.import` |
| 出力 / AI / 会話 / 拡張 | `export.{submit,status,cancel,list}`, `ai.{grant,revoke,propose,proposals,apply,reject}`, `session.{save,list,read}`, `plugin.{install,deactivate,uninstall,call}` |

## 原稿・出力・AI 契約

- **版検査**: `document.write` は `{project_id, node_id, revision(SHA-256), content}` が必須（不一致時 `CONFLICT`）。`structure` は `_revision` で CAS 管理。
- **AI提案と適用**: `ai.propose` は `base_revision` と `after` または `patches`（Unicodeコードポイント半開区間・1〜64個・Pi経由時は `before` 必須）を指定。`ai.apply` は UI 専用で `approved:true` と `proposal_digest` を検証し、履歴を保存。
- **出力 / DOCX取込**: `export.submit` は範囲・順序・`preset`（`typst` / `libreoffice` 等）を指定し、コピー上で変換（元Markdown不変）。10MB以下のDOCX取込も一時領域で変換し承認待ち提案として登録。
- **会話記録**: `session.list/read`、Main専用の `session.checkpoint.read/write`（[Piハーネス仕様](pi-harness.md)）。

## オプトイン ローカル HTTP API (Electron Main)

設定から明示起動した場合のみ `127.0.0.1`（既定 `18420`）で Bearer 認証付き HTTP API を待機:
`GET /v1/health`, `/v1/projects`, `/v1/projects/:id/nodes`, `/v1/projects/:id/documents/:nid`, `/v1/projects/:id/world`, `POST /v1/projects/:id/search`, `POST /v1/ai/{run,stop}`, `POST /v1/projects/:id/proposals`。

## 制限・システム IPC

- **容量上限**: 原稿 20MB / JSONL 1行 100MB / Main待機 128要求・64MiB / 添付 50MB / DOCX 10MB / ZIP 512MB / 同時出力 4件（stdout 64MiB, stderr 1MiB）。
- **自己改善 / メモリ保護 (Main IPC)**: `self-care.{status,configure,run,renderer-report}`、`memory.{status,retry,open-logs}`、UI専用の `runtime.release_memory`（キャッシュのみ解放、正本不変）。
- **スニペット**: `snippets.read/write` で CAS 保存（最大256件・JSON 1MB・1本文 32KB・呼出語 8個）。詳細: [定型文](snippets.md) / [拡張開発](plugin-development.md)。
