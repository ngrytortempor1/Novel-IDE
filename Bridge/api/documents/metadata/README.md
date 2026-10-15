# メタデータ・条件集合

[Bridge入口](../../../README.md) / [API別一覧](../../README.md)

## 共通するAPI・接続先

- `metadata.schema.get/set`
- `metadata.update`
- `collections.save/query/delete`

本体内の接続先を示す。プラグインから利用できる範囲は[現行SDKの境界](../../../shared/plugin-boundary.md)と各案の分類を参照。スラッシュや * はAPI名の略記であり、その文字列をそのまま呼ぶ指定ではない。

## この系統の案

| ID・案 | 分類 | 主API |
| --- | --- | --- |
| [B016 取材不足の場面マップ](B016.md) | P+ | [メタデータ・条件集合](README.md) |

共有するSDK対応候補: [R01](../../../sdk/R01.md) / [R03](../../../sdk/R03.md) / [R04](../../../sdk/R04.md)。すべての案が全能力を要するわけではなく、必要分は各案に記す。

共通の実装パターン: [T02](../../../patterns/T02.md) / [T10](../../../patterns/T10.md)。

## 既存機能の定義

<a id="f11"></a>

### F11 型付きメタデータ、条件検索、保存コレクション

`metadata.schema.get/set` / `metadata.update` / `collections.save/query/delete`。

確認先: [metadata.rs](../../../../crates/novel-core/src/metadata.rs) / [writing-panel.tsx](../../../../apps/desktop/src/writing-panel.tsx)
