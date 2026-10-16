# 提案01の実装と確認

2026年10月16日。対象はローカルのNovel IDE v1.4.2ソース。[提案01](../提案01.md)の10項目について、各「最初の導入範囲」を実装し、既存の保存・差分承認・固定版・参照APIへ接続する。配布版の作成・公開はこの作業に含めない。

## 操作と既存機能の再利用

原稿タブ右側の「場面・資料・改稿」、またはコマンド検索から開く。補助画面は通常一つを表示し、閉じると原稿へ戻る。本文のMonacoモデルは作り直さない。

| 提案 | 実装した操作 | 根拠となる実装 |
| --- | --- | --- |
| 01 場面インスペクター | 現在場面の目的・視点を表示し、葛藤・転換・結果・注意を展開する。場面の固定／追従を選べる。編集は既存の場面カードへ接続する | [SceneInspector](../apps/desktop/src/story-tools.tsx)、[既存カード](../apps/desktop/src/planning-panel.tsx) |
| 02 保存ビュー | 既存の保存条件をサイドバーへ固定する。件数・日本語の条件説明・評価失敗を表示し、原稿・通読・構成から共用する。構成には条件IDを渡して再評価する | [SavedViews](../apps/desktop/src/story-tools.tsx)、既存の`collections.*`と`bridge.state.*` |
| 03 構成マトリクス | 原稿順の場面×人物・場所・世界設定・任意項目を表示する。視点・正式リンク・言及候補・未登録・未評価を区別する。副筋は既存の文字項目を使う。50場面×最大8列、固定見出し、ページ移動、詳細から本文を開く。全幅／本文併記を切り替える | [SceneMatrix](../apps/desktop/src/story-tools.tsx)、既存の`links.backlinks`・`mentions.query`・メタデータ |
| 04 目的別AI操作 | 選択範囲に対し、短縮・会話・描写・別表現・視点点検から依頼を準備する。書き換えは生成モード、視点点検は整合性モードを選ぶ。条件と追加依頼を編集し、AI欄で追加資料を選ぶ。準備だけでは送信しない。送信直前にも本文と対象範囲を確認する | [renderer](../apps/desktop/src/renderer.tsx)、既存の相談・送信確認・差分承認 |
| 05 AI文脈の説明 | 旧来の選択理由表示を、許可／候補／取得／除外の説明へまとめる。実行ID・本文版・範囲・根拠IDと取得した抜粋を確認できる。古い資料・執筆記憶の除外も表示する | [AIContext](../apps/desktop/src/story-tools.tsx)、[取得通知](../apps/desktop/src/main.ts)、既存の根拠レジストリ |
| 06 テンプレート | 新規作品は白紙・短編・長編三部構成・連載を選び、作成予定を確認する。人物・世界観・起承転結・テーマの資料も通常文書として追加できる。資料は既定の本文出力に混ぜない | [テンプレート定義](../apps/desktop/src/story-tools.tsx)、既存の`project.create`・`node.create` |
| 07 文章の由来 | 選択範囲の手動指定と、AI／DOCX／拡張提案の採用を文書単位で記録する。表示は任意。候補の差分抜粋・採用日時・出典版等を残す。現在版と一致しない位置や未保存編集へのジャンプは拒否する | [origins](../crates/novel-core/src/origins.rs)、[由来UI](../apps/desktop/src/story-tools.tsx) |
| 08 別案比較 | 既存の固定版画面を現在文書の別案用に開く。ラベル・狙いを付け「候補として残す」、現在本文と比較し、影響点検後に反映できる。採用理由は既存の比較票・改稿記録を使う | [固定版・比較](../apps/desktop/src/writing-panel.tsx)、[復元前点検](../apps/desktop/src/milestone-context-panel.tsx)、[改稿理由](../apps/desktop/src/revision-report-panel.tsx) |
| 09 読み返しと出力 | 出力欄の対象・順序・範囲・プリセットから簡易確認を開く。同じ条件でPDFを生成できる。生成記録に実際に取得した本文版・対象・設定を保持し、編集後の古い生成物を表示する | [出力確認UI](../apps/desktop/src/export-reading.tsx)、[共通の対象選択](../crates/novel-core/src/export.rs) |
| 10 分割・結合 | 同じ章の場面をカーソル位置で分割、または次の場面と結合する。境界と影響を確認して実行する。注釈・正式リンク・項目・別名・場面カードを扱い、永続した復旧記録から再起動後も元に戻せる | [scene_transform](../crates/novel-core/src/scene_transform.rs)、[カーソル位置](../apps/desktop/src/editor-runtime.tsx) |

## 保存・競合・容量

- 原稿の正本は従来のMarkdown。保存ビューの固定は作品内の`.novel/bridge/workbench.views.json`に保存する。条件自体は既存のスマート一覧を参照し、複製しない。
- 由来は`.novel/writing/origins.json`に保存する。採用前の記録と保存操作IDを結び付け、保存の証拠がない処理を採用済みと断定しない。入力経路から分かる範囲を記録し、文章からAI利用を推測しない。採用候補の差分は前後各4,096文字までの抜粋と総文字数を明示する。出典は最大32件、記録は最大1,000件、ファイルは既存の2 MiB制限を使う。表示の印やメタデータは提出用本文に加えない。
- 分割・結合は、読んだ本文・構造・関連情報の版と変更計画をハッシュで照合する。変更前後を永続記録へ書いた後、個々のファイルを原子的に更新し、構造を最後に更新する。中断後は同じ記録から処理を完了する。記録の改変や外部競合を見つけたら、記録・本文を保持して停止する。
- 復旧記録は`.novel/scene-transforms/`、未完了記録は`.novel/scene-transform-pending.json`。元に戻す操作も版を照合し、操作後に編集があれば上書きせず拒否する。新規分割ファイルや結合元ファイルは復旧用に保持する。
- 構造編集の点検は512文書・本文合計32 MiBまで、復旧記録は1操作16 MiBまで、合計128 MiB・1,024記録まで。実際に保存するJSONの容量を変更前に確認する。純粋な移し替えを新規執筆として進捗へ追加しない。
- 知識の使用箇所は、版・引用・位置が一致し境界をまたがない場合に移管する。境界をまたぐ注釈・使用箇所、古い注釈、CRLF・ルビ・内部リンクの途中、位置を持たない開示・習得の登録、異なる視点・場所・項目値を持つ結合は事前に停止する。推測で移管しない。
- 出力の簡易確認と実出力は、同じ対象選択関数を使う。簡易確認は保存版を4,096文字ずつ読み、書字方向・文字サイズ・書体を引き継ぐ。禁則・改ページ・余白・表紙・PDFとの一致は簡易確認の保証範囲に含めない。

## 提案に従って後段に分けたもの

場面インスペクター内での直接入力、副筋専用の新しいデータモデル、編集後の由来範囲の自動追従、複数場面をまとめた別案、複数ファイルの通し編集は追加していない。それぞれ提案内で読み取り・既存編集への接続の後、または別案件とされた範囲である。既存の構成編集、型付き項目、注釈の付け直し、固定版の比較・復元へ接続して利用する。

OSの実IMEを使った手入力、実プロバイダーの新規生成品質、利用者調査による時間短縮効果は、この自動検証の結果に含めない。

## 検証

Windowsでローカルに検証した。依存パッケージの追加はない。

| 検証 | 結果 |
| --- | --- |
| `npm run build`、`npm run check` | 成功 |
| `cargo fmt --all -- --check`、`cargo clippy --workspace --all-targets -- -D warnings` | 成功 |
| `npm test` | Rust 63件成功。Python 208件中197件成功・11件スキップ |
| `node --test tests/*.test.mjs` | 178件成功 |
| `npx playwright test --reporter=list` | 全画面127件成功 |
| 最終修正を含むビルド後の関連画面試験 | 追加13件と既存の執筆管理1件、計14件成功 |

全画面試験後に、未設定項目を持つ場面カード同士の結合と、目的別依頼のAIモード選択を調整した。その後に再ビルドし、Core全試験と関連画面14件を再実行した。初回の画面試験で発見した復元後のUndo待機不足は、UIの処理完了を待つよう既存試験を修正し、再確認した。

- [Coreの追加試験](../tests/test_story_tools.py)：Unicode・CRLF、注釈の移管と境界拒否、正式リンクだけの置換、外部変更・同一操作の再送、項目競合、中断状態からの再起動、記録改変拒否、由来・出力の版、UI専用APIの権限。
- [画面の追加試験](../tests/e2e/story-tools.spec.ts)：場面の追従／固定とUndo、保存ビュー、構成の絞り込み、目的別依頼の陳腐化、資料・作品テンプレート、由来、別案比較、出力確認、分割と再起動後の復元、デモAIの根拠、狭い画面、PDFの陳腐化、変換イベント、機能オフ。
- [Core試験ログ](quality/proposal01/core-tests.txt)、[JavaScript試験ログ](quality/proposal01/node-tests.txt)、[全画面試験ログ](quality/proposal01/e2e-tests.txt)、[最終関連画面試験ログ](quality/proposal01/related-e2e-tests.txt)。
- [検証記録とソース・ビルドのSHA-256](quality/proposal01/verification.json)、[ビルドログ](quality/proposal01/build.txt)、[型検査](quality/proposal01/typecheck.txt)、[Clippy](quality/proposal01/clippy.txt)。
- 画面例：[場面インスペクター](quality/proposal01/scene-inspector.png)、[構成マトリクス](quality/proposal01/matrix.png)、[出力対象の読み返し](quality/proposal01/export-reading.png)、[AIの取得根拠](quality/proposal01/context-evidence.png)。
