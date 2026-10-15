# 創作方針・採否

[Bridge入口](../../../README.md) / [API別一覧](../../README.md)

## 共通するAPI・接続先

- `writing.memory.list/preflight/propose/decide/context`

本体内の接続先を示す。プラグインから利用できる範囲は[現行SDKの境界](../../../shared/plugin-boundary.md)と各案の分類を参照。スラッシュや * はAPI名の略記であり、その文字列をそのまま呼ぶ指定ではない。

## この系統の案

| ID・案 | 分類 | 主API |
| --- | --- | --- |
| [B044 世界の規則と例外帳](B044.md) | P+ | [創作方針・採否](README.md) |
| [B064 採用済みの文体規則で点検](B064.md) | P+ | [創作方針・採否](README.md) |
| [B069 指摘の割れを比較する机](B069.md) | P+ | [創作方針・採否](README.md) |
| [B085 創作メモリの採用前試運転](B085.md) | C | [創作方針・採否](README.md) |
| [B096 廃案になった指示の再浮上防止](B096.md) | C | [創作方針・採否](README.md) |
| [B104 詰まった原因を残す振返り](B104.md) | P+ | [創作方針・採否](README.md) |
| [B124 採らなかった助言の理由帳](B124.md) | P+ | [創作方針・採否](README.md) |

共有するSDK対応候補: [R01](../../../sdk/R01.md) / [R02](../../../sdk/R02.md) / [R03](../../../sdk/R03.md) / [R04](../../../sdk/R04.md) / [R07](../../../sdk/R07.md)。すべての案が全能力を要するわけではなく、必要分は各案に記す。

共通の実装パターン: [T08](../../../patterns/T08.md)。

## 既存機能の定義

<a id="f27"></a>

### F27 採用/却下する創作メモリ、適用範囲・根拠

`writing.memory.list/preflight/propose/decide/context`。AIの推測と著者の確定設定を分ける。

確認先: [writing_memory.rs](../../../../crates/novel-core/src/writing_memory.rs) / [writing-panel.tsx](../../../../apps/desktop/src/writing-panel.tsx)
