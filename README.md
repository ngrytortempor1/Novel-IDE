# Novel IDE

日本語小説向けのローカルファースト統合執筆環境（**Ver 0.1 (v0.1.0)** / Markdown 正本・Rust Core・Electron Workbench）。

配布版（Setup / ZIP）: [GitHub Releases](https://github.com/ngrytortempor1/Dovel-IDE/releases)（[v0.1.0](https://github.com/ngrytortempor1/Dovel-IDE/releases/tag/v0.1.0)）  
既定ワークスペース: `Documents/Novel IDE Workspace`

## 基本操作

1. **作品作成**: 白紙・短編・長編三部構成・連載から選択。
2. **執筆**: 部・章・シーンの Markdown を編集（入力停止後 2 秒で自動保存 / `Ctrl+S`）。ルビ `｜親《ルビ》`・傍点 `《《強調》》` に対応。
3. **確認**: 簡易プレビュー（横書き／縦書き／**スマホ幅 約20字**）、逆リンク・日本語簡易点検、F1 ヘルプ（319操作検索）。
4. **書き出し**: 出力パネルから **PDF / DOCX / EPUB / HTML / 結合MD** を生成、または **Web小説サイト別変換**（なろう・カクヨム・アルファポリス・pixiv・プレーン）でワンクリックコピー。

## 主な機能

| 領域 | 内容 |
|---|---|
| 執筆・UI | Markdown 編集、**執筆ダッシュボード（目標・進捗率・起動回数・時計）**、分割／子・別ウィンドウ同期、短編モード、集中表示、4テーマ（和紙／編集机／文庫／Atelier）×明暗、Phase 1〜4 階層UI |
| 構成・資料 | 場面カード、構成ボード、二軸時系列、逆リンク・資料検索・Web資料ブラウザ、プロット・下書きのAI自動階層分け、分岐スタジオ |
| 推敲・検査 | 注釈、固定版・差分比較、統合推敲、日本語点検（リーダー・ダッシュ・感嘆符・括弧）、設定変更の影響・知識開示順チェック |
| 出力・変換 | Typst PDF / Pandoc DOCX / EPUB / HTML / Web小説サイト別変換（ルビ・傍点・字下げ補正・pixiv章タグ） |
| AI連携 | デモ・ローカル・OpenAI API・ChatGPT・互換5形式・カスタムハーネス（Vibe CLI 等）。差分提案は著者承認後にのみ適用 |
| 復旧・安全 | 自動保存、履歴復元、外部競合解決、ZIPバックアップ、メモリ保護（4GiB）、自己点検・復旧 |
| 高度／実験 | Chimera 並列執筆、締切追い込み・X投稿・Google Drive同期（設定の Phase 4「実験的・外部連携ツール」または `Ctrl+Shift+P` で利用）、ローカル HTTP API（`127.0.0.1` オプトイン） |

## 安全性と制約

- **保存・競合**: 保存失敗時は本文を保持して自動再試行を停止。競合時は差分比較・外部再読込・別文書退避を選択（[復旧ガイド](docs/recovery.md)）。
- **AI非依存**: 通常編集・検索・ローカル出力は AI なしで完結。AI・プラグインによる本文変更は常に差分確認・承認が必須（[ChatGPT接続](docs/chatgpt-integration.md)）。
- **簡易プレビューの制約**: 禁則処理・厳密なページ分割は生成 PDF で確認してください。Windows 配布物は未署名です。

## 開発・検証

要 Node.js 24・Rust stable（[Windows 起動条件](docs/windows11.md) / [同梱拡張](docs/builtin-extensions.md) / [API](docs/api.md) / [拡張開発](docs/plugin-development.md)）。

```powershell
npm ci
npm run build
npm run check
cl /nologo /W4 /DUNICODE tests/fixtures/windows-converter.c /Fe:target/windows-converter.exe
npm test
npm run test:node
npm run test:e2e
npm run package:win
```

詳細仕様: [要件定義](docs/requirements.md) / [UI仕様](docs/ui-spec.md) / [UIパターン](docs/ui-patterns.md) / [UIカスタマイズ](docs/ui-customization.md) / [メモリ保護](docs/memory-safety.md) / [Reasoning Effort](docs/reasoning-effort.md)
