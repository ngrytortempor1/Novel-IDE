# 現在の正式版 — Ver1.4.0

2026-10-15。[1.4.0の変更](../release-1.4.0.md)をmainへ統合し、GitHub正式版・Latestへ公開済み。Windows 11の配布版GUI97件、内容照合94項目、Rust63件、Python183件成功・11件対象外、JavaScript158件が成功。添付5件の再取得・全SHA-256とGitHub digestを照合した。[配信記録](../quality/v1.4.0/github-delivery.json)。GitHubの追加CIは配信時点で実行中。以前の65件の実行順・テスト保留・2.0予定は履歴。150案・65件の全完成は宣言しない。

---

# 現在の引き継ぎ — 重点2機能

2026-10-15。現在は[設定変更の影響・知識と開示順の実装と検証](../selected-story-inspection.md)。利用者による最新の実装・テスト指示が、以前の65件の実行順とテスト保留に優先する。[チェックリスト](../../Bridge/selected/implementation.md)と[現在の台帳](../../Bridge/implementation/progress.json)を参照。以前の未コミット変更を保持して統合・検証した。版は1.3.1。以下は以前の停止・配布履歴。

# 以前のBridge実装の引き継ぎ

2026-10-15の最新の停止地点は **[B001の実装・停止記録](../../Gomibako/docs/handoff/bridge-b001-pause-2026-10-15.md)**。利用者の指定でB001と文書整理を区切りに停止。B001–B065のうち実装済み・未検証1件、実装中4件、未着手60件、検証済み0件。次は再開指示後にB002から。実際の作業先は `C:\Users\fumih\Documents\Codex\Dovel-IDE`、ブランチは `codex/ver2.0-bridge`。65件の全実装後までテストは保留し、Computer Useは使用しない。Ver2.0は未完成で、現在の版は1.3.1。以下の記録は過去の正式版とその検証範囲。

# 引継ぎ — Ver1.3.1正式版（2026-10-15）

[Ver1.3.1 Windows正式版](https://github.com/ngrytortempor1/Dovel-IDE/releases/tag/v1.3.1)を非公開GitHubに掲載し、mainへ統合済み。1.1の正式ChatGPT接続、1.2の文脈・日本語組版、Algorithm.md、Report.mdの執筆機能/Piハーネス、Strata.mdの必要限度の端末設定を含む。[変更と範囲](../release-1.3.1.md)、[配信照合](../quality/v1.3.1/github-delivery.json)。

Windows 11の配布版全画面91項目・内容84項目が成功。GitHubの追加検証はソース90成功、完成版88成功/2失敗。待機と後片付けの検証を修正し、Windows 11の完成版で関連4件が成功。追加再検証は進行中であり、成功したとは表示しない。Node123・Rust43・Python99成功/11対象外。ZIP954/インストーラー955ファイルの内容照合、添付5件の再取得と全SHA-256・GitHub digest・manifestの照合が完了した。正式tagはmainのmerge commit `3b6b370119c75c9bdb114a203c50fe40acca7287`。

軽い自動校正は保存済み原稿の取得が対象。他の速度は未計測と表示する。未署名で、インストール/削除の全操作は未検証。Linux版は作成しない。同梱文書は作成時のスナップショットで、最終結果は別添verification.jsonと配信照合に保存。実AI・全編組版は1.3時点の検証範囲を参照する。以下は以前の履歴。

# 引継ぎ — Ver1.2.2（2026-10-14）

最新の作業は[Ver1.2.2のアルゴリズム改善](../release-1.2.2.md)。Algorithm.mdの18案を実装した。Windows 11のソースGUI82件、新旧比較を含むNode102件・Rust26件が成功。以前の接続・文脈・組版機能を保持し、実測4問の再採点結果も旧処理と一致。Linux版は作成しない。以下は以前の履歴。

[Ver1.2.2検証版](https://github.com/ngrytortempor1/Dovel-IDE/releases/tag/v1.2.2-preview.1)を掲載し、完成版GUI82件と内容71項目、ZIP／インストーラーの全内容、添付5ファイルの再取得を確認した。[配信記録](../quality/github-delivery-1.2.2-preview.1.json)。正式版1.1と以前のReleaseを保持する。

以前の作業は [Ver1.2.1の統合と実作検証](../release-1.2.1.md)。1.1の接続・後続修正と1.2の改善を統合した。本人認証と実推論は確認済み。異なるモデル・改修段階の4問で引用照合と未記載情報の不明回答を確認した。別試行の部分回答・混雑とWordの実表示を残事項として記録する。

Windows 11の最終ソース82件・完成版16件が成功。[検証版 v1.2.1-preview.1](https://github.com/ngrytortempor1/Dovel-IDE/releases/tag/v1.2.1-preview.1)の添付5ファイルを再取得してSHA-256一致。[配信記録](../quality/github-delivery-1.2.1-preview.1.json)。利用者の指定によりLinux版の作成・検証を完了条件から外した。正式版1.1とmainは保持。以下は1.1以前の履歴。

利用者依頼の[1.1までの機能とコード詳細](../features-and-code-1.1.md)を追加。Release時点のソースへの行リンクと実コード抜粋、データ構成・権限・検証範囲を記載。[資料の照合記録](../quality/features-and-code-1.1.json)。この追加は説明資料のみで、本体と既存Releaseを変更しない。

追加依頼「githubにあげて」を完了。[非公開GitHub Release v1.1.0](https://github.com/ngrytortempor1/Dovel-IDE/releases/tag/v1.1.0)へ、ChatGPT接続を含む完成Windows ZIPと起動手順・識別・ZIP照合・SHA-256を保存。全803ファイルを完成フォルダーと照合し、添付5ファイルを再ダウンロードしてハッシュ一致。[配信記録](../quality/github-delivery-1.1.0.json)。ソースmainとタグもpush済み。タグのソースは4fc1a76252dbab69feea72457e310389c729356b、実装はa2820f4。旧1.0のReleaseと添付5ファイル・非公開設定を保持。

最新依頼「Sign in with ChatGPTを実際に使えるように」で、以前の正式認証保留を更新した。公式DevKitによるブラウザー認証、OS暗号保存、更新・取消・失効、アカウント切替とモデル選択、Piの公開Responses接続を実装。使い方・境界・テストは[ChatGPT接続](../chatgpt-integration.md)、変更は[1.1](../release-1.1.md)。新版の本体は`release/chatgpt-1.1.0/win-unpacked/Novel IDE.exe`。旧1.0とGitHub Releaseは保持。本人ログインは利用者が行う。

引き続き「テストコードが通ったら実ケース計測は不要」。今回も人工のOAuth・原稿による自動テストで検証し、本人アカウント受け入れの合格とは表示しない。1.1完成時点ではGitHubへのpushとReleaseは未実施。その後の「githubにあげて」という依頼が、1.1の非公開GitHub保存と新規Releaseの許可となる。既存1.0と公開範囲を保持し、検証済みの同じ本体をZIP化する。

## 以下は1.0の完成・配信時の記録

2026-10-14、利用者依頼で完成品を[非公開GitHub Release v1.0.0](https://github.com/ngrytortempor1/Dovel-IDE/releases/tag/v1.0.0)へ保存。Windows ZIP／起動手順／SHA-256／識別／ZIP照合の5添付を再取得して全ハッシュ一致。[配信記録](../quality/github-delivery-1.0.0.json)。ソースmainも取得済み作業をpushし、Releaseタグは完成時のed37059。本体の実行コードはa08f366で、後からmainへ追加したChatGPT認証準備はZIPには含めていない。今回の非公開保存依頼を旧「新規Releaseなし」方針より優先した。公開範囲は変更していない。

完成後の追加依頼: Sign in with ChatGPTの[導入準備](../chatgpt-integration.md)をソースへ追加。Main側の接続窓口と状態管理、単体5件・ソースGUI1件を検証済み。公式SDK・実ログイン・推論は未導入。起動中の下記1.0.0本体は変更せず、追加準備コードはまだそのASARに含めていない。次の実導入では接続部を組み込んで新版の本体を検証する。

個人利用1.0.0が完成し、現在のWindows11 x64本体で検証済みです。配布せず、正式AI認証は保留。旧引継ぎの未完了／native再確認の残件より本書と最終監査を優先してください。

## 起動と識別

- 作業場所: C:\Users\fumih\Documents\小説\Dovel-IDE、main。今回pushしていません。
- 起動: C:\Users\fumih\Documents\小説\Dovel-IDE\release\win-unpacked\Novel IDE.exe。resources等も一緒に保持してください。
- ビルド元: a08f366804f14d63f1205a9953abfe62adaa8d47。後続コミットは検査結果・完成記録の保存です。
- app.asar SHA-256: 4639ec43ca9e00e5d77d2d3063eba0412d69955b1fa623a2085bafd2fa753b35。
- Core SHA-256: 6be13bdb4c3e95f7608b28748c0428266410343ad8300b4ba1f828d60a126ef2。
- 旧0.4.5: release/win-unpacked-0.4.5-pre-personal-1.0。他の旧候補も保持。
- [成果物の識別と全チェック](../quality/personal-1.0/candidate-assets.json)、[完成監査](../quality/personal-1.0/completion-audit.json)。

## 利用者の方針と完成範囲

「そういうテストはテストコード書いて通ったら実ケース計測は不要です」。条件をテストコードで検証して合格したケースは追加の実機操作・手動計測を必要としません。合格したケースのNarrator／Quick Openのnative反復を必須残件に戻さないでください。過去の未観測項目を実機合格と表示することもしません。

[85要件・22決定・10ゲート・8セキュリティ不変条件・8禁止事項の最終監査](../quality/personal-1.0-audit.json)で、現在の個人利用に必要な条件を実装・テスト本体・最終成果物の結果に対応付けました。正式AI資格／実プロバイダー受け入れ、公開配布／署名／導入削除／発行者・対応ソース準備は利用者指定で対象外・保留。原文で初期版以降とされたP1/P2の高度な拡張、任意LibreOffice、クラウド、完全な縦書き・ルビや任意Word書式の無損失往復は後続範囲のままです。

## 最終本体での検証

| 検査 | 結果・証拠 |
|---|---|
| パッケージ内容 | 53件合格。[照合](../quality/package-win32-1.0.0.json) |
| GUI | 75件合格、失敗・skip・flaky各0。[結果](../quality/personal-1.0/gui-packaged.json) |
| Rust | 19件合格。Unicode編集／逆編集／範囲外拒否の生成512ケースを含む |
| Core Python | 84件中73件合格、Linux専用・任意LibreOffice等11件skip、失敗0 |
| Node | 66件合格。Windows Job Object／junction／Host検査を含む。[Core／Node記録](../quality/personal-1.0/core-checks.json) |
| 型・静的検査 | npm run check、cargo clippy --workspace --all-targets -- -D warnings 合格 |
| 自動性能検査 | 500シーン・100万字。起動p95 1396ms、入力11.88ms、検索表示330.8ms。元の5秒／50ms／2秒の基準内。[結果と方法](../quality/personal-1.0/benchmark-packaged.json) |

追加した直接検証は表示設定・検索置換・Unicode文字数／Undo・作品横断検索・人物／世界観／用語／メモの画面作成・左右独立編集・AI停止後の検索／PDF出力・成果物を開く操作・2秒の自動保存です。[範囲と検査器修正](../quality/personal-1.0/pre-candidate-controls-review.json)。自動保存はテスト時計、成果物Openは実PDF＋OS shell境界のspyで検証しました。外部PDFアプリの実機起動を合格とする結果ではありません。

## 過去の証拠を保持

0.4.4の1時間3272サイクル／500原稿照合と、実IME＋実RSS約4.23GiBの保護／確定／再開／Undo／Redo／再起動保持は履歴として保持。実Narratorの観測は前候補の部分確認、Wordは1プリセットの範囲です。詳細と失敗結果は各版のquality資料に残しています。最終1.0本体の結果と混同しないでください。

利用者の実原稿は変更していません。人工の作品・プロファイルへ隔離して検査し、全検査プロセスは正常終了しました。GUI画像／accessibility結果はpersonal-1.0/package-checksに保存。Setup／ZIP／Releaseの差し替え・新規配信はありません。

## 次に作業する場合

現在の完成範囲に必須の残作業はありません。新しい依頼が来たら、本書・最終監査・git status/logを確認して1.0.0を基準にしてください。NodeはC:\Users\fumih\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\binの24.19を使用します。性能検査とnative／GUI操作を同時実行しないでください。旧版の未完了文面だけを根拠に完成済みケースをやり直さないでください。
