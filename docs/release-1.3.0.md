# Ver1.3 — Report.md の執筆機能とPiハーネスを実装

2026-10-15。Windows 11 x64向け。Report.mdの調査提案を実装し、アプリの版を1.3.0へ更新した。正式ChatGPT接続、原稿のCAS保存、承認前の本文保持、4 GiBのメモリ保護を継続する。Linux版は作成しない。Windows配布版の全画面88項目・内容照合77項目が成功。ZIP921ファイル／インストーラー922ファイルのSHA-256が作成元と一致した。配布版は実装commit `26733b9b2b047fbe469ddbd789a5ade66d93320d` に対応し、その後の最終検証・配信記録は別添とPR側へ保存する。

[非公開GitHubのWindows検証候補](https://github.com/ngrytortempor1/Dovel-IDE/releases/tag/v1.3.0-preview.1)、[ドラフトPR #3](https://github.com/ngrytortempor1/Dovel-IDE/pull/3)、[配信照合記録](quality/v1.3.0/github-delivery.json)。添付5件を再取得し、SHA-256・GitHub digest・manifestがすべて一致。安定版1.1.0とmainを保持した。

## 執筆機能の対応

| 要件 | 操作と連携 |
| --- | --- |
| F01 通し原稿 | 原稿順・選択した祖先と子孫・スマート一覧を仮想通読。4096コードポイントの区間だけ取得し、256区間ごとに表示。2処理・4待機・16区間cache。編集は元のMonaco文書へ移り、正本・保存・Undoを共有する。 |
| F02 注釈 | 選択範囲の本文外sidecar、解決管理、Monacoでの追従、保存・Undo・AI適用との接続。削除・重複・外部編集は要確認とし、一意な再配置候補も著者が採用する。 |
| F03 固定版 | 名前・改稿メモ付きの文書版／作品の節目、比較と復元。内容をSHA-256で再利用し、復元前の内容と構造をjournal／receiptに保持。固定解除、24時間以上経った未参照内容の整理、512 MiB枠。破損・外部競合は保持して拒否する。 |
| F04 スマート一覧 | 文字・チェック・数値・日付・選択肢の項目、AND／OR／NOT／一致／候補／範囲／存在の条件編集。条件を保存し、構造順に同じ正本を開く。数値・日付の索引を差分更新し、一覧をF01へ渡す。未対応schemaは保持してエラーにする。 |
| F05 逆リンク | Markdown構造からnovel:IDを解析し、逆参照と明示別名を検索。コード・正式リンクを候補から分離。ルビ・表示文字と原稿位置を照合し、同名候補は自動リンクにしない。関連mapにも接続する。 |
| F06 進捗 | 日本語文字数、純増減、改稿した日、日／作品目標、締切、IANAタイムゾーン。保存操作IDとjournalで再送・再起動を重複計上せず、固定版の復元も記録。過去の日付はタイムゾーン変更で移動しない。 |
| F07 二軸の時系列 | 既存の出来事を原稿順／作中時点で表示。原稿側のドラッグは同じ階層のnode.reorderへ接続し、日付を変えない。日・月・年の区間、独自／相対暦、未確定、前後関係と循環拒否。 |
| F08 シリーズ設定 | 共通設定の安定ID・immutable版、作品側の固定参照とoverride、三方向比較、明示採用、参照作品。共通設定の変更で他巻を自動上書きしない。単独復元先でも作品内の固定cacheを参照できる。AIの許可範囲をシリーズ全体へ広げない。 |
| F09 日本語読み上げ | WindowsのOS音声、選択／文書の段落再生、停止・一時停止・段落移動・声と速度、発音辞書とルビ。UTF-16の音声位置を原稿コードポイントへ戻す。本文変更・作品切替・終了で旧キューと位置を失効させる。 |
| F10 内蔵資料 | WebContentsViewでHTTP(S)資料を閲覧・検索。出典・取得日時・選択selector・hashを確認して資料へ保存。隔離Readerは記事をMarkdownへ保存。Root API／Node／権限・popup・downloadを分離し、表示倍率・世代・終了を管理する。 |

## Piハーネスの対応

| 要件 | 実装と境界 |
| --- | --- |
| HP01 執筆記憶 | AI／著者の候補、著者だけの確定・却下・撤回・置換。適用対象と出典の許可を分け、現在版を確認する。2 KiBの確定方針枠。出典の変更・許可不足・容量超過はモデル開始前に止め、重要方針を無言で省略しない。 |
| HP02 永続作業 | 目的・手順・根拠・結果・operation IDを保存。構成モードのdeclare_plan／update_task_stepは許可内の手順だけを扱い、著者確認を完了できない。再開時に版と範囲を確認し、完了した古い手順をstaleへ戻す。 |
| HP03 作品map | 許可・焦点の可視性を先に絞り、関係の二段、正式な逆リンク、検索語、著者の保持、直前場面で選ぶ。選択理由・容量による省略・焦点による除外・古い版を表示。mapと取得した本文の根拠を区別する。 |
| HP04 会話分岐 | 完了したSDK境界からラベル付きの別案を作成。親・base checkpointを記録し、途中保存を復旧する。正本、grant、承認状態をコピーせず、元の候補も保持する。 |
| HP05 質問・途中指示 | 質問IDと回答IDを保存し、回答再送を重複処理しない。質問待ちは正常な会話境界を保存してHostを解放。途中指示はSDKのsteer／followUp、1実行8件・合計8 KiB。範囲・接続先の変更には新run／grantが必要。 |
| HP06 観点別レビュー | 表記・文体／知識・視点／時間・因果を直列実行し、前の会話を持たない文脈から開始する。拡張ツール・本文変更・記憶候補は使わない。指摘・出典・不確実性と取得範囲をまとめ、著者が比較する。多数決で事実としない。 |
| HP07 根拠 | Main発行のopaque ID、project／run／scope／本文版／範囲に結び付ける。quote／interpretation／contradiction／questionを区別し、架空ID・別範囲・古い版・引用改変を拒否。出典は読取専用で開き、理解・点検完了率として取得量を表示しない。 |
| HP08 成果物 | 所有task、scope fingerprint、出典版、期限とquota。項目を分けて書き、一ページだけhash照合して4 KiB以内で読む。途中の指摘も保存。再開・範囲縮小で再検査し、未完了一時物・期限切れを整理する。 |

作業全体の上限は10応答・32tool・120秒。実行前に枠を永続確保し、質問待ち・完了・確認できた中止を実測で精算する。確認できないHost終了・強制停止では未使用だったと推測して返還せず、枠を保持する。予算を使い切った作業は、著者が明示して新しい作業を作る。分割や再開で上限を無限に回避しない。

通常の読取は新しい確認を要求しない。質問の回答、本文の適用、設定の採用は著者の操作とする。未承認の提案は作品のsidecarにdigest付きで保持し、再起動後も現在版との比較を要求する。同じ作業・同じ編集内容の再送は重複提案にしない。

ブラウザーは3tab／2profile／1Reader worker／候補8件。抽出2.5秒、解析を含む全体5秒の期限。未送信のフォーム・取り込み確認・読込・音声を通常の整理で保護し、破棄確認を経た終了または診断後のメモリ緊急処理で解放する。Coreの同じフォルダーへの再接続でフォームを破棄しない。資源はowner／generation／pinを持ち、実際の終了を確認して解放数を記録する。

## Windows 11での検証

ソース検証：Rust43件、Node109件、Python109件中98件成功・環境依存11件skip。追加RPCは15件。型検査と警告をエラーにするRust静的検査も成功。[最終検証記録](quality/v1.3.0/source-validation.json)と[配布版の実行ログ](quality/v1.3.0/packaged-e2e.txt)へ保存した。

ソースの全画面88項目は、画像保存が一度失敗したファイルを再検証して全項目の成功を確認。Windows配布版では一回の全実行で88項目が成功。質問待ち／再開、架空根拠拒否、中止の実測精算と再開、3観点の独立した直列実行、AI計画と著者確認の拒否を追加検証。注釈の追従とUndo、固定版の復元／Undo／Redo、出典取り込み、Root API／Nodeの分離、禁止URL、終了と原稿の保持も検査した。ページ内移動後のフォーム保護を追加試験で発見し、文書の識別子と取り込み世代を分離して修正した。

Windows標準のMicrosoft Haruka Desktopで公開作品の一節をWAVへ生成し、22,050 Hz・87,833 framesと単語位置を確認。別の無音WAV出力で一時停止・段落移動・本文変更・終了後の旧位置の失効を検査した。クラウド音声は使わない。

『吾輩は猫である』全編を現行CoreでPDF／DOCX／HTML／EPUBへ出力。PDF272ページ・抽出374,441コードポイント・置換文字0。DOCX／HTML／EPUBのルビは各9,214箇所。PDFの冒頭・中間・末尾と縦書きHTMLの画面を確認。Wordアプリ、EPUB専用リーダー、印刷の実表示までを保証するものではない。

公式ChatGPT接続の実推論では、同じ公開作品45区分を対象に、名前、主人の職業／健康、結末、存在しない固有名の4問を検査した。gpt-5.6-sol／gpt-6-lunaで取得位置・直接引用・出典IDを照合した成功例があり、文脈容量で停止した試行も保存している。成功例だけを一つのモデル・一回の完全成功として扱わない。モデルの既知作品の記憶、意味の誤り、文体維持、採用率や文学的品質をこの少数の試験だけで保証しない。

## 主な使用ライブラリ

[Electron WebContentsView](https://www.electronjs.org/docs/latest/api/web-contents-view)、[TanStack Virtual](https://tanstack.com/virtual/latest)、[pulldown-cmark](https://docs.rs/pulldown-cmark/latest/pulldown_cmark/)、[aho-corasick](https://docs.rs/aho-corasick/latest/aho_corasick/)、[Mozilla Readability](https://github.com/mozilla/readability)、[DOMPurify](https://github.com/cure53/DOMPurify)、[jsdom](https://github.com/jsdom/jsdom)、[Windows System.Speech](https://learn.microsoft.com/en-us/dotnet/api/system.speech.synthesis.speechsynthesizer)。ライセンスは配布版のTHIRD-PARTY-NOTICESにまとめる。
