# UIカスタマイズガイド

再ビルドなしで「見た目・配置」または「設定 → UIのカスタマイズ」から見た目・配置・ショートカットを変更できる（[UIパターン](ui-patterns.md) / [同梱拡張](builtin-extensions.md)）。

## 変更手段

- **見た目・配置メニュー**: 4テーマ（和紙／編集机／文庫／Atelier）×明暗、UI書体、拡大率（80〜150%）、レイアウトプリセット、子ウィンドウ／別ウィンドウ。
- **設定画面**: 明暗別12色（`#RGB` / `#RRGGBB`）、UI/本文書体、角丸、サイドバー左右配置、ナビ順序・表示（設定ボタンは常時維持）。

## UI専用拡張 (`runtime: "ui"`)

`manifest.json` のみで動作（WASM不要。正本スキーマ: `packages/plugin-sdk/src/ui.ts`、例: `plugins/novel.declarative-ui/manifest.json`）。`ui_profiles` を 1〜20 個宣言可能（`capabilities` / `dependencies` 空、実行項目不可）。

```sh
npm run build
node scripts/plugin-sdk.mjs plugins/novel.declarative-ui --test
```

適用時は宣言項目のみ現在設定へマージされ、無効化・削除後も維持される（既存拡張と独立、自動上書きなし）。

## カスタムCSS・JSON と緊急復旧

- **CSS / JSON**: 領域属性 `[data-ui-region="app|titlebar|workbench|navigation|sidebar|editor|assistant|statusbar"]`・`[data-ui-panel="..."]` を優先（CSS 32Ki字上限、CSP準拠）。JSON（`{version:1, ui, composition?}`）で書き出し・復元可能。
- **緊急復旧**: **`Ctrl+Alt+Shift+Backspace`** でカスタムUIを一時停止し設定画面を開く（内容保持・再起動後も停止維持）。停止中にUI拡張を適用しても停止CSSは自動復帰しない。
