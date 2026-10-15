# 原稿・構造の作成と保存

[Bridge入口](../../../README.md) / [API別一覧](../../README.md)

## 共通するAPI・接続先

- `project.structure`
- `node.create/update/reorder/delete`
- `document.read/check/write`

本体内の接続先を示す。プラグインから利用できる範囲は[現行SDKの境界](../../../shared/plugin-boundary.md)と各案の分類を参照。スラッシュや * はAPI名の略記であり、その文字列をそのまま呼ぶ指定ではない。

## この系統の案

| ID・案 | 分類 | 主API |
| --- | --- | --- |
| [B145 人物・場面の入力フォーム連動](B145.md) | C | [原稿・構造の作成と保存](README.md) |

共通の実装パターン: [T02](../../../patterns/T02.md) / [T06](../../../patterns/T06.md)。

## 既存機能の定義

<a id="f01"></a>

### F01 プロジェクト・章・場面のツリー、安定ID、並べ替え

`project.structure` / `node.create/update/reorder/delete`。組合せの結合キーはパスでなくID。

確認先: [model.rs](../../../../crates/novel-core/src/model.rs) / [main.rs](../../../../crates/novel-core/src/main.rs)

<a id="f02"></a>

### F02 日本語Markdown編集、ルビ、句読点、Undo/Redo・IME

Monacoと日本語入力処理。ルビ表記と読み上げ用テキストは区別する。

確認先: [editor-runtime.tsx](../../../../apps/desktop/src/editor-runtime.tsx) / [japanese.ts](../../../../apps/desktop/src/japanese.ts)

<a id="f04"></a>

### F04 保存、自動保存、版確認、競合を拒否する書込み

`document.read/check/write`。比較した版と適用時の版を照合する。

確認先: [storage.rs](../../../../crates/novel-core/src/storage.rs) / [main.rs](../../../../crates/novel-core/src/main.rs)

<a id="f13"></a>

### F13 人物・世界観・メモなどの設定文書

ツリー上の文書として管理。人物・設定の本文や属性を他の資料と結べる。

確認先: [model.rs](../../../../crates/novel-core/src/model.rs) / [renderer.tsx](../../../../apps/desktop/src/renderer.tsx)
