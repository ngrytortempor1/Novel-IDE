# 工程・質問・再開

[Bridge入口](../../../README.md) / [API別一覧](../../README.md)

## 共通するAPI・接続先

- `writing_task.plan/get/list/update/resume/ask/answer/finish`

本体内の接続先を示す。プラグインから利用できる範囲は[現行SDKの境界](../../../shared/plugin-boundary.md)と各案の分類を参照。スラッシュや * はAPI名の略記であり、その文字列をそのまま呼ぶ指定ではない。

## この系統の案

| ID・案 | 分類 | 主API |
| --- | --- | --- |
| [B037 年月不明の出来事を詰める表](B037.md) | P+ | [工程・質問・再開](README.md) |
| [B061 注釈からの改稿計画](B061.md) | P+ | [工程・質問・再開](README.md) |
| [B081 変更影響を限定したAI改稿](B081.md) | P+ | [工程・質問・再開](README.md) |
| [B082 不足情報だけを質問する下準備](B082.md) | P+ | [工程・質問・再開](README.md) |
| [B147 AIなしでも進める代替手順](B147.md) | C | [工程・質問・再開](README.md) |
| [B150 作品ごとの品質確認レシピ](B150.md) | P+ | [工程・質問・再開](README.md) |

共有するSDK対応候補: [R01](../../../sdk/R01.md) / [R02](../../../sdk/R02.md) / [R03](../../../sdk/R03.md) / [R04](../../../sdk/R04.md) / [R05](../../../sdk/R05.md) / [R07](../../../sdk/R07.md) / [R08](../../../sdk/R08.md)。すべての案が全能力を要するわけではなく、必要分は各案に記す。

共通の実装パターン: [T08](../../../patterns/T08.md) / [T10](../../../patterns/T10.md)。

## 既存機能の定義

<a id="f28"></a>

### F28 永続作業計画、段階・再開・質問・予算

`writing_task.plan/get/list/resume/ask/answer/finish` 等。組合せ手順の実行器候補。

確認先: [writing_tasks.rs](../../../../crates/novel-core/src/writing_tasks.rs) / [pi-harness.ts](../../../../apps/desktop/src/pi-harness.ts)
