# Reasoning Effort（推論の強さ）

執筆アシスタントまたは設定「AIの推論設定」で変更でき、ワークスペースの `reasoningEffort` に保存する（UIプロファイル対象外）。

- **対応マップ**: OpenAI API / ChatGPT モデルは同梱 SDK 情報に応じて選択肢を表示（`gpt-6.1-sol` 等は Low/Medium/High/XHigh/Max、非対応モデルは標準のみ）。「標準」「Off」では項目を送らない。
- **パラメータ変換**: 内部項目 `reasoning_effort` → Pi SDK `thinkingLevel` / ChatGPT Responses `reasoning.effort` / ローカル OpenAI互換 `reasoning_effort`。
- **挙動**: 新規実行（執筆・直列レビュー・保守AI・調査）に反映し会話文脈は維持。モデル変更で非対応時は標準で実行し通知。接続・モデル・ローカルURLも保存復元（起動時送信なし）。
- **検証**: `tests/reasoning-effort*.test.mjs`, `tests/ai-connection-settings.test.mjs`, `tests/chatgpt-panel.test.mjs`, `tests/e2e/{pi-harness,chatgpt-login}.spec.ts`（模擬HTTP利用）。
