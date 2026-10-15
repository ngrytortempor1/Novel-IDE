# 注釈・位置追跡

[Bridge入口](../../../README.md) / [API別一覧](../../README.md)

## 共通するAPI・接続先

- `annotations.list/upsert/resolve/locate/track`

本体内の接続先を示す。プラグインから利用できる範囲は[現行SDKの境界](../../../shared/plugin-boundary.md)と各案の分類を参照。スラッシュや * はAPI名の略記であり、その文字列をそのまま呼ぶ指定ではない。

## この系統の案

| ID・案 | 分類 | 主API |
| --- | --- | --- |
| [B005 読書中の気付き受信箱](B005.md) | C | [注釈・位置追跡](README.md) |
| [B008 版が分かる読書しおり](B008.md) | C | [注釈・位置追跡](README.md) |
| [B063 著者の指摘とAI指摘の統合机](B063.md) | C | [注釈・位置追跡](README.md) |
| [B065 解決済み指摘の再発候補](B065.md) | P+ | [注釈・位置追跡](README.md) |
| [B066 読み手の疑問から説明箇所へ](B066.md) | P+ | [注釈・位置追跡](README.md) |
| [B068 位置が曖昧な注釈の救済机](B068.md) | C | [注釈・位置追跡](README.md) |
| [B121 感想を戻せる配布原稿](B121.md) | C | [注釈・位置追跡](README.md) |
| [B123 読み手別の反応比較](B123.md) | P+ | [注釈・位置追跡](README.md) |
| [B144 注釈を交換できる補助ファイル](B144.md) | C | [注釈・位置追跡](README.md) |

共有するSDK対応候補: [R01](../../../sdk/R01.md) / [R02](../../../sdk/R02.md) / [R03](../../../sdk/R03.md) / [R04](../../../sdk/R04.md) / [R05](../../../sdk/R05.md) / [R07](../../../sdk/R07.md)。すべての案が全能力を要するわけではなく、必要分は各案に記す。

共通の実装パターン: [T04](../../../patterns/T04.md) / [T06](../../../patterns/T06.md)。

## 既存機能の定義

<a id="f10"></a>

### F10 範囲注釈、位置追跡、解決・再確認

`annotations.list/upsert/resolve/locate/track`。位置不明や曖昧さを残せる。

確認先: [annotations.rs](../../../../crates/novel-core/src/annotations.rs) / [annotation-controller.ts](../../../../apps/desktop/src/annotation-controller.ts)
