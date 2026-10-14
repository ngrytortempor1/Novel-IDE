# Ver1.3.1 Windows 11検証

[実装・必要限度](../../release-1.3.1.md)。Strata.mdの提案から初回検出、短い取得校正、設定保存/復帰、既存資源/出力/Readerへの有限枠を実装した。

- [ソース検証](source-validation.json)：Rust43、Node123、Python99成功/11対象外、型検査とRust静的検査。画面90項目は、85項目成功後に検証画像の保存エラーが1件あり、残るファイル6項目を再検証して成功。[元の記録](source-e2e.txt)、[再検証](quality-recheck.txt)。描画失敗を再試行する仕組みではなく、PNGを取得後に一時ファイルから置換するQAの保存だけを修正した。
- [ソース版の実校正](source-hardware-calibration.json)：固定日本語/CRLF/非BMP/ルビを含む8文書、16区間、128取得、順序反転3周と逆順の再確認。fixture準備・cold/warm・取得時間・hash・保持量・観測したresidentを記録する。DOM/paint・入力p95・IME・GPU速度を測ったとは扱わない。
- 実画面で、本文/版の保持、入力による中止、遅延結果の不採用、再起動、CAS競合、unknown key拒否、Main専用configureの拒否、出力予約の返還、破損profileからの起動と明示初期化を検証した。
- 注入したRAM/空き/不明値、電源・3窓の悪化/5分の回復、未計測/部分stale、checksum/schema、起動失敗の一回復帰、有限cacheと縮小後のqueue、未知の一時データの保持・8件枠を単体試験した。全機種の実測ではない。

[Windows配布版の実行記録](packaged-e2e.txt)：91項目を一回で成功。[内容照合](../package-win32-1.3.1.json)：84項目。ZIP954ファイル/インストーラー955ファイルのSHA-256が作成元と一致。インストール/削除の全操作は未検証、未署名。

同梱文書は作成時のスナップショットで、最終記録は別添verification.jsonとPR側に保存。[正式版](https://github.com/ngrytortempor1/Dovel-IDE/releases/tag/v1.3.1)をmainへ統合・公開し、[配信照合](github-delivery.json)に記録した。前の1.3の[実AI・全編組版](../v1.3.0/README.md)はその版の記録であり、今回新たに推論したとは扱わない。

再現：`npm run build`、`npm run check`、`cargo clippy --workspace --all-targets -- -D warnings`、`cargo test --workspace`、`node --test tests/*.test.mjs`、`PYTHONUTF8=1`でPython unittest、Playwright。配布版は`NOVEL_TEST_EXECUTABLE`へwin-unpackedの実行ファイルを指定する。

別端末の残る失敗1件は、QAがTEMPの8.3名と通常名を文字列で比較したもの。両方をnative realpathで解決して境界を比較し、短縮名のTEMPを明示した配布版の関連4件が成功した。[記録](windows-short-temp-gui.txt)。本体の保存先検査は弱めていない。修正版の全画面91項目・Node123項目・ZIP954/インストーラー955ファイルの照合を保存した。

別のクリーン端末ではJSON ABI往復のテスト側4秒期限を超過。Node起動を含む外側の待ち時間だけ有限の15秒とし、本体の1800ms worker監視・無限ループの3秒未満assertion・日本語JSONの完全一致を維持する。関連9件が成功。[記録](plugin-cold-start.txt)、[以前の失敗](ci-cold-process-timeout.txt)。本体は変更していない。

別端末のソース検証では89件成功後、比較lifecycleの初期保存で「保存失敗・未保存」の表示が1件あった。元のtraceには原因の詳細がなく、OS/期限/競合を断定しない。[失敗](ci-save-state-failure.txt)。同じ配布版で通常条件の100回比較が成功し、入力2倍・比較4倍・1024×768でも100回と本文/Undoが成功。[通常](diff-save-recheck.txt)、[遅い条件](diff-save-controlled.txt)。一時表示のエラーとCore診断を失敗時の証拠へ追加し、成功表示・本文・Undoのassertionは維持した。16倍の入力実験は5分以内に入力が終わらず、保存の再現/成功として数えない。[期限の記録](diff-save-cpu16-timeout.txt)。本体のコードは変更していない。

最新本体4fdc4c1のWindows 11完成版は全91件が一回で成功。GitHubではソース90件が成功し、完成版88件成功/2件失敗。2件は初期設定保存・認証完了を待つ検証と、終了済みlauncherへのtaskkillの競合。成功条件を維持して修正し、Windows 11の完成版で関連4件が成功した。[記録](final-fixtures-recheck.txt)、[GitHubの実結果と範囲](ci-final.json)。利用者指定の正式な確認対象はWindows 11。GitHubの追加再検証を成功したとは表示しない。

最終の[GitHub検証](https://github.com/ngrytortempor1/Dovel-IDE/actions/runs/38652234830)はソース90成功、完成版88成功/2失敗。修正後のWindows 11の完成版では全91件と関連4件が成功。GitHubの追加再検証は進行中として区別する。[実行記録](ci-source-and-packaged.txt)、[検証の識別](ci-final.json)。最終QAはf6cf48c、Windowsで確認した配布本体の実装は4fdc4c1で、mainへ統合した本体ソースとの完全一致を確認した。最終tagはmerge commit `3b6b370119c75c9bdb114a203c50fe40acca7287`。Windows ZIP・Setup・blockmap・verification・SHA256SUMSの5件を再取得し、全サイズ/SHA-256/GitHub digest/manifestが一致した。以前の失敗記録は履歴として保持する。
