# 引継ぎ — 2026-10-13

現在は個人利用向け0.4.5開発版。1.0は未完成。配布しない。正式AI認証は保留。本書を旧引継ぎ・段階別の履歴より優先する。

## 利用者の最新方針

「そういうテストはテストコード書いて通ったら実ケース計測は不要です」。条件をテストコードで検証して合格したケースには、追加の実機操作・手動計測を完成条件として課さない。Quick Open修正後のnative再確認や、合格済みケースのNarrator反復を次の必須作業にしない。未検証の条件は適切なテストで埋め、過去の実機観測・失敗記録は元の範囲のまま保持する。

## 現在の場所と本体

- リポジトリ: C:\Users\fumih\Documents\小説\Dovel-IDE、ブランチmain。今回pushしていない。再開時にgit status/logを確認する。
- 本体: release/win-unpacked/Novel IDE.exe。版0.4.5、実行コードのビルド元92f811d4be6eb537056ddfd44e70be12cd21c021。後続コミットはテスト・記録の更新。[識別](../quality/native-0.4.5/candidate-assets.json)。
- app.asar SHA-256: 332eba6a01190a9d8c4e657f9460424deb92cc7713bdd029ad1df0beae6027a0。
- 旧候補はrelease/win-unpacked-0.4.5-pre-quick-open-file-focus等に保管。既存Setup／ZIP／Releaseは差し替えていない。
- 利用者の実原稿は変更していない。検査はNOVEL_WORKSPACE／NOVEL_USER_DATAで人工の作品・設定へ隔離。
- 通常PATHのNode22ではなく、C:\Users\fumih\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin のNode24.19を使用する。

## 今回までの結果

現在の本体で全GUI73件が成功。失敗・skip・flakyは各0。開始2026-10-13T10:09:30.405Z、約221秒。[全結果](../quality/native-0.4.5/gui-packaged-final-audit.json)。内容照合51件も成功済み。GUI画像／accessibility結果は[今回の保存先](../quality/native-0.4.5/package-checks-final-audit)へコピーし、過去のルート画像は復元した。

追加テストはtests/e2e/editor-controls.spec.tsの2件。[レビュー](../quality/native-0.4.5/editor-controls-review.json)。

1. 文字サイズのCSS即時反映、折返し・行番号・テーマ・保存キーの変更と再起動保持。Monaco検索置換、Unicode文字数、CRLF本文の完全一致、Undo後の保存。
2. 作品内／全作品の検索結果切替、別作品のヒットへキーボードで移動、対象だけの編集・保存・Undo、複数作品タブの再起動保持。

初回は作品横断ケース成功、設定ケースはテーマ選択の検査器セレクタで失敗。2回目もbutton/selectの曖昧一致で失敗し、comboboxを明示して成功。製品コードや検証条件は変更していない。失敗レポート2件も保持した。

これまでに検索フォーカス、タブ自己drop、検索ショートカット復元、Quick Open文書選択後の編集フォーカスを修正。各回帰を含め今回の全73件が成功した。

## 過去の実機証拠と範囲

- 0.4.4で1時間3272サイクル、500原稿・約100万UTF-16単位、1000付箋／2000接続／300出来事の照合。[結果](../quality/native-0.4.4/soak-large-hour.json)。60サイクルごとの明示GCを含む。
- 0.4.4で実IME＋実RSS約4.23GiB、保護中の未確定保存抑制／整理延期／確定保持、解放後の再開、Undo／Redo／再起動CRLF保持。[結果](../quality/native-0.4.4/memory-native-ime-verified.json)。Chromium152の確定イベント信頼属性は[発生元レビュー](../quality/native-0.4.4/ime-provenance-review.json)で解決済み。
- 旧0.4.5候補の性能は起動p95 1476ms、入力12.23ms、検索表示325.5ms。[結果](../quality/native-0.4.5/benchmark-rendered-packaged.json)。現在のASAR／最終1.0の新規測定ではない。
- 前候補1e3704bの実Narratorで明るい狭い画面のヘルプ復帰、保存失敗／成功、検索、PDF完了などを部分確認。[範囲](../quality/native-0.4.5/narrator-light-narrow-review.json)。暗い画面の成功／PDF自動発話は未観測のまま保持し、実機合格を作らない。最新方針により自動検証済みケースの追加実機測定は必須ではない。
- Wordの実機確認は1プリセットの範囲。[証拠](../quality/native-0.4.3/word-validation.json)。全テンプレートの保証とはしない。

## 次の担当が行うこと

1. [個人利用監査](../quality/personal-1.0-audit.json)と要件原文を読み、残る要件・設計決定・セキュリティ不変条件・禁止事項を実装／テスト本体／実際の結果で照合する。85要件・22決定などの整理は完成宣言ではない。今回の2件でUI-004／UI-005／ED-003／WS-005の直接検証不足を埋めた。
2. 未カバー条件だけ適切なテストで補う。合格したケースの手動再現・実ケース計測は不要。正式AI認証と実モデル送信は保留、公開配布条件と原文の後続P1/P2は個人利用範囲に合わせて記録する。
3. 条件を満たしたら旧0.4.5を保管し、1.0.0のローカル本体を作る。node scripts/package.mjs --win --dir-onlyで配信せず作成し、node scripts/verify-package.mjs win32と最終成果物の適切な自動GUI／性能検査を実施。版番号だけで完成にしない。最終パスとハッシュを渡す。

## 再開・検査上の注意

- 現在の全GUIランナーと最後の検査アプリは終了を確認。native runner／Narratorも前段階で終了済み。古いPIDやUIハンドルは再利用しない。
- native／Narrator／CDP GUI／性能検査を同時実行しない。UIAヘルパーで入力遅延が生じた[調査](../quality/native-0.4.4/performance-review.json)を保持。性能検査は自動スクリプトで行い、閾値を合格のために緩めない。
- 自動テストの模擬IME／メモリ値を「実IME／実RSSの観測」と表示しない。追加の実ケース計測は利用者の方針に従う。
- ビルドの生成差分は確認し、既知の生成ファイルだけ戻す。文書・テスト更新だけで現在のapp.asarは再ビルドしていない。
- 本体へHANDOFF.md／docsを同期した。今回新しいRelease・pushはしていない。

## 次のチャットへ渡す依頼文

> C:\Users\fumih\Documents\小説\Dovel-IDE\docs\handoff\latest.mdとHANDOFF.mdを読んで引き継いでください。個人利用の1.0まで進めてください。配布しません。正式AI認証は保留です。テストコードで条件を検証して通ったケースは追加の実ケース計測不要です。現在は92f811d由来の0.4.5本体で、内容照合51件・全GUI73件が成功しています。残る要件監査と必要な未カバー条件のテストを進め、最終1.0のローカル本体を作成・検証してください。未検証の項目を合格にしないでください。
