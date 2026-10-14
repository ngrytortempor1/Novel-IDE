# Novel IDE 0.4.1 → 1.0 引き継ぎ

2026-10-14追記: この候補の版は1.2.0。更新機能、長編ハーネス、自動会話圧縮、日本語の点検・ルビ・縦書きとコード分離を追加した。[操作・設計・検証範囲とGitHub掲載方針](docs/release-1.2.md)。利用者の依頼で専用ブランチ・ドラフトPR・検証版Releaseへ掲載する。作業元は0.4.1時点のecf00a4で、mainに進んだ1.1.0のChatGPT認証・後続修正との統合は未完了。以下は過去の引き継ぎ記録であり、現在のmainやこの候補の検証結果とは区別する。

2026-10-11（日本時間）。開発・配信先は [ngrytortempor1/Dovel-IDE](https://github.com/ngrytortempor1/Dovel-IDE)、作業ブランチは `main`。検証版は [v0.4.1 Release](https://github.com/ngrytortempor1/Dovel-IDE/releases/tag/v0.4.1)。非公開リポジトリなのでアクセス権のあるGitHubアカウントを使う。

## 現在の停止理由と担当

| 項目 | 状態 | この環境で進められること | 別環境・担当者に必要なこと |
|---|---|---|---|
| CIの失敗 | 初回GitHub CIでLinuxの `npm test`、Windowsの `npm run test:windows` が失敗 | テスト/実装の調査・修正、GitHub Actions実行。GitHubへの既存接続と書込み権限あり | CI全文ログはクラウドのログ配信ホストから403で取得できない。ブラウザか通常の開発PCから失敗ログを取得 |
| Windows 11実機 | 未確認 | Windowsビルド、Wine試験、GitHubホストWindowsで自動検査 | Microsoft IME、DPAPI、インストール/再導入/削除、強制終了、NTFS junctionを実Windows 11で確認 |
| 出力・支援技術・性能 | Word/スクリーンリーダー/基準機未確認 | OpenXML、LibreOffice、Linux画面・性能検査 | Word、NVDA/Narrator、基準PCで確認。基準PCのCPU/RAM/SSD/DPIを記録 |
| 正式AI認証 | 利用者の指定で保留 | mock/ループバック模擬モデル、Pi制限・権限・差分承認検査 | 保留解除の明示、公式SIWC資格/利用条件、許可された実接続での確認 |
| 商用配布 | 未確定 | 依存/ライセンス調査、対応ソース収集、配布スクリプト改善 | 発行者・製品ライセンス・価格/サポート・署名資格・更新配信先の決定、権利確認 |

**CI失敗は「サンドボックス外だから直せない」と確定したものではない。調査・修正する開発タスクとして残る。** また、要件 §4.7 は正式認証の可否でエディタ本体の開発を止めない設計を求める。認証保留は継続し、オフライン機能の改善は進めてよい。正式AIを含む全要件達成と、AIを保留したエディタのリリース範囲を混同しない。

## 最初に行う順序

1. [CIと開発環境](docs/handoff/ci-and-development.md) に従って失敗ログを取得し、原因を確認・修正する。理由不明のskipや閾値緩和で合格にしない。
2. [Windows 11確認表](docs/handoff/windows11-acceptance.md) を使い、捨ててもよい専用プロファイルと作品で実機確認する。
3. [認証と商用配布](docs/handoff/auth-and-distribution.md) の担当者依存項目を埋める。認証の保留を勝手に解除しない。
4. [結果テンプレート](docs/handoff/results-template.json) をコピーし、各項目を `passed / failed / blocked / not_run` と証拠で記録する。未実施を合格にしない。
5. ソース変更後に適切な回帰検査と配布版の検査を実施し、新しい版・ハッシュを作る。既存0.4.1のタグ/配布物を別内容に差し替えない。

## 保持すべき状態と仕様

- Electron 44.7.0 / React 19.2 / Monaco 0.55.1、Node 24、Rust stable。Core APIは1.0、アプリ版は0.4.1で別の番号。
- 原稿はUTF-8 Markdown。原子保存、CAS競合検査、履歴、未保存復旧、Undo/IMEを保持する。
- 原稿変更はレビュー後の明示承認で適用。PiとPluginには任意shell/直接保存を許可しない。執筆と保守の会話・権限を分離する。
- アプリ配下のRSS合計を1秒間隔で監視。4GiBで入力停止→原因ログのfsync→整理、3.5GiB以下の完全な計測2回で再開。OSによる瞬間的な割当上限ではない。
- Linux変換監視は通常のプロセスグループが対象。意図的な別sessionへのdetachを封じた保証はない。
- GitHubログイン/配信接続と、アプリの正式モデル認証は別。今回GitHub配信で新たな認証フローは実行していない。

## ソース・配布物の識別

- EXE: `Novel-IDE-0.4.1-windows-x64-Setup.exe`、226,411,221 bytes、未署名。
- EXE SHA-256: `70ae6b63a01741553dcae29e53ed59b30eda340672827413ac47a378e884bf18`。
- 元ビルドソース: `1a62c31994be457fef000ea1e30fe0030b0a0971`。
- Git LFS移行後の同等ソース: `3c97944510f23977fb1f3517208ff16b172ff6ae`。
- 0.4.1 Release対象: `d7b203bbbf95030054be5e8646e1659c3a45ee00`。mainにはその後の配信・引き継ぎ記録を追加している。
- [移行前後のcommit対応](docs/quality/github-lfs-commit-map.csv)、[配信と再取得の照合](docs/quality/github-delivery-0.4.1.json)。
- 大きな変換ツール/フォントはGit LFS。元の `/workspace/novel-ide` からforce pushしない。クラウドのGitHub連携用作業コピーは `/workspace/novel-ide-github-0.4.1` のmain。
- `release-assets/0.4.1` は検証済み配布物をGitHub Actionsから添付するためのブランチ。開発用mainへマージしない。

## 検証の根拠

[第5段階](docs/quality/iteration-5.json): Linux配布GUI64件、配布Core寿命管理6件、Linux Rust17件、Python82件＋任意LibreOffice1件、WineのWindows Core71件、配布内Pi/WASM2件。これらは過去の指定環境・ソースでの結果である。

[初回CI](https://github.com/ngrytortempor1/Dovel-IDE/actions/runs/38122252838): Linuxは `npm test` で失敗。GitHubホストWindowsはbuild/typecheck/clippy/npm test/platform/runtime/self-care/memoryで成功し、`test:windows` で失敗。後続GUI・packageは未実行。WineとGitHubホストWindowsの結果を、Windows 11実機の受け入れとして扱わない。

この資料は引き継ぎ準備の完了であり、製品1.0の完成報告ではない。全体の対応表は [coverage](docs/coverage.md)、要件原文は [requirements](docs/requirements.md)、残ゲートは [release-1.0](docs/release-1.0.md)。
