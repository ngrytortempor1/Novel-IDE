# Windowsインストーラー

`Novel-IDE-0.2.0-windows-x64-Setup.exe` でアプリ・変換ツール・フォント・日本語README・説明・デモ作品を一括で導入します。標準は現在のユーザー用で、インストール先を選べる日本語の画面です。導入時のネット接続や外部サービス認証は不要です。

完了画面の「README（使い方）を開く」はメモ帳で `README-ja.txt` を開きます。アプリ起動のチェックは標準でOFF、READMEはONです。スタートメニューの「Novel IDE」フォルダーにもアプリと「README-ja」のショートカットを作ります。説明のMarkdown版と詳細なdocsも同じインストール先へ保存します。削除時はアプリのフォルダー・ショートカットを削除し、標準のDocumentsの作品とAppDataの設定は保持します。作品はインストール先とは別のフォルダーへ保存してください。

日本語・空白を含む保存先での使い方、追加ランタイム、未署名版の範囲は [Windows導入手順](../../docs/windows11.md)。Visual C++ランタイムは公式インストーラーを同梱しますが、自動実行やライセンス同意は行いません。

## 作成

Windowsの開発環境では `npm run package:win`。ZIPとSetup.exeを作ります。`--installer-only` はSetupのみ、`--zip-only` はZIPのみ、`--dir-only` は展開済みフォルダーのみです。外部への公開と更新情報の生成を無効にしてローカル成果物を作ります。

LinuxでWindows版をクロスビルドする場合は既存のWindows CoreツールチェーンとElectron配置が必要です。固定したelectron-builder 26.0.12に含まれるNSIS UninstallerReaderを使い、一時的な32bit生成プログラムを実行せずに標準のアンインストーラーを構成します。NSISの導入処理は標準のスクリプトで、Windows上では通常の生成経路を使います。この内部APIを変更する依存更新では再検証が必要です。

## 検証範囲

生成したSetup.exeから全同梱ファイルを展開して配布ディレクトリとSHA-256で照合。日本語READMEのUTF-8 BOM・CRLF、docsへの相対リンク、Core・Main・preload・UIの一致と、PEに署名が付いていないことを確認します。結果は `checks-installer.json`、最終.exeのSHA-256は配布フォルダーの `release-installer.json` と `SHA256SUMS` に記録します。

このコンテナではWineのWoW64による32bit NSIS起動がクラッシュし、Windows 11実機での導入・README表示・再インストール・削除の合格は得られていません。既存のWindowsアプリバイナリ検査と、このインストーラーの実行試験は区別します。

再現用の `tests/fixtures/windows-installer-ui.c` と `scripts/verify-installer.py` を用意しました。新しいWindows検証アカウントでCの補助プログラムを `target/windows-installer-ui.exe` にコンパイルし、Pythonスクリプトを実行します。既にNovel IDEが導入されているネイティブアカウントでは実行を拒否します。日本語・空白の一時導入先、完了画面のチェックとメモ帳、スタートメニュー、全ファイル照合、Coreの作品作成、再導入、削除後のDocumentsとAppData保持を検査する手順です。この試験は今回未完了で、合格件数へ加算しません。
