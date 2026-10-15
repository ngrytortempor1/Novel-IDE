# 導入済み基盤・OS API

[流用の入口](README.md)

| 対象 | 扱い | 使える部分 | 導入・追加の範囲 |
| --- | --- | --- | --- |
| 既存Core・UIのID/版/権限処理 | 最優先で再利用 | 原稿移動、CAS保存、注釈位置、シリーズ依存、作業計画、成果物 | 新しい統合画面から呼ぶadapterを追加。UI専用APIをプラグインやAIへ無条件公開しない。 |
| Monaco / @monaco-editor/react | 導入済み | 原稿編集、diff表示、装飾、元文書への移動 | 読み上げや統合レビューの範囲表示を既存adapterへ接続。モデルを無制限に保持しない。 |
| TanStack Virtual [S31] | 導入済みOSS | 長い通読や指摘一覧の仮想表示 | 同じ仮想化の基盤へ複合ビューを載せ、選択・フォーカス・原文位置を保つ。 |
| Readability [S30] + DOMPurify + Turndown | 導入済みOSS | Reader抽出、安全な表示、Markdown化 | 出典と利用場面を結ぶUIを追加。抽出結果を信頼済みHTMLや命令として扱わない。 |
| Pi coding-agent SDK 1.1.0 [S34] | 導入済みOSS | session、prompt、steer/followUp、イベント、破棄処理 | Coreの永続作業票と会話を接続。SDKの標準ツールをそのまま開放しない。 |
| Pandoc [S23] / 現在の変換経路 | 導入済みの変換基盤 | writer、メタデータ、reference-doc、出力設定 | 作品版と出力ジョブの対応表や試し出力を追加。組版・著者確認まで自動で完成する部品ではない。 |
| System.Speech [S33] | 現行Windowsで使うOS API | 音声列挙・再生・停止・進行通知 | 注釈や版比較への接続を追加。音声の入手や他OS対応は別のadapter課題。 |

[S23]: https://pandoc.org/MANUAL.html "Pandoc / User's Guide"
[S30]: https://github.com/mozilla/readability "Mozilla / Readability"
[S31]: https://tanstack.com/virtual/latest/docs/introduction "TanStack / Virtual"
[S33]: https://learn.microsoft.com/en-us/dotnet/api/system.speech.synthesis.speechsynthesizer "Microsoft / SpeechSynthesizer"
[S34]: https://raw.githubusercontent.com/earendil-works/pi/v1.1.0/packages/coding-agent/docs/sdk.md "Pi coding-agent SDK 1.1.0"
