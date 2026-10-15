# プラグイン結果・権限表示

[Bridge入口](../../README.md) / [API別一覧](../README.md)

## 共通するAPI・接続先

- `plugin.install/call/deactivate/uninstall`
- `plugins.run/activate/deactivate`

本体内の接続先を示す。プラグインから利用できる範囲は[現行SDKの境界](../../shared/plugin-boundary.md)と各案の分類を参照。スラッシュや * はAPI名の略記であり、その文字列をそのまま呼ぶ指定ではない。

## この系統の案

| ID・案 | 分類 | 主API |
| --- | --- | --- |
| [B141 拡張の診断結果を標準注釈へ](B141.md) | P+ | [プラグイン結果・権限表示](README.md) |
| [B148 拡張機能が触る範囲の確認机](B148.md) | C | [プラグイン結果・権限表示](README.md) |

共有するSDK対応候補: [R01](../../sdk/R01.md) / [R02](../../sdk/R02.md) / [R03](../../sdk/R03.md) / [R05](../../sdk/R05.md)。すべての案が全能力を要するわけではなく、必要分は各案に記す。

共通の実装パターン: [T04](../../patterns/T04.md) / [T08](../../patterns/T08.md)。

## 既存機能の定義

<a id="f38"></a>

### F38 WASMプラグイン、宣言型コマンド/表示/スニペット

`plugin.install/call/deactivate/uninstall`。Coreを通る限定API。任意通信・WASI・シェルは自由に使えない。

確認先: [plugin-host.ts](../../../apps/desktop/src/plugin-host.ts) / [main.rs](../../../crates/novel-core/src/main.rs)
