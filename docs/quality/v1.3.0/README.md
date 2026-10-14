# Ver1.3 Windows 11 検証

[実装対応表](../../release-1.3.0.md)とReport.mdを照合する。

- [ソース検証](source-validation.json)：Rust43、Node109、Python98成功／11skip、追加RPC15。全画面88項目は83項目成功後に検証画像の保存エラーがあり、そのファイル6項目を再検証して成功した。Windows配布版は一回の全実行で88項目が成功。[実行ログ](packaged-e2e.txt)。
- [配布内容の照合](../package-win32-1.3.0.json)：77項目。ZIP921ファイル、インストーラー922ファイルが作成元と一致。未署名で、インストーラーの操作一式は未検証。最終記録は配布作成後に保存したため、同梱ガイドの検証前スナップショットとは区別する。
- [実AIの照合](real-ai-validation.json)：公式ChatGPT接続、公開作品45区分、4問の成功例を複数のモデル・試行から集めたもの。raw reportのreal-ai.json／real-ai-final.json／real-ai-luna-final.jsonには容量上限による停止も残す。一回・一モデルの完全成功率や文学的品質として解釈しない。runtime_sha256がある記録はその推論時のバイナリに対応する。
- [長編の組版](typesetting.json)：現行Coreで全編を出力。PDF272ページ、DOCX／HTML／EPUBで各9,214ルビ。PDF代表4ページと縦書きHTML2画面を視認した。PDFは横組、他3形式は縦組。Wordアプリや専用EPUBリーダーの実表示は別の確認範囲。
- [Windows OS音声](windows-speech.json)：Microsoft Haruka DesktopのWAVと位置通知。別のlifecycleテストではWAVへ無音出力し、一時停止・移動・本文変更・終了と旧位置の失効を確認した。
- 質問待ち／回答の再送／再開、確認できた中止の予算精算、架空根拠拒否、AI計画、3観点の直列実行は実SDKとローカル固定応答で検証した。これらを実モデルの文章品質と区別する。
- ブラウザーのRoot API／Node無効、HTTP(S)のみ、選択引用・Reader・資料CAS、SPAによる候補失効、フォーム保護、Core再接続での保持、表示倍率、権限拒否、tab上限、抽出期限、終了の確認を行った。

[GitHub配信の照合](github-delivery.json)：WindowsのZIP／インストーラー／blockmapとverification.json／SHA256SUMS.txtの5件を再取得し、すべてのSHA-256・GitHub digestを照合した。安定版1.1.0とmainを保持。

再現：`npm run check`、`cargo test -p novel-core`、`cargo clippy -p novel-core --all-targets -- -D warnings`、`node --test tests/*.test.mjs`、`PYTHONUTF8=1`でPython unittest、Playwright。パッケージの試験は`NOVEL_TEST_EXECUTABLE`でwin-unpackedの実行ファイルを指定する。実AIの試験は本人認証済みの検証用プロファイルと公開作品だけを使う。認証ファイルを複製・掲載しない。
