# Windows対応の検証記録（2026-10-10）

対象はWindows 11 x64。実行環境はLinuxコンテナ＋Wine 10で、Windows 11の実機そのものではありません。認証・実モデル・署名・外部への公開は実施していません。

## 作成したもの

- Electron 38.2.0のWindows x64版、Rust CoreのWindows x64実行ファイル、Pandoc 3.1.11.1、Typst 0.14.0、日本語Noto Serif CJKを同梱するZIP。
- TypstのVCRUNTIME140.dll依存を確認し、Microsoft公式のVisual C++ 2015–2022 x64ランタイムインストーラー14.44.35211.0を同梱。インストーラー自体の実行やライセンス同意は行っていない。
- Native Windows用のビルド・テスト・ZIP作成手順。GitHub ActionsのWindows runner構成をファイルとして追加したが、外部実行やアップロードはしていない。

## 検証範囲

- Windows CoreのRust単体テスト6件：既存ファイルへの置換、共有違反時の旧版維持、原子保存、日本語・改行、予約名拒否、property test。Windows用テスト実行ファイルをWineで実行。
- 配布版CoreのPython検証41件中39件合格、2件skip、失敗0件（54.131秒）。保存・再起動・強制終了・構造・提案承認・権限・バックアップ移行・DOCX/PDF/HTML/EPUB・画像・reference.docx・選択範囲・履歴・資料・大規模検索を同梱Windows実行ファイルとWindows Converterで確認。
- Git for Windows 2.51.0で任意の初期化・ローカルcommit・hooks抑制・filter拒否を確認。Gitは製品の必須依存ではなく、ZIPに同梱しない。
- Windows NodeのJob Objectテスト：変換処理を停止状態で生成してJobへ所属させ、cancel・Core強制終了・Main相当の親プロセス強制終了で孫プロセスのheartbeatが止まることを確認。同名成果物の大小文字の衝突も拒否。
- 配布版のWindows ElectronをNodeとして実行し、同梱ASAR内のPi SDK模擬Hostで提案→承認前不変→明示承認の流れと、WASM HostのWorkerによる日本語JSON ABIの往復を確認。Job Objectと合わせて5件合格、junctionの1件はWine制約でskip。
- パス境界のNodeテスト4件：長いパス形式、UNC、日本語、空白、別ドライブ、親への移動、大小文字のOS差。
- Linuxの既存検証を再実行し、共通処理の変更後も保存・出力・画面操作が通ることを確認。最終Linux配布版の画面テスト14件も合格（26.8秒）。

ビルド2件とWindows Host検査を並行させた実行では、出力の正しさを調べるテストが15秒の待機上限を超えた。検証用の待機を実時間60秒に調整し、最終41件を再実行して合格した。アプリ本体のConverter watchdogは120秒、UI/検索の性能目標は変更していない。

## 未確認を合格にしない項目

WineはLinux側symlinkを通常ファイルとして扱い、NTFS junction作成をENOTSUPで拒否する。対応コードとNative Windows用テストはあるが、この2項目はWineでの合格と扱わない。任意のLibreOffice Windows版は未導入。

Wine上のElectron GUIはデバッガー接続が成立せず、Windows画面E2Eの合格は得られていない。Windows 11実機のMicrosoft IME、画面操作、DPAPI、Word GUI、NTFS junction、基準機性能は受け入れゲートとして残す。GUI検証のためにsandboxやcontextIsolationを無効化する変更はしていない。

結果の件数・成果物のSHA-256は `checks-windows.json` と配布ZIPに併置する `release-windows.json` に保存する。Windows実機の確認手順は `windows11.md` に記載。
