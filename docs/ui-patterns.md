# 使いやすさを組み合わせるUI

機能の発見性・情報量調整・可読性・可逆性（元に戻せること）に基づき、複数の宣言的UI部品（プロファイル）を組み合わせて適用できる。設定の仕組みは [UIカスタマイズ](ui-customization.md) を参照。

## 設計リファレンスと方針

- **VS Code Custom Layout / Accessibility**: サイドバー左右配置、密度、Centered Layout、名前付きナビ、明確なコントラスト。
- **Obsidian Command Palette / Workspaces**: コマンド検索、操作ガイドへの現在キー連動、工程別配置。
- **ghostwriter**: 段落フォーカス、ツールバー・装飾の最小化（任意オン/オフ）。

## 操作手順

1. **設定 → UIを組み合わせる** で部品を複数選択（最大20部品。例: `迷わない操作` + `ゆったり読む`）。
2. **適用前に変更を確認** で重複項目と優先順を確認（矢印で調整、下ほど優先）。
3. **組み合わせを適用** で反映（設定画面を離れても **直前の組み合わせを戻す** が有効）。
4. `{version:1, ui, composition:{profiles:[...]}}` JSONで共有可能（未導入部品がある場合は導入/除外まで適用を停止）。

## 拡張作者・検証

- `ui_profiles` に任意の `description`（500字以内）・`category`（`navigation|writing|appearance|accessibility`）を指定可能（[declarative-ui例](../plugins/novel.declarative-ui/manifest.json)、互換WASM例: `plugins/novel.ui-patterns`）。
- 新UIフラグ: `navigationLabels` / `commandHints` / `reduceMotion` / `experimentalTools`（boolean）。
- テスト: `tests/ui-composition.test.mjs`, `tests/e2e/customization.spec.ts`, `tests/e2e/windows-customization.spec.ts`。
