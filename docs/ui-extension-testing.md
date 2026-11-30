# UI・同梱拡張の検証

## 基本検証コマンド (Linux / Xvfb)

```sh
npm run build
npm run check
cargo clippy --workspace --all-targets -- -D warnings
npm test                # Rust + Python テスト
npm run test:node       # Node 単体テスト
xvfb-run -a npm run test:e2e
```

パッケージ確認: `npm run package:linux` → `node scripts/verify-package.mjs linux` → `NOVEL_TEST_EXECUTABLE=... xvfb-run -a npm run test:e2e -- tests/e2e/customization.spec.ts tests/e2e/bridge-today-desk.spec.ts`（LibreOffice テストは `NOVEL_LIBREOFFICE` 指定）。

## 主な対象テスト

| テスト | 検証対象 |
|---|---|
| `ui-composition.test.mjs` / `ui-customization.test.mjs` | UI合成・競合・戻す・配色コントラスト・プロファイル境界 |
| `builtin-extensions.test.mjs` / `rpc-contract.test.mjs` / `test_bridge_today_desk.py` | 同梱拡張制御・今日の執筆机設定・RPC契約 |
| `plugin-manifest.test.mjs` / `plugin-sdk-cli.test.mjs` / `e2e/declarative-ui.spec.ts` | UI専用拡張（WASM不要）・権限拒否 |
| `settings-autosave.test.mjs` / `e2e/{settings-workspace,customization,openai-key,search-key,snippets,story-tools}.spec.ts` | 設定保存・遅延読込・暗号保存・連携 |

## Windows 固有検証 (`.github/workflows/desktop.yml`)

`npx playwright test tests/e2e/windows-customization.spec.ts` で、日本語/空白/`#` を含むパスからの UI拡張導入、CRLF保持、`Ctrl+Alt+Shift+Backspace` 緊急復旧、`test:node`（事前ネイティブfixtureビルド必須）を実 Windows 上で検証する。
