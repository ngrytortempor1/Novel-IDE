# AI会話・分岐・チェックポイント

[Bridge入口](../../../README.md) / [API別一覧](../../README.md)

## 共通するAPI・接続先

- `session.*`
- `ai.branch`
- `ai.checkpoint.status`
- `pi.steer/follow_up`

本体内の接続先を示す。プラグインから利用できる範囲は[現行SDKの境界](../../../shared/plugin-boundary.md)と各案の分類を参照。スラッシュや * はAPI名の略記であり、その文字列をそのまま呼ぶ指定ではない。

## この系統の案

| ID・案 | 分類 | 主API |
| --- | --- | --- |
| [B086 予算内で進む段階レビュー](B086.md) | C | [AI会話・分岐・チェックポイント](README.md) |
| [B088 会話をまたぐ企画の引継ぎ票](B088.md) | P+ | [AI会話・分岐・チェックポイント](README.md) |
| [B091 別案を同じ条件で比較](B091.md) | C | [AI会話・分岐・チェックポイント](README.md) |

共有するSDK対応候補: [R01](../../../sdk/R01.md) / [R02](../../../sdk/R02.md) / [R03](../../../sdk/R03.md) / [R06](../../../sdk/R06.md) / [R07](../../../sdk/R07.md)。すべての案が全能力を要するわけではなく、必要分は各案に記す。

共通の実装パターン: [T08](../../../patterns/T08.md)。

## 既存機能の定義

<a id="f29"></a>

### F29 AI会話のチェックポイント・分岐・途中指示

`session.*` / `ai.checkpoint.status` / `ai.branch` / `pi.steer/follow_up`。原稿全体のブランチ機能とは別。

確認先: [checkpoint.ts](../../../../services/pi-host/checkpoint.ts) / [pi-harness.ts](../../../../apps/desktop/src/pi-harness.ts)
