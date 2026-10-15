# 根拠・成果物

[Bridge入口](../../../README.md) / [API別一覧](../../README.md)

## 共通するAPI・接続先

- `artifact.create/list/describe/read_page/gc`
- `Main側の根拠ID登録と原文表示`

本体内の接続先を示す。プラグインから利用できる範囲は[現行SDKの境界](../../../shared/plugin-boundary.md)と各案の分類を参照。スラッシュや * はAPI名の略記であり、その文字列をそのまま呼ぶ指定ではない。

## この系統の案

| ID・案 | 分類 | 主API |
| --- | --- | --- |
| [B083 調査から提案までの根拠連鎖](B083.md) | P+ | [根拠・成果物](README.md) |

共有するSDK対応候補: [R01](../../../sdk/R01.md) / [R02](../../../sdk/R02.md) / [R03](../../../sdk/R03.md) / [R06](../../../sdk/R06.md) / [R07](../../../sdk/R07.md)。すべての案が全能力を要するわけではなく、必要分は各案に記す。

共通の実装パターン: [T09](../../../patterns/T09.md)。

## 既存機能の定義

<a id="f31"></a>

### F31 原文根拠ID、引用範囲・版、取得範囲の表示

根拠を元原稿で開く導線と取得範囲を扱う。根拠があることと指摘が正しいことは別。

確認先: [evidence.ts](../../../../apps/desktop/src/evidence.ts) / [novel_context.rs](../../../../crates/novel-core/src/novel_context.rs)

<a id="f32"></a>

### F32 作業成果物、所有・版・容量管理、ページ読取り

`artifact.create/list/describe/read_page/gc`。大きい結果を会話へ全展開しない。

確認先: [task_artifacts.rs](../../../../crates/novel-core/src/task_artifacts.rs) / [task-artifact-panel.tsx](../../../../apps/desktop/src/task-artifact-panel.tsx)
