# 調査資料・引用・ブラウザ

[Bridge入口](../../../README.md) / [API別一覧](../../README.md)

## 共通するAPI・接続先

- `research.get/set/context`
- `sources.clip.create`
- `research.browser.*`

本体内の接続先を示す。プラグインから利用できる範囲は[現行SDKの境界](../../../shared/plugin-boundary.md)と各案の分類を参照。スラッシュや * はAPI名の略記であり、その文字列をそのまま呼ぶ指定ではない。

## この系統の案

| ID・案 | 分類 | 主API |
| --- | --- | --- |
| [B011 主張と出典の対応表](B011.md) | P+ | [調査資料・引用・ブラウザ](README.md) |
| [B012 資料から場面への取材束](B012.md) | P+ | [調査資料・引用・ブラウザ](README.md) |
| [B013 食い違う資料の比較机](B013.md) | P+ | [調査資料・引用・ブラウザ](README.md) |
| [B014 使った資料だけの参考一覧](B014.md) | P+ | [調査資料・引用・ブラウザ](README.md) |
| [B015 クリップの再確認キュー](B015.md) | P+ | [調査資料・引用・ブラウザ](README.md) |
| [B018 資料注釈からの質問表](B018.md) | P+ | [調査資料・引用・ブラウザ](README.md) |
| [B019 図版の来歴付き素材台帳](B019.md) | P+ | [調査資料・引用・ブラウザ](README.md) |
| [B049 設定の出所と改変理由帳](B049.md) | P+ | [調査資料・引用・ブラウザ](README.md) |
| [B130 本文を渡さない確認依頼票](B130.md) | P+ | [調査資料・引用・ブラウザ](README.md) |

共有するSDK対応候補: [R01](../../../sdk/R01.md) / [R02](../../../sdk/R02.md) / [R03](../../../sdk/R03.md) / [R04](../../../sdk/R04.md) / [R05](../../../sdk/R05.md) / [R06](../../../sdk/R06.md) / [R09](../../../sdk/R09.md)。すべての案が全能力を要するわけではなく、必要分は各案に記す。

共通の実装パターン: [T02](../../../patterns/T02.md) / [T09](../../../patterns/T09.md)。

## 既存機能の定義

<a id="f14"></a>

### F14 調査資料、Web/PDFの出典・引用・調査ノート

`research.get/set/context` / `sources.clip.create`。PDF全文OCRを実装済みとはしない。

確認先: [research.rs](../../../../crates/novel-core/src/research.rs) / [source_clips.rs](../../../../crates/novel-core/src/source_clips.rs)

<a id="f22"></a>

### F22 隔離ブラウザ、Reader、引用クリップと取得情報

`research.browser.*`。Readability・DOMPurify・Turndownで記事化し、URL/取得日/内容の識別情報を保存。

確認先: [research-browser.ts](../../../../apps/desktop/src/research-browser.ts) / [research-reader-worker.ts](../../../../apps/desktop/src/research-reader-worker.ts)
