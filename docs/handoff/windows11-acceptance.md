# Windows 11実機の確認手順

検査対象は [package.json](../../package.json) のソース版と、それと同じソースから作成した配布物です。起動方法は [Windows版の案内](../windows11.md)、現在の変更と開発手順は [README](../../README.md) を参照してください。公開済み版と未公開のソース変更は区別します。

今回のWindows固有機能は [Desktop CI](../../.github/workflows/desktop.yml) の自動検査で確認します。Linuxの合格をWindowsの合格に読み替えません。以下の手動確認表と実機計測は、追加の実機調査が必要になった場合の手順として保持しています。自動検査が合格した項目の追加手動操作を、新しい必須条件にはしません。

## Windowsの自動検査

CIはNode.js 24・Rust MSVC・Pythonを用意し、ビルド・型検査・Clippyを実行します。MSVC環境で `cl /nologo /W4 /DUNICODE tests/fixtures/windows-converter.c /Fe:target/windows-converter.exe` を実行してから、`npm test` でRust/Python検査、`npm run test:node` で全Node単体検査を順次実行します。このfixtureはPythonのLibreOffice設定検査とNodeの子プロセス検査で共用します。専用の `test:windows` 等は個別の再検査用で、共通検査との重複実行は不要です。

Push／手動実行ではSetupとZIPも作成し、`verify-distribution.py` でそれぞれの全ファイルを検証済みフォルダーとSHA-256照合します。続いて、新しいWindows runner上でネイティブのインストーラー補助プログラムを使い、日本語・空白の導入先、README表示、ショートカット、導入済みアプリのUI・保存・キー操作、再導入・削除、原稿と設定の保持を検査します。導入済みアプリの確認には `windows-customization.spec.ts` を再利用します。結果は `novel-ide-windows-distribution-checks` に保存します。PRは実行用フォルダーだけを作成し、全GUI検査を維持します。CIのWindows Serverでの合格と、Windows 11実機や支援技術の受け入れは区別します。

ソース版とWindows配布版の画面検査、配布内容の検査もCIに含まれます。合格を記録する際は同じcommitの各ジョブの結果を確認し、失敗時はCIが保存する証拠とログを調べます。テストを用意しただけの場合やCIが開始できない場合は、未実行として理由を記録します。

## 追加の実機調査

専用のWindowsテストアカウントと、捨ててもよい作品を使用する。本番原稿で強制終了・競合・削除試験をしない。検査結果にはWindows edition/build、Microsoft IME設定、CPU/RAM/SSD、DPI、Wordとスクリーンリーダーの版、アプリ版/ハッシュを記録する。

## 開始前

1. [GitHub Releases](https://github.com/ngrytortempor1/Dovel-IDE/releases) で検査対象の版を選び、EXEと同じReleaseの `SHA256SUMS.txt` を取得する。PowerShellの `Get-FileHash -LiteralPath '.\実際に取得したSetup.exe' -Algorithm SHA256` がそのEXEの行と一致することを確認する。配布元・ビルドソース・再取得照合は同じReleaseの添付記録で確認する。未公開の変更を調べる場合は、その変更から作成した配布物とハッシュを使う。
2. テストアカウントでEXEの日本語画面を開き、アプリ専用の「日本語 空白」を含むフォルダーへ導入する。作品はインストール先とは別の場所に保存する。
3. 完了画面とスタートメニューからREADMEを開く。PDF出力用のVC++ x64ランタイムが不足していれば同梱のMicrosoft公式インストーラーで導入する。
4. ソース版の検査は上記の自動検査と [READMEの開発手順](../../README.md) を参照。`npm run test:e2e` の結果と、実Microsoft IMEやスクリーンリーダーを操作した結果は区別して記録する。

## 編集試験の隔離

W01の導入/削除は専用アカウントで確認する。W02以降の編集試験は、必要なら既存設定と別の領域で起動できる。PowerShellで `$novelExe` を実際のインストール済みEXEパスへ置き換える。

```powershell
$novelExe = 'C:\実際のインストール先\Novel IDE.exe'
$novelRunId = [guid]::NewGuid().ToString()
$env:NOVEL_USER_DATA = Join-Path $env:TEMP "novel-acceptance-profile-$novelRunId"
$env:NOVEL_WORKSPACE = Join-Path $env:TEMP "novel-acceptance-workspace-$novelRunId"
New-Item -ItemType Directory -Path $env:NOVEL_USER_DATA,$env:NOVEL_WORKSPACE | Out-Null
Start-Process -FilePath $novelExe -Wait
Remove-Item Env:NOVEL_USER_DATA,Env:NOVEL_WORKSPACE
```

このコマンドは環境変数だけを元へ戻し、検査用作品・設定を削除しない。メモリ保護のログは隔離プロファイル内の `memory-diagnostics`、停止画面の「ログフォルダーを開く」で取得できる。W01で標準保存先の保持を確認する試験と、隔離プロファイルの試験を別々に記録する。

## 手動確認

| ID | 操作 | 合格条件・記録 |
|---|---|---|
| W01 導入 | 新規導入、READMEショートカット、同じ版の再導入、アプリ終了後に削除 | 起動・説明が日本語で読める。再導入/削除で作品と設定のhashが変わらない。ショートカットとアプリのみ削除される |
| W02 基本編集 | 日本語＋空白の作品フォルダーで作品/章/シーン作成、2ペイン＋資料、検索、付箋/ノード/時系列/スニペット、再起動 | 表示/構造/保存した本文が復元。未保存状態が誤って保存済みにならない |
| W03 IME | Microsoft IMEで変換途中にCtrl+S・補完・文書切替・自己改善を操作。確定後に保存しUndo/Redo | 未確定文字を失わず、変換中に意図しない保存/提案適用をしない。確定した日本語・結合文字・絵文字・CRLFが保持 |
| W04 障害復旧 | テスト原稿の保存版を記録し、別の未保存編集をしてアプリ/Coreを強制終了、再起動 | 保存済み原稿が壊れない。未保存復旧がある場合は比較/承認後に戻せる。外部変更版を黙って上書きしない |
| W05 競合と移行 | 別エディタで保存済みファイルを変更、アプリから保存、比較/別文書保存。バックアップを空の別作品領域へ復元 | 競合を明示し両方の本文を回収できる。資料/画像/構成が移行される |
| W06 子プロセス | PDF/DOCX変換中にcancel/Core終了/アプリ終了、再度起動して保存/変換 | 普通の変換子孫が残留しない。保存済み本文を保持。`test:windows` のJob Objectケースも合格 |
| W07 パス境界 | 開発環境で `npm run test:windows` のNTFS junctionケースを実行 | 作品外を指すjunctionの原稿読取を拒否。テストケース名・結果を記録。個人ファイルを参照対象にしない |
| W08 メモリ保護 | 専用ソース環境で `npx playwright test tests/e2e/memory.spec.ts`。通常実行時もプロセス内訳を確認 | 模擬4GiB計測で入力停止→ログ保存完了→整理→完全な3.5GiB以下計測2回→再開。本文/Undo/IME保持。実負荷4GiBの試験とは区別 |
| W09 自己改善 | ON/OFF、入力中、Core停止後の復旧、失敗時の停止 | 編集の途中を失わず対処を延期、ログと結果を表示、失敗を無限ループしない |
| W10 Word/PDF | 日本語、段落、章改ページ、画像、脚注、ページ番号、用紙設定を含むDOCXをWordで開く。PDFと比較 | 警告/修復なし、本文/章順/脚注/図/スタイルが期待どおり。編集して再保存できる。問題は項目と例で記録 |
| W11 支援技術 | NarratorまたはNVDAでキーボードのみの起動→作品選択→編集→保存→検索→出力、ダイアログ/通知/両テーマ/狭い画面 | フォーカスが追える。名前・状態・エラーが読み上げられる。閉じたダイアログから操作元へ戻れる |
| W12 性能 | 基準PCで500シーン/100万字の作品、起動5回、入力50回以上、検索20回、長時間タブ/構成/履歴操作 | 要件NFRの起動p95<5秒、入力p95<50ms、検索p95<2秒。データ量と環境、計測手法、ウォーム/コールドを区別。閾値や測定器自体を変えて合格にしない |

現在の4GiB制御は1秒間隔のRSS監視で、瞬間的なOSの割当上限ではない。実負荷の4GiB到達検査は十分なRAMと監視のある専用機で担当者が計画し、過負荷でOSや本番作品を巻き込まない。Mainへ注入した測定によるW08と混同しない。

## 構成画面とメモリの追加計測

ソースからbuildを済ませたWindows開発環境では、`node scripts/memory-ui-loop.mjs docs/quality/memory-windows-native.json` で人工原稿＋構成ボードの反復と入力応答を測定できる。配布版を測る場合は、`NOVEL_TEST_EXECUTABLE` を配布EXEの絶対パスへ設定する。測定用Coreを含め同じソース/ビルドを用意し、普段の作品は使用しない。

このスクリプトのデータセットは約100万UTF-16単位の長文、1000付箋・2000接続・300イベントで、W12の500シーン起動試験とは別。`node scripts/benchmark-ui.mjs docs/quality/benchmark-ui-current.json` で500シーン/100万日本語文字＋改行・起動5回・入力50回・検索IPC20回と結果表示20回を測定する。配布版は同じ `NOVEL_TEST_EXECUTABLE` を設定する。入力はCDP送信から次フレームまでの往復を含む。結果表示は入力イベントから250msの待ち時間・Core処理・500件の結果DOM・先頭結果の可視性・2回のanimation frameまでを含み、毎回別の検索語と行番号を確認する。物理ディスプレイの表示時刻、OSキャッシュを消したコールド起動、実IME、長時間soakは測定しない。[0.4.3のソース版](../quality/native-0.4.3/benchmark-500-scenes-rendered-source.json)と[実行用フォルダー版](../quality/native-0.4.3/benchmark-500-scenes-rendered-packaged.json)は個人利用PCで合格。[0.4.2の開発PC結果](../quality/native-0.4.2/benchmark-500-scenes.json)は履歴として保持し、別の基準機の合格へ読み替えない。

## 実Microsoft IMEと実4GiBの同時検査

履歴として、2026-10-13の0.4.4初回検査は、確定イベントの `isTrusted=false` 判定で停止しました。[失敗記録](../quality/native-0.4.4/memory-native-ime.json)を保持しています。その後、Chromiumのイベント発生元を調べて検査器を訂正し、同じ版の検査は成功しました。[発生元の調査](../quality/native-0.4.4/ime-provenance-review.json)、[成功記録](../quality/native-0.4.4/memory-native-ime-verified.json)を参照してください。これは旧版の証拠で、現行版の実行結果ではありません。`--probe-ime` は負荷なしでイベントと発生元stackを観測できます。

`scripts/memory-native-ime.mjs` は専用の短いCRLF原稿と新しい設定で起動する対話型コントローラです。Windows/RAM24GiB以上・開始時空き12GiB以上が必要です。新しい報告ファイルを指定し、既存の長時間検査や別のCDPキー操作が終了したことを実プロセス/セッションで確認してから起動します。

```powershell
$env:NOVEL_TEST_EXECUTABLE = Join-Path (Get-Location) 'release\win-unpacked\Novel IDE.exe'
$novelReport = "docs/quality/windows-acceptance/memory-native-ime-$([guid]::NewGuid()).json"
node scripts/memory-native-ime.mjs --run "--output=$novelReport"
```

標準出力と報告JSONに、専用プロファイル、Main PID、control.jsonの絶対パス、待機中の段階を表示します。UIの入力は `computer-use` の実キーで行い、イベントの注入や監視値の差し替えはしません。コントローラは実キー・変換更新の信頼属性、確定本文、JSによるcomposition送信がないこと、実RSSと固定閾値を検査します。以下の各操作後、control.jsonへ新しいUUIDの `id` と対応する `command` を原子的に保存します。ファイルだけで稼働を判断せず、実セッション/プロセスを照合してください。

| command | 実キーで済ませる操作とコントローラの検査 |
|---|---|
| load | 原稿末尾でMicrosoft IMEに `tesuto` を入力し、候補選択/F7で未確定の「テスト」を保持。未確定中のCtrl+S後も保存版が不変であること。最大4GiBのページに書き込んだMainバッファを確保し、入力停止・原因ログ・IME中の整理延期を検査 |
| commit | 実キーのEnterで「テスト」を確定。本文の表示と、まだ保存版を上書きしていないことを検査。手動点検後に整理が実行されることも確認 |
| release | 検査用バッファを明示解放。完全な3.5GiB以下計測2回を経て再開するまで待つ |
| saved | 実キーCtrl+S。基準本文＋「テスト」の完全一致を検査 |
| undo | 実キーCtrl+Z→Ctrl+S。基準本文へ完全に戻ることを検査 |
| redo | 実キーCtrl+Y→Ctrl+S。基準本文＋「テスト」へ完全に戻ることを検査 |
| finish | 正常終了と同じ専用設定での再起動を行い、Unicode/CRLF/本文ハッシュを照合 |

実施する場合は、準備や旧版の記録だけで現行版の実IME検査を合格にしません。各段階のOS候補・フォーカス・確定本文は対象版のネイティブ画面でも確認し、証拠として保存します。検査用作品・ログは終了後も保持します。このIME検査ではAIの認証や実モデル送信は行いません。

## 認証の検証範囲

W01〜W12は認証なしで進められます。認証は [ChatGPT接続](../chatgpt-integration.md) と現行ソースの自動検査を参照してください。旧0.4.xの [認証保留記録](../../Gomibako/docs/handoff/auth-and-distribution.md) は当時の履歴です。模擬認証・保存・失効の自動検査と、実資格・外部サービスによる接続結果を区別し、未実行の実接続を合格とは記録しません。

## 提出するもの

[results-template.json](results-template.json) を別ファイルへコピーしてW01〜W12の結果を記入する。失敗時は操作順、期待/実際、最小の人工データ、例外コード、スクリーンショットまたはtrace、アプリ版/ハッシュを付ける。未実施はnot_run、環境が足りないものはblocked。原稿や認証情報を含むログをそのまま添付しない。
