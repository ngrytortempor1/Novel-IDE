# Reasoning Effort（推論の強さ）

執筆アシスタント、または設定画面の「AIの推論設定」で変更できます。OpenAI API／ChatGPTのモデルは同梱SDKのモデル情報から対応する選択肢を表示します。例えば `gpt-6.1-sol` は Low / Medium / High / XHigh / Max、`gpt-4.1-mini` は変更非対応です。ChatGPTの `gpt-6.1-sol-*`／`gpt-6-astra-*` の別名も同じ系列の対応レベルを使用します。それ以外のSDKに未登録のChatGPT専用モデルは基本の選択肢を使いますが、実際に利用できる値は接続先にも依存します。

- **標準**は従来の動作を維持します。推論を無効にできないモデルではSDKがモデルの最低レベルに調整します。
- 高い値は応答時間やトークン使用量を増やす場合があります。アプリの既存の実行時間・ツール回数の制限は変わりません。
- 選択はワークスペース設定の `reasoningEffort` に保存します。UIプロファイルや見た目の拡張には含めません。
- 保存した値が次に選んだモデルに対応しない場合は、選択を保持したまま標準で実行し、画面にその旨を表示します。接続先、接続ごとのモデル名、ローカルURLも保存し、再起動後に復元します。復元だけでAIへ送信しません。OpenAI APIのモデルは同梱SDKに登録された一覧から選べます。この一覧の取得では外部通信せず、アカウントの利用権限は実行時に確認します。
- 「推論設定を標準に戻す」で保存した選択を解除できます。対応レベルの取得に失敗した場合は「推論設定を再取得」でやり直せます。
- 執筆支援、直列レビュー、保守AI、資料調査の新しい実行に反映します。実行中のリクエストは変更しません。推論の強さだけを変えても会話の文脈は引き継ぎます。資料調査は開始時に保存した接続設定を使用します。
- ローカル接続ではサーバーの OpenAI互換 `reasoning_effort` 対応が必要です。「標準」「Off」では従来どおりこの項目を送信しません。

内部のリクエスト項目は `reasoning_effort`。未指定の旧リクエストを引き続き受け付け、不正な値は検証時に拒否します。対応する値はPi SDKの `thinkingLevel` に渡し、ChatGPTではResponses形式の `reasoning.effort`、ローカルでは `reasoning_effort` になります。

検証は `tests/reasoning-effort.test.mjs`、`tests/reasoning-effort-control.test.mjs`、`tests/ai-connection-settings.test.mjs`、`tests/chatgpt-panel.test.mjs`、`tests/e2e/pi-harness.spec.ts`、`tests/e2e/chatgpt-login.spec.ts`。実Electronと固定応答のサーバーで保存・再起動・非対応モデルへの切り替え・再取得・リクエスト送信を確認し、外部サービスに課金リクエストを送らずに実行できます。推論設定の変更自体にはWindows固有のAPIはありません。GitHub ActionsではWindowsで単体テストを実行し、画面テストはソース版・配布版それぞれで実行します。固定応答による検証は、実アカウントの利用権限や実モデルの応答品質を確認するものではありません。
