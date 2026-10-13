# Sign in with ChatGPTの導入準備

2026-10-13、利用者の「導入できるようにだけ」という指定で、後から公式接続部を追加するためのMain側の窓口を用意した。実ログイン、資格取得、原稿送信は行っていない。起動中の個人利用1.0.0フォルダーも差し替えていない。

## 用意した接続境界

`apps/desktop/src/chatgpt-auth.ts` の `ChatGPTConnector` を、信頼するElectron Mainのコードから `ChatGPTAuth` のコンストラクターへ渡す。現在のMainは接続部なしで作成しているため、状態は `prepared=true / connectorInstalled=false`、ログイン要求は `AUTH_NOT_CONFIGURED` となる。環境変数やRendererから任意モジュールを読み込ませる機構は設けていない。

| Main側の接続部メソッド | 契約 |
|---|---|
| `restore(signal)` | 保護された保存済み接続を確認し、検証済みの状態だけを返す |
| `signIn(signal)` | 公式フローで本人確認・権限検証を完了してから状態を返す |
| `signOut(signal)` | 更新可能なセッションを失効させ、資格情報を破棄する |

状態の形式はNovel IDEの契約であり、公式DevKitの戻り値を仮定した型ではない。接続部が公式SDKの検証済み結果を次へ変換する。

```ts
{
  connected: boolean,
  sharing: boolean, // 検証済みのChatGPTプラン利用許可
  account: null | { id: string, email: string | null }
}
```

資格情報・ID token・refresh token・OAuthのコード／URLはこの契約に含めない。公開状態は指定したアカウント情報だけへ投影する。本人確認が成功しても `sharing=false` ならプラン利用を許可しない。重複ログインは拒否、期限は120秒、取消後の遅延応答は採用しない。上流の例外本文も公開せず、失効確認に失敗しても接続済み表示を解除する。

Rendererの既存 `novel.system` から使う窓口は `auth.chatgpt.status / signin / cancel / signout`。送信元検証と空オブジェクトの厳密検証を適用する。メモリ保護中は新しいログインを拒否し、状態確認・取消・サインアウトを許可する。既存APIキー接続とは別の窓口で、OAuthトークンを `auth.set` へ渡さない。

## 実際に導入するとき

公式の[Electronアプリ向け実装例](https://developers.openai.com/cookbook/articles/sign-in-with-chatgpt)に従ってDevKitを固定して導入し、Mainだけに公式ランタイムを作る。その版の実際のAPI・型を確認して上記の接続部へ変換し、取消をSDK／callback listenerの停止へ接続する。トークンはMainの保護ストレージに保持し、Renderer・ログ・会話へ渡さない。今はSDK導入もOAuthのネットワーク実装も未実施。

公式の[登録・サインイン](https://developers.openai.com/siwc/token-sharing-open-source/sign-in)では、個人用ローカルアプリの初回登録に `dynamic_agent_client` と永続した固有host IDを使い、返された発行済みclient IDを保存する。再認証は同じ登録とhost IDを使う。第三者アプリのclient IDや既存Codexの資格情報は使用しない。

SDKにPKCE・state・nonce・ID tokenの署名／issuer／audience／期限検証を委ね、検証後の権限を確認する。[アカウント・セッション](https://developers.openai.com/siwc/token-sharing-open-source/profiles-and-sessions)に従い、登録ごとの資格情報を分離し、更新を直列化して失効を扱う。

ログイン機能の導入と、PiでChatGPTプランを使う推論接続は別工程。後者は公式[Models and inference](https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference)に沿ったResponses接続を追加し、既存の読取許可・送信同意・提案承認・取消を保持する。APIキー用の推論へOAuthトークンを転用しない。

## 検証の範囲

`tests/chatgpt-auth.test.mjs` の5件と `tests/e2e/chatgpt-preparation.spec.ts` の1件が成功。接続部未導入で認証／送信を開始しないこと、秘密の非公開、取消後の遅延応答、時間切れ、失効失敗、実ElectronのIPCと原稿編集／CRLF保存を確認した。型検査とビルドも成功。実資格・正式プロバイダーの合格とは表示しない。
