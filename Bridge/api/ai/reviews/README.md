# レビュー・再確認

[Bridge入口](../../../README.md) / [API別一覧](../../README.md)

## 共通するAPI・接続先

- `review.run/cancel`

本体内の接続先を示す。プラグインから利用できる範囲は[現行SDKの境界](../../../shared/plugin-boundary.md)と各案の分類を参照。スラッシュや * はAPI名の略記であり、その文字列をそのまま呼ぶ指定ではない。

## この系統の案

| ID・案 | 分類 | 主API |
| --- | --- | --- |
| [B062 直した箇所の再レビュー](B062.md) | P+ | [レビュー・再確認](README.md) |
| [B087 書いたら根拠付き自己点検](B087.md) | C | [レビュー・再確認](README.md) |
| [B089 参照済み範囲の穴を埋める](B089.md) | P+ | [レビュー・再確認](README.md) |

共有するSDK対応候補: [R01](../../../sdk/R01.md) / [R02](../../../sdk/R02.md) / [R03](../../../sdk/R03.md) / [R05](../../../sdk/R05.md) / [R07](../../../sdk/R07.md)。すべての案が全能力を要するわけではなく、必要分は各案に記す。

共通の実装パターン: [T06](../../../patterns/T06.md) / [T08](../../../patterns/T08.md) / [T09](../../../patterns/T09.md)。

## 既存機能の定義

<a id="f30"></a>

### F30 独立した複数観点のレビュー、指摘・不確実性

`review.run/cancel`。独立レビューの結果を採用するかは著者が判断する。

確認先: [pi-harness.ts](../../../../apps/desktop/src/pi-harness.ts) / [renderer.tsx](../../../../apps/desktop/src/renderer.tsx)
