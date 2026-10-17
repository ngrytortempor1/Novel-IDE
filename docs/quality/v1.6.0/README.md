# 1.6.0 自動検証記録

最終状態は[検証結果](verification.json)、16分野の対応は[要件台帳](requirements.json)を参照する。原案の文面とSHA-256を固定し、人による操作評価・聴き取りは[利用者の指定](acceptance-policy.json)に従って実施しない。

配布物に含まれる記録は梱包時点のスナップショットである。ZIP・Setup自体の最終ハッシュ、GitHub CI、公開後の再取得照合は、GitHub Releaseに別添する検証記録を確認する。生成物自身のハッシュを、その生成物内の記録で保証したとは扱わない。

## 記録の読み方

| 対象 | 証拠 | 範囲 |
| --- | --- | --- |
| ソースと配布版 | `logs/node-budget-fix.txt`、`logs/ui-source-budget-fix.txt`、`logs/ui-packaged-budget-fix.txt` | Node 216、Rust 67、Core Python 242件中232通過・10除外、ソース・配布版の画面試験各152件。最終状態は検証結果を参照 |
| 日本語点検とガイド | [前後比較](algorithm-comparison.json) | 固定300例の適合率・検出率、319操作を保持したガイド索引。文章全般への精度保証ではない |
| 性能 | [手順](performance-protocol.json)、[全6回の解析](performance-analysis.json) | 同一端末・同一データ。入力と検索の小さい差の不確実性も保持 |
| AI | `real-ai-validated.json`、`real-ai-automatic-analysis.json`、`real-ai-semantic-review.json` | 既存5モードと目的別5依頼を各10例。実接続と固定応答を分離。未完了時は合格としない |
| 長編反復 | [600回の記録](soak-large-600-retry/status.json) | 保存・Undo各600回、主要画面各100回、500文書のハッシュと再起動後3文書を照合 |
| メモリ | [最終配布版のエディタ計測](memory-editor-packaged.json)、`real-ai-validated-memory.json` | 強制GC後のJSヒープとネイティブRSSを分離。実モデル終了後の子プロセスも照合 |
| 出力 | [実変換](exports/evidence.json)、[独立した文字照合](exports/independent-text-counts.json) | 横PDF4ページ・縦PDF10ページ、DOCX・HTML・EPUB・MD。PDF全ページの画像をCodexが確認 |
| 音声 | [実Windows音声](speech/evidence.json) | Microsoft Haruka Desktop、速度0・2、WAV生成と原文の語位置。人の聴き取りは実施しない |

600回反復のrendererハッシュは最終版と一致する。反復時のMain・Coreは最後のデモ・提案原文照合・LibreOffice修正前であり、その変更は最終配布版の画面試験、実モデル、出力検証で確認する。エディタの精密メモリ・性能計測もHostの圧縮再修正前だが、測定したrenderer・Main・Coreは同じで、計測アプリではHostは起動していない。最終Hostのメモリは別の実モデル実行で確認する。反復記録を最終バイナリ全体の試験とは表記しない。

## 留保と失敗の記録

Pythonの除外はLinux専用監視6件、Windowsでは別のネイティブ試験を使う変換器フィクスチャ1件、シンボリックリンク権限3件。ChatGPT SDKの別試験は66通過・OS依存1件除外である。

AIの根拠・条件・有用性は別に採点する。回答の説明と保存された差分案の状態に食い違いがある例や、解釈・自然さ・字数説明への留保も個別に残す。原稿の無断変更や許可範囲の検査通過を、全回答の文章品質が満点である証拠にはしない。

途中の失敗ログ、容量不足の中断、修正前の実モデル100例も保持する。`real-ai-final-retry.json`は誤った範囲提案と試験側の未承認案の後片付け不足、`real-ai-pre-budget-fix.json`は96件目の反復処理とモデル呼出し上限での停止を検出した旧実行であり、最終受入記録ではない。最終100例の集約は`real-ai-validated.json`で識別する。

最終100例の集約は、同じMain・Host・Coreで実行した二つの起動から構成する。最初の収集は67例の保存後に中断し、旧補助プログラムが例外詳細を残していなかったため、正確な中断原因は未確定である。記録済み67例の検査と、保存された10原稿・未許可の人工ノートを別途照合した記録を保持し、残り33例を評価した。`real-ai-final-batch-1.json`を100例完了とは扱わず、`real-ai-final-batch-1-audit.json`と第2実行を合わせて確認する。メモリとプロセス終了も二つの起動として記録する。

Windows配布物は未署名。インストーラの収録ファイルは照合するが、この端末の既存導入を変更するインストール・アンインストール操作は実施しない。競合アプリに対する総合的な優位性や、全環境・全原稿・無期限の安定性を保証する記録ではない。
