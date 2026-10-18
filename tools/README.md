# 配布検証

`node tools/verify-windows-distribution.mjs release/v1.6.0 <7z.exeの絶対パス>`

ZIPとSetupの埋め込み7zを新規フォルダーに展開し、`win-unpacked`内の全ファイルのSHA-256と照合する。ZIPだけに存在しないNSIS用の`resources/elevate.exe`は許容する。証拠は配布フォルダーに保持し、インストーラー自体は実行しない。アプリ・Coreの元ビルドとの照合は別途`node scripts/verify-package.mjs win32`で行う。

空き容量が少ない場合は`--stream-zip`を付ける。Python標準の`zipfile`で全ZIPメンバーを読み、CRCとSHA-256を検査するため、ZIP用の展開コピーは不要になる。Setup内アプリは引き続き完全に展開して照合する。NSISを読める完全版7-Zipが必要で、リポジトリ内では`node_modules/electron-winstaller/vendor/7z-x64.exe`を使用できる。

同じ配布物の展開を中断した場合は、失敗ログを別に保存してから`--reuse-extraction=<既存の展開先>`で再開できる。展開先は配布フォルダー直下の`payload-check-*`に限定し、Setupは再展開する。検査基準と全ファイルの照合は省略しない。

ZIPの全内容のハッシュ、CRC破損、危険なパス、重複名の検査は`python tools/zip-payload-hashes.test.py`で確認できる。
