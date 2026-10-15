# 出力・素材・形式変換

[Bridge入口](../../README.md) / [API別一覧](../README.md)

## 共通するAPI・接続先

- `export.submit/list/status/cancel`
- `presets.get/set`
- `asset.import/import_file`

本体内の接続先を示す。プラグインから利用できる範囲は[現行SDKの境界](../../shared/plugin-boundary.md)と各案の分類を参照。スラッシュや * はAPI名の略記であり、その文字列をそのまま呼ぶ指定ではない。

## この系統の案

| ID・案 | 分類 | 主API |
| --- | --- | --- |
| [B111 投稿先別の完成確認票](B111.md) | P+ | [出力・素材・形式変換](README.md) |
| [B112 出力物と原稿版の対応台帳](B112.md) | C | [出力・素材・形式変換](README.md) |
| [B113 テスト読者用の抜粋パック](B113.md) | P+ | [出力・素材・形式変換](README.md) |
| [B116 投稿先別の公開情報プレビュー](B116.md) | P+ | [出力・素材・形式変換](README.md) |
| [B117 提出前の出典・素材点検](B117.md) | P+ | [出力・素材・形式変換](README.md) |
| [B119 同じ原稿から複数の見本](B119.md) | C | [出力・素材・形式変換](README.md) |
| [B120 入稿後の修正対応表](B120.md) | P+ | [出力・素材・形式変換](README.md) |
| [B142 構成ボードのJSON Canvas出力](B142.md) | P+ | [出力・素材・形式変換](README.md) |
| [B143 設定ノートの相互運用パック](B143.md) | P+ | [出力・素材・形式変換](README.md) |

共有するSDK対応候補: [R01](../../sdk/R01.md) / [R03](../../sdk/R03.md) / [R04](../../sdk/R04.md) / [R06](../../sdk/R06.md)。すべての案が全能力を要するわけではなく、必要分は各案に記す。

共通の実装パターン: [T11](../../patterns/T11.md)。

## 既存機能の定義

<a id="f34"></a>

### F34 範囲・順序・プリセット指定の複数形式出力

`export.submit/list/status/cancel`。Markdown/HTML/DOCX/PDF/EPUB等の既存出力経路。

確認先: [export.rs](../../../crates/novel-core/src/export.rs) / [converter_supervisor.rs](../../../crates/novel-core/src/converter_supervisor.rs)

<a id="f35"></a>

### F35 画像等の素材、組版テンプレート・フォント・プレビュー

`asset.import/import_file` / `presets.get/set`。reference.docxやTypst側の設定を再利用する土台。

確認先: [export.rs](../../../crates/novel-core/src/export.rs) / [renderer.tsx](../../../apps/desktop/src/renderer.tsx)
