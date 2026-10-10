# 設計判断（2026-10-09）

- ADR-001: Electron Main → Rust 子プロセスへ認証済み JSONL RPC。要求ID、API 1.0、エラー分類、30秒RPC期限、出力ジョブのキャンセル／120秒期限。Renderer は sandbox / contextIsolation / nodeIntegration=false、限定 preload API、送信元検証とCSP。Core障害時は未保存バッファを残し再起動・競合検査。
- ADR-002: Workspace/projects/<UUID>/project.toml と .novel/structure.json を正本メタデータとする。Markdownは別ファイル。スキーマ1、未知バージョン拒否。安定IDの相対ファイル名、論理階層／順序。保存は同じディレクトリの一時ファイルへwrite+fsync+rename+親ディレクトリfsync、比較ハッシュによる外部変更競合検出。履歴は各成功保存の前後を記録。削除は構造から除外しファイルと構造履歴を保持。改行形式は原稿ごとに維持。
- ADR-003: プラグインはNodeのWASM実行ホストに限定。WASI・ファイル・ネットワーク・shellを提供しない。Capabilityゲートを通るJSON ABI。実行タイムアウト、64MiBメモリ上限、例外後ホスト再起動。UIは宣言的ビューのみ（任意スクリプト禁止）。API SemVer互換検査。署名は未検証と表示、起動時自動有効化しない。
- ADR-004: Pandoc 3.1.11.1 DOCX、Typst 0.14 PDF。日本語Noto Serif CJKを同梱。Pandoc ASTのhard_line_breaksで単一改行維持、空行は段落境界、場面境界は水平線、章は見出し＋明示改ページ。DOCXとPDFのページ一致は保証しない。reference.docxとPDFテンプレートは別設定。変換は入力コピー／一時ディレクトリで行い、成功のみ成果物確定。外部URLは出力時取得しない。
- ADR-005: Pi SDKは専用Node Host。組込のshell／writeツールを一切供給せず、小説用read/search/proposeのみ。applyはRendererの差分承認コマンド専用、Coreが保存時リビジョンと承認対象を検査。本文送信前に対象と送信先を表示。認証はプロバイダー抽象化、Electron safeStorageで暗号化（Linux basic_textは拒否）。ユーザー指示により認証作業は後回し。SIWCの資格取得・プラン利用確認は未実施、実装保証しない。
- O-01: 検証可能なLinux x64を開発検証対象に固定。Windows x64 / macOS arm64はリリース候補、OSごとの署名・IME・同梱バイナリ・キーチェーンは実機検証後に保証。
- O-10: 初期はUTF-8走査検索（再生成可能なキャッシュ不要）。100万字の反復ベンチマークで目標2秒を検査。
- O-12: 自動履歴は直近100版/文書。バックアップはZIPに正本・メタデータ・画像・履歴・プリセットを含む。ユーザーに明示し、ZIP内path traversal/symlink/展開上限を拒否する。スキーマ更新は未定義の未来版を安全拒否。

- 検証による追加判断: 出力履歴をプロジェクト内JSONに永続化し、再起動時の未完了ジョブは「中断」にする。バックアップ移動後の成果物パスは相対名から再解決。診断は本文・トークンを含めず200件保持。Linux ConverterはPR_SET_PDEATHSIGでCore異常終了時に終了。WASMは独立Workerの1.8秒watchdog、線形メモリ64MiBと有限テーブル上限で制限。

- 後続拡張: 資料・時系列・関係・伏線・引用注釈・要約は `.novel/research.json` に保存しCASで競合を拒否。AIには現在版の承認対象要約だけを返す。Web資料は別Sessionの隔離BrowserWindow、preloadなし・Nodeなし・permission拒否。Gitは任意ローカル操作、hooks／filter等の外部処理設定を拒否。
- LibreOfficeはP1の任意依存。独立UserInstallationと一時DOCXで変換し、通常のTypst経路を維持。Linuxではcancel/timeout時にConverterのプロセスグループを終了。Core異常終了時のPDEATHSIGは直接子プロセスに適用され、外部エンジンが独自にdetachした子までの保証は追加の実機ゲート。
- DOCXの取込はMarkdownへ変換して差分提案し、明示承認まで正本を変更しない。完全な書式往復は保証しない。

- Editorの文書切替: Monaco 0.55の単語強調がDelayerのキャンセル時に未処理のPromise rejectionを残すため、単語強調を無効化。検索・置換と内部リンク診断を用いる。診断・補完は設定で無効化可能。保存完了の状態と進行中Promiseは同期的に参照できるよう保持し、終了時に保存結果を待つ。

- Windows 11 x64: 開発／配布のCoreとConverterは.exeを選択し、公式Windows用ツールをSHA-256固定で同梱。CoreはMSVC静的CRTまたはGNUでビルド。保存にMoveFileExWのREPLACE_EXISTING＋WRITE_THROUGHを使い、共有違反では旧版を保持。CoreをKILL_ON_JOB_CLOSEのJob Objectに所属させ、各Converter/Gitを停止状態で生成→子Jobへ割当→再開し、キャンセルとCore異常終了で子孫を停止。Rendererのsandbox/CSPは維持。TypstのVC++ランタイムは公式インストーラーを同梱し、実行は行わない。
- Windowsパス: Rustの\\?\形式とNodeの通常形式を同じ名前空間で比較。junction等のreparse pointを拒否。Windows予約名・末尾の空白/ピリオド・ZIPの大文字小文字だけ異なる重複を拒否。同名成果物の同時出力もWindowsの大文字小文字を区別しない扱いで排他する。画像とreference.docxは変換作業ディレクトリへコピーし、Pandocには相対パスで渡す。
- Windows Main異常終了: CoreはMainのプロセスハンドルをSYNCHRONIZE権限だけで監視し、親の終了時にExitProcessでJobを閉じる。Mainが強制終了してもCore/Converterの子孫を残さない。監視用PIDとRPCトークンは外部Converter/Gitへ渡さない。

- ADR-006（実装）: 自己改善はMain常駐の決定的な点検→定型対処→再確認。IME・入力直後・保存・AI/Plugin中は延期。本文とUndoを保持し、失敗3回で停止して停止状態を永続化。定期点検はモデル・認証から独立する。
- ADR-007（0.3.0で実装）: Piの共通ライフサイクルにauthor/maintenance profileを持たせ、別会話・Grant・ツールを用いる。run世代、予算、単一終端イベント、完了メッセージのSDK会話復元、読取版固定のパッチ提案とレビューdigestを導入。保守Piは定型対処を提案し、モデル終了と明示承認後にSelfCareLoopが条件を再検査する。SDKディスクjournalは使わず、Core管理の制限付きチェックポイントからinMemoryへ復元する。SDK分岐/圧縮は未実装。詳細は [運転仕様](pi-harness.md)。

- 文書切替と承認Undo（0.3.0）: controlled valueの反映時にMonaco/Reactの旧onChangeが発火しても、現在のモデルURIと最新propsを照合して以前の文書へ書き戻さない。承認適用は入力ロック中でもmodel.pushEditOperationsで独立したUndoを残す。比較は前後の空白を省略せず、全角空白を含む変更を確認できるようにする。

- ADR-008: アプリ全体の4GiB保護は通常の自己改善設定と分離し常時有効にする。Rust子プロセスがOSの子孫プロセスを計測し、Mainで入力・新規処理を停止→数値診断をfsync→定型整理→3.5GiB以下の2計測で再開する。共有を含むRSS/Working Set合算による監視上限とOS割当上限は区別する。原稿・Undoを保持し、計測不能やログ失敗を成功と扱わない。[仕様](memory-safety.md)。
