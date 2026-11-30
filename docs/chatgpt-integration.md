# Sign in with ChatGPT 連携仕様

公式 DevKit（`@siwc/local` 0.1.0, `vendor/siwc-local` 固定、個人非商用ライセンス）を Electron Main に組み込み、ブラウザー認証と ChatGPT プランによる推論を提供する。

## 利用手順

1. AIパネルの「AI接続」で「ChatGPTプラン」を選択し **Sign in with ChatGPT** をクリック。
2. ブラウザー（`auth.openai.com`）でログインおよびプラン利用を許可（ログインとプラン利用許可は別権限）。
3. アプリで有効状態とモデル一覧を確認し、送信前に読取範囲を確認・承認。修正提案は差分承認後にのみ適用。

## セキュリティ境界 (`apps/desktop/src/chatgpt-auth.ts`)

- **トークン保護**: `chatgpt/chatgpt-auth.json` を `safeStorage` で暗号化（平文フォールバック不可）。OAuth code / access・refresh・ID token は Renderer・会話・ログへ一切渡さない。
- **ループバック中継**: Pi の Responses API 実行は `https://api.openai.com/v1/responses`（`store: false`）へ固定し、実行単位の能力鍵で制限。アカウント切替時は文脈を分離。
- **Main API 契約**: `ChatGPTConnector`（`restore`, `signIn`, `signOut`, 120秒上限）から `{connected, sharing, account: {id, email} | null}` のみ射影。Renderer IPC は `auth.chatgpt.{status, signin, cancel, signout}`（メモリ保護中は新規ログイン拒否）。
- **検証**: `tests/chatgpt-auth.test.mjs`, `tests/e2e/chatgpt-login.spec.ts`（人工口座・模擬HTTP使用）。実アカウント認証はユーザー操作で行う。
