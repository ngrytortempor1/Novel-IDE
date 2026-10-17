# 1.6整備前のWindows案内（履歴）

以下は以前の版の記録です。現在の案内は[Windowsの起動](../windows11.md)を参照してください。

# Windows 11 x64版の起動

現在のWindows x64版は **Ver1.5.1** です。[GitHub Release](https://github.com/ngrytortempor1/Dovel-IDE/releases/tag/v1.5.1)からSetupまたはZIPを取得できます。原稿を保存して旧版を通常終了し、Setupで導入するか、ZIPをすべて展開して **Novel IDE.exe** を起動してください。開発環境の完成フォルダーは `release\v1.5.1\win-unpacked`。

F1／上部の「使い方」から29分野・319項目のガイドを検索できます。各画面の使い方ボタンからも説明を開き、閉じると入力中の作業へ戻れます。[変更と使い方](../release-1.5.1.md)。検証範囲・添付のSHA-256はReleaseのverification.jsonとSHA256SUMS.txtを参照してください。以下は旧版の記録です。

**Ver1.5.0** の資料庫と世界観ブランチは「執筆管理」→「資料庫と世界観」から利用します。[操作と範囲](../release-1.5.0.md)、[実装・検証記録](../research-worlds-1.5.md)。AIは既存のSign in with ChatGPT接続を利用できます。配布物の識別と最終検証結果は[GitHub Release](https://github.com/ngrytortempor1/Dovel-IDE/releases/tag/v1.5.0)の添付を参照してください。完成フォルダーは `release\v1.5.0\win-unpacked`。[添付の再取得照合](../quality/v1.5.0/github-delivery.json)も完了しています。以下は1.4.3以前の配布履歴です。

以前のWindows版は **Ver1.4.3**。[GitHub Release](https://github.com/ngrytortempor1/Dovel-IDE/releases/tag/v1.4.3)から取得できます。旧版で原稿を保存して通常終了してから、Setup.exeで導入するかZIPをすべて展開して **Novel IDE.exe** を起動します。開発環境の完成フォルダーは `release\v1.4.3\win-unpacked`。[変更と使い方](../release-1.4.3.md)、[10案の実装範囲](../proposal01-implementation.md)。原稿タブの「場面・資料・改稿」から、場面の確認、保存ビュー、構成、改稿などを利用できます。Windows 11 x64向け、未署名。作品は従来の保存先を使えます。以前の版の記録は以下に保持します。

以前の完成版は**個人利用1.1.0**です。`release\chatgpt-1.1.0\win-unpacked` フォルダーの **Novel IDE.exe** を起動します。`resources` などの付属ファイルも一緒に保持してください。AI接続で「ChatGPTプラン」を選び、**Sign in with ChatGPT**から本人ログインを行います。[接続手順](../chatgpt-integration.md)と[1.1の変更](../release-1.1.md)。同じ利用者プロファイルの1.0が起動中なら保存して通常終了してから1.1を開きます。

完成した1.1は[非公開GitHub Release v1.1.0](https://github.com/ngrytortempor1/Dovel-IDE/releases/tag/v1.1.0)にも保存しています。ZIPをすべて展開し、Novel IDE.exeを起動してください。以前の完成した1.0.0とReleaseも保持。[1.0の最終監査](../quality/personal-1.0-audit.json)と[成果物の識別](../quality/personal-1.0/candidate-assets.json)は当時の記録です。

## 過去の0.4.3 Setup / ZIP

**Novel-IDE-0.4.3-windows-x64-Setup.exe** を実行し、日本語の導入画面でインストール先を選びます。標準では現在のユーザー用にインストールします。アプリ本体・変換ツール・フォント・README・詳しい説明・デモ作品をまとめて導入するため、導入時のネット接続、Node.js、Rust、Python、Gitは不要です。

完了画面の「README（使い方）を開く」で日本語の説明をメモ帳で開けます。アプリの起動は同画面のチェックか、デスクトップ／スタートメニューの **Novel IDE** から行います。スタートメニューの **Novel IDE → README-ja** でも説明を開けます。インストール先に `README-ja.txt` と `README-ja.md`、詳細を `docs` に保存します。

削除はWindowsの「設定 → アプリ → インストールされているアプリ → Novel IDE」から行えます。標準のDocumentsの作品フォルダーとAppDataの設定は保持します。インストール先はアプリ専用フォルダーなので、作品はそこに保存せず、Documentsなど別の場所へ保存してください。

ZIP版 `Novel-IDE-0.4.3-windows-x64.zip` も用意します。「すべて展開」後に **Novel IDE.exe** を起動し、resourcesなど全ファイルを一緒に展開してください。

PDF出力に使うTypstは **Microsoft Visual C++ 2015–2022 Redistributable x64** を必要とします。未導入の場合は、同梱の `resources/tools/runtime/vc_redist.x64.exe` を開いてMicrosoftのライセンスとインストール画面に従ってください。14.44.35211.0の公式・未改変インストーラーです。既に同等以上のx64ランタイムがある場合は再導入不要です。今回、このインストーラーの実行や認証は行っていません。

「新しい作品」で作品を作り、部・章・シーンを追加します。入力停止後2秒で自動保存、Ctrl+Sで明示保存。Ctrl+Pで文書、Ctrl+Shift+Pでコマンド、Ctrl+Shift+Fで本文を検索できます。出力パネルでPDF/DOCX/HTML/EPUB、対象、用紙、余白、フォント、表紙などを選びます。生成したPDFはアプリ内で表示します。

上部の「構成ボード」で色付き付箋・ノードと接続線を整理できます。「時系列管理」では出来事の順序・レーン・メモを編集できます。作品ごとに保存し、Ctrl+S、作品切替、通常終了時に未保存入力を保存します。[使い方](../planning.md)。

「スニペット」で定型文を作成・検索・お気に入り管理できます。会話・人物・場面・世界設定・伏線・推敲・章構成の7種類を用意しました。Ctrl+Alt+Sで検索して挿入し、Tabで入力位置を移動します。原稿上の執筆補助では太字・斜体・会話括弧・内部リンク、選択文からの登録を利用できます。[使い方](../snippets.md)。

設定の「ワークスペースを変更」から、インストール先（ZIP版は展開先）の `demo-workspace` を選ぶと、3章・5シーンのデモ作品と出力例を開けます。通常の保存先はDocumentsの `Novel IDE Workspace`。アプリ設定はユーザーのAppDataに保存され、作品本文は通常のUTF-8 Markdownです。LinuxのバックアップZIPを空のWindowsワークスペースへ復元できます。Windowsで使えない名前や、大文字小文字だけ異なる重複ZIP項目は明示的に拒否します。

AIは模擬プロバイダーで差分の提案・承認・Undoを確認できます。実プロバイダー、APIキー、正式なSign in with ChatGPTの認証はユーザー指示で保留。編集・保存・検索・通常の出力は外部サービスへの認証を必要としません。

0.4.3で実Microsoft IME、Wordの人工A5原稿、実RSSによる4GiB保護、手元のPCで検索結果表示を含む性能を確認しました。[0.4.3の検査記録](../quality/iteration-7.json)、[性能](../quality/iteration-8.json)。長時間検査で履歴比較の非同期例外を発見したため、0.4.4で計算の取消とモデル解放の順序を修正。修正後のソース/実行用フォルダーGUI各65件と内容照合50件が成功しました。[第9段階](../quality/iteration-9.json)。0.4.4の1時間検査は3272サイクルと全500原稿・再起動3文書の照合が成功しました。キーボード/読み上げ・現行版性能・実4GiBと実IMEの組合せ・最終要件監査は未完了です。実資格のDPAPIは保留し、インストーラーの導入/削除は現在の個人利用の範囲に含めません。

## Windowsでソースからビルドする場合

Node.js 24、Rust stableのMSVCツールチェーン、Visual Studio Build Toolsの「C++によるデスクトップ開発」が必要です。PowerShellで以下を実行します。

```powershell
npm ci
npm run build
npm start
npm run package:win
```

Windows用Pandoc/Typst/ランタイムインストーラーは公式配布元からバージョンとSHA-256を固定して取得。日本語フォントと一緒に同梱します。アプリを利用する段階ではこれらのダウンロードは不要です。CoreのMSVCビルドはCRTを静的リンクします。

検証にはPython 3.12とPyMuPDFも用意し、`npm test`、`npm run test:platform`、`npm run test:e2e` を実行します。Windows用のプロセス停止・junctionテストは、Developer PowerShellで `cl /nologo tests/fixtures/windows-converter.c /Fe:target/windows-converter.exe` を実行してから `npm run test:windows`。`.github/workflows/desktop.yml` に同じネイティブWindowsの検証手順を保存しています。初回CIの失敗を修正し、[最新のDesktop CI](https://github.com/ngrytortempor1/Dovel-IDE/actions/runs/38224064278)でソース版と配布版を別々に検査し、両OSの全工程が成功しました。最新の停止理由と実機手順は [引き継ぎ](../../HANDOFF.md) を参照してください。

## Windows 11実機で残る受け入れ項目

- Setup.exeで日本語・空白の保存先へ導入し、完了画面とスタートメニューからREADMEを開く。再インストール後も作品が残り、削除後もDocumentsの原稿とAppDataの設定が残ること。
- 日本語と空白を含む保存先で新規作品、シーン、分割表示、検索、再起動後の復元。
- Microsoft IMEの変換中にCtrl+S・補完を発火させず、確定後に保存。Undo/Redoを含む。
- 画像・脚注・章見出しを持つDOCXをWordで開き、PDFを内部プレビューで表示。
- 保存済み版からの強制終了復旧、外部編集の競合、別文書への退避、バックアップ移行。
- 変換中のキャンセルとCore停止で子プロセスが残らず、通常の保存が継続する。
- NTFS junctionの作品外参照を拒否し、任意のGit操作がhooksを実行しない。

依存ライセンスは `resources/tools/licenses` とElectronの `LICENSE*`。Visual C++ランタイムの利用条件は公式インストーラー内で確認できます。旧版の残ゲートは[退避した課題一覧](../../Gomibako/docs/backlog.md)に保持しています。現在の検証範囲は[1.4.0の変更と検証範囲](../release-1.4.0.md)を参照してください。

## アプリ内の自己改善

設定画面の「自己改善ループ」で定期点検・未使用メモリ整理・停止Coreの自動復旧を利用できます。ON/OFF、間隔、目安、対処履歴を確認できます。原稿とUndoを保持し、入力・保存中の対処を延期します。詳細は [運転仕様](../self-care.md)。執筆AIと保守AIを共通ハーネスへ統合し、権限と会話を分離しています。保守分析は点検数値だけを使い、対処は承認後に現在の状態を再確認します。[Piの運転仕様](../pi-harness.md)。

## 4GiBメモリ保護

Main・画面・Core・AI・Plugin・変換処理の常駐メモリ合計を独立したWindowsネイティブ監視で計測します。4GiB到達時は入力停止→原因ログ→整理、3.5GiB以下の連続計測で再開。通常の自己改善OFFでも有効です。OSによる瞬間的な割当禁止ではありません。[仕様とログ](../memory-safety.md)。

画面外のプレビュー描画と接続線を省略し、閉じたボードの保存済みデータを解放します。エディタは原稿を開くまで読み込みません。未保存入力・Undo・IMEは保持します。[改善と測定範囲](../memory-ui.md)のメモリ量はLinuxで測定したものです。

## 0.4.0の執筆画面と復旧

Piの会話を履歴から再開できます。大きな原稿は抜粋の範囲だけを提案し、適用は版・digestの照合とUndoを残します。自己改善パネルのPi分析は原稿・執筆会話を渡さず、数値を使って定型対処を提案します。詳しくは [Piの運転仕様](../pi-harness.md)。認証は保留を続けています。

Ctrl+Alt+Enterで集中モード、Escで元の配置に戻ります。左右パネルの幅はドラッグまたは境界の矢印キーで変更して保存できます。F1で使い方とショートカットを確認できます。

起動失敗時は再試行、壊れた設定は退避して初期化できます。未保存原稿の復旧用記録が残っていれば、保存済み原稿と比較し、編集に戻すか別文書として保存できます。外部で変わった原稿は自動で上書きしません。記録の間隔・容量・保護の限界は [復旧の説明](../recovery.md) を参照してください。

Electron 44.7.0を使用し、DOMPurifyなどの依存を更新しました。ライセンス表示はインストール先の `THIRD-PARTY-NOTICES.txt`、不足と対応ソースなどの配布ゲートは [ver1.0の完成条件](../release-1.0.md) に残しています。

## 0.4.0の操作改善

原稿上部の「見出し」で章・節を検索して移動できます。コードブロックを除き、表示を最大256件に制限します。会話履歴は読み込んだ題名とモードで絞り込み、続きの50件を追加できます。Piではモデル/ツール回数・残り時間・生成容量、読み取った原稿名・版・範囲を確認できます。応答だけでなく推論とツール引数も生成上限に含めます。

0.4.1ではLinuxの出力処理に監視役を追加し、Core強制終了・変換完了・キャンセル時に同じプロセスグループの子孫を停止します。[変換処理の寿命管理](../converter-lifetime.md)。
