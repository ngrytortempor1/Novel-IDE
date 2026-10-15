# 場面カード・構成・伏線

[Bridge入口](../../../README.md) / [API別一覧](../../README.md)

## 共通するAPI・接続先

- `research.get/set（scene_cards/cards/links/foreshadows）`

本体内の接続先を示す。プラグインから利用できる範囲は[現行SDKの境界](../../../shared/plugin-boundary.md)と各案の分類を参照。スラッシュや * はAPI名の略記であり、その文字列をそのまま呼ぶ指定ではない。

## この系統の案

| ID・案 | 分類 | 主API |
| --- | --- | --- |
| [B027 退場後の活動候補検査](B027.md) | P+ | [場面カード・構成・伏線](README.md) |
| [B028 動機から行動への連鎖](B028.md) | P+ | [場面カード・構成・伏線](README.md) |
| [B052 原因がない場面の点検](B052.md) | P+ | [場面カード・構成・伏線](README.md) |
| [B053 目的と実際の本文の照合](B053.md) | P+ | [場面カード・構成・伏線](README.md) |
| [B054 筋別の分量と間隔](B054.md) | P+ | [場面カード・構成・伏線](README.md) |
| [B056 並べ替えの比較試読](B056.md) | C | [場面カード・構成・伏線](README.md) |
| [B058 伏線の効き始めるまでの距離](B058.md) | P+ | [場面カード・構成・伏線](README.md) |
| [B059 似た役割の場面候補](B059.md) | P+ | [場面カード・構成・伏線](README.md) |

共有するSDK対応候補: [R01](../../../sdk/R01.md) / [R02](../../../sdk/R02.md) / [R03](../../../sdk/R03.md) / [R04](../../../sdk/R04.md) / [R07](../../../sdk/R07.md)。すべての案が全能力を要するわけではなく、必要分は各案に記す。

共通の実装パターン: [T02](../../../patterns/T02.md) / [T03](../../../patterns/T03.md)。

## 既存機能の定義

<a id="f15"></a>

### F15 場面カードの目的・視点・原因・結果

構成データとして場面IDに関連付ける。整合性判断を全自動にはしていない。

確認先: [scene-planning.ts](../../../../apps/desktop/src/scene-planning.ts) / [research.rs](../../../../crates/novel-core/src/research.rs)

<a id="f16"></a>

### F16 色付き構成ボード、カード・関連線

人物、資料、場面を視覚的に配置できる土台。関連線の意味付けは別の設計事項。

確認先: [planning-panel.tsx](../../../../apps/desktop/src/planning-panel.tsx) / [research.rs](../../../../crates/novel-core/src/research.rs)

<a id="f18"></a>

### F18 伏線の設置・回収記録

設定された設置・回収を扱う。本文に本当に成立しているかは追加の確認が必要。

確認先: [research.rs](../../../../crates/novel-core/src/research.rs) / [planning-panel.tsx](../../../../apps/desktop/src/planning-panel.tsx)
