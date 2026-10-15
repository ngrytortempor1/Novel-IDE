# スニペット

[Bridge入口](../../../README.md) / [API別一覧](../../README.md)

## 共通するAPI・接続先

- `snippets.read/write/set/get`

本体内の接続先を示す。プラグインから利用できる範囲は[現行SDKの境界](../../../shared/plugin-boundary.md)と各案の分類を参照。スラッシュや * はAPI名の略記であり、その文字列をそのまま呼ぶ指定ではない。

## この系統の案

| ID・案 | 分類 | 主API |
| --- | --- | --- |
| [B093 没案から使える部分を回収](B093.md) | P+ | [スニペット](README.md) |

共有するSDK対応候補: [R01](../../../sdk/R01.md) / [R02](../../../sdk/R02.md) / [R03](../../../sdk/R03.md)。すべての案が全能力を要するわけではなく、必要分は各案に記す。

共通の実装パターン: [T04](../../../patterns/T04.md)。

## 既存機能の定義

<a id="f25"></a>

### F25 スニペット、差込み項目、お気に入り、フォーム

`snippets.*`。選択文からの登録や定型データ入力を組合せの入口にできる。

確認先: [snippets.rs](../../../../crates/novel-core/src/snippets.rs) / [snippet-panel.tsx](../../../../apps/desktop/src/snippet-panel.tsx)
