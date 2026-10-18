# 1.6.0 自動検証記録

最終状態は[検証結果](verification.json)、16分野の対応は[要件台帳](requirements.json)を参照する。原案の文面とSHA-256を固定し、人による操作評価・聴き取りは[利用者の指定](acceptance-policy.json)に従って実施しない。

配布物に含まれる記録は梱包時点のスナップショットである。ZIP・Setup自体の最終ハッシュ、GitHub CI、公開後の再取得照合は、GitHub Releaseに別添する検証記録を確認する。生成物自身のハッシュを、その生成物内の記録で保証したとは扱わない。

## 記録の読み方

| 対象 | 証拠 | 範囲 |
| --- | --- | --- |
| ソースと配布版 | `logs/node-budget-fix.txt`、`logs/ui-source-window-wait.txt`、`logs/ui-packaged-window-wait.txt` | Node 216と起動待機の単体4件、Rust 67、Core Python 242件中232通過・10除外、ソース・配布版の画面試験各152件。最終状態は検証結果を参照 |
| 日本語点検とガイド | [前後比較](algorithm-comparison.json) | 固定300例の適合率・検出率、319操作を保持したガイド索引。文章全般への精度保証ではない |
| 性能 | [手順](performance-preview-layout/performance-protocol.json)、[表示修正後の全6回](performance-preview-layout/performance-analysis.json) | 同一端末・同一データ。入力と検索の小さい差の不確実性も保持 |
| AI | `real-ai-validated.json`、`real-ai-automatic-analysis.json`、`real-ai-semantic-review.json` | 既存5モードと目的別5依頼を各10例。実接続と固定応答を分離。未完了時は合格としない |
| 長編反復 | [600回の記録](soak-large-600-preview/status.json) | 保存・Undo各600回、主要画面各100回、500文書のハッシュと再起動後3文書を照合 |
| メモリ | [最終配布版のエディタ計測](memory-editor-packaged-preview.json)、`real-ai-validated-memory.json` | 強制GC後のJSヒープとネイティブRSSを分離。実モデル終了後の子プロセスも照合 |
| 小さい画面 | [再現と修正](preview-layout/evidence.json)、[CIの経緯](ci-revalidation.json) | 1008×655の表示領域で本文・プレビューの高さが0になる原因を修正し、元の表示判定で再検証 |
| 配布物 | [全体の照合](distribution-checks.json)、[各ファイルのSHA-256](preview-layout/payload-member-sha256.json) | ZIP1695ファイルをCRC・SHA-256で直接読み取り、Setup内アプリ1696ファイルを完全展開して検証済みフォルダーと照合 |
| 出力 | [実変換](exports/evidence.json)、[独立した文字照合](exports/independent-text-counts.json) | 横PDF4ページ・縦PDF10ページ、DOCX・HTML・EPUB・MD。PDF全ページの画像をCodexが確認 |
| 音声 | [実Windows音声](speech/evidence.json) | Microsoft Haruka Desktop、速度0・2、WAV生成と原文の語位置。人の聴き取りは実施しない |

表示修正後の600回反復は、最終版のrenderer・Main・Coreとハッシュが一致する。配布版の精密メモリと6回の性能比較も取り直した。実モデル100例の後に変更したのは再開案内とプレビューの表示領域で、AIが使うMain・Host・Coreは同一である。[実行コードの照合](preview-layout/runtime-equivalence.json)に範囲を明示する。最初の反復・計測記録も残し、修正後の結果と混ぜない。

## 留保と失敗の記録

Pythonの除外はLinux専用監視6件、Windowsでは別のネイティブ試験を使う変換器フィクスチャ1件、シンボリックリンク権限3件。ChatGPT SDKの別試験は66通過・OS依存1件除外である。

AIの根拠・条件・有用性は別に採点する。回答の説明と保存された差分案の状態に食い違いがある例や、解釈・自然さ・字数説明への留保も個別に残す。原稿の無断変更や許可範囲の検査通過を、全回答の文章品質が満点である証拠にはしない。

途中の失敗ログ、容量不足の中断、修正前の実モデル100例も保持する。`real-ai-final-retry.json`は誤った範囲提案と試験側の未承認案の後片付け不足、`real-ai-pre-budget-fix.json`は96件目の反復処理とモデル呼出し上限での停止を検出した旧実行であり、最終受入記録ではない。最終100例の集約は`real-ai-validated.json`で識別する。

最終100例の集約は、同じMain・Host・Coreで実行した二つの起動から構成する。最初の収集は67例の保存後に中断し、旧補助プログラムが例外詳細を残していなかったため、正確な中断原因は未確定である。記録済み67例の検査と、保存された10原稿・未許可の人工ノートを別途照合した記録を保持し、残り33例を評価した。`real-ai-final-batch-1.json`を100例完了とは扱わず、`real-ai-final-batch-1-audit.json`と第2実行を合わせて確認する。メモリとプロセス終了も二つの起動として記録する。

Windows配布物は未署名。インストーラの収録ファイルは照合するが、この端末の既存導入を変更するインストール・アンインストール操作は実施しない。競合アプリに対する総合的な優位性や、全環境・全原稿・無期限の安定性を保証する記録ではない。

初回CIの画面4件と、2回目に残ったプレビュー1件の失敗も保存した。再開案内が小さい画面の本文領域を占有する原因はCIとローカルで再現して修正した。配布検証の展開時の容量不足は[経緯と回復](preview-layout/distribution-recovery.json)に記録する。ZIPを直接読み取る検査と、破損等を拒否する4件の検査も通過している。

以前のCIで削除試験の準備入力が保存されていない1件も検出した。Coreの作成済み一覧だけでなく、追加ダイアログの終了・対象本文の表示・入力可能状態を待つよう試験を修正し、両版各20回を確認した。旧追跡記録だけで入力先や失敗機構の全体を断定しない。[待機条件と評価範囲](node-creation-readiness.json)を参照。

公開条件は利用者の指定によりローカルの自動検証とする。最終のソース版・実配布版は各152件通過。起動待機・終了処理の単体6件と、専用のWindowsプロセスツリーを実際に終了する1件も通過した。最新CIの配布版13件の失敗と原因未確定は維持し、診断用起動40回の成功をCIでの修正証明とは扱わない。[利用者指定](acceptance-policy.json)、[起動の診断範囲](startup-diagnosis.json)、[実終了の検査](native-startup-cleanup.json)を参照。

途中のローカル全画面試験ではReaderの5秒制限で2件が失敗した（150件通過）。直接起動6回と該当試験の両版各2件は未変更で通過したが、元の原因は未確定である。時間制限・元の判定・自動再試行の条件は変更せず、元の失敗と最終全画面再検証を区別する。[Readerの失敗と追跡](local-reader-failure/diagnosis.json)を参照。

[v1.6.0の公開と再取得](publication.json)が完了した。6添付ファイルの公開後のSHA-256、タグ、最新版指定、非公開範囲、以前の15リリースの維持を照合した。公開後の証跡はタグより後の文書コミットに保持する。
