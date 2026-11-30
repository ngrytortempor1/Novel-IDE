# アプリ全体の4GiBメモリ保護

通常の自己改善設定とは独立した**常時有効**のメモリ保護（4GiB = 4,294,967,296 bytes）。OS 割当上限の強制ではなく、アプリ内の監視と負荷遮断を行う。

## 計測対象

- 独立 Rust 監視プロセスが 1秒ごとに Main 配下（Renderer / GPU / Utility / Core / Pi / WASM / Converter / Web資料窓 / 監視自身）を合算（最大512プロセス、直近10回保持）。
- Linux は `/proc` RSS、Windows は ToolHelp + Working Set（ログには `PrivateUsage` も記録）。他アプリ・外部サーバーは含めない。計測失敗を 0 扱いしない。

## 4GiB 到達時の動作

1. Main が新規要求・入力・自動保存・外部読込を停止（Monaco 読取専用化。進行中 IME は確定待ち、未保存本文・Undo・会話は保持）。
2. プロセス内訳・数値診断を `memory-diagnostics/memory-<時刻>-<UUID>.json`（最大8件×256KiB、**本文・パス・資格情報なし**）へ `fsync` 保存。書込み失敗時は整理を行わず停止維持。
3. Pi / Plugin Host 停止、変換キャンセル・履歴RAMキャッシュ解放（ディスク正本不変）、閉じたモデル・未使用キャッシュ・Web資料窓を整理。
4. 整理後の完全計測が **3.5GiB 以下で 2 回連続**したら再開（自動整理は5秒以上間隔・1上限到達につき3回まで）。

## 検証

`npm run test:memory`（13件）および `tests/e2e/memory.spec.ts`（4件）。実装: `memory-guard.ts`, `memory-diagnostics.ts`, `memory.rs`, `runtime.release_memory`。
