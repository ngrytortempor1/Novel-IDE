# Novel-IDE Bridge資料

今回推すのは[厳選した2機能](selected/README.md)だけ。150案は比較・参照用に残し、同じ優先度の追加対象とは扱わない。

## まず読む

1. [設定変更の影響を追って改稿する](selected/change-impact.md) — B030/B062を核に、設定変更から原稿の再点検までをつなぐ。
2. [読者・人物の知識を時点ごとに点検する](selected/knowledge-debugger.md) — B023/B039を核に、情報の開示順と前提の崩れを確かめる。

[選定理由と選外理由](selected/README.md)には、便利機能や基盤整備を革新枠から外した判断も記録した。

## 実装状況

段階実装の現在地と最終2.0への条件は [実装台帳](implementation/README.md) を参照。

B067〜B150の追加依頼は [専用の実装記録・停止地点](implementation/B067-B150.md) と [84件の進捗](implementation/B067-B150.json) に記録する。現在は依頼者の指示で一区切りにして停止中。全体は未完了で、テストは依頼者が後で実行する。

## 原案を参照するとき

150案は主なAPI系統ごとに27群へ整理している。各案は1ファイル、本文の正本は1か所。API・F番号・実装パターン・SDK能力は共通ファイルを参照する。

1. 下のAPI系統、または [ID・分類索引](catalog/README.md) から対象を選ぶ。
2. 対象のB番号ファイルと、その親READMEを読む。
3. 他系統のAPI、R番号、T番号は、その案に必要なものだけ辿る。

同じ `research.get/set` でもデータの責務で子階層を分けた。複数APIを使う案は主配置を一つ決め、他系統へリンクして重複した本文を作らない。

| APIの系統 | 案数 |
| --- | --- |
| [作業画面・移動](api/workbench/README.md) | 10 |
| [原稿・注釈・保存](api/documents/README.md) | 40 |
| [調査・構成・知識](api/research/README.md) | 29 |
| [シリーズ設定](api/series/README.md) | 7 |
| [工程・方針・進捗](api/writing/README.md) | 20 |
| [AI・許可・根拠](api/ai/README.md) | 9 |
| [読み上げ](api/speech/README.md) | 11 |
| [出力・素材](api/exports/README.md) | 9 |
| [メモリ・端末・実行管理](api/runtime/README.md) | 13 |
| [拡張機能](api/plugins/README.md) | 2 |

## 共通資料

- [調査対象と読み方](shared/scope.md)
- [実装主体の基準：P+86 / C64](shared/classification.md)
- [初回調査時点のSDK制約](shared/plugin-boundary.md)
- [SDKへの追加能力R01–R09](sdk/README.md)
- [共通パターンT01–T12](patterns/README.md)
- [接続時の共通ルール](shared/invariants.md)
- [流用する基盤・OSS候補](reuse/README.md)
- [先行資料34件](sources/README.md)
- [現在の重点2案](priorities.md)
- [実装順序](roadmap.md)
- [現行SDKで先行できる縮小版](shared/partial-plugins.md)
- [今回の分割チェックリスト](../Gomibako/Bridge/checklist.md)
- [元の調査チェックリスト](../Gomibako/Bridge/history/initial-checklist.md)
- [元の網羅・検証記録](../Gomibako/Bridge/history/initial-audit.md)
- [元の分類検証記録](../Gomibako/Bridge/history/plugin-audit.md)
