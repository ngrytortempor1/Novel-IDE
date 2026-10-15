# 知識・開示境界

[Bridge入口](../../../README.md) / [API別一覧](../../README.md)

## 共通するAPI・接続先

- `research.context`
- `research.get/set（knowledge）`

本体内の接続先を示す。プラグインから利用できる範囲は[現行SDKの境界](../../../shared/plugin-boundary.md)と各案の分類を参照。スラッシュや * はAPI名の略記であり、その文字列をそのまま呼ぶ指定ではない。

## この系統の案

| ID・案 | 分類 | 主API |
| --- | --- | --- |
| [B023 視点人物の知識越境レビュー](B023.md) | P+ | [知識・開示境界](README.md) |
| [B035 秘密が伝わる経路図](B035.md) | P+ | [知識・開示境界](README.md) |
| [B084 ネタバレ境界付きの別案作成](B084.md) | C | [知識・開示境界](README.md) |
| [B114 ネタバレ境界付きあらすじ](B114.md) | P+ | [知識・開示境界](README.md) |

共有するSDK対応候補: [R01](../../../sdk/R01.md) / [R02](../../../sdk/R02.md) / [R03](../../../sdk/R03.md) / [R04](../../../sdk/R04.md) / [R06](../../../sdk/R06.md) / [R07](../../../sdk/R07.md)。すべての案が全能力を要するわけではなく、必要分は各案に記す。

共通の実装パターン: [T05](../../../patterns/T05.md) / [T09](../../../patterns/T09.md)。

## 既存機能の定義

<a id="f19"></a>

### F19 世界・読者・人物ごとの知識と開示境界

関連コンテキストの読取りを境界で絞る。ネタバレの意味判定まで保証する機能ではない。

確認先: [novel_context.rs](../../../../crates/novel-core/src/novel_context.rs) / [research.rs](../../../../crates/novel-core/src/research.rs)
