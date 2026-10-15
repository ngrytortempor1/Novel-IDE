# 追加候補・設計の参考

[流用の入口](README.md)

| 対象 | 扱い | 使える部分 | 導入・追加の範囲 |
| --- | --- | --- | --- |
| jsdiff [S32] | 追加OSS候補 | 非表示処理での文字/行差分。必要ならIntl.Segmenter付き単語差分 | 既存Monaco diffで足りない成果物生成だけに限定。[BSD-3-Clauseの条件](https://raw.githubusercontent.com/kpdecker/jsdiff/master/LICENSE)を維持。まず採用版と計算量上限を決める。 |
| JSON Canvas [S27] | 公開形式・adapter候補 | ノード、辺、色、グループを交換する形式 | 既存ボードの入出力を追加。独自の知識境界や伏線は別の補助属性/目録が必要。[MITの条件](https://raw.githubusercontent.com/obsidianmd/jsoncanvas/main/LICENSE)を確認。JSON Canvasは描画エンジンではない。 |
| W3C Web Annotation [S29] | 公開データモデル候補 | TextQuoteSelector/TextPositionSelector等で対象範囲を表す | 注釈の交換層を追加。版が違う本文への位置復元はNovel-IDE側で検証する。 |
| LangGraph [S24] [S25] | 今回は設計を参考にする | 永続化、中断・入力待ち、短期状態と長期記憶の分離 | 現行Coreにある機構で実現を優先。LangGraph導入自体を目的にしない。 |
| Scrivener / Aeon / Plottr / Novlr / Notion / Word / VS Code | 公開された振舞いの参考 | 束ね読み、物語順、シリーズ設定、習慣、集計、差分、作業プロファイル | UIや動作の先行例として参照。商用製品のコードを流用できると扱わない。Obsidianのヘルプも製品コードの利用許諾ではない。 |

[S24]: https://docs.langchain.com/oss/python/langgraph/persistence "LangGraph / Persistence"
[S25]: https://docs.langchain.com/oss/python/langgraph/interrupts "LangGraph / Interrupts"
[S27]: https://raw.githubusercontent.com/obsidianmd/jsoncanvas/main/spec/1.0.md "JSON Canvas / Specification 1.0"
[S29]: https://www.w3.org/TR/annotation-model/ "W3C / Web Annotation Data Model"
[S32]: https://github.com/kpdecker/jsdiff "jsdiff"
