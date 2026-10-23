# 現在の作業を引き継ぐ方へ

現行ソースの版は [package.json](package.json)、操作と開発手順は [README](README.md) を参照してください。2026-10-23時点のソース版は1.6.1で、UIの動的カスタマイズ・組み込み拡張機能・Reasoning Effort等の追加作業が含まれます。作業ツリーの変更が同じ版番号の公開済み配布物に含まれるとは限りません。

今回の追加点検で扱う項目と、その変更を含む検証結果は[現在の製品確認台帳](docs/product-readiness.md)に記録します。Windows CIには最終ZIP／Setupの内容照合と、導入済みアプリの起動・再導入・削除・データ保持の検査を追加しています。試験が準備済みであることと、Windows上で成功したことを区別してください。

Linuxで実行できる検査はローカルで実行し、Windows固有の検査は [Desktop CI](.github/workflows/desktop.yml) で実行するのが今回の方針です。Node単体検査の共通入口は `npm run test:node`、Rust/Pythonは `npm test`、画面検査は `npm run test:e2e` です。WindowsのNode検査には先にネイティブfixtureのコンパイルが必要です。[Windows受け入れ手順](docs/handoff/windows11-acceptance.md) を参照してください。

検証結果には対象commit・変更状態・実行環境・配布物のハッシュを添えます。Windows用テストの作成とWindows上の合格は区別し、未実行は未実行として記録してください。[1.6.1の検証記録](docs/quality/v1.6.1/README.md) は公開済み版の履歴であり、今回の変更の合格証明には使いません。

以下は各作業時点の履歴です。本文中の「現在」「最新」「保留」「次の作業」は記載当時を指します。過去の公開指示や停止条件を今回の指示として扱わず、現在の会話と上記の案内を優先してください。

---

# 履歴: 正式版 Ver1.5.0

2026-10-16。[Release v1.5.0](https://github.com/ngrytortempor1/Dovel-IDE/releases/tag/v1.5.0)を正式版・Latestとして掲載し、PR #6をmainへ統合した。資料庫・独立Pi・世界観ブランチを追加し、Sign in with ChatGPTの実モデルで親子実行・整理・点検・継続・IF相談を架空資料から照合。Windows配布版131件、内容116項目、ZIP1,299/Setup1,300ファイル、添付五件の再取得とSHA-256・GitHub digestの一致を確認した。梱包時のcommit/tagは `1d123b863220e9d6f55a0e3ca5ee5518db8500fd` / `v1.5.0`。完成フォルダーは `release/v1.5.0/win-unpacked`。[操作](docs/release-1.5.0.md)、[配信記録](docs/quality/v1.5.0/github-delivery.json)。非公開設定と旧版を保持。同梱文書は梱包時点のスナップショットで、最終結果はRelease添付と配信記録を参照。GitHub追加CIは配信時点で進行中。以下は候補・旧版の履歴。

# 以前の作業 — Ver1.5.0候補

資料庫・独立したPi子セッション・世界観ブランチを実装・検証中。利用者の現在の目標は「実装して、実装し終えたら1.5としてGithubに上げてください」。途中で求められた読み取り調査を行い、公式例・SDK・コミュニティ拡張を比較した。現在の実装・検証結果・残項目は [docs/research-worlds-1.5.md](docs/research-worlds-1.5.md)、操作は [docs/release-1.5.0.md](docs/release-1.5.0.md)。Sign in with ChatGPTの実Piで親子実行・整理・点検・親の継続とIF相談を確認済み。正式公開・完成を宣言していない。既存正式版と非公開設定を保持する。

# 履歴: 正式版 Ver1.4.3

2026-10-16。利用者の依頼により正式版・Latestとして公開した。tagと実装commitは `4527b70bc7252c5ccecc2b5cf394771123fb6e0d`。配布版の画面127件・内容照合105項目、ZIP1,280ファイル・Setup1,281ファイル、GitHub添付5件の再取得とハッシュ照合が成功。[配信記録](docs/quality/v1.4.3/github-delivery.json)。GitHubの追加CIは配信時点で実行中。提案01.mdの10項目について各「最初の導入範囲」を追加した。原稿タブの「場面・資料・改稿」から開く。[変更と操作](docs/release-1.4.3.md)、[実装範囲とソース検証](docs/proposal01-implementation.md)。Windows x64配布物は `release/v1.4.3/`、[Release](https://github.com/ngrytortempor1/Dovel-IDE/releases/tag/v1.4.3)。配布物の版・実装commit・検証結果はRelease添付のverification.json、ファイル照合はSHA256SUMS.txtを参照する。リポジトリの非公開設定と旧版を維持する。同梱文書は梱包時点のスナップショット。以下は以前の版の履歴。

# 履歴: 正式版 Ver1.4.2

2026-10-16。利用者の依頼で、提案.mdに基づく12項目の初期導入をmainへ反映し、GitHubの正式版・Latestとして掲載した。tagと配布物の実装commitは `8f44d7bcadd568217569978da25affba71ebf2ce`。Windows配布版の画面114件・内容照合103項目、ZIP1,251ファイル・Setup1,252ファイルの一致、添付5件の再取得・SHA-256・GitHub digestを確認済み。[Release](https://github.com/ngrytortempor1/Dovel-IDE/releases/tag/v1.4.2)、[変更と操作](docs/release-1.4.2.md)、[検証](docs/quality/v1.4.2/verification.json)、[配信記録](docs/quality/v1.4.2/github-delivery.json)。非公開設定を維持。完成フォルダーは `release/v1.4.2/win-unpacked`。旧版は保持。GitHub追加CIは配信時点で実行中であり、ローカル検証と区別する。以下は以前の版の履歴。

# 履歴: 正式版 Ver1.4.1

2026-10-16。利用者の依頼で、UIカスタマイズとメインソースの整理・最適化を含む1.4.1をmainへ反映し、GitHubの正式版・Latestとして掲載した。tagと配布物の実装commitは `891d33c6ebfda5992f66b0cbae10bb6b1847c044`。型検査・厳格なRust検査、Rust63件、Python183件成功・11件対象外、JavaScript173件、Windows配布版GUI101件、内容照合101項目が成功。ZIP1,240ファイル・Setup1,241ファイルの一致と、添付5件の再取得・SHA-256・GitHub digestを確認した。[Release](https://github.com/ngrytortempor1/Dovel-IDE/releases/tag/v1.4.1)、[配信記録](docs/quality/v1.4.1/github-delivery.json)。非公開設定を維持。GitHub追加CIの状態は配信記録のスナップショットを参照。完成フォルダーは `release/v1.4.1-github/win-unpacked`。以前のローカル1.4.1と正式版1.4.0は保持。以下は実装・準備段階の履歴。

# Ver1.4.1 GitHub掲載の準備

2026-10-16。利用者の依頼で、UIカスタマイズとメインソースの整理・最適化を含む最新ソースを1.4.1として掲載する。掲載用の配布物は `release/v1.4.1-github` へ再作成する。以前のローカル版 `release/v1.4.1` と正式版1.4.0は保持。以下は実装・検証時点の履歴。

# 履歴: メインコードの整理と最適化

2026-10-15。IPC入力検証・待機要求・作品ツリー・検索パレット・本文プレビューを責務別に分離し、兄弟位置の重複走査・待機容量の再集計・原稿名検索・復元時の所属判定を改善した。版は1.4.1を維持。型検査・ビルド・JavaScript173件・全画面101件が成功。164メソッドの入力制約と5,396入力を変更前と比較して一致。[調査と変更](docs/main-source-review-2026-10-15.md)、[検証記録](docs/quality/main-source-refactor-2026-10-15.json)。ソースのみの変更で、下記Windows配布物とGitHubは今回更新していない。既存の文書整理・UIカスタマイズの実装を保持。

# 履歴: Ver1.4.1の作業

2026-10-15。UIカスタマイズと主要9機能のオン・オフを実装。設定の正規化・永続化・コマンド／ショートカット制御と使用中の画面の保護を追加。配布物の作成先は `release/v1.4.1`。[変更と操作](docs/release-1.4.1.md)、[検証記録](docs/quality/v1.4.1/verification.json)。GitHubへの公開や既存Releaseの更新は行っていない。既存の未コミット文書整理と配布スクリプト変更を保持。以下は以前の正式版・作業の履歴。

# 履歴: 正式版 Ver1.4.0

2026-10-15。[1.4.0の変更](docs/release-1.4.0.md)をmainへ統合し、GitHub正式版・Latestへ公開済み。Windows 11の配布版GUI97件、内容照合94項目、Rust63件、Python183件成功・11件対象外、JavaScript158件が成功。添付5件の再取得・全SHA-256とGitHub digestを照合した。[配信記録](docs/quality/v1.4.0/github-delivery.json)。GitHubの追加CIは配信時点で実行中。以前の65件の実行順・テスト保留・2.0予定は履歴。150案・65件の全完成は宣言しない。

---

# 履歴: 重点2機能の引き継ぎ

2026-10-15。現在は[設定変更の影響・知識と開示順の実装と検証](docs/selected-story-inspection.md)。利用者による最新の実装・テスト指示が、以前の65件の実行順とテスト保留に優先する。[チェックリスト](Bridge/selected/implementation.md)と[現在の台帳](Bridge/implementation/progress.json)を参照。以前の未コミット変更を保持して統合・検証した。版は1.3.1。以下は以前の停止・配布履歴。

# 以前のBridge実装の引き継ぎ

2026-10-15、利用者の指定で **[B001の実装と文書整理を区切りに停止](Gomibako/docs/handoff/bridge-b001-pause-2026-10-15.md)**。対象B001–B065は実装済み・未検証1件、実装中4件、未着手60件、検証済み0件。再開指示後はB002から。作業先は `C:\Users\fumih\Documents\Codex\Dovel-IDE`、ブランチは `codex/ver2.0-bridge`。アプリ版は1.3.1を維持し、65件の全実装後にCLIテスト、その後2.0へ更新する。以下の正式版の検証・配信記録は、それぞれの版の履歴。

# Novel IDE Ver1.3.1 正式版 引き継ぎ

[Ver1.3.1 Windows正式版](https://github.com/ngrytortempor1/Dovel-IDE/releases/tag/v1.3.1)を非公開GitHubに掲載し、mainへ統合済み。1.1の正式ChatGPT接続、1.2の文脈・日本語組版、Algorithm.md、Report.mdの執筆機能/Piハーネス、Strata.mdの必要限度の端末設定を含む。[変更と範囲](docs/release-1.3.1.md)、[配信照合](docs/quality/v1.3.1/github-delivery.json)。

Windows 11の配布版全画面91項目・内容84項目が成功。GitHubの追加検証はソース90成功、完成版88成功/2失敗。待機と後片付けの検証を修正し、Windows 11の完成版で関連4件が成功。追加再検証は進行中であり、成功したとは表示しない。Node123・Rust43・Python99成功/11対象外。ZIP954/インストーラー955ファイルの内容照合、添付5件の再取得と全SHA-256・GitHub digest・manifestの照合が完了した。正式tagはmainのmerge commit `3b6b370119c75c9bdb114a203c50fe40acca7287`。

軽い自動校正は保存済み原稿の取得が対象。他の速度は未計測と表示する。未署名で、インストール/削除の全操作は未検証。Linux版は作成しない。同梱文書は作成時のスナップショットで、最終結果は別添verification.jsonと配信照合に保存。実AI・全編組版は1.3時点の検証範囲を参照する。以下は以前の履歴。

# Novel IDE Ver1.2.2 引き継ぎ

最新の作業は **1.2.2候補**。Algorithm.mdのA01〜A18を実装した。新旧のエラー・順序・Unicode・権限／上限を保持する比較検査を追加し、Windows 11でソースGUI82件が成功。[実装・実測・検証](docs/release-1.2.2.md)。Node102件、Rust26件、Core Python83件成功／11件適用外、認証SDK66件成功／1件Windows適用外。以下は以前の履歴。

[Ver1.2.2 Windows検証版](https://github.com/ngrytortempor1/Dovel-IDE/releases/tag/v1.2.2-preview.1)を掲載。完成版GUI82件、内容71項目、ZIP884ファイル／インストーラー885ファイルが成功し、添付5ファイルを再取得してSHA-256一致。[配信記録](docs/quality/github-delivery-1.2.2-preview.1.json)。ソースはPR #2（baseは1.2.1のPR #1）。正式版1.1と以前のReleaseを保持する。

以前の1.2.1統合候補では、1.1の正式接続と後続修正を取り込み、原稿順・構成ボード・場面カードを接続した。[最新の設計・実作検証と残事項](docs/release-1.2.1.md)。実作全文出力とソースGUI82件は成功。本人認証と実推論を確認し、異なるモデル・改修段階で4問を照合した。別試行で結末の部分回答や混雑もあり、全モデルの精度を保証しない。Wordの実表示も未確認。

利用者指定によりWindows 11のみを対象とし、Linux版は作成しない。最終ソースGUI82件・完成版GUI16件、完成フォルダー67項目、ZIP869ファイル・インストーラー870ファイルの照合が成功。[検証版 v1.2.1-preview.1](https://github.com/ngrytortempor1/Dovel-IDE/releases/tag/v1.2.1-preview.1)へ添付5ファイルを掲載し、再取得後のSHA-256がすべて一致。[配信記録](docs/quality/github-delivery-1.2.1-preview.1.json)。正式版1.1とmainは保持。以下は1.1以前の履歴。

2026-10-14、追加依頼「githubにあげて」により[非公開Release v1.1.0](https://github.com/ngrytortempor1/Dovel-IDE/releases/tag/v1.1.0)へ保存済み。Windows ZIP全803ファイルを完成フォルダーと照合し、添付5ファイルを再取得して全ハッシュ一致。[配信記録](docs/quality/github-delivery-1.1.0.json)。ソースmainとタグv1.1.0をpush済み。旧1.0のRelease・5添付・公開範囲は変更していない。

2026-10-14の最新依頼で、Sign in with ChatGPTを実装した。公式SDKのOAuth・安全な保存・モデル選択とPi推論を接続。最新状態は[引継ぎ](docs/handoff/latest.md)、使い方は[ChatGPT接続](docs/chatgpt-integration.md)。新版は`release/chatgpt-1.1.0/win-unpacked/Novel IDE.exe`。下記1.0の本体・GitHub Releaseを保持し、認証保留の記述は履歴として扱う。

## 以下は1.0時点の記録

2026-10-14: 完成した個人利用1.0.0を利用者依頼で[非公開GitHub Release](https://github.com/ngrytortempor1/Dovel-IDE/releases/tag/v1.0.0)へ保存。ZIP全769ファイルと添付5ファイルのダウンロード後ハッシュを照合。[配信記録](docs/quality/github-delivery-1.0.0.json)。今回の非公開保存依頼が旧Release保留方針を更新する。公開配布と正式AI認証は保留。以下の完成時記録は履歴として保持。

## 当時の状態（2026-10-13）

**個人利用1.0.0は完成・検証済みです。最新状態は [docs/handoff/latest.md](docs/handoff/latest.md)。** Windows本体は `release/win-unpacked/Novel IDE.exe`、ビルド元a08f366。内容照合53件・全GUI75件・Rust19件・Core Python73件（適用外11件）・Node66件が成功。起動p95 1.396秒・入力11.88ms・検索結果表示330.8msで元の基準内。[最終監査](docs/quality/personal-1.0-audit.json)。

**利用者の最新指定:「そういうテストはテストコード書いて通ったら実ケース計測は不要です」。** 合格済みケースの追加実機操作・手動計測は完成条件にしません。配布なし・正式AI認証保留。旧0.4.5を `release/win-unpacked-0.4.5-pre-personal-1.0` に保管。以下の開発版・未完了・Narrator再確認等の記述は段階別の履歴で、本節と最新資料を優先します。

個人利用1.0は未完成。配布なし・正式AI認証保留。0.4.4で1時間3272サイクル・500原稿/再起動3文書の一致、実IME＋実RSS4.23GiBの停止/延期/確定/再開/実Undo・Redo/再起動保持が成功した。[長時間検査](docs/quality/native-0.4.4/soak-large-hour.json)、[実IME＋RSS](docs/quality/native-0.4.4/memory-native-ime-verified.json)。Chromium152の確定イベントは信頼属性を立てない経路を通るため、実キー/変換更新の連続性とJS送信なしで検査器を訂正した。[発生元レビュー](docs/quality/native-0.4.4/ime-provenance-review.json)。

操作用ヘルパーによる大量のUIA問い合わせ中には入力p95が50msを超えた。ヘルパーを終了した比較ではアプリ・閾値を変更せず、0.4.4ソース11.89ms・実行用版11.78msで基準内。失敗結果も保持した。[性能の条件と調査](docs/quality/native-0.4.4/performance-review.json)。

実Narratorでボタン名の発話と、キーボードの作品選択→編集→保存を部分確認した。Quick Openから本文検索へ進んだ際のフォーカス復帰の不具合を発見し、検索欄への引渡しとCtrl+Shift+F/パレットの全文検索コマンドを追加。修正前の回帰1件失敗、修正後2件・全ソースGUI67件成功。[第10段階](docs/quality/iteration-10.json)。**現在の手元版は0.4.5（release/win-unpacked/Novel IDE.exe）。内容照合51件・実行用版GUI67件・性能が成功。** 起動p95 1.476秒・入力12.23ms・検索結果表示325.5ms。旧0.4.4はrelease/win-unpacked-0.4.4-pre-search-focusへ保管した。 次は新候補の検査、Narratorの残りの操作・両テーマ・狭い画面、全要件監査。

[再開用引き継ぎ](Gomibako/docs/handoff/restart-2026-10-13.md)に作業条件を記録した。以下は段階別の履歴で、「継続中」等の状態は本節を優先する。

## 0.4.4の履歴比較修正（2026-10-13）

500原稿・約100万UTF-16単位、1000付箋・2000接続・300出来事での長時間検査を追加した。0.4.3は試運転48サイクルを通過したが、続く検査は191サイクル目に履歴比較の `no diff result available` で停止。[失敗の証拠](docs/quality/native-0.4.3/soak-large-before-diff-fix.json)。比較画面を閉じる際、差分計算の取消が遅れる間にテキストモデルを破棄していたため、0.4.4で計算を明示的に取り消してから解放するよう修正した。履歴比較100回を含むソースGUI65件・実行用フォルダーGUI65件・内容照合50件は成功。[第9段階](docs/quality/iteration-9.json)。修正後の長時間検査を継続する。

手元の本体は `release/win-unpacked/Novel IDE.exe`。以前の0.4.3本体は `release/win-unpacked-0.4.3-pre-diff-fix` に保管した。Setup/ZIPと既存Releaseは差し替えていない。配布なし・正式AI認証保留。1.0は未完成。

## 引き継ぎ後の性能検査（2026-10-13）

個人利用・配布なし・正式AI認証保留の方針を引き継いだ。検索入力から250msの待ち時間、Core処理、500件の結果DOMと描画機会までを測る検査を追加した。現在のWindows PCで0.4.3のソース版・実行用フォルダー版とも合格。フォルダー版のp95は起動1.388秒・入力11.72ms・検索結果表示324.70ms、Renderer例外0件。[第8段階の記録](docs/quality/iteration-8.json)。物理ディスプレイへの表示時刻を測った値ではなく、実IME・読み上げ・長時間操作の完了を意味しない。次はキーボード/読み上げ、通常の長時間操作、実4GiBと実IMEの組合せ。1.0は未完成。

## ストリーム切断後の再開（2026-10-13）

現在の状態、検証の範囲、実行環境、次の作業、新しいチャットへ渡す依頼文は **[再開用引き継ぎ](Gomibako/docs/handoff/restart-2026-10-13.md)** にまとめた。利用者からチャットの「応答ストリーム切断＋リクエスト処理エラー」が報告されたため保存したもので、1.0完成の報告ではない。検査アプリは正常終了済み。

Microsoft IMEの実キー入力・候補選択・未確定中の保存抑制・文書切替・Undo/Redo・自己改善の延期・再起動後の本文/CRLF保持を、隔離した人工作品で確認した。[実IMEの条件と証拠](docs/quality/native-0.4.3/ime-validation.json)。性能の画面描画を含む確認、キーボード/読み上げ、通常の長時間操作、実4GiBと実IMEの組合せは残る。配布は行わず、正式AI認証は保留する。

## 利用者の最新指定（2026-10-12）

「配布はしません」と指定された。手元で使う1.0として開発を続け、新しいRelease配信、発行者・署名・商用配布条件の準備は止める。既存Releaseや配布向けの記録は履歴。編集・保存・出力・実IME・キーボード/読み上げ・実機性能の検証は続ける。正式AI認証の保留も継続する。

DOCX修正の [CI 38237643944](https://github.com/ngrytortempor1/Dovel-IDE/actions/runs/38237643944) はLinux/Windows両方で全工程が成功した。[CI結果](docs/quality/ci-0.4.3.json)。

## 0.4.3向けの依存改善（2026-10-12〜13）

Piの現行パッケージ名 `@earendil-works` の1.1.0へ移行した。旧名の最新版確認だけでは修正版を発見できなかった前の記録を訂正する。ZIP展開とビルド依存も更新し、npmのproduction/devを含む監査指摘0件、Piハーネス10件、ZIP境界4件、Windows専用8件、ソースGUI64件が成功。[CI 38231618629](https://github.com/ngrytortempor1/Dovel-IDE/actions/runs/38231618629) はLinux/Windows両方でソース・配布GUI各64件を含む全工程が成功。[第7段階](docs/quality/iteration-7.json)と[監査](docs/quality/dependency-audit-0.4.3.json)。正式認証は保留。ライセンス本文の残件、GPL対応ソース、手動受け入れと製品条件は未完了。現在の検証版Releaseは0.4.2で、既存成果物を差し替えていない。

Windows 11のMicrosoft Wordで人工のA5原稿を検査し、既定DOCXが互換モードになり、別名保存で形式更新の警告が出る問題を再現した。既定出力へ互換モード15を設定し、利用者の参照テンプレートは保持するよう修正。Wordで警告なしの表示・追記・再保存と4ページのPDF照合が成功した。[実機Wordの範囲と証拠](docs/quality/native-0.4.3/word-validation.json)。WordのMS明朝/MSゴシックへのフォント代替とPDFエンジンによる図配置等の差は記録済み。1プリセットの検査で、全テンプレートの保証ではない。このDOCX修正を含む後続CIとローカル候補の再検査も成功した。詳細は再開用引き継ぎを参照。

同日のWindows実機ソース版で、検査用バッファを実際に確保し、ネイティブRSS約4.18GiBで入力停止・原因ログ・整理・更新要求拒否を確認した。バッファの明示解放後、完全な3.5GiB以下計測を2回待って再開し、保存済み本文とUndo/Redoを保持。[実測資料](docs/quality/native-0.4.3/memory-real-load.json)。監視値や閾値の注入はない。通常の作品での増加、任意バッファの自動解放、長時間soak、実IMEの保証へ読み替えない。

ビルド元 `3e501d6` の0.4.3候補を作り直し、Windows配布フォルダー照合49件、配布GUI64件が成功。配布版でも実RSS約4.22GiBで同じ保護・明示解放後の2回計測・Undo/Redoを確認した。[候補成果物の識別](docs/quality/native-0.4.3/candidate-assets.json)、[配布実負荷](docs/quality/native-0.4.3/memory-real-load-packaged.json)、[Windows受け入れの範囲](docs/quality/results-native-0.4.3.json)。新しいReleaseは未配信。DOCX修正の[CI 38237643944](https://github.com/ngrytortempor1/Dovel-IDE/actions/runs/38237643944)はLinux/Windows両方の全工程が成功。Pandocの同版・固定commitの上位ソースを取得・照合したが、組込依存と対応ソース提供のゲートは未完了。[調査](docs/quality/pandoc-source-review.json)。

## 2026-10-12 の引き継ぎ着手（0.4.2の履歴）

Windows 11 の開発PCへ main を取得し、既存GitHub接続で初回CIの全文ログを取得した。正式AI認証の保留は継続する。改善版は **0.4.2** とし、0.4.1 のタグ・Releaseを変更していない。

- Linux出力失敗の原因は、同梱Pandocが `/usr/share/pandoc/data/abbreviations` と共有ライブラリに依存していたこと。同じ3.1.11.1の公式Linuxバイナリへ交換した。取得元とSHA-256は [linux-pandoc](resources/linux-pandoc.json)。空のデータディレクトリでJSON/HTML/DOCX/EPUBを生成する検査を追加し、配布版でも実行する。
- Windows実機で提案適用後のUndo消失を再現。MonacoのReact wrapperがread-only中のvalue更新でUndoを消すため、モデルへのUndo可能な更新へ変更した。LF/CRLFも文書ごとに指定する。
- Windowsの強制終了検査はPlaywrightのcmd.exeラッパーを止めていた。Electron Mainの実PIDを取得して停止し、終了後のハンドル解放を待つよう修正した。
- Windows 11でソースCoreのRust18件・Python72件（11件は既定のOS/任意機能skip）、補助Node53件、Windows専用8件が成功。配布フォルダー0.4.2の最終照合49件とGUI64件が成功した。手動Microsoft IME・インストール/削除・Word・読み上げの受け入れを代替する結果ではない。
- [CI 38213443443](https://github.com/ngrytortempor1/Dovel-IDE/actions/runs/38213443443) のLinux jobが、Core/Node/ソースGUI・パッケージ照合・配布GUI・成果物添付まで成功。Electron sandbox helperの事前取得・権限設定と、配布READMEから参照するHANDOFFの同梱を修正した。
- 同CIのWindows大量出力検査では、制限・原稿保持・再起動・並列制限・cancelを確認した後、テスト用フォルダーの同期削除でNodeが `0xC0000409` で終了する地点へ絞り込んだ。非同期削除への変更後、GitHub Windowsの8件が成功。失敗ケースのskipや閾値変更はしていない。
- 通常権限のWindowsビルドで、electron-builderがmacOS用symlinkを展開して失敗する問題を修正。公式ツールのSHA-256を照合し、Windows用部分だけを準備する。
- 後続GUIの検査で、狭い画面の起動エラー操作と、起動時のペイン復元を修正。設定と原稿の復元が終わるまで文書操作を待つ。構成ボードで文書を開くと編集画面へ戻る。
- 狭い画面での仮想ノード検査を再現し、索引から対象を表示して実際の文書リンクをクリックするよう検査を修正。カード数検査は2枚の種データを表示できるレイアウトと原点で行い、画面外150枚の非描画を確認する。自己改善検査は設定の保存完了を待ってから行う。
- Linuxの停止検査で、期待どおりのプロセス終了による `/proc/<pid>/stat` 消滅競合を処理するよう修正。終了期限とハートビート停止の検査は維持する。
- 素早いUndoを遅れた画面同期が上書きする競合は、入力前の同期へ変更。Windowsの4並列取消では、全件の停止完了を確認してから検査用ファイルを削除する。
- WindowsのPID再利用で古い親子関係が別のアプリを子孫として数える問題を修正。作成時刻を検査し、監視対象の実体を固定する。4GiB/3.5GiBの条件は変更しない。再現用の回帰検査を加え、Rust18件・メモリ13件・修正後GUI64件が成功。

0.4.2時点の最終CIは [run 38224064278](https://github.com/ngrytortempor1/Dovel-IDE/actions/runs/38224064278)。修正後のWindowsソースGUI64件と、1000×680・CPU4倍抑制でのボード5件が成功。[第6段階の記録](docs/quality/iteration-6.json)、[Windows受け入れ結果](docs/quality/results-native-0.4.2.json)、[実機の画面と自動検査資料](docs/quality/native-0.4.2) を保存した。PID再利用の修正を含むWindows実機の最終配布GUI64件と、Linux/Windows両方の全CI工程が成功。0.4.2を非公開の[検証版Release](https://github.com/ngrytortempor1/Dovel-IDE/releases/tag/v0.4.2)へ添付し、5成果物を再取得して全ハッシュを照合した。[配信記録](docs/quality/github-delivery-0.4.2.json)にソースと識別を記録。Windowsの500シーン/100万字測定は起動p95 1.519秒・入力13.6ms・検索IPC82.36ms。長文/ボードの12観測点ではRSS最大約534MiB、Renderer例外0件。開発PCの結果であり、基準機の受け入れ・実負荷4GiB・長時間soakとは区別する。次は手動受け入れと依存/ライセンス/対応ソース、公開者の製品条件を進める。以下は0.4.1時点の履歴であり、新しい版の受け入れ結果と混同しない。

2026-10-14追記: この候補の版は1.2.0。更新機能、長編ハーネス、自動会話圧縮、日本語の点検・ルビ・縦書きとコード分離を追加した。[操作・設計・検証範囲とGitHub掲載方針](docs/release-1.2.md)。利用者の依頼で専用ブランチ・ドラフトPR・検証版Releaseへ掲載する。作業元は0.4.1時点のecf00a4で、mainに進んだ1.1.0のChatGPT認証・後続修正との統合は未完了。以下は過去の引き継ぎ記録であり、現在のmainやこの候補の検証結果とは区別する。

2026-10-11（日本時間）。開発・配信先は [ngrytortempor1/Dovel-IDE](https://github.com/ngrytortempor1/Dovel-IDE)、作業ブランチは `main`。検証版は [v0.4.1 Release](https://github.com/ngrytortempor1/Dovel-IDE/releases/tag/v0.4.1)。非公開リポジトリなのでアクセス権のあるGitHubアカウントを使う。

## 0.4.1時点の停止理由と担当（履歴）

| 項目 | 状態 | この環境で進められること | 別環境・担当者に必要なこと |
|---|---|---|---|
| CIの失敗 | 初回GitHub CIでLinuxの `npm test`、Windowsの `npm run test:windows` が失敗 | テスト/実装の調査・修正、GitHub Actions実行。GitHubへの既存接続と書込み権限あり | CI全文ログはクラウドのログ配信ホストから403で取得できない。ブラウザか通常の開発PCから失敗ログを取得 |
| Windows 11実機 | 未確認 | Windowsビルド、Wine試験、GitHubホストWindowsで自動検査 | Microsoft IME、DPAPI、インストール/再導入/削除、強制終了、NTFS junctionを実Windows 11で確認 |
| 出力・支援技術・性能 | Word/スクリーンリーダー/基準機未確認 | OpenXML、LibreOffice、Linux画面・性能検査 | Word、NVDA/Narrator、基準PCで確認。基準PCのCPU/RAM/SSD/DPIを記録 |
| 正式AI認証 | 利用者の指定で保留 | mock/ループバック模擬モデル、Pi制限・権限・差分承認検査 | 保留解除の明示、公式SIWC資格/利用条件、許可された実接続での確認 |
| 商用配布 | 未確定 | 依存/ライセンス調査、対応ソース収集、配布スクリプト改善 | 発行者・製品ライセンス・価格/サポート・署名資格・更新配信先の決定、権利確認 |

**CI失敗は「サンドボックス外だから直せない」と確定したものではない。調査・修正する開発タスクとして残る。** また、要件 §4.7 は正式認証の可否でエディタ本体の開発を止めない設計を求める。認証保留は継続し、オフライン機能の改善は進めてよい。正式AIを含む全要件達成と、AIを保留したエディタのリリース範囲を混同しない。

## 0.4.1時点の引き継ぎ順序（履歴）

1. [CIと開発環境](docs/handoff/ci-and-development.md) に従って失敗ログを取得し、原因を確認・修正する。理由不明のskipや閾値緩和で合格にしない。
2. [Windows 11確認表](docs/handoff/windows11-acceptance.md) を使い、捨ててもよい専用プロファイルと作品で実機確認する。
3. [認証と商用配布](Gomibako/docs/handoff/auth-and-distribution.md) の担当者依存項目を埋める。認証の保留を勝手に解除しない。
4. [結果テンプレート](docs/handoff/results-template.json) をコピーし、各項目を `passed / failed / blocked / not_run` と証拠で記録する。未実施を合格にしない。
5. ソース変更後に適切な回帰検査と配布版の検査を実施し、新しい版・ハッシュを作る。既存0.4.1のタグ/配布物を別内容に差し替えない。

## 保持すべき状態と仕様

- Electron 44.7.0 / React 19.2 / Monaco 0.55.1、Node 24、Rust stable。Core APIは1.0、アプリ版は0.4.3で別の番号。
- 原稿はUTF-8 Markdown。原子保存、CAS競合検査、履歴、未保存復旧、Undo/IMEを保持する。
- 原稿変更はレビュー後の明示承認で適用。PiとPluginには任意shell/直接保存を許可しない。執筆と保守の会話・権限を分離する。
- アプリ配下のRSS合計を1秒間隔で監視。4GiBで入力停止→原因ログのfsync→整理、3.5GiB以下の完全な計測2回で再開。OSによる瞬間的な割当上限ではない。
- Linux変換監視は通常のプロセスグループが対象。意図的な別sessionへのdetachを封じた保証はない。
- GitHubログイン/配信接続と、アプリの正式モデル認証は別。今回GitHub配信で新たな認証フローは実行していない。

## ソース・配布物の識別

- EXE: `Novel-IDE-0.4.1-windows-x64-Setup.exe`、226,411,221 bytes、未署名。
- EXE SHA-256: `70ae6b63a01741553dcae29e53ed59b30eda340672827413ac47a378e884bf18`。
- 元ビルドソース: `1a62c31994be457fef000ea1e30fe0030b0a0971`。
- Git LFS移行後の同等ソース: `3c97944510f23977fb1f3517208ff16b172ff6ae`。
- 0.4.1 Release対象: `d7b203bbbf95030054be5e8646e1659c3a45ee00`。mainにはその後の配信・引き継ぎ記録を追加している。
- [移行前後のcommit対応](docs/quality/github-lfs-commit-map.csv)、[配信と再取得の照合](docs/quality/github-delivery-0.4.1.json)。
- 大きな変換ツール/フォントはGit LFS。元の `/workspace/novel-ide` からforce pushしない。クラウドのGitHub連携用作業コピーは `/workspace/novel-ide-github-0.4.1` のmain。
- `release-assets/0.4.1` は検証済み配布物をGitHub Actionsから添付するためのブランチ。開発用mainへマージしない。

## 検証の根拠

[第5段階](docs/quality/iteration-5.json): Linux配布GUI64件、配布Core寿命管理6件、Linux Rust17件、Python82件＋任意LibreOffice1件、WineのWindows Core71件、配布内Pi/WASM2件。これらは過去の指定環境・ソースでの結果である。

[初回CI](https://github.com/ngrytortempor1/Dovel-IDE/actions/runs/38122252838): Linuxは `npm test` で失敗。GitHubホストWindowsはbuild/typecheck/clippy/npm test/platform/runtime/self-care/memoryで成功し、`test:windows` で失敗。後続GUI・packageは未実行。WineとGitHubホストWindowsの結果を、Windows 11実機の受け入れとして扱わない。

この資料は引き継ぎ準備の完了であり、製品1.0の完成報告ではない。全体の対応表は [coverage](docs/coverage.md)、要件原文は [requirements](docs/requirements.md)、残ゲートは [release-1.0](docs/release-1.0.md)。
