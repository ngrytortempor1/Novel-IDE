# 日付・時系列

[Bridge入口](../../../README.md) / [API別一覧](../../README.md)

## 共通するAPI・接続先

- `timeline.layout/update`
- `research.get/set`

本体内の接続先を示す。プラグインから利用できる範囲は[現行SDKの境界](../../../shared/plugin-boundary.md)と各案の分類を参照。スラッシュや * はAPI名の略記であり、その文字列をそのまま呼ぶ指定ではない。

## この系統の案

| ID・案 | 分類 | 主API |
| --- | --- | --- |
| [B032 日付変更の影響プレビュー](B032.md) | C | [日付・時系列](README.md) |
| [B033 人物の年齢・経歴照合](B033.md) | P+ | [日付・時系列](README.md) |
| [B034 移動に必要な時間の点検](B034.md) | P+ | [日付・時系列](README.md) |
| [B036 並行する筋の同時刻比較](B036.md) | P+ | [日付・時系列](README.md) |
| [B040 時間矛盾の確認票](B040.md) | P+ | [日付・時系列](README.md) |

共有するSDK対応候補: [R01](../../../sdk/R01.md) / [R02](../../../sdk/R02.md) / [R03](../../../sdk/R03.md) / [R04](../../../sdk/R04.md) / [R06](../../../sdk/R06.md) / [R07](../../../sdk/R07.md)。すべての案が全能力を要するわけではなく、必要分は各案に記す。

共通の実装パターン: [T05](../../../patterns/T05.md)。

## 既存機能の定義

<a id="f17"></a>

### F17 作中時系列と提示順、日付精度・独自暦・依存関係

`timeline.layout/update`。不明・年月・年月日を区別し、依存の循環も検査する。

確認先: [timeline.rs](../../../../crates/novel-core/src/timeline.rs) / [timeline-panel.tsx](../../../../apps/desktop/src/timeline-panel.tsx)
