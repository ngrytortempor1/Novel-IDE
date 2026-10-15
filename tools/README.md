# 配布検証

`node tools/verify-windows-distribution.mjs release/v1.4.0 <7za.exeの絶対パス>`

ZIPとSetupの埋め込み7zを新規フォルダーに展開し、`win-unpacked`内の全ファイルのSHA-256と照合する。ZIPだけに存在しないNSIS用の`resources/elevate.exe`は許容する。証拠は配布フォルダーに保持し、インストーラー自体は実行しない。アプリ・Coreの元ビルドとの照合は別途`node scripts/verify-package.mjs win32`で行う。
