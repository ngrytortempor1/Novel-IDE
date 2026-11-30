# 設計判断（ADR サマリー）

- **ADR-001 (プロセス境界)**: Electron Main ↔ Rust Core 間は認証済み JSONL RPC（30秒上限、出力ジョブ 120秒上限）。Renderer は `sandbox` / `contextIsolation` / `nodeIntegration: false` + 制限CSP。Core停止時は未保存バッファ保持。
- **ADR-002 (永続化)**: `Workspace/projects/<uuid>/project.toml` と `.novel/structure.json` を正本メタデータ、Markdown を独立ファイルで保持。書込みは一時ファイル→fsync→原子置換（Windows は `MoveFileExW` + `WRITE_THROUGH`）と SHA-256 競合検出。自動履歴直近100版。
- **ADR-003 (拡張)**: 第三者実行は WASM 隔離ホスト限定（1.8秒 watchdog / 64MiB / WASI・FS・network・shell 不可）。UI拡張は静的宣言のみ。起動時の自動有効化なし。
- **ADR-004 (出力)**: Pandoc DOCX / Typst PDF（Noto Serif CJK 同梱）。単一改行維持（`hard_line_breaks`）、空行は段落境界。一時作業領域へのコピーで変換し失敗時も元原稿不変。
- **ADR-005 (AI)**: 専用 Node Pi Host。組込 shell/write なし、承認済み範囲の `read/search/propose` のみ。`ai.apply` は著者レビュー・`proposal_digest`・現在版検査を経て Core が適用。認証情報は OS `safeStorage` 暗号化。
- **ADR-006 / 007 (自己改善・保守Pi)**: 決定的点検→定型整理→再確認（3回連続失敗で自動停止）。保守Piは数値診断のみ参照し本文非アクセス。会話チェックポイントは Core 側で CAS 保存。
- **ADR-008 (4GiB保護・プロセス寿命)**: 1秒間隔で全子孫プロセス RSS/Working Set を監視（[仕様](memory-safety.md) / [運転仕様](pi-harness.md)）。Windows Job Object (`KILL_ON_JOB_CLOSE`) / Linux `PR_SET_PDEATHSIG` 監視役で子孫残存を防止。
- **その他**: Monaco 単語強調無効（切替時未処理 rejection 回避）、制御値反映時は URI・版照合で旧文書書戻しを防止、`.novel/research.json` は CAS 管理、Web資料ブラウザは preload/Node/権限なし。
