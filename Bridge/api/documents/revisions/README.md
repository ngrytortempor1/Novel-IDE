# 固定版・履歴・比較

[Bridge入口](../../../README.md) / [API別一覧](../../README.md)

## 共通するAPI・接続先

- `milestone.create/list/read/restore`
- `history.list/read/restore`
- `git.init/status/commit`

本体内の接続先を示す。プラグインから利用できる範囲は[現行SDKの境界](../../../shared/plugin-boundary.md)と各案の分類を参照。スラッシュや * はAPI名の略記であり、その文字列をそのまま呼ぶ指定ではない。

## この系統の案

| ID・案 | 分類 | 主API |
| --- | --- | --- |
| [B026 人物関係の前後比較](B026.md) | C | [固定版・履歴・比較](README.md) |
| [B039 再配置前後の開示差分](B039.md) | C | [固定版・履歴・比較](README.md) |
| [B060 構成の決定理由ログ](B060.md) | C | [固定版・履歴・比較](README.md) |
| [B067 改稿前後の根拠付き比較票](B067.md) | P+ | [固定版・履歴・比較](README.md) |
| [B092 改稿実験の開始・終了セット](B092.md) | P+ | [固定版・履歴・比較](README.md) |
| [B094 決定ごとの履歴の目次](B094.md) | P+ | [固定版・履歴・比較](README.md) |
| [B095 固定版間の設定と原稿の照合](B095.md) | C | [固定版・履歴・比較](README.md) |
| [B097 復元する前の影響点検](B097.md) | C | [固定版・履歴・比較](README.md) |
| [B108 小さな完成の記録](B108.md) | C | [固定版・履歴・比較](README.md) |

共有するSDK対応候補: [R01](../../../sdk/R01.md) / [R02](../../../sdk/R02.md) / [R03](../../../sdk/R03.md) / [R04](../../../sdk/R04.md) / [R05](../../../sdk/R05.md) / [R06](../../../sdk/R06.md)。すべての案が全能力を要するわけではなく、必要分は各案に記す。

共通の実装パターン: [T06](../../../patterns/T06.md)。

## 既存機能の定義

<a id="f06"></a>

### F06 自動履歴、名前付き固定版、比較・復元

`history.list/read/restore` と `milestone.create/list/read/restore`。保持条件は別管理。

確認先: [milestones.rs](../../../../crates/novel-core/src/milestones.rs) / [storage.rs](../../../../crates/novel-core/src/storage.rs)

<a id="f37"></a>

### F37 任意利用のローカルGit初期化・状態・コミット

`git.init/status/commit`。リモート同期やGitブランチUIを既存として数えない。

確認先: [git.rs](../../../../crates/novel-core/src/git.rs)
