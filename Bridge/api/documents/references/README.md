# 逆リンク・別名・言及

[Bridge入口](../../../README.md) / [API別一覧](../../README.md)

## 共通するAPI・接続先

- `links.backlinks`
- `aliases.get/update`
- `mentions.query`
- `search`

本体内の接続先を示す。プラグインから利用できる範囲は[現行SDKの境界](../../../shared/plugin-boundary.md)と各案の分類を参照。スラッシュや * はAPI名の略記であり、その文字列をそのまま呼ぶ指定ではない。

## この系統の案

| ID・案 | 分類 | 主API |
| --- | --- | --- |
| [B004 未リンク言及の整理コース](B004.md) | P+ | [逆リンク・別名・言及](README.md) |
| [B022 初登場と紹介情報の点検](B022.md) | P+ | [逆リンク・別名・言及](README.md) |
| [B024 呼称の変化年表](B024.md) | P+ | [逆リンク・別名・言及](README.md) |
| [B029 登場間隔と分量の地図](B029.md) | P+ | [逆リンク・別名・言及](README.md) |
| [B030 人物の設定変更影響セット](B030.md) | P+ | [逆リンク・別名・言及](README.md) |
| [B043 用語と呼称の時代別一覧](B043.md) | P+ | [逆リンク・別名・言及](README.md) |
| [B055 削除する場面の依存確認](B055.md) | C | [逆リンク・別名・言及](README.md) |
| [B115 人物紹介・用語集の下書き](B115.md) | P+ | [逆リンク・別名・言及](README.md) |

共有するSDK対応候補: [R01](../../../sdk/R01.md) / [R02](../../../sdk/R02.md) / [R03](../../../sdk/R03.md) / [R04](../../../sdk/R04.md) / [R05](../../../sdk/R05.md) / [R06](../../../sdk/R06.md) / [R07](../../../sdk/R07.md)。すべての案が全能力を要するわけではなく、必要分は各案に記す。

共通の実装パターン: [T02](../../../patterns/T02.md) / [T03](../../../patterns/T03.md)。

## 既存機能の定義

<a id="f08"></a>

### F08 全文検索・範囲読取り・結果位置への移動

`search` / `document.read_range`。検索だけで意味上の登場や矛盾は確定しない。

確認先: [main.rs](../../../../crates/novel-core/src/main.rs) / [manuscript.rs](../../../../crates/novel-core/src/manuscript.rs)

<a id="f12"></a>

### F12 IDリンク、逆リンク、別名、未リンク言及

`aliases.get/update` / `links.backlinks` / `mentions.query`。同名語の自動同一視は避ける。

確認先: [references.rs](../../../../crates/novel-core/src/references.rs) / [references-panel.tsx](../../../../apps/desktop/src/references-panel.tsx)
