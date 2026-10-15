# 読み上げ・発音辞書

[Bridge入口](../../README.md) / [API別一覧](../README.md)

## 共通するAPI・接続先

- `speech.voices/status/play/pause/resume/stop/previous/next`
- `speech.dictionary.get/set`

本体内の接続先を示す。プラグインから利用できる範囲は[現行SDKの境界](../../shared/plugin-boundary.md)と各案の分類を参照。スラッシュや * はAPI名の略記であり、その文字列をそのまま呼ぶ指定ではない。

## この系統の案

| ID・案 | 分類 | 主API |
| --- | --- | --- |
| [B025 会話の人物別聴き比べ](B025.md) | P+ | [読み上げ・発音辞書](README.md) |
| [B071 読みながら付ける音声注釈](B071.md) | C | [読み上げ・発音辞書](README.md) |
| [B072 改稿前後の聴き比べ](B072.md) | C | [読み上げ・発音辞書](README.md) |
| [B073 固有名詞の発音確認ツアー](B073.md) | P+ | [読み上げ・発音辞書](README.md) |
| [B074 ルビ・表記・音の三面確認](B074.md) | C | [読み上げ・発音辞書](README.md) |
| [B075 会話と地の文の聴読コース](B075.md) | P+ | [読み上げ・発音辞書](README.md) |
| [B076 章のつなぎ目だけを再生](B076.md) | P+ | [読み上げ・発音辞書](README.md) |
| [B077 読みにくさ候補の聴読リスト](B077.md) | P+ | [読み上げ・発音辞書](README.md) |
| [B078 音声確認済みの版管理](B078.md) | C | [読み上げ・発音辞書](README.md) |
| [B079 発音辞書変更の影響試聴](B079.md) | P+ | [読み上げ・発音辞書](README.md) |
| [B080 投稿先別の音読最終点検](B080.md) | P+ | [読み上げ・発音辞書](README.md) |

共有するSDK対応候補: [R01](../../sdk/R01.md) / [R02](../../sdk/R02.md) / [R03](../../sdk/R03.md) / [R04](../../sdk/R04.md) / [R06](../../sdk/R06.md) / [R07](../../sdk/R07.md) / [R08](../../sdk/R08.md)。すべての案が全能力を要するわけではなく、必要分は各案に記す。

共通の実装パターン: [T07](../../patterns/T07.md)。

## 既存機能の定義

<a id="f23"></a>

### F23 OS音声の読み上げ、ルビ・発音辞書・原文位置対応

`speech.*` / `speech.dictionary.get/set`。現行Windows経路はSystem.Speech。音声は導入済みのOS音声に依存。

確認先: [speech.ts](../../../apps/desktop/src/speech.ts) / [speech-text.ts](../../../apps/desktop/src/speech-text.ts)
