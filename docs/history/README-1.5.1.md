# 1.6整備前のREADME（履歴）

以下は1.5.1時点の記録。現在の版・対応範囲は[現行README](../../README.md)を参照してください。過去の未確認・保留・進行中という記述は当時の状態です。

# Novel IDE

[Ver1.5.0 Windows正式版](https://github.com/ngrytortempor1/Dovel-IDE/releases/tag/v1.5.0)を正式版・Latestとして掲載しました。資料庫・独立したPiサブエージェント・世界観ブランチを追加しています。「執筆管理」→「資料庫と世界観」から、資料を集め、作品ごとの前提を固定して短編を書けます。AIはSign in with ChatGPTを利用できます。[操作](../../docs/release-1.5.0.md)、[実装・検証記録](../../docs/research-worlds-1.5.md)。Windows配布物と最終照合は[Release v1.5.0](https://github.com/ngrytortempor1/Dovel-IDE/releases/tag/v1.5.0)を参照してください。配布版131件・内容116項目、添付五件の再取得照合が成功。[配信記録](../../docs/quality/v1.5.0/github-delivery.json)。GitHubの追加CIは進行中です。以下は以前の版の履歴です。

[Ver1.4.3 Windows正式版](https://github.com/ngrytortempor1/Dovel-IDE/releases/tag/v1.4.3)を正式版・Latestとして掲載しました。場面インスペクター、保存ビュー、構成マトリクス、目的別AI依頼、AIの取得根拠、テンプレート、文章の由来、別案比較、出力確認、場面の分割・結合を追加しました。原稿タブの「場面・資料・改稿」から使えます。[変更と使い方](../../docs/release-1.4.3.md)、[10案の実装範囲](../../docs/proposal01-implementation.md)。Windows 11 x64向け、未署名。配布物の検証結果はRelease添付のverification.json、照合用ハッシュはSHA256SUMS.txtを参照してください。配布版の画面127件・内容照合105項目、ZIP／Setupの全ファイル照合、添付5件の再取得とハッシュ照合が成功しています。[配信記録](../../docs/quality/v1.4.3/github-delivery.json)。以下は以前の版の履歴です。

[Ver1.4.2 Windows正式版](https://github.com/ngrytortempor1/Dovel-IDE/releases/tag/v1.4.2)を正式版・Latestとして掲載しました。工程別配置、本文幅・フォーカス、クイック参照、移動履歴、統合推敲、縦書き、通読との往復、構成と本文の併記、小型進捗を追加しました。[変更と使い方](../../docs/release-1.4.2.md)。配布版の画面114件・内容照合103項目、ZIP／Setupの全ファイル照合、添付5件の再取得・SHA-256・GitHub digestの照合が成功しています。[配信記録](../../docs/quality/v1.4.2/github-delivery.json)。Windows 11 x64向け、未署名。以下は以前の版の履歴です。

[Ver1.4.1 Windows正式版](https://github.com/ngrytortempor1/Dovel-IDE/releases/tag/v1.4.1)を掲載しました。UIの配色・密度・書体・行間・パネル配置と主要9機能のオン・オフに加え、ソース整理と処理の最適化を含みます。[変更と使い方](../../docs/release-1.4.1.md)。Windows配布版の画面101件・内容照合101項目が成功し、添付5件の再取得・SHA-256とGitHub digestを照合済み。[配信記録](../../docs/quality/v1.4.1/github-delivery.json)。以下は以前の版の履歴です。

以前の[Ver1.4.0 Windows正式版](https://github.com/ngrytortempor1/Dovel-IDE/releases/tag/v1.4.0)。設定変更の影響と知識・開示順の確認に加え、執筆机、こまめなメモリ整理、取材と作業の再開、削除前の依存確認、推敲記録、拡張APIを追加しました。[リリースノート](../../docs/release-1.4.0.md)。Windows 11 x64向け、未署名。mainへ統合・正式版Latestとして公開済み。Windows 11配布版の画面97件・内容94項目が成功し、添付5件の再取得も照合済み。[配信記録](../../docs/quality/v1.4.0/github-delivery.json)。以下の各版の記録は履歴です。

**[1.1までの全機能とコードの詳細](../../docs/features-and-code-1.1.md)** — 作品管理、執筆・保存・復旧、構成・資料、出力、Pi、ChatGPT接続、WASM拡張、メモリ保護について、操作・処理の流れ・担当関数・実コードの抜粋をまとめています。

完成した1.1.0は[非公開GitHub Release v1.1.0](https://github.com/ngrytortempor1/Dovel-IDE/releases/tag/v1.1.0)から取得できます。Sign in with ChatGPTを含むWindows ZIP・起動手順・成果物識別・ZIP照合・SHA-256の5添付を2026-10-14の依頼で保存し、再取得して全ハッシュ一致。[配信記録](../../docs/quality/github-delivery-1.1.0.json)。ソースmainも更新済みで、旧1.0のReleaseは保持しています。

以前の **1.1.0** の記録: Sign in with ChatGPTのログインとChatGPTプランでのPi推論を追加しました。`release/chatgpt-1.1.0/win-unpacked/Novel IDE.exe`を起動し、AI接続で「ChatGPTプラン」を選びます。[接続手順](../../docs/chatgpt-integration.md)。同じ利用者プロファイルで1.0が起動中なら、保存して通常終了してから1.1を開いてください。以下の1.0完成・配信記録は履歴です。

完成品の個人利用1.0.0は[非公開GitHub Release v1.0.0](https://github.com/ngrytortempor1/Dovel-IDE/releases/tag/v1.0.0)から取得できます。2026-10-14の利用者依頼でZIPと起動手順・ハッシュを保存し、再取得して照合済みです。[配信記録](../../docs/quality/github-delivery-1.0.0.json)。後から追加したChatGPT認証準備はmainのソースにあり、この1.0.0本体には含めていません。

個人利用向け **1.0.0が完成しました**。手元のWindows11 x64で使用するローカル版です。配布せず、正式AI認証は保留しています。 内容照合53件・本体GUI75件・Rust19件・Core Python73件（適用外11件）・Node66件が成功。[最終監査](../../docs/quality/personal-1.0-audit.json)と[成果物の識別](../../docs/quality/personal-1.0/candidate-assets.json)を保存しました。既存0.4.2 Releaseは履歴です。

開発の引き継ぎ、停止理由、Windows実機確認と結果様式は **[HANDOFF.md](../../HANDOFF.md)** を参照してください。


日本語小説のためのローカルファースト・デスクトップワークスペース。Electron / TypeScript / Monaco と Rust Coreで構成し、Markdownを正本としてDOCX / PDFを生成します。

## 起動

現在のWindows x64版は **1.5.1** です。[GitHub Release](https://github.com/ngrytortempor1/Dovel-IDE/releases/tag/v1.5.1)のSetupまたはZIPを使用します。開発環境の配布フォルダーは `release/v1.5.1/win-unpacked`。F1から29分野・319項目の機能ガイドを検索できます。[1.5.1の変更](../../docs/release-1.5.1.md)。以下には以前の配布履歴も保持しています。

個人利用1.1.0のWindows11 x64版は `release/chatgpt-1.1.0/win-unpacked/Novel IDE.exe` を起動します。フォルダー内の付属ファイルも保持してください。[Windowsの起動手順](../../docs/windows11.md)にPDF用ランタイムと検証範囲を記載しています。以前の1.0は `release/win-unpacked`、0.4.5は `release/win-unpacked-0.4.5-pre-personal-1.0` に保管しています。

この作業環境では、依存関係と出力エンジンを準備済みです。

```sh
cd /workspace/novel-ide
npm start
```

`npm run demo` で3章・5シーンのサンプルを開けます。

GUIのあるLinux x64環境で実行してください。検証用仮想画面では `DISPLAY=:99 npm start`。配布用ディレクトリは `release/linux-unpacked/` に生成します。0.4.2のLinux配布版はGitHub Actionsの成功したDesktop CI成果物から取得できます。展開後の `novel-ide` を起動します。認証なしで編集・保存・検索・出力を利用できます。

ソースからの再構築はNode.js 24、Rust stableと各OSの開発環境が必要です。

```sh
npm ci
npm run build
npm test
npm run test:runtime
npm run test:self-care
npm run test:e2e   # GUI / DISPLAYが必要
npm run test:stability # 一時作品で80回開閉・GC後のヒープ計測
node scripts/memory-ui-loop.mjs # 長い原稿・大量付箋・プレビューのメモリ計測
npm run package:linux
```

ビルド用依存関係の導入にはネットワークを使います。完成したアプリの編集・保存・検索・DOCX/PDF生成はネットワーク不要です。同梱のPandoc 3.1.11.1、Typst 0.14.0、Noto Serif CJK JPを利用します。デフォルトのワークスペースはDocumentsの `Novel IDE Workspace`。起動時に最後のワークスペースを復元します。

## 使い方

集中モード（Ctrl+Alt+Enter、Escで戻る）、幅を記憶するサイドパネル、F1の使い方、既存作品への再開導線を追加しています。[執筆画面と操作](../../docs/workbench-quality.md)。

F1／上部の「使い方」で、29分野・319項目の機能ガイドを検索できます。「文字の大きさ」「ネタバレ」などの困りごとから探すか、分類を選んで用途・準備・開き方・手順・結果・戻し方を読めます。各画面の使い方ボタンからも該当する説明を開けます。説明を閉じると元の作業へ戻り、入力途中の内容を保持します。変更したショートカットはガイドにも反映されます。

対象と整備状況は[説明チェックシート](../../説明チェックシート.md)、設計の根拠は[説明・ガイドの設計資料](../../説明.md)にまとめています。チェックは説明の整備を表し、機能の全操作や実AIの品質の検証済みを意味しません。

- 「新しい作品」から作品を作成し、章・シーン・人物・世界観・メモを追加します。ツリーのダブルクリックで親、状態、メモを編集。上下ボタンやドラッグで順序を変更します。
- タブで原稿を切替。「右側で開く」で2文書を並べます。ツリーのShiftクリックで資料を3番目のペインに開けます。
- 入力停止後2秒で自動保存。Ctrl/Cmd+Sで明示保存。成功した保存だけ「保存済み」。変換中のIME入力には操作を割り込ませません。
- Ctrl/Cmd+Pで文書を開く、Ctrl/Cmd+Shift+Pでコマンド。見出し移動、履歴復元、バックアップ、取込などもパレットから操作できます。
- スニペットはフォームで作成・編集・お気に入り管理できます。7種類の執筆用定型文、選択文からの登録、Ctrl+Alt+Sの検索挿入、太字・会話括弧などの執筆補助を追加。`${1:初期値}` と `${0}`、Tabによる入力位置の移動、従来のJSON編集にも対応。[使い方](../../docs/snippets.md)。
- 出力パネルでPDF/DOCX、用紙、余白、書体、表紙、章改ページ、ページ番号を指定します。章・シーン、選択順、エディタ内選択範囲も出力できます。プリセットは作品内に保存。生成したPDFをアプリ内で確認できます。
- `reference.docx` と `.typ` テンプレートは資料取込で作品のassetsに入れ、出力パネルに相対パスを入力します。画像リンクは `../assets/画像.png`、内部リンクは `novel:<安定ID>`。
- 「資料・構成」で時系列、人物関係、伏線、Web/PDFの引用と注釈、版を持つ要約を管理します。Web資料は作品APIを持たない隔離ブラウザで開きます。
- 上部の「構成ボード」で色付きのメモ・付箋、文書に紐づくノード、ラベル付き接続を配置できます。時系列には順序・レーン・メモを指定できます。作品ごとに保存し、競合・4GiB保護では入力を保持します。[使い方](../../docs/planning.md)。
- 出力は4形式一括処理とJSONプリセット共有に対応。任意のLibreOfficeを明示選択するとDOCX経由のPDFを生成します（通常のTypst経路は同梱のみで動作）。
- 設定から任意のGit初期化・状態・ローカルcommitを利用できます。Gitは編集の必須条件ではありません。
- 設定／パレットの「DOCXの編集差分を取り込む」で、現在の文書と取込後の内容を比較し、承認したときだけ本文へ適用します。
- 設定の「自己改善ループ」で定期点検・メモリ整理・停止Coreの自動復旧を利用できます。ON/OFF・間隔・対処前後の数値と履歴を確認し、手動実行もできます。[運転と復旧](../../docs/self-care.md)を参照。
- 保存エラーでは未保存本文を保持し、自動保存の再試行を停止します。原因を解決して「保存を再試行」またはCtrl/Cmd+Sで保存できます。
- 外部編集の競合では、自動上書きせず、差分比較・外部版再読込・未保存分の別文書保存を選べます。
- 全体バックアップをZIPに保存し、別の空ワークスペースへ復元できます。本文、階層、資料、画像、プリセット、履歴を含みます。履歴には本文が入るのでバックアップの保管範囲にご注意ください。自動履歴の保持は100版/文書。
- AIは模擬プロバイダーを既定にしています。実際のPi SDKが読取ツールと提案ツールを呼び、承認前には本文を変更しません。差分を承認するとCoreが保存し、Undoで戻せます。模擬応答は文章品質の評価には使えません。
- 拡張機能からWASMサンプルを有効化できます。宣言的なビュー・コマンド・スニペットと、Core権限APIを通る読取・提案・出力操作を追加できます。直接ファイルアクセス、WASI、任意ネットワーク、シェルは許可しません。

## 要件と検証

[要件原文](../../docs/requirements.md)、[設計判断](../../docs/ADR.md)、[要件対応表](../../docs/coverage.md)、[検証記録](../../docs/validation.md)、[エラー・メモリ改善](../../docs/stability.md)、[Pi共通ハーネス設計](../../Gomibako/docs/pi-harness-design.md)、[API](../../docs/api.md)、[Plugin開発ガイド](../../docs/plugin-development.md) を参照してください。

認証の必要な作業はユーザー指示により延期しています。正式なSign in with ChatGPT、ChatGPTプランの利用資格・上限・公式client IDは未確認です。非公式なトークン流用は実装しません。モデルアダプターと暗号化ストレージのコードはありますが、実プロバイダーとの接続は未検証です。Windows x64版のビルドとWindowsバイナリの検査を追加しました。Windows/macOSの署名付き配布やOS固有IMEは各OSの実機検証が必要です。

このリポジトリの `release/` は開発検証用の未署名ビルドです。公開リリースの保証は、要件対応表の残るゲートが通過するまで行いません。

アプリ全体の [4GiBメモリ保護](../../docs/memory-safety.md) を追加。上限到達時は入力を止め、原因ログを保存してから整理し、使用量が下がったことを確認して再開します。通常の自己改善をOFFにしても有効です。

長いプレビューの画面外描画省略、閉じたボードの解放、接続線の表示範囲制御、エディタの遅延ロードを追加。未保存入力とUndoを保持する条件で繰り返し計測しています。[結果と再実行](../../docs/memory-ui.md)。

Windows用のインストーラー **Novel-IDE-0.4.2-windows-x64-Setup.exe** はアプリ・README・説明・デモ作品を一括で導入します。完了画面とスタートメニューからREADMEをメモ帳で開けます。作成は `npm run package:win`、ZIPのみは `npm run package:win -- --zip-only`。[導入手順](../../docs/windows11.md)。

## ver1.0に向けた継続改善

[完成条件と継続手順](../../docs/release-1.0.md)、[起動と未保存原稿の復旧](../../docs/recovery.md)。0.3.0は改善版で、商用完成・Windows 11実機確認済みとは扱いません。認証は指定どおり保留します。依存の著作権・ライセンス表示は `npm run licenses` で生成し、配布物の `THIRD-PARTY-NOTICES.txt` に同梱します。

0.3.0では [Pi共通ハーネス](../../docs/pi-harness.md) を追加。執筆会話の継続・再起動後の復元、読取版とレビュー内容を固定した提案、実行の世代・時間・容量制限、原稿を送らない保守分析と承認後の定型対処を使えます。デモは認証なしで動作します。

## 0.4.0の操作改善

原稿上部の「見出し」で章・節を検索して移動できます。コードブロックを除き、表示を最大256件に制限します。会話履歴は読み込んだ題名とモードで絞り込み、続きの50件を追加できます。Piではモデル/ツール回数・残り時間・生成容量、読み取った原稿名・版・範囲を確認できます。応答だけでなく推論とツール引数も生成上限に含めます。

0.4.1ではLinuxのCore強制終了後に変換の孫プロセスが残る問題を修正。[変換処理の寿命管理](../../docs/converter-lifetime.md)。
