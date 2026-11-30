# 同梱拡張

「拡張 → 同梱拡張」および「設定 → UIのカスタマイズ → 同梱拡張のオン・オフ」で標準機能9系統を個別に有効化・無効化できる（保存済み作品・設定は維持）。

| 拡張ID | 主な機能 |
|---|---|
| `novel.builtin.ai` | AIアシスタント、選択範囲提案、AI接続、DOCX取込 |
| `novel.builtin.planning` | 構成ボード、場面インスペクター、マトリクス |
| `novel.builtin.research` | 資料・構成、Web資料ブラウザ、クイック参照 |
| `novel.builtin.writing` | 今日の執筆机、注釈、資料庫、目標・進捗、時系列、読み上げ、推敲 |
| `novel.builtin.continuous` | 通し原稿 |
| `novel.builtin.snippets` | 定型文管理・挿入・補完 |
| `novel.builtin.export` | DOCX・PDF・EPUB・HTML出力と組版設定 |
| `novel.builtin.split` | 分割エディタ・資料ペイン |
| `novel.builtin.preview` | 簡易縦横・スマホ幅プレビューと出力前確認 |

- **制御ルール**: 無効化するとボタン・コマンド・ショートカットから起動不可。使用中の専用画面や未保存スニペットがある場合は無効化を拒否。
- **実装**: 正本定義は `apps/desktop/src/builtin-extensions.ts`、遅延読込は `builtin-extension-components.tsx`（Suspense + ErrorBoundary）。外部拡張は [拡張開発](plugin-development.md) / [UIカスタマイズ](ui-customization.md) を参照。
