# シリーズ設定・依存

[Bridge入口](../../README.md) / [API別一覧](../README.md)

## 共通するAPI・接続先

- `series.view/compare/adopt/dependencies`
- `series.entity.get/update`
- `series.attach/bindings`

本体内の接続先を示す。プラグインから利用できる範囲は[現行SDKの境界](../../shared/plugin-boundary.md)と各案の分類を参照。スラッシュや * はAPI名の略記であり、その文字列をそのまま呼ぶ指定ではない。

## この系統の案

| ID・案 | 分類 | 主API |
| --- | --- | --- |
| [B017 調査から確定設定への採用](B017.md) | C | [シリーズ設定・依存](README.md) |
| [B041 巻別の設定差分机](B041.md) | P+ | [シリーズ設定・依存](README.md) |
| [B042 共有設定の採用前プレビュー](B042.md) | C | [シリーズ設定・依存](README.md) |
| [B045 巻をまたぐ未回収事項](B045.md) | P+ | [シリーズ設定・依存](README.md) |
| [B046 年代別の場所の状態帳](B046.md) | P+ | [シリーズ設定・依存](README.md) |
| [B047 固有語の表記・発音セット](B047.md) | C | [シリーズ設定・依存](README.md) |
| [B048 巻別のネタバレなし設定集](B048.md) | P+ | [シリーズ設定・依存](README.md) |

共有するSDK対応候補: [R01](../../sdk/R01.md) / [R02](../../sdk/R02.md) / [R03](../../sdk/R03.md) / [R04](../../sdk/R04.md) / [R05](../../sdk/R05.md) / [R06](../../sdk/R06.md)。すべての案が全能力を要するわけではなく、必要分は各案に記す。

共通の実装パターン: [T02](../../patterns/T02.md) / [T05](../../patterns/T05.md)。

## 既存機能の定義

<a id="f21"></a>

### F21 シリーズ設定、固定参照版、局所上書き、比較・採用

`series.view/compare/adopt/dependencies` 等。共有設定は最新版の自動強制適用ではない。

確認先: [series.rs](../../../crates/novel-core/src/series.rs) / [series-panel.tsx](../../../apps/desktop/src/series-panel.tsx)
