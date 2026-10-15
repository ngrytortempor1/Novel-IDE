# GitHubからWindows検証版を取得する

[0.4.1 Release](https://github.com/ngrytortempor1/Dovel-IDE/releases/tag/v0.4.1) をブラウザで開き、Assets の `Novel-IDE-0.4.1-windows-x64-Setup.exe` を取得する。リポジトリは非公開なので、アクセス権のあるGitHubアカウントでログインする。READMEとドキュメントはインストーラーに同梱済み。ZIP版は展開して同名のEXEを起動する。

インストーラーは226,411,221 bytes、SHA-256は `70ae6b63a01741553dcae29e53ed59b30eda340672827413ac47a378e884bf18`。未署名の0.4.1検証版で、商用1.0の受け入れは未完了。

チャットの `/workspace/...` や `sandbox:` リンクは、このクラウド環境からの添付を登録しない。ダウンロード案内には上のGitHub HTTPSリンクを使用する。

ソースはGit LFSへ移行してアップロードした。大きな変換ツールとフォントの実内容は移行前と一致し、元コミットと移行後コミットの対応は `quality/github-lfs-commit-map.csv` に保存した。今後のGitHub更新は `/workspace/novel-ide-github-0.4.1` のmainを使用し、元の `/workspace/novel-ide` をそのままforce pushしない。

配信時にuploads.github.comへのCLI直接添付が401となったため、release-assets/0.4.1ブランチのGitHub Actionsで、LFSから検証済みバイナリを取得し、ハッシュ確認→添付→全5ファイル再取得・照合→非公開検証版Release発行を実施した。追加ログインは行っていない。アプリの正式認証は引き続き保留。
