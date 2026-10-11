# 検証記録

環境: Linux x64コンテナ、Node 24.19.0、Rust 1.99.0、Electron 38.2.0（Chromium）、Pandoc 3.1.11.1、Typst 0.14.0、日本語Noto Serif CJK。実ElectronはXvfb上でPlaywrightから操作。

## 自動チェック

- `cargo test --workspace`: 原子保存UTF-8、traversal、symlink、ランダム文字列roundtrip。15テスト（RPC行の容量・再同期、変換出力の読み捨て、エラー分類、出力履歴の書込み失敗、property test、既存版の置換、Windows予約名を含む）。
- `NOVEL_LIBREOFFICE=/workspace/novel-tools/libreoffice python3 -m unittest discover -s tests -p 'test_*.py' -v`: 61テスト。保存/強制終了/競合/履歴/構造/AI承認/権限/バックアップ/画像/テンプレート/出力/100万字検索、WASM無限ループ・メモリ上限・直接ファイルimport拒否、table上限、JSON ABI、SDK検証、資料・要約CASと権限、Git hooks/filter拒否、HTML画像埋込・EPUB、LibreOffice、DOCX承認待ち取込。
- `npm run check`: TypeScript型検査。
- `cargo clippy --workspace --all-targets -- -D warnings`: Rust lint。
- `DISPLAY=:100 npm run test:e2e`: 実Electronの日本語入力、スニペット、検索、2文書、PDF/DOCX、Pi SDK模擬プロバイダー、承認/Undo、WASM異常終了、Core再接続。Chromium `Input.imeSetComposition` → `Input.insertText`によるIME変換中の保存とshortcut抑制。3ペインと設定復元、Renderer例外なしも確認。計38テスト。自己改善の設定復元・IME中延期・キャッシュ整理後の本文とUndo維持・Core自動復旧も確認。閉じたタブの解放・再読込、未保存とUndo維持、保存IO失敗時の自動再試行停止・手動復旧も確認。資料の保存・再読込、SDKの複数Provider、Piカスタムツール、Web資料の隔離、リンクlinterも検証。

## 検査した出力

DOCXはZIP内OpenXMLの本文、Heading1、BodyText/FirstParagraph、hard break、footnoteReference、用紙/余白、reference.docx内の独自スタイル、PAGEフッターを検査。XMLは標準パーサで読めることを検査。

PDFはPyMuPDFで日本語文字抽出、章順、改ページ、A4/A5の媒体サイズ、画像の埋め込みを検査。変換失敗・キャンセル前後のMarkdownハッシュが不変であることを確認。

LibreOffice 25.2.3.2がDOCXを読み込んでPDFへ変換するテストで、日本語・章順・A5用紙・章改ページを確認。Microsoft Wordの実GUIとWindows/macOSのネイティブIMEは未実施。ChromiumのcompositionテストをOS固有のIME全般の合格とはみなさない。

## 性能

`benchmark.json` に100シーン・100万字規模の20回検索p95を保存。コンテナの値を一般端末の保証値にはしない。500シーン・100万字作品で入力→次フレームp95 31.77ms（50入力）、ウォーム起動p95 1845ms（5回）。入力時にツリー全体を再描画する実装は目標を超えたため、ツリーとエディタ設定をメモ化して修正。基準実機では再測定。

## 配布・認証

Linux x64の未署名ディレクトリビルドを作成し、同梱Core/Converter/フォント/Piの起動を別の一時ワークスペースで確認済み。公開配布前にWindows/macOSの同梱バイナリ、署名、更新、ライセンスの対応ソース監査を行う。

認証を要する実プロバイダー接続、公式SIWCの利用資格、ChatGPTプランによる実行はユーザー指示で後回し。認証情報を取得・利用したテストは行っていない。

2026-10-10のLinux側の自動テストはRust 15＋Python 61＋Electron 38＋パス境界Node 4＋文字数・診断Node 5＋自己改善Node 14＋メモリ保護Node 13＝150ケース。Electronの38ケースは同梱Linux配布ビルドでも再実行。Windows用バイナリの検証はwindows-validation.mdで区別して記録。認証を使うケースは合計に含めない。

機械可読の結果は `checks.json`、画面例は `workbench-demo.png`、日本語PDFの目視確認は `export-japanese.png`。終了時の保存競合警告・コピー解決・正常保存終了も画面テストに含む。

## エラー・メモリ改善

40原稿を2周、計80回開閉したGC後のJavaScriptヒープ増加は改善前15,258,524バイト、改善後3,654,904バイト（76.05%減）。2周目の追加増加は357,656バイトで、Renderer例外は0件。これは同一Linux環境におけるヒープ増加の比較で、アプリ全体のRAM削減率ではない。容量制限・保存復旧・再現方法は [安定性検証](stability.md)。

アプリ全体の4GiB到達時の入力停止・数値ログ・整理・再開は [メモリ保護](memory-safety.md)。

## 付箋・ノード・時系列

`tests/e2e/planning.spec.ts` の5ケースで、色付き付箋、文書ノード、接続、ドラッグ保存、時系列の自然順／数値順／レーンと編集・削除、資料の保存競合、Ctrl+S、作品切替、152カードの表示範囲と50件ページ、4GiB保護中のChromium IME確定、未保存メモの終了時保存・再起動を確認。`tests/test_planning.py` の2ケースで旧形式の互換、CAS、Core再起動、AIへの付箋の非公開、文書削除後の編集、座標・重複ID・接続先・他作品参照・容量・権限の拒否を確認。Windows Coreでもこの2ケースを実行。使い方は [構成ボード](planning.md)。

前回のUI・メモリ更新の配布ビルドで33件すべて合格（81.478秒）。同梱Main・preload・HTML/CSS/JavaScriptとCoreのハッシュがビルド出力と一致することも確認。

## UIとメモリの追加改善

`tests/e2e/memory-ui.spec.ts` の4ケースで、エディタの遅延ロード、画面を横断する接続、再表示時の位置、未保存メモとネイティブUndo、ログ失敗時に整理しないこと、ログ保存後の解放、長文プレビューの末尾とDOM保持・サニタイズを検証。前回のUI・メモリ更新ではソース33件は80.384秒で合格。3段階の改善と最終2回の測定は [結果](memory-ui.md) に保存。

再起動後の3ペインすべてのエディタ読込完了を待つ検査を追加し、前回配布版でworkbenchの14件を追加確認（26.584秒）。この再検証は現在の150件のユニーク件数に重複加算しない。

## 定型文・執筆補助の追加

フォームでの管理、検索・お気に入り、組込み7定型文、選択した文章の文字保持、配列の呼出語、連動する入力位置、キーボード挿入、書式とUndoを実装。画面5件とCore3件を追加して検査します。外部更新時の上書き拒否、閉じた入力の保持、通常終了時保存、IME中の保存抑制、4GiB保護と本文を含めない診断も含みます。最終38件の画面操作をソース版・Linux配布版で検証し、実際の件数・時間・メモリ再測定は `checks.json` に記録します。使い方は [定型文](snippets.md)。

今回の最終ソース画面38件は87.410秒、Linux配布版38件は101.640秒ですべて合格。型検査とLinux／WindowsのClippyも合格。同梱Main・preload・HTML/CSS/JavaScript10ファイルとCoreのハッシュが検査したビルド出力に一致し、メモリ測定のUIハッシュも同じことを確認しました。

## 6時間の自律改善・第1段階

集中モード・パネル幅・ホームからの再開・ヘルプ・フォーカス・設定復元を追加。スニペットのIME変換中にメモリ保護が入ってもフォーカスを奪わない検査を含め、Linuxソース画面44件・Node runtime8件・型検査が合格しました。従来の38件とruntime5件を含む件数です。axe-core自動検査の対象3画面で検出違反0件、要目視項目は結果に残しています。画面例・ビルド識別・長時間操作の試運転は [記録](workbench-quality.md)。この時点でWindows実機や更新後の配布版を検証済みとは扱いません。

## 0.2.0の追加検証

2026-10-10。未保存原稿の記録・復旧、起動エラー、設定の退避、二重起動抑止を追加。Electron 44.7.0、DOMPurify 3.4.16で再検査しました。詳細な結果と対象ハッシュは [第2段階の品質記録](quality/iteration-2.json)。

- Linux Core: Rust 15件、Pythonは69件中68件合格・LibreOffice 1件skip。そのLibreOfficeケースは別途実行して合格。
- Node: Linux 39件合格・OS固有8件skip。Windows ElectronバイナリのWine実行は46件合格・junction 1件skip。
- Linux最終配布版: 画面51件合格。保存失敗→強制終了→Unicode原稿復旧とUndo、外部変更→別文書保存、Core手動再接続、連続入力中の定期記録、未確定IME、二重起動を含む。
- Windows Coreの追加復旧検査: Wine上で7件合格・symlink 1件skip。以前のWindowsバイナリ107件の全体検査を今回の版で再実施したとは扱わない。
- 型検査、Rust clippyのwarnings拒否は合格。Linux/Windowsの配布内容は `node scripts/verify-package.mjs linux` / `win32` で照合。
- 最終アーカイブとインストーラー内容は `python3 scripts/verify-distribution.py linux` / `windows` / `installer` で検査する。Setup.exeの内容展開は導入・更新・削除の実機検証ではない。

Windows 11のネイティブGUI/IME/DPAPI/junction、Word、スクリーンリーダー、基準実機の性能は未確認。実モデルと認証は利用者の指定で保留。署名・依存の未解消指摘・ライセンスの不足は [ver1.0の完成条件](release-1.0.md) に残ります。

## 0.3.0の追加検証

2026-10-10〜11。Pi共通ハーネス、完了メッセージのチェックポイント復元、読取版とレビューdigest、執筆/保守の分離、数値分析と承認後の定型対処を追加。[第3段階の記録](quality/iteration-3.json)、[運転仕様と設計の変更](pi-harness.md)。

- Linux Core: Rust 17件、Pythonは77件中76件合格・LibreOffice 1件skip。そのLibreOfficeケースは別途合格。Linux/Windowsのclippyはwarningsを拒否して合格。
- Node: Linuxは46件合格・Windows専用8件skip。Windows ElectronのWine実行は53件合格・junction 1件skip。
- Windows CoreのPython fixture: Wine上で77件中71件合格・6件skip。Pythonと一部SDK/Plugin検査はLinux側、Git/LibreOfficeは任意依存。symlink/reparseは実機ゲート、変換floodは別のWindows Job Object検査で確認。
- Piの画面10件は、再起動後の3往復目、未読部分の保持とUndo、別文書への適用、保守の非混入・承認、HTTP失敗/大量生成、範囲外ツール、中止と遅延応答、範囲/接続先変更、壊れた記録、100回切替と待機Host終了を検査。認証なしの実SDK、デモとループバック模擬HTTPを使用。
- Linux最終配布版の画面61件合格。単独メモリ測定は約98万UTF-16単位・1,000付箋・2,000接続・300出来事で最大917,045,248 bytes（約875MiB）、120入力p95約34ms、画面例外0件。基準実機の保証値ではない。
- Windows配布物内の実行ファイル・app.asarのPi/WASM・同梱CoreによるWine試験2件合格。WindowsのGUI・IME・導入/削除の合格とは扱わない。
- Linux/Windowsパッケージ内のdist全ファイルとCoreをビルド出力に照合。アーカイブ/Setup.exeの全収録ファイルをハッシュ検査。インストーラーは未署名。npm production監査のhigh 2件とライセンス/対応ソースの残条件は引き継ぐ。

試験中に、大きな原稿の承認後Undo、エディタ切替時の旧文書への書き戻し、接続ライブラリ側の自動再試行を検出・修正した。最初の失敗を合格として集計せず、修正後の対象試験と最終配布版を検査した。
