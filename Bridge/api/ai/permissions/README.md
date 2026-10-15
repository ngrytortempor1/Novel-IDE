# AIの接続・許可範囲

[Bridge入口](../../../README.md) / [API別一覧](../../README.md)

## 共通するAPI・接続先

- `ai.grant/revoke/proposals/apply/reject`
- `Main側のAI接続・認証・送信範囲管理`

本体内の接続先を示す。プラグインから利用できる範囲は[現行SDKの境界](../../../shared/plugin-boundary.md)と各案の分類を参照。スラッシュや * はAPI名の略記であり、その文字列をそのまま呼ぶ指定ではない。

## この系統の案

| ID・案 | 分類 | 主API |
| --- | --- | --- |
| [B020 外部資料を渡す範囲の選択](B020.md) | C | [AIの接続・許可範囲](README.md) |
| [B090 接続先を変えても続く作業票](B090.md) | C | [AIの接続・許可範囲](README.md) |

共通の実装パターン: [T08](../../../patterns/T08.md) / [T09](../../../patterns/T09.md)。

## 既存機能の定義

<a id="f26"></a>

### F26 AIのモード・読取権限、差分提案、著者による適用

`ai.grant/revoke/proposals/apply/reject`。提案の版・内容を検証して適用する。

確認先: [author-policy.ts](../../../../services/pi-host/author-policy.ts) / [ai.rs](../../../../crates/novel-core/src/ai.rs)

<a id="f33"></a>

### F33 ChatGPT等のAI接続、認証・モデル/接続先設定

接続設定を持つ。対応先・利用可能なモデル・費用は接続方法と契約次第。

確認先: [chatgpt-connector.ts](../../../../apps/desktop/src/chatgpt-connector.ts) / [chatgpt-auth.ts](../../../../apps/desktop/src/chatgpt-auth.ts)

<a id="f44"></a>

### F44 権限・パス境界、秘密の分離、通常操作のAI非依存

外部資料、AI送信範囲、プラグイン境界を守って組み合わせる前提。

確認先: [path-security.ts](../../../../apps/desktop/src/path-security.ts) / [author-policy.ts](../../../../services/pi-host/author-policy.ts)
