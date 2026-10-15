# DOCX取込み

[Bridge入口](../../../README.md) / [API別一覧](../../README.md)

## 共通するAPI・接続先

- `document.import_docx_file/import_docx/propose`

本体内の接続先を示す。プラグインから利用できる範囲は[現行SDKの境界](../../../shared/plugin-boundary.md)と各案の分類を参照。スラッシュや * はAPI名の略記であり、その文字列をそのまま呼ぶ指定ではない。

## この系統の案

| ID・案 | 分類 | 主API |
| --- | --- | --- |
| [B122 DOCX修正の受入れコース](B122.md) | C | [DOCX取込み](README.md) |
| [B127 取込み時の変換確認票](B127.md) | C | [DOCX取込み](README.md) |

共通の実装パターン: [T06](../../../patterns/T06.md) / [T11](../../../patterns/T11.md)。

## 既存機能の定義

<a id="f36"></a>

### F36 DOCX取込み、原稿との差分提案・著者適用

`document.import_docx_file/import_docx/propose`。Wordの全編集履歴・注釈の完全往復変換とは限らない。

確認先: [ai.rs](../../../../crates/novel-core/src/ai.rs) / [renderer.tsx](../../../../apps/desktop/src/renderer.tsx)
