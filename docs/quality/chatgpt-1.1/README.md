# 個人利用1.1.0の検証

本書とcandidate-assets.jsonは本体完成時点の記録。その後の利用者依頼による非公開GitHub配信は[配信記録](../github-delivery-1.1.0.json)を参照。検証済み本体を変更せず、ZIPとソースを保存した。

2026-10-14、Windows11 x64、Node24、Electron44.7.0。

| 検査 | 結果 |
|---|---|
| 全ソースGUI | 78成功、skip・失敗・flaky 0。gui-source.json |
| 最終パッケージの認証・編集GUI | 3成功、skip・失敗・flaky 0。gui-packaged-auth.json |
| 全Node | 74成功。node-tests.txt |
| 公式SDK＋認証境界・中継 | 65件中64成功、1件Windows適用外（POSIX所有者・symlink）。auth-tests.txt |
| 型検査・ビルド | 成功。typecheck.txt、build-package.txt |
| パッケージ内容・同梱Pandoc | 62項目成功。../package-win32-1.1.0.json、package-checks.txt |

人工のアカウント・原稿を使用し、公式OAuth実装のPKCE、JWT、暗号保存、更新回転・復旧・失効と、実ElectronのMain→Pi→Coreのツール実行・差分承認・Unicode/CRLF Undo、再起動後の認証保持、別アカウントへの文脈分離を検証。途中切断・認証取消・不正nonceを成功扱いしない。

最初のパッケージGUIでは、700msで保存する表示用会話の保存を待たずに再起動したため、テスト側が履歴一覧の未保存エントリーを参照して1件失敗。状態の保存をテストで観測してから再起動するよう修正し、最終3件が成功。最初の結果もgui-packaged-auth-before-history-wait.jsonに保持。製品の認証状態はSDKが即時に暗号保存する。

CRLF原稿へのLF提案で余分な空Undoができる問題を修正し、GUIで一回のUndoによる元の本文・EOL保持を確認した。

成果物はcandidate-assets.json。旧1.0 ASARのハッシュも一致し、完成品を変更していない。本人ブラウザーログイン、実契約での推論、インストーラー、署名、公開配信の合格は主張しない。今回GitHubへpush／新規Release発行は行っていない。テスト後の追加手動計測は利用者指定により不要。
