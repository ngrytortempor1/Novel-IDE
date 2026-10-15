# Windows対応の検証記録（2026-10-10）

対象はWindows 11 x64。実行環境はLinuxコンテナ＋Wine 10で、Windows 11の実機そのものではありません。認証・実モデル・署名・外部への公開は実施していません。

## 作成したもの

- Electron 38.2.0のWindows x64版、Rust CoreのWindows x64実行ファイル、Pandoc 3.1.11.1、Typst 0.14.0、日本語Noto Serif CJKを同梱するZIP。
- TypstのVCRUNTIME140.dll依存を確認し、Microsoft公式のVisual C++ 2015–2022 x64ランタイムインストーラー14.44.35211.0を同梱。インストーラー自体の実行やライセンス同意は行っていない。
- Native Windows用のビルド・テスト・ZIP作成手順。GitHub ActionsのWindows runner構成をファイルとして追加したが、外部実行やアップロードはしていない。

## 検証範囲

- Windows CoreのRust単体テスト15件：既存ファイルへの置換、共有違反時の旧版維持、原子保存、日本語・改行、予約名拒否、property test、RPC行の上限・次行再同期、出力の容量制限、エラー分類、出力履歴の保存失敗。Windows用テスト実行ファイルをWineで実行。
- Windows CoreのPython検証52件中49件合格、3件skip、失敗0件（52件68.392秒、任意Gitの検査も同じ実行に含む）。保存・再起動・強制終了・構造・提案承認・権限・バックアップ移行・DOCX/PDF/HTML/EPUB・画像・reference.docx・選択範囲・履歴・資料・大規模検索を同梱Windows実行ファイルとWindows Converterで確認。
- Git for Windows 2.51.0で任意の初期化・ローカルcommit・hooks抑制・filter拒否を確認。Gitは製品の必須依存ではなく、ZIPに同梱しない。
- Windows NodeのJob Objectテスト：変換処理を停止状態で生成してJobへ所属させ、cancel・メモリ保護からの一括cancel・Core強制終了・Main相当の親プロセス強制終了で孫プロセスのheartbeatが止まることを確認。同名成果物の大小文字の衝突も拒否。stdoutの64MiB超過でJobを停止し、4件を超える並列出力を拒否してキャンセルできることも確認。
- 配布版のWindows ElectronをNodeとして実行し、同梱ASAR内のPi SDK模擬Hostで提案→承認前不変→明示承認の流れと、WASM HostのWorkerによる日本語JSON ABIの往復を確認。Job Objectと合わせて7件合格、junctionの1件はWine制約でskip。
- パス境界のNodeテスト4件：長いパス形式、UNC、日本語、空白、別ドライブ、親への移動、大小文字のOS差。
- Linuxの既存検証を再実行し、共通処理の変更後も保存・出力・画面操作が通ることを確認。新しいLinux配布版の画面テスト38件を配布ビルドでも確認。

変換の正しさを検査するテストの待機上限は1ジョブ60秒、アプリ本体のConverter watchdogは120秒。UI・検索の性能は別の計測で評価する。

## 未確認を合格にしない項目

Pythonの追加skipはUnix用の大量出力fixtureで、Windows用の同等試験は別のNode Job Object検証で合格している。Windowsバイナリの実行はRust 15＋Core 49＋Node Host 7＋Node制御/診断/パス36＝107件合格、4件skip。

WineはLinux側symlinkを通常ファイルとして扱い、NTFS junction作成をENOTSUPで拒否する。対応コードとNative Windows用テストはあるが、この2項目はWineでの合格と扱わない。任意のLibreOffice Windows版は未導入。

Wine上のElectron GUIはデバッガー接続が成立せず、Windows画面E2Eの合格は得られていない。Windows 11実機のMicrosoft IME、画面操作、DPAPI、Word GUI、NTFS junction、基準機性能は受け入れゲートとして残す。GUI検証のためにsandboxやcontextIsolationを無効化する変更はしていない。

結果の件数・成果物のSHA-256は `checks-windows.json` と配布ZIPに併置する `release-windows.json` に保存する。Windows実機の確認手順は `windows11.md` に記載。

承認待ち提案32件・64MiBの上限、枠の解放、本文不変、版だけの確認、20MB超の外部原稿拒否、IOコードの保存エラーも追加検証。Linuxの80回開閉によるヒープ測定をWindows実機の測定値として扱わない。改善の詳細は [安定性検証](stability.md)。

アプリ内自己改善14件、4GiBメモリ保護13件、Unicode・エラー分類5件、パス4件の合計36件をWindows ElectronのNodeで実行し合格。OSネイティブ監視が親・孫プロセスを数え、別プロセスツリーを含めないことと、監視の終了も確認する。新しいCoreのメモリ解放要求でConverterと孫のheartbeatが停止し、保存済み原稿が保持されることを実Windowsバイナリで確認した。

新しい設定画面・Main IPC・入力停止・Core自動復旧の実画面検証はLinuxで行い、Windows 11実機GUIの合格には含めない。[4GiB保護の範囲](memory-safety.md)。

付箋・ノード・接続の保存、旧形式互換、版の競合、入力制限、参照切れと他作品参照の拒否をWindows Coreの追加2ケースで検証。付箋・時系列の共通GUIはLinuxで検証し、Windows 11実機GUIの検証には含めない。[構成ボード](planning.md)。

最終配布版のWindows ElectronでNode制御36件（3.210秒）、Host／プロセス8件中7件合格・junction 1件skip（11.568秒）。同梱Coreと検査したWindows Core、Linux／Windowsの同梱UIとビルド出力のハッシュ一致を確認。

プレビューの画面外レイアウト省略、閉じたボードの解放、接続線の範囲制御、Monacoの遅延ロードとプレビューDOM保持を両配布版に同梱。[Linuxでの測定結果](memory-ui.md) とWindows 11実機の値は区別する。

スニペットのCore3ケースも今回のWindows Coreで合格。従来APIの配列形式・未知フィールド保持、版照合、UI actor限定、件数・本文・JSON容量の拒否、外部の壊れた定義からの復旧を確認。検索パレット、7種類の定型文、書式とUndo、未保存フォーム、IME・4GiB保護の共通画面はLinuxソース／配布版の38件に含み、Windows 11実機GUIの合格には含めません。[定型文の使い方](snippets.md)。

Windows用NSISインストーラー.exeを追加し、アプリ・日本語README・説明・デモを同梱。全ペイロードのハッシュ、READMEの文字コードとリンク、未署名PEを検証。コンテナのWine WoW64で32bit起動が失敗するため、インストール／README表示／削除の実行合格は107件に含めません。[インストーラー検証範囲](../Gomibako/docs/installer.md)。

## 2026-10-12 Windows 11実機の追加検査

上記のWine記録は履歴。実Windows 11 Homeでソース/配布GUI64件、子プロセス/junction8件とLinux/Windows全CIを確認した。[0.4.3の記録](quality/iteration-7.json)。ネイティブWordでは既定DOCXの互換モード問題を修正し、人工A5原稿の表示・編集・再保存を検査。[Word実機の条件](quality/native-0.4.3/word-validation.json)。実RSS約4.18GiBの入力停止・ログ・明示解放後2計測での再開、保存済み本文とUndo/Redo保持も成功。[実負荷測定](quality/native-0.4.3/memory-real-load.json)。実IME・インストール削除・読み上げ・基準機性能と正式認証は残る。
