# バックアップ・復元

[Bridge入口](../../../README.md) / [API別一覧](../../README.md)

## 共通するAPI・接続先

- `recovery.list/read/write/remove`
- `backup.create/restore_file/restore`

本体内の接続先を示す。プラグインから利用できる範囲は[現行SDKの境界](../../../shared/plugin-boundary.md)と各案の分類を参照。スラッシュや * はAPI名の略記であり、その文字列をそのまま呼ぶ指定ではない。

## この系統の案

| ID・案 | 分類 | 主API |
| --- | --- | --- |
| [B050 シリーズ引継ぎパック](B050.md) | C | [バックアップ・復元](README.md) |
| [B098 作品状態を添えたバックアップ名](B098.md) | C | [バックアップ・復元](README.md) |
| [B125 復旧後のリンク点検コース](B125.md) | C | [バックアップ・復元](README.md) |
| [B126 部分復元の前後比較](B126.md) | C | [バックアップ・復元](README.md) |
| [B128 バックアップの復元予行](B128.md) | C | [バックアップ・復元](README.md) |

共通の実装パターン: [T04](../../../patterns/T04.md) / [T06](../../../patterns/T06.md)。

## 既存機能の定義

<a id="f05"></a>

### F05 未保存原稿の復旧、競合差分、再読込・別名退避

`recovery.list/read/write/remove`。復旧と上書きの判断を支える。

確認先: [recovery.rs](../../../../crates/novel-core/src/recovery.rs) / [renderer.tsx](../../../../apps/desktop/src/renderer.tsx)

<a id="f07"></a>

### F07 ZIPバックアップ、ファイル単位・全体の復元

`backup.create/restore_file/restore`。端末固有の調整値まで作品データと同一扱いにしない。

確認先: [backup.rs](../../../../crates/novel-core/src/backup.rs)
