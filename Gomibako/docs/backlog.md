# 残ゲートと優先順

全項目の受け入れ合格とは宣言しない。機能別の実装・自動検証はcoverage.mdに対応付けている。

| 項目 | 状態と次の検証 |
|---|---|
| AI-001/004 共通Piハーネス | 0.3.0でSDK会話の継続・復元、run世代と予算、読取版固定、執筆/保守の権限分離を実装。0.4.0で予算と読取メタデータを表示し、推論とツール引数の生成上限も検査。[運転仕様](../../docs/pi-harness.md)。認証と実モデル品質は保留 |
| AU-002/003 公式SIWCとChatGPTプラン | ユーザー指定で保留。公式developer資格・client ID・モデル実行の許可を確認して正規フローを接続。非公式トークンを流用しない |
| AU-004/005 実認証 | OS safeStorage、期限切れ、signout、権限失効、利用上限を実資格で検証。今回資格を取得／利用していない |
| ED-002 / NFR-005 Windows・macOS | Windows x64のCore/Converter/Fontsを同梱し、Windows APIの保存・復旧・Job Object停止をWineで検査。Windows 11実機のGUI・IME・Undo・NTFS junction・DPAPIを検証。macOSの同梱・実機検証も残る |
| EX-002 出力実機 | LinuxのLibreOffice読込／PDFとOpenXMLは自動検証。Microsoft Wordでスタイル編集・脚注・図の相互運用を確認 |
| NFR-002/004 性能 | このコンテナの測定は合格。決めた基準実機で長文・500シーン・入力と起動を再測定 |
| NFR-010 アクセシビリティ | キーボードとフォームのラベルは実装。スクリーンリーダー実機で全主要フローを検証 |
| O-11 公開配布 | OS署名・更新、依存ライセンス／対応ソース、installerを監査。Linux未署名ビルドはローカル検証用 |
| 0.2.0 依存監査 | DOMPurify 3.4.16、Electron 44.7.0、basic-ftp 6.2.3へ更新。Pi SDK/ZIP展開のnpm監査high 2件、Clipboardのライセンス本文不足、GPL対応ソースを公開前ゲートとして残す。[更新と経路](dependency-review.md) |
| Converterのdetach子 | 0.4.1でLinuxの監視役を追加し、Core強制終了・変換の正常/異常終了・cancel・メモリ整理で通常グループの子孫を停止。WindowsはCore/ConverterのJob Objectを維持。グループから自分で離脱する任意の子と各OS実機の確認は別範囲。[寿命管理](../../docs/converter-lifetime.md) |
| P2 クラウド／共同編集 | 認証を含むため保留。同期の競合・複数編集者・アカウントの仕様も必要 |
| P2 高度な縦書き・ルビ等の完全対応 | 原文で初期版の保証対象外。本文保存とDOCX/PDF品質を維持して別フェーズで検証 |
| P2 DOCX完全往復 | 手動のMarkdown変換・差分承認は実装済み。全Word書式・レイアウトの無損失往復は未保証 |

Phase 0〜3のオフライン縦切りと、Phase 4の資料・時系列・関係・伏線・注釈・SDK・EPUB/HTMLを実装。残ゲートに合格した証拠が得られるまでは、全文書の完全達成の印を付けない。

追加した4GiB保護はMain配下の常駐メモリを1秒ごとに判定する受付・整理制御。OSによる瞬間的な合計割当量の強制上限や別インスタンス間の予算共有は含めない。Windows 11実機の計測・入力停止・IME・ログと再開はmemory-safety.mdの運転仕様で確認する。
