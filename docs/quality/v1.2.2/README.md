# Ver1.2.2 の検証記録

Algorithm.mdのA01〜A18に対する実装・新旧比較。設計・保持条件・適用範囲は[変更記録](../../release-1.2.2.md)を参照。

- `core-scaling.json`: Windows 11で旧1.2.1のCoreと新しいCoreを測定した、人工の鎖の構造検証。実行バイナリのSHA-256と結果同一性を記録。全体性能の測定ではない。
- `real-ai-validation.json`: 以前の公開作品4問の捕捉済み応答を再採点。元のモデル・version・推論日時を保持する。新しい推論を生成していない。採点日時以外の全フィールドが以前の照合記録と一致。
- `algorithm-node.txt` / `algorithm-rust.txt`: 実装した処理と旧処理の比較、境界、深い階層、コピー量の検査。
- `node-tests.txt` / `core-tests.txt` / `auth-tests.txt` / `typecheck.txt` / `clippy.txt`: 全体の回帰検査。CoreのPython検査にはLinux専用など11件、認証SDKにはWindowsでのディレクトリーfsync1件の適用外がある。
- `validation.json`: 現在の検証結果と証拠の対応。

対象はWindows 11 x64。Linux版は作成しない。検証には人工の作品または青空文庫の公開作品だけを使い、接続資格・私的な原稿は含めない。
