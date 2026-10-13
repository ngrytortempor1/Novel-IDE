# 引継ぎ — 2026-10-13

**現在は個人利用向け0.4.5開発版。1.0は未完成。配布しない。正式AI認証は保留。** 利用者の引継ぎ依頼に合わせて途中結果を保存した。本書を旧 `restart-2026-10-13.md` より優先する。

## 現在の作業場所と本体

- リポジトリ: `C:\Users\fumih\Documents\小説\Dovel-IDE`、ブランチ `main`。現在の本体のビルド元HEAD `92f811d`。今回pushしていない。再開時にlog/statusを確認する。
- 本体: `release/win-unpacked/Novel IDE.exe`、ビルド元 `92f811d`、版0.4.5。[識別](../quality/native-0.4.5/candidate-assets.json)。app.asar SHA-256: `332eba6a01190a9d8c4e657f9460424deb92cc7713bdd029ad1df0beae6027a0`。
- 旧版: `release/win-unpacked-0.4.5-pre-tab-drag`、`release/win-unpacked-0.4.4-pre-search-focus`、`release/win-unpacked-0.4.3-pre-diff-fix`。既存Setup／ZIP／Releaseは差し替えていない。
- 利用者の実原稿は変更していない。人工の検査作品・設定は `NOVEL_WORKSPACE` / `NOVEL_USER_DATA` で隔離した。

```powershell
Set-Location -LiteralPath 'C:\Users\fumih\Documents\小説\Dovel-IDE'
$env:Path = 'C:\Users\fumih\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin;' + $env:Path
$env:PYTHONUTF8 = '1'
git status --short
git log -5 --oneline
node --version
```

Windows 11、Ryzen 9 9950X、RAM約61.58GiB。通常PATHのNode22ではなく同梱Node24.19を使う。

## 完了したことと検査範囲

1. **0.4.4の履歴比較と長時間操作**。比較計算の取消→モデル解放に修正。500原稿・約100万UTF-16単位、1000付箋・2000接続・300出来事で1時間3272サイクル成功。全500原稿、再起動3文書と構成データ一致、Renderer例外0。60サイクルごとの明示GCを含む条件。[結果](../quality/native-0.4.4/soak-large-hour.json)。
2. **0.4.4の実IME＋実RSS約4.23GiB**。未確定保存抑制、停止・整理延期、確定保持、明示解放、低使用量計測2回、実CtrlS／Undo／Redo、再起動Unicode／CRLFハッシュが成功。[結果](../quality/native-0.4.4/memory-native-ime-verified.json)。Chromium152のnative compositionendは信頼属性falseの経路を通るため、公式実装確認後にtrustedキー／変換更新の連続性とJS送信なしで検査器を訂正。[発生元レビュー](../quality/native-0.4.4/ime-provenance-review.json)。失敗証拠も保持。発生元調査を未解決としてやり直さない。
3. **0.4.5の検索フォーカス修正**。Quick Open→本文検索でMonacoへ戻る不具合を修正し、Ctrl+Shift+F／パレットの全文検索を追加。修正前回帰1件失敗→修正後2件成功。全ソースGUI67件は版／ヘルプ行追加前、旧検索修正候補の実行用GUI67件は追加後に成功。[第10段階](../quality/iteration-10.json)。
4. **旧検索修正候補の性能**。起動p95 1476ms、入力12.23ms、検索表示325.5msで成功。[結果](../quality/native-0.4.5/benchmark-rendered-packaged.json)。この性能とGUI67件はタブ修正前候補の結果で、現在のASARの全GUI71件／性能の新規合格ではない。
5. **前候補のタブ修正**。自己dropで順序が変わる不具合を再現し、自己drop／存在しないIDなら元の順序を返すよう修正。実ブラウザdragの並べ替え、ペイン移動、Unicode／CRLF保存、移動先Undo／Redo、設定と再起動保持をソース・実行用版各1件で確認。現在のパッケージ照合51件も成功。[レビュー](../quality/native-0.4.5/tab-drag-review.json)、[実行用結果](../quality/native-0.4.5/tab-drag-packaged.json)。最初の修正後試行は再起動中の検査器の参照競合で失敗し、表示待ちを追加。失敗結果は保持。

以前のWord／DOCX検査は1プリセットの範囲。[証拠](../quality/native-0.4.3/word-validation.json)。Core／ツール／フォント／テンプレート等24ファイルの一致確認を、全Wordテンプレート保証へ読み替えない。

## 引継ぎ後の更新

検索ショートカットを変更しても再起動で既定値へ戻る不具合を発見し、設定復元の許可リストへsearchを追加した。修正前1件失敗→修正後ソース検索3件、runtime8件、build/typecheckが成功。1e3704bから手元版を作り直し、内容照合51件と検索／drag GUI4件が成功。[修正レビュー](../quality/native-0.4.5/search-keybinding-review.json)。前候補は `release/win-unpacked-0.4.5-pre-search-keybinding` に保持。

21要件の現在の実装／テスト本体／証拠を確認し、フォント設定復元、検索置換と表示設定、Quick Open名前移動、成果物を開く操作などの直接証拠の不足も明示した。[監査の進捗](../quality/native-0.4.5/acceptance-source-review.json)。全要件の合格ではない。正式認証は開始していない。

## 最新の実Narrator検査とQuick Open修正

1e3704b候補の1000×680ウィンドウで、実キーボードのヘルプTab/ShiftTab/Esc編集復帰、保存失敗時の本文保持、明暗の失敗状態の自動発話、明るい画面の復旧保存/検索結果/PDF読み込み完了の発話を確認。暗い画面でもPDF生成、実Undo/Redo、保存先復旧後の保存が成功した。18観測点・111 trusted keydown・2原稿の最終独立ハッシュ・Renderer例外0。[範囲と未確認点](../quality/native-0.4.5/narrator-light-narrow-review.json)。

Quick Openの文書名選択でBODY/呼出元へ戻る問題を再現し、選択モデルが準備できた後に編集フォーカスを渡すよう修正。開いているモデルと初回の遅延エディタ双方、別文書の編集/CRLF保存/Undoを検査。92f811dの手元版は内容照合51件・実行用検索/drag GUI6件・ソース保護/ダイアログ等GUI15件が成功。[修正記録](../quality/native-0.4.5/quick-open-file-review.json)。旧版はrelease/win-unpacked-0.4.5-pre-quick-open-file-focus。

暗い画面の保存成功/PDF自動発話は最後の発話コピーだけでは一致せず、未確認として保持した。次の確認ではInsert+Alt+xのスピーチ要約と、コピー前の検証用クリップボード識別値で新しい発話を確かめる。F1初回画像のMonacoパレットは定常状態で消え、Tab/Escは成功した。持続的なダイアログ障害とは断定しない。native session66382/runner34988/Main37172/Narrator41612は終了済み。検査領域 C:\Users\fumih\AppData\Local\Temp\novel-native-keyboard-4BP5NS を保持。新修正のnative再確認、監査の残り、最終1.0全GUI71件/性能が残る。

## 以前のNarrator引継ぎ地点（履歴）

前候補1988eb8のASARで実Narratorを使い、暗いテーマの作品選択→編集→保存→全文検索→検索結果へ移動→PDF生成／プレビューまで、アプリ内操作をキーボードで進めた。追記保存は2チェックポイントで同じハッシュ。実発話のコピーで本文、検索欄、検索結果ボタン、出力ボタンの名前を保存した。[部分レビュー](../quality/native-0.4.5/narrator-fixed-review.json)、[観測](../quality/native-0.4.5/keyboard-narrator-fixed.json)、[画像・実発話](../quality/native-0.4.5/narrator-fixed)。

**全体の受け入れは未完了。** PDF完了の自動発話、エラー通知、ダイアログのTab巡回／Esc復帰、明るいテーマ、狭い画面は残る。最後にF1の「使い方・ショートカット」表示をnative画像／UIAで保存したが、閉じた後の復帰は未検査。DOM観測のdialog欄はnullなので、それだけで未表示と断定しない。

- 検査領域: `C:\Users\fumih\AppData\Local\Temp\novel-native-keyboard-6r7Faw`。原稿／設定／生成PDFを保持。
- session24752／runner41416／Main33592はfinishコマンドで正常終了。検査で起動したNarrator40368も終了を確認。古いPID／UIハンドルを使わない。
- 新しい報告名でnative検査を準備する。既存観測を上書きしない。
- scan modeが貼り付けを捕捉する場合はInsert+Space。本文の実読み上げはInsert+Up、最後の発話コピーはInsert+Ctrl+x。UIA名だけから実発話を推測しない。
- MonacoからTabで出るにはCtrl+MでTab移動を有効にできた。出力への移動にはShift+Tab巡回を使った。
- Narrator Home／スピーチ要約の重なりでヘルパーのactivate失敗が発生した。アプリの不具合とは確定していない。昇格や独自UIAutomationで回避しない。

## 次に行うこと

1. Narrator受け入れの残りを確認する。成功／エラー状態の実発話、ダイアログ操作と復帰、明暗テーマ、狭い画面。保存／出力の部分成功と未検査項目を区別する。
2. [personal-1.0-audit.json](../quality/personal-1.0-audit.json) と要件原文を読み、実装／テスト本体／証拠で最終監査する。85要件・22決定・10ゲート・8セキュリティ不変条件・8禁止事項の整理と39バックエンド項目の対応付けは準備段階。任意LibreOffice、P2、保留AI、配布項目を実際の個人利用範囲で記録する。
3. 必要条件を満たしてから1.0.0のローカル本体を作る。旧0.4.5を保管し、最終候補の全GUI68件、内容照合、性能と必要な回帰を実行し、ハッシュ／実行パスを渡す。番号変更だけで完成にしない。

## 再開時の注意

- Native UIは `computer-use` スキルと `@oai/sky`。新しいチャットではスキル／guidance／confirmationsを読み、ウィンドウを新規取得する。単一操作ごとに再観測する。標準プロファイルで検査を始めない。
- native／NarratorとCDP GUI／性能検査を同時実行しない。UIAヘルパーの入力遅延を実測した。[失敗と比較結果](../quality/native-0.4.4/performance-review.json)。node_repl reset後も終了が遅れるため、性能測定前に識別済みヘルパーの実終了を確認する。
- IME／RSSの監視値・閾値を注入しない。fake CompositionEventで代替しない。
- 画像／base64を全文text出力しない。巨大な生成Monaco languageファイルはrgから除外する。
- buildが再生成する `services/pi-host/host.mjs` や過去のGUI画像は差分を確認し、既知の生成差分だけ戻す。文書更新でapp.asarは再ビルドしていない。
- 正式AI資格取得、実モデルへの原稿送信、新しいRelease／配布／署名準備は開始しない。
- 引継ぎ後のgoal再開を確認した。開発は継続中で、完成判定は未実施。

## 新しいチャットへの依頼文

> `C:\Users\fumih\Documents\小説\Dovel-IDE\docs\handoff\latest.md` と `HANDOFF.md` を読んで引き継いでください。個人利用の1.0まで改善を続けてください。配布はしません。正式AI認証は保留です。現在は92f811dから作った0.4.5で、検索フォーカス／タブdrag修正、内容照合51件、ソース／実行用drag検査が成功済みです。0.4.4の実IME＋実RSS4.23GiBと1時間3272サイクルも成功済みです。Narratorは暗いテーマで検索・PDF出力まで部分確認済みなので、通知／ダイアログ復帰／両テーマ／狭い画面の残りと全要件監査を進め、最終1.0候補を検証してください。未実施を合格にしないでください。
