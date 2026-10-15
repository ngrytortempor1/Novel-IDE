# 作業画面・移動

[Bridge入口](../../README.md) / [API別一覧](../README.md)

## 共通するAPI・接続先

- `信頼されたrendererの原稿オープン・タブ/ペイン・表示設定`

本体内の接続先を示す。プラグインから利用できる範囲は[現行SDKの境界](../../shared/plugin-boundary.md)と各案の分類を参照。スラッシュや * はAPI名の略記であり、その文字列をそのまま呼ぶ指定ではない。

## この系統の案

| ID・案 | 分類 | 主API |
| --- | --- | --- |
| [B001 今日の執筆机](B001.md) | C | [作業画面・移動](README.md) |
| [B002 中断箇所への復帰パック](B002.md) | C | [作業画面・移動](README.md) |
| [B003 一場面の作業セット](B003.md) | C | [作業画面・移動](README.md) |
| [B006 構成と本文の往復履歴](B006.md) | C | [作業画面・移動](README.md) |
| [B007 関連文書の作業机を保存](B007.md) | C | [作業画面・移動](README.md) |
| [B009 選択文からの整理メニュー](B009.md) | C | [作業画面・移動](README.md) |
| [B010 工程に合わせた画面切替](B010.md) | C | [作業画面・移動](README.md) |
| [B106 複数作品の作業切替支援](B106.md) | C | [作業画面・移動](README.md) |
| [B109 休止後の助走コース](B109.md) | P+ | [作業画面・移動](README.md) |
| [B146 視覚と音声を合わせた作業設定](B146.md) | C | [作業画面・移動](README.md) |

共有するSDK対応候補: [R01](../../sdk/R01.md) / [R02](../../sdk/R02.md) / [R03](../../sdk/R03.md) / [R05](../../sdk/R05.md)。すべての案が全能力を要するわけではなく、必要分は各案に記す。

共通の実装パターン: [T01](../../patterns/T01.md)。

## 既存機能の定義

<a id="f03"></a>

### F03 タブ・分割ペイン・アウトライン・クイック移動

原稿や設定を開く既存導線。統合画面の移動先として利用できる。

確認先: [renderer.tsx](../../../apps/desktop/src/renderer.tsx) / [document-outline.tsx](../../../apps/desktop/src/document-outline.tsx)

<a id="f43"></a>

### F43 テーマ・文字表示・集中モード・レイアウトの保持

執筆の見え方を切り替える土台。機能別作業プロファイルは追加案。

確認先: [workbench-settings.ts](../../../apps/desktop/src/workbench-settings.ts) / [renderer.tsx](../../../apps/desktop/src/renderer.tsx)
