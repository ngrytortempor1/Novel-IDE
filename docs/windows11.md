# Windows 11 x64版の起動

Setup または ZIP 展開後の `Novel IDE.exe` を起動（Node/Rust/Python 不要・未署名配布物。ZIP内リソースを保持）。既定の保存先は `Documents/Novel IDE Workspace`。

## 基本操作・新機能

1. 作品作成→原稿編集（2秒自動保存 / `Ctrl+S`）。ルビ `｜親《ルビ》`・傍点 `《《強調》》`・短編モードに対応。
2. 簡易プレビューは横書き／縦書き／**スマホ幅（約20字）**に切替可能。Web小説向け変換（なろう・カクヨム等）は出力パネルからコピーできる。
3. 「見た目・配置」で4テーマ×明暗・拡大率・別ウィンドウ同期。詳細検索は `F1`（319操作）。
4. 分岐スタジオ・AI自動階層分け・Chimera・追い込み/X/Drive などの高度・実験機能はツールメニュー／設定 Phase 4「実験的・外部連携ツール」／`Ctrl+Shift+P` から利用可能。

## AI・出力・復旧の運用

- **AI接続**: デモ・ローカル・OpenAI API・ChatGPT（[ChatGPT接続](chatgpt-integration.md)）・カスタムハーネス（Vibe CLI 等）。[Reasoning Effort](reasoning-effort.md) 対応、差分承認まで本文不変。Web自動検索には Brave キーが必要。
- **PDF・音声**: 同梱 Typst 使用（Noto Serif JP 等・LibreOffice は設定から任意指定可。Typst 不足時は同梱 VC++ ランタイム案内を確認）。読み上げは Windows 音声設定を使用。ローカル Git は別途導入。
- **安全・復旧**: 保存失敗／競合対応は [復旧ガイド](recovery.md)、自己点検は [自己改善](self-care.md)、4GiB保護は [メモリ保護](memory-safety.md) を参照。更新は保存終了後に SHA-256 検証済み配布物で上書き。

## ソースビルド (Node 24 + Rust MSVC + VS Build Tools C++)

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
