# 目標・進捗・見積り

[Bridge入口](../../../README.md) / [API別一覧](../../README.md)

## 共通するAPI・接続先

- `writing.goals.get/set`
- `writing.progress.query`

本体内の接続先を示す。プラグインから利用できる範囲は[現行SDKの境界](../../../shared/plugin-boundary.md)と各案の分類を参照。スラッシュや * はAPI名の略記であり、その文字列をそのまま呼ぶ指定ではない。

## この系統の案

| ID・案 | 分類 | 主API |
| --- | --- | --- |
| [B070 改稿の完了条件を記録](B070.md) | P+ | [目標・進捗・見積り](README.md) |
| [B101 文字数以外も測る進捗表](B101.md) | P+ | [目標・進捗・見積り](README.md) |
| [B102 締切から逆算する工程表](B102.md) | P+ | [目標・進捗・見積り](README.md) |
| [B103 今日使える時間で作業を選ぶ](B103.md) | P+ | [目標・進捗・見積り](README.md) |
| [B105 章ごとの完成見通し](B105.md) | P+ | [目標・進捗・見積り](README.md) |
| [B107 推敲の量から作業見積り](B107.md) | P+ | [目標・進捗・見積り](README.md) |
| [B110 締切前の確認優先度](B110.md) | P+ | [目標・進捗・見積り](README.md) |

共有するSDK対応候補: [R01](../../../sdk/R01.md) / [R02](../../../sdk/R02.md) / [R03](../../../sdk/R03.md) / [R04](../../../sdk/R04.md)。すべての案が全能力を要するわけではなく、必要分は各案に記す。

共通の実装パターン: [T10](../../../patterns/T10.md)。

## 既存機能の定義

<a id="f24"></a>

### F24 文字数、目標、締切・日別進捗

`writing.goals.get/set` / `writing.progress.query`。進捗は保存した原稿と日付設定を基礎にする。

確認先: [writing_progress.rs](../../../../crates/novel-core/src/writing_progress.rs) / [writing-panel.tsx](../../../../apps/desktop/src/writing-panel.tsx)
