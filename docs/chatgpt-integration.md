# Sign in with ChatGPT — 1.1.0

2026-10-14、利用者の「実際に使えるように」という依頼で、公式DevKitをMainに組み込み、ブラウザー認証とChatGPTプランによるPiの推論を実装した。1.0.0の完成品・GitHub Releaseはそのまま保持する。

## 使い方

1. `release/chatgpt-1.1.0/win-unpacked/Novel IDE.exe` を起動し、作品を開く。
2. AIパネルの「AI接続」で「ChatGPTプラン」を選ぶ。
3. **Sign in with ChatGPT** を押し、開いたブラウザーでログインとプラン利用の許可を完了する。認証画面に表示されるアプリ名はNovel IDE。
4. アプリに戻り、「ChatGPTプラン利用が有効」と利用可能モデルの一覧を確認する。
5. 読取対象と依頼を指定し、「送信」→送信内容の確認→「この範囲を承認して送信」と進む。修正は差分を承認するまで本文に適用されない。

ログインはAPIキー設定とは別。接続済みでもプラン利用の許可がなければ推論できない。利用状況ボタンからChatGPTの設定を開ける。ログイン中止、再接続、アカウント追加・切替、サインアウトをAIパネルで行える。モデル一覧は選択中のアカウントから取得し、非表示モデルを除く。

以前の1.0を同じ利用者プロファイルで起動している場合は、保存して通常の終了操作を行ってから1.1を起動する。単一起動制御により、先に動いている1.0があるとその画面が前面に戻る。

## 実装と保存

公式[Electron向け実装例](https://developers.openai.com/cookbook/articles/sign-in-with-chatgpt)と[モデル・推論仕様](https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference)に従う。公式リポジトリの`@siwc/local` 0.1.0、コミット`0a36fefeb913055c8c7a1a29b63d82b96b2e841a`を`vendor/siwc-local`へ固定した。DevKitのNoncommercial Licenseと変更通知を同梱する。個人非商用用の依存であり、MITとして再配布しない。

DevKitが動的アプリ登録、永続host ID、PKCE・state・nonce、ID tokenの署名／issuer／audience／期限／本人一致検証、アカウントごとの登録、更新の直列化と回転、失効を担当する。ユーザーデータの`chatgpt/chatgpt-auth.json`はElectron safeStorageで暗号化し、原子更新する。OSの保護機構が使えない場合、平文へフォールバックしない。ブラウザーを開く先は検証済みの`auth.openai.com`だけ。

Rendererへ渡すのは接続状態、表示用アカウント情報、モデル一覧だけ。OAuthのコード・access/refresh/ID tokenを画面、会話、診断へ渡さない。Rendererから任意SDKや認証サーバーを指定する窓口はない。

Piの公式Responses実装を、Mainの実行単位のループバック中継へ接続する。中継はその実行専用の能力鍵を必要とし、ブラウザーOriginと任意ルートを拒否。OAuthトークンはMainから出さず、モデル呼出しごとにSDKが更新を確認する。外部送信先は公開の`https://api.openai.com/v1/responses`に固定し、`store:false`、ストリーム、namespace内の関数ツールを使用。プレビュー非対応のAPIキー用引数は送らない。

`response.completed`のみ成功とし、途中切断・不完全応答・失敗はエラーにする。上流エラー本文はそのまま表示しない。取消・サインアウト・アカウント切替・実行終了で中継を閉じる。アカウントIDを文脈キーに含め、切替後に以前の会話本文を再送しない。既存のMain/Coreによる読取許可、Piの回数・容量・時間制限、変更提案承認、Undoを維持する。CRLF原稿へのLF提案が余分な空Undoを作らないよう修正した。

## 検証

自動テストは人工のアカウント・原稿だけで実施。公式OAuthコードの暗号保存、JWT拒否、回転・復旧・失効に加え、実Electronのログイン→再起動保持→モデル選択→Piの関数ツール→差分承認→CRLF/Unicode Undo→別アカウントへの文脈分離、認証取消、未完了ストリームを検証する。結果は`docs/quality/chatgpt-1.1`と`package-win32-1.1.0.json`に保存する。

利用者本人のブラウザーログインと実契約での応答は代行していない。初回の本人ログインは利用者がアプリのボタンから行う。テスト成功後の追加実ケース計測は利用者指定に従い、完成条件にしない。

## 2026-10-13の準備段階の記録（履歴）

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
