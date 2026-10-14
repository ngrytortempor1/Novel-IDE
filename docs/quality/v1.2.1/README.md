# Ver1.2.1 の検証記録

青空文庫『吾輩は猫である』の全11章、323,517コードポイント、9,214ルビを使った隔離検証。`corpus.json`の原本SHA-256と正規化版で再現する。私的な原稿と接続資格はこのフォルダーに含めない。

利用者の指定により、最終配布・動作確認はWindows 11 x64のみ。Linux版は作成しない。過去のLinux/Windows Server CIの記録は履歴として保持し、Windows 11実機の結果へ読み替えない。

- `real-ai-validation.json`: 実ChatGPTの完了した4問の本文・出典照合。各問のモデルと推論開始日時を保持する。異なるモデル・改修段階であり、一回の連続全問成功や一般の精度を示さない。
- `real-ai.json`: GPT-6 Solの冒頭2問。引用内のMarkdown強調で初回の自動判定が失敗したため、本文を変更せず再照合した。
- `real-ai-ending-56-run.json` / `real-ai-unsupported-run.json`: GPT-5.6 Solの結末と未記載情報の完了応答。
- `real-ai-ending-run.json`: GPT-6 Solの結末の部分回答と別の停止試行。甕は引用できたが、ビールは回答できなかった。
- `real-ai-ending-final-run.json`: GPT-6.1 Solの上流混雑。成功へ置換していない。
- `real-ai-*-frames.json`: 本番Main・Core・Pi経路のイベント。本文は上記の公開作品だけ。`interrupted`は検証手順の待機指定が誤って30秒で打切った試行を含む。
- `typesetting.json` / `pdf-layout.json`: 全文4形式の出力と272ページの紙面内領域検査。
- `pdf-page-*.png`: 横書きPDFの1・2・137・272ページ。全ページの人間による校正を意味しない。
- `html-render.json` / `html-vertical-*.png`: 製品の隔離された資料ブラウザーで縦書き・ルビと冒頭/中盤を確認。
- `word-*-attempt.json`: 以前の正規化版のWord変換が完了しなかった実測。最新DOCXのWord実表示、EPUBリーダー、印刷は未確認。
- `scene-sequence.png`: 場面カード・構成ボード・原稿順の共有を画面で確認した人工の作品。

`wagahai-full.*`は公開作品の全文出力。実AIの呼出しは本人が認証した専用プロファイルだけを使い、資格のコピーや認証の模擬は行わない。画面の認証検査には別に人工資格を使い、実AIとは区別する。

Linuxの画面検査はOSの保管庫がない環境のため、その検査プロセスだけで一時的なAES-GCMを人工資格へ使用する。WindowsではDPAPIの確認を保持する。製品に模擬暗号・認証の設定は追加しない。保存済み資格と新規ログインはOS暗号を引き続き必須とし、空の未接続プロファイルだけを保管庫なしで点検・サインアウトできるよう修正した。
