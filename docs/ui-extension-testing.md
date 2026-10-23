# UI・同梱拡張の検証

## Linuxで実行する検証

依存関係、Rust、Python 3、PyMuPDF、ElectronのシステムライブラリとXvfbを用意して、リポジトリ直下で実行します。

```sh
npm run build
npm run check
cargo clippy --workspace --all-targets -- -D warnings
npm test
npm run test:node
xvfb-run -a npm run test:e2e
```

`npm test` はRustとPythonのテストです。JavaScriptのテストは別のコマンドで実行します。Windowsのプロセス・音声・NTFS専用テストはLinuxではスキップします。LibreOfficeを使う任意の出力テストには `NOVEL_LIBREOFFICE` の指定が必要です。

配布物の検証では、遅延読み込み用の全ファイル、UI拡張サンプル、開発資料の同梱も確認します。

```sh
npm run package:linux
node scripts/verify-package.mjs linux
NOVEL_TEST_EXECUTABLE="$PWD/release/linux-unpacked/novel-ide" \
  xvfb-run -a npm run test:e2e -- tests/e2e/customization.spec.ts tests/e2e/bridge-today-desk.spec.ts
```

今回の機能に関係する主な検証は次のとおりです。

| テスト | 確認内容 |
| --- | --- |
| `tests/ui-composition.test.mjs` | 部品の合成・衝突・取り消し・省略設定の保持・主要配色のコントラスト |
| `tests/ui-customization.test.mjs` | UI設定の検証、配色・配置、プロファイルの取り込み範囲 |
| `tests/builtin-extensions.test.mjs` | 拡張IDとコマンド所有者、個別無効化、旧設定の互換性 |
| `tests/rpc-contract.test.mjs` | 「今日の執筆机」へのUI設定の受け渡しと不正値の拒否 |
| `tests/test_bridge_today_desk.py` | CoreでのUI設定の保存・再起動・復元と、検証失敗時の保存版保持 |
| `tests/e2e/customization.spec.ts` | 実画面からの切り替え、再起動、遅延読み込み、未保存入力・Undo・キー操作 |
| `tests/plugin-manifest.test.mjs` / `plugin-sdk-cli.test.mjs` / `e2e/declarative-ui.spec.ts` | JSONだけのUI専用拡張の検証・導入・適用・再起動・削除と実行権限の拒否 |
| `tests/settings-autosave.test.mjs` / `e2e/settings-workspace.spec.ts` | ワークスペース切替時の設定分離、保存失敗の再試行、設定変更直後の終了と復元 |
| `tests/e2e/openai-key.spec.ts` / `search-key.spec.ts` | 資格情報の暗号保存・置換・削除と、失敗時の旧キー保持 |
| `tests/e2e/snippets.spec.ts` / `story-tools.spec.ts` | 分離した画面と編集・保存・復旧の連携 |

## GitHubで実行するWindows固有の検証

`.github/workflows/desktop.yml` の `windows-source` と `windows` はどちらも `npm run test:e2e` で全画面テストを検出します。後者は `NOVEL_TEST_EXECUTABLE` に配布版の `Novel IDE.exe` を指定します。

追加した `tests/e2e/windows-customization.spec.ts` は実Windowsでのみ実行します。

1. 日本語・空白・`#` を含むフォルダからUI拡張を導入し、同梱部品との組み合わせ、日本語のユーザー設定パスへの保存、再起動後の配色・書体設定・同梱拡張の有効状態、Windowsのfile URLからの画面読み込み、CRLF原稿の保持を確認します。フォルダ選択ダイアログの返り値だけをテスト用に指定し、導入・検証・コピー処理は本物を使用します。
2. UIを隠すCSSを適用した状態で `Ctrl+Alt+Shift+Backspace` から復旧し、未保存本文を保持したまま `Ctrl+Z`・`Ctrl+S` を実行し、再起動後も本文とCRLFを確認します。

Windows専用ケースだけの実行コマンドは次のとおりです。

```sh
npx playwright test tests/e2e/windows-customization.spec.ts
```

`windows` ジョブは `npm run test:node` でUI・同梱拡張・RPC契約を含むNode単体テストを実行します。ネイティブfixtureのコンパイルはRust/Python・Nodeの試験より先に行います。Linuxでのスキップやテストの検出成功はWindowsでの実行成功とは扱いません。Windowsの結果はGitHub Actionsで確認してください。今回の統合結果は[製品の確認状況](product-readiness.md)に記録しています。
