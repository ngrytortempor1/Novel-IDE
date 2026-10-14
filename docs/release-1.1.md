# 個人利用1.1.0 — ChatGPT接続

Sign in with ChatGPTのブラウザー認証、ChatGPTプランを使うPi、利用可能モデル選択、再接続、追加アカウント、切替、中止、サインアウト、利用状況を追加した。

起動場所は`release/chatgpt-1.1.0/win-unpacked/Novel IDE.exe`。フォルダー内のresources等も一緒に保持する。使い方と認証保護の詳細は[ChatGPT接続](chatgpt-integration.md)。同じ利用者プロファイルの1.0が起動中なら、保存して通常終了してから1.1を開く。

既存の送信同意、読取対象、差分承認、保存、Undoを保持する。CRLF原稿にLFの修正案を適用すると余分な空Undoができる問題を修正した。

1.0.0の完成フォルダーと非公開GitHub Releaseは保持。利用者の「githubにあげて」により、ソースとWindows ZIPを[非公開GitHub Release v1.1.0](https://github.com/ngrytortempor1/Dovel-IDE/releases/tag/v1.1.0)へ保存した。ZIP全803ファイルを照合し、添付5ファイルの再取得ハッシュも一致。[配信記録](quality/github-delivery-1.1.0.json)。本人アカウントへのサインインは利用者が行う。実アカウント受け入れを自動テストの合格と混同しない。
