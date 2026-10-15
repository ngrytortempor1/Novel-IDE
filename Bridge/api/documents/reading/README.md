# 通し原稿・範囲読取り

[Bridge入口](../../../README.md) / [API別一覧](../../README.md)

## 共通するAPI・接続先

- `manuscript.index`
- `document.read_range`

本体内の接続先を示す。プラグインから利用できる範囲は[現行SDKの境界](../../../shared/plugin-boundary.md)と各案の分類を参照。スラッシュや * はAPI名の略記であり、その文字列をそのまま呼ぶ指定ではない。

## この系統の案

| ID・案 | 分類 | 主API |
| --- | --- | --- |
| [B021 人物別の成長読み](B021.md) | P+ | [通し原稿・範囲読取り](README.md) |
| [B031 作中順と提示順の二通り通読](B031.md) | P+ | [通し原稿・範囲読取り](README.md) |
| [B051 伏線の設置から回収まで通読](B051.md) | P+ | [通し原稿・範囲読取り](README.md) |
| [B057 章末の引きと次章の応答](B057.md) | P+ | [通し原稿・範囲読取り](README.md) |

共有するSDK対応候補: [R01](../../../sdk/R01.md) / [R02](../../../sdk/R02.md) / [R03](../../../sdk/R03.md) / [R04](../../../sdk/R04.md)。すべての案が全能力を要するわけではなく、必要分は各案に記す。

共通の実装パターン: [T03](../../../patterns/T03.md)。

## 既存機能の定義

<a id="f09"></a>

### F09 通し原稿、場面集合の束ね読み、元原稿を開く

`manuscript.index` + 範囲読取り。束ねた画面は閲覧用で、編集は元のMonacoへ戻る。

確認先: [continuous-manuscript.tsx](../../../../apps/desktop/src/continuous-manuscript.tsx) / [manuscript.rs](../../../../crates/novel-core/src/manuscript.rs)
