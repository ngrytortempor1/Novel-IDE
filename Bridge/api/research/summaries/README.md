# 要約・更新対象

[Bridge入口](../../../README.md) / [API別一覧](../../README.md)

## 共通するAPI・接続先

- `research.get/set（summaries）`
- `research.context`

本体内の接続先を示す。プラグインから利用できる範囲は[現行SDKの境界](../../../shared/plugin-boundary.md)と各案の分類を参照。スラッシュや * はAPI名の略記であり、その文字列をそのまま呼ぶ指定ではない。

## この系統の案

| ID・案 | 分類 | 主API |
| --- | --- | --- |
| [B038 章末時点の知識カード](B038.md) | P+ | [要約・更新対象](README.md) |
| [B099 古い要約のまとめて更新候補](B099.md) | P+ | [要約・更新対象](README.md) |
| [B118 巻末の振返り資料](B118.md) | P+ | [要約・更新対象](README.md) |

共有するSDK対応候補: [R01](../../../sdk/R01.md) / [R02](../../../sdk/R02.md) / [R03](../../../sdk/R03.md) / [R05](../../../sdk/R05.md) / [R06](../../../sdk/R06.md) / [R07](../../../sdk/R07.md)。すべての案が全能力を要するわけではなく、必要分は各案に記す。

共通の実装パターン: [T08](../../../patterns/T08.md) / [T09](../../../patterns/T09.md)。

## 既存機能の定義

<a id="f20"></a>

### F20 版に関連付いた要約と古さの検出

本文改訂後に要約が古いことを区別する土台。更新の採否は著者が決める。

確認先: [research.rs](../../../../crates/novel-core/src/research.rs) / [novel_context.rs](../../../../crates/novel-core/src/novel_context.rs)
