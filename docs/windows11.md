# Windows 11 x64版の起動

この文書は現行ソースから作るWindows版の案内です。未公開の変更と今回の検証結果は[製品確認台帳](product-readiness.md)で確認してください。公開済み1.6.1の[変更と検証範囲](release-1.6.1.md)、[自動検証記録](quality/v1.6.1/README.md)、1.6.0の[実装・検証台帳](implementation-1.6.0.md)は履歴として保持しています。配布物に含まれる記録は梱包時点のもので、最終配布物のハッシュと掲載後の照合はGitHub Releaseの別添記録で確認できます。

## 起動

原稿を保存して旧版を通常終了します。Setupを導入するか、ZIPをすべて展開し、**Novel IDE.exe** を起動します。付属の`resources`等を保持してください。Windows配布物は未署名です。

配布版の利用にNode.js、Rust、Python、Gitの導入は不要です。既定の作品の保存先はDocuments内の`Novel IDE Workspace`です。作品はアプリ本体のフォルダーと分かれて保存されます。旧版・バックアップは更新後の保存内容を確認するまで保持してください。

任意のローカルGit操作を使う場合は、Gitを別途導入し、コマンドとして実行できる状態にします。

PDF用ツールの起動時にランタイム不足が表示された場合は、同梱のVisual C++ランタイムの案内を確認してください。編集・保存・検索・同梱ツールでの出力は外部サービスの認証なしで使えます。

## 最初の操作

1. 「新しい作品」で作品を作り、部・章・シーンを開きます。
2. 原稿を書き、入力停止後2秒の自動保存またはCtrl+Sを使います。「保存済み」を確認してください。
3. 「出力」で対象と設定を選び、PDFを生成してアプリ内で確認します。簡易プレビューと実際の組版は異なります。
4. F1／「使い方」で29分野・319操作を検索します。説明を閉じると入力中の画面へ戻ります。

資料庫・採用版・世界観の分岐は「執筆管理」→「資料庫と世界観」から開きます。採用した資料の版は、明示的に更新するまで固定されます。[資料庫と世界観の操作](release-1.5.0.md)と[改善案の全操作一覧](../改善案.md)も参照してください。

## AI・音声・任意の出力経路

AI接続で使う接続・モデル・読取対象を確認してから送信します。デモは固定応答です。実AIは接続先の認証が必要です。[ChatGPT接続](chatgpt-integration.md)の手順に従ってSign in with ChatGPTを使用できます。OpenAI APIを選ぶと、APIキーの入力・保存・置換・削除ができます。キーはWindowsの暗号化機能で保存します。[Reasoning Effort](reasoning-effort.md)はAIサイドバーまたは設定画面で変更できます。本文への反映は差分の承認後です。

自動調査のWeb検索にはBrave検索キーが必要です。手元資料と指定URLの取得は検索キーなしで利用できます。調査はアプリ起動中に実行し、共有利用枠・停止・再開の状態を確認できます。

読み上げはWindowsに導入済みの音声を使います。日本語音声がない場合はWindowsの音声設定を確認してください。音声の選択、速度、辞書、聴読コース、修正キューの使い方はF1で確認できます。

通常のPDFは同梱Typst経路です。LibreOfficeを使う場合は、設定画面の「LibreOfficeの設定（任意）」から「LibreOfficeを選択」で実行ファイルを指定します。出力のPDF変換方式で「DOCX → LibreOffice（任意導入）」を選んだ場合にも同じ設定を開けます。「自動検出に戻す」で指定を解除すると、起動環境の指定・同梱先・標準導入先の順に検出します。指定したパスは端末のアプリ設定に保存し、作品や共有する出力プリセットには含めません。

DOCXとLibreOffice経路では、選んだ書体を変換先のWindowsにも導入して使います。未導入の書体は代替され、字形・ルビ・改ページが変わる場合があります。1.6.0の縦書き実出力の検証書体はNoto Serif JPです。

## 保存・復旧・更新

保存失敗では本文を保持し、自動再試行を止めます。原因を解決して「保存を再試行」またはCtrl+Sを使います。外部競合では差分を確認し、外部版再読込または未保存分の別文書保存を選びます。[復旧の説明](recovery.md)を参照してください。

設定の自己点検・メモリ整理とCore復旧は[運転仕様](self-care.md)を、4GiB保護は[メモリ保護](memory-safety.md)を参照してください。保護中は入力を停止し、整理と再開の案内を確認します。

更新は正式版の確認、配布物の取得、容量・SHA-256の検証を経て保存先を開く方式です。原稿を保存し、アプリを通常終了してから更新します。検証失敗は成功ではありません。削除はWindowsの「設定→アプリ」から行い、作品の保存先は保持してください。

## ソースからのビルド

Node.js 24、Rust stableのMSVCツールチェーン、Visual Studio Build Toolsの「C++によるデスクトップ開発」を使います。

```powershell
npm ci
npm run build
npm start
npm run check
# Visual StudioのDeveloper PowerShellで実行
cl /nologo /W4 /DUNICODE tests/fixtures/windows-converter.c /Fe:target/windows-converter.exe
npm test
npm run test:node
npm run test:e2e
npm run package:win
```

公開済み1.6.1の検証結果は[1.6.1の記録](quality/v1.6.1/README.md)にあります。未公開の変更は同じ結果を引き継がず、[Windows受け入れ手順](handoff/windows11-acceptance.md)で検証します。依存ライセンスは配布物の`THIRD-PARTY-NOTICES.txt`と`resources/tools/licenses`を参照してください。旧版の案内は[1.5.1以前の履歴](history/windows11-1.5.1.md)に保存しています。
