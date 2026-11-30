# Novel IDE 要件定義書 (NIDE-REQ-001)

日本語小説向けのローカルファースト統合執筆環境（Electron Workbench + Rust Core + 疎結合拡張 + Pi Agent Host）。Markdown（UTF-8）を正本とし、オフラインでの執筆・保存・検索・基本出力がAIなしで完結する。

## 1. 確定設計原則・構成

| 要素 | 責務 | 境界・原則 |
|---|---|---|
| Electron Workbench / Main | ウィンドウ、エディタ UI、IPC 検証、OS 連携 | Node 無効・`contextIsolation`・sandbox・CSP 適用 |
| Rust Core (独立プロセス) | 作品・文書・検索索引・履歴・権限・出力ジョブ | stdio JSONL のみ（無認可パス・任意ポート公開不可） |
| Pi Agent Host (Node/TS) | セッション管理、文脈検索、差分提案 | 無制限書込不可。承認 (`ai.apply`) 経由で Core が適用 |
| Export Adapters | Pandoc (DOCX) / Typst (PDF) / EPUB / Web変換 | 一時領域コピーで実行。変換失敗時も Markdown 正本不変 |
| Plugin System | WASM 隔離実行 / `runtime:"ui"` 宣言拡張 | 最小権限・タイムアウト監視・静的宣言ベース |

## 2. 機能要件サマリー (P0 / P1)

| 領域 | 主要要件 | 受け入れ基準 |
|---|---|---|
| UI・編集 | Activity Bar / Explorer / 分割 / パレット、UTF-8 MD、IME保護、スニペット、Web傍点・縦横/スマホプレビュー | 2文書同時表示、IME変換中の誤発火なし、設定復元 |
| 作品・資料 | 作品/部/章/シーン安定ID管理、人物/世界観/用語/逆リンク、全文検索、隔離Webブラウザ | 並替後もリンク維持、100万字規模検索 p95 < 2秒 |
| 保存・復旧 | 入力停止後2秒自動保存、原子書換、履歴スナップショット、外部競合解決、ZIPバックアップ | 異常終了時に最終保存版を保持、失敗を正常と誤表示しない |
| 出力・変換 | MD→DOCX/PDF/EPUB/HTML、プリセット、Web小説サイト別変換（なろう/カクヨム等） | 日本語・改行・空行保持、出力エラー時に正本不変 |
| AI・認証 | 目的別相談、許可範囲読取、`propose_edit`→明示承認→`apply_edit`、OSキーチェーン保護、ローカルHTTP(任意) | 未承認編集ゼロ、AI停止・未認証でも執筆・保存・出力可 |
| 拡張基盤 | Manifest権限宣言、WASM/UI拡張、Bridge 1.1 承認境界 | 権限外・不正ABIを拒否、拡張停止後も本体保存可 |

## 3. 非機能要件・禁止事項

- **規模・応答**: 100万字/数百シーン対応、入力 p95 < 50ms、ウォーム起動 5秒目標、ログへ本文全文・秘密情報を出力しない。
- **データ保存形式**: `Workspace/projects/<uuid>/` に `project.toml`, `manuscript/*.md`, `.novel/{structure.json, history, sessions}`。`.novel/` 喪失時も Markdown 正本は可読。
- **設計上の禁止事項**: 正本を独自バイナリに閉じ込めない / Core 権限を迂回しない / 未承認 AI 編集を適用しない / 出力失敗で原稿を改変しない / クラウド・特定AIに全体機能を依存させない。
