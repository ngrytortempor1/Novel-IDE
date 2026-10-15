# Dovel IDE Bridge実装の再開引き継ぎ

**後続の停止記録あり:** 利用者の指定でB001の実装と文書整理を区切りに停止した。最新の対象はB001–B065で、再開指示後はB002から。[B001の停止記録](bridge-b001-pause-2026-10-15.md) を優先し、この資料のB133から再開する指示やmainの記述は過去の履歴として扱う。

2026-10-15保存。応答ストリーム切断とリクエスト処理エラーで会話が止まるため、次のチャットから現在の作業コピーを引き継ぐ。Ver2.0の実装は途中で、アプリの版は **1.3.1**。Bridge追加分のビルド・型検査・テストは、利用者の指定に従い全実装後まで実行していない。

## 再開後の追記

引き継ぎ保存後、Bridge実装を再開した。B136の `resetAt` による古いnative計測の拒否と、Readerのpidを確認する終了判定を実装した。beforeunloadで終了が保留された資料は要求1・確認0として記録し、Core索引取得は失敗時の時間も記録する。

`tests/reclamation-metrics.test.mjs` を新規追加し、取材再開E2Eへ合成記事・Reader表示終了・ブラウザ再取得・本文やURLの混入拒否の照合を追加した。ソースを整形したが、テスト・ビルド・型検査は引き続き未実行。B136の台帳は実装中へ更新し、検証済みにはしていない。以下の初回保存時の未修正リストより、この追記と現在のソースを優先する。

次はB133の工程参照と資源保護の接続。`ResearchBrowser.setTaskReferences` は存在するが、Mainや画面から呼ぶ経路はまだ見つかっていない。工程の状態・作品の所有者・資料の世代を確認してpinへつなぎ、Reader/クリップの再取得できる表示cacheも対象にする必要がある。未確認の取込候補と編集フォームのpinを弱めない。

## 作業場所と依頼

作業先は **`C:\Users\fumih\Documents\Codex\Dovel-IDE`**、ブランチは `main`。確認時のHEADは `956e753633122e1003e0728db798b2498b78c54d`。

会話の環境表示は `C:\Users\fumih\Documents\小説` になっているが、その下の `Dovel-IDE` は別の古い作業コピーで、HEADは `6e756041ca29c103b075292160948ba1df694973`。以降の作業では必ず上記Codex配下へ移動する。新しい実装は未コミットなので、GitHubからclone/pullするだけでは復元できない。

継続する依頼は次のとおり。

> Bridge/README.mdを段階的に実装し、すべて実装し終えたタイミングでコマンドラインでテストする。Computer Useスキルは使用しない。すべて実装・テストが終わったらVer2.0正式版に更新し、アップデートノートを書く。

対象はB001–B150、共通SDK R01–R09、共通パターンT01–T12。カタログや共通保存機構だけで各案を完成扱いにしない。本体と画面の接続、権限、保存・復旧まで含めて確認する。完了前の版番号更新は行わない。

利用者の「配布はしません」という指定を踏まえ、公開配布の準備や発行者・サポート窓口の確認を再開条件にしない。その後の非公開GitHub保存・ChatGPT認証実装の履歴は既存の `HANDOFF.md` と `latest.md` にある。旧1.0時点の「正式AI認証保留」を現在の機能状態へ戻さない。今回の引き継ぎ保存は新規push・Release・公開の指示ではない。

親の `C:\Users\fumih\Documents\Codex\AGENTS.md` に従い、別の指示がなければ直接作業し、サブエージェントや外部AIへ委任しない。既存の変更を取り消さない。

## 最初に読む資料

1. [Bridge入口](../../../Bridge/README.md)、[実装記録](../../../Bridge/implementation/README.md)、[全項目の台帳](../../../Bridge/implementation/progress.json)。
2. [本体と共通機構の実装記録](../bridge-implementation.md)。
3. 対象のB番号の正本と、その親README。[実装順序](../../../Bridge/roadmap.md)、[共通制約](../../../Bridge/shared/invariants.md)、[SDK](../../../Bridge/sdk/README.md)、[共通パターン](../../../Bridge/patterns/README.md)は必要な範囲を読む。

引き継ぎ前の[作業コピー一覧と主要ファイルのSHA-256](../../../docs/handoff/restart-2026-10-15-bridge-workspace.json)を保存した。314件の変更・未追跡ファイルを記録している。これは変更内容のバックアップや検証結果ではなく、引き継ぎ文書を書き込む前の一覧。ファイルごとに順に取得したため、その後の変更は再確認する。保存中にも `docs/bridge-implementation.md` と `Bridge/implementation/README.md` が別経路で更新され、B055の接続記録が追記された。この2ファイルのsnapshot内hashは追記前のもの。

```powershell
Set-Location -LiteralPath 'C:\Users\fumih\Documents\Codex\Dovel-IDE'
Get-Content -LiteralPath '..\AGENTS.md'
git status --short
git log -5 --oneline
Get-Content -LiteralPath '.\Bridge\implementation\README.md'
```

## 初回保存時の実装状態

保存時の台帳はB案150件のうち実装中12件、pending138件、検証済み0件。Rは9件ともpending、TはT12だけ実装中で残り11件はpending。台帳はソースより更新が遅れており、特にB136と文書削除の追加が未反映。pendingをすべて未着手と断定せず、コードと照合する。

以下はすべて**実装中・未検証**。

| 対象 | 作業コピーにある変更と残り |
| --- | --- |
| B131 / T12 | 保存・工程更新・表示終了をきっかけに少量整理。入力、IME、未保存、pinを再照合し、最大2資源・開始予算8msで処理する。実際の破棄時間を8msに強制する保証ではない。 |
| B132 / B140 | 完全で新しいnativeメモリ計測とスクロール速度に応じた通読の先読み・取得並列数・保存済み範囲cache。2,048範囲超の軽量一覧と原文位置への復帰。 |
| B129 / B138 | 成果物と注釈・固定版の参照を版付きsidecarへ保存し、未解決参照と未終了工程の成果物を期限切れGCから保護。成果物画面は1ページだけ保持し、保存後に出典を再照合。すべての注釈・指摘からの移動経路は接続監査が必要。 |
| B137 | 引用を保存し、再開票を保存・照合してから資料タブの終了を確認。部分保存後の再送、入力フォームの保護、再起動後の引用確認と同じURLへの再開。AIや工程を自動再実行しない。 |
| B135 | 4GiB保護時のnonce付き退避要求、既存復旧記録への同一内容再送、本文を複製しない作業再開票。復旧原稿・工程・未適用提案を著者が確認する画面。通常のメモリ保護やCASを緩めない。 |
| B026 / B039 / B060 / B095 / B097 | 固定版の周辺情報とシリーズ参照実体の保存、当時と現在の記録比較、復元前点検、選択した原稿の再確認作業。専用の開示位置分析や通常ボード変更の理由記録等は残る。 |
| Rの共通基盤 | `bridge-runtime.ts`、Core `bridge.rs`、`packages/bridge/src/catalog.json` が存在。保存・一覧のCore/Main入口と、プラグインのgrant・所有者・開示範囲付きhost接続は分けて監査する。全R実装済みではない。 |
| B055周辺 | `node_deletion.rs`、`node-deletion-panel.tsx`、preview APIと専用検査定義。更新された実装記録では通常削除の依存点検・明示IDによる代替先・本文差分・版照合・専用journalでの中断復旧・再送防止・再確認作業まで接続済みとしている。大きい作品を分割して点検する経路と最終監査が残る。未検証で、台帳はまだpending。 |

`main.ts` / `services/pi-host/host.ts` の途中指示処理、`pi-instructions.test.mjs` / `report-instructions.spec.ts`、既存の品質画像・JSON、Bridge資料・`EXmemory.md` は元からある変更を含む。一括で取り消したり、今回分としてまとめてcommitしたりしない。途中で別経路から現れたソースもあり、編集直前に現在の内容を読み直す。

## 初回保存時の中断地点 B136の計測

直近は[解放の効果を作業単位で測るB136](../../../Bridge/api/runtime/B136.md)を追加していた。台帳のB136はまだpending・実装先空欄で、実装記録への追記と専用テスト定義も残っている。

### 追加済みのソース

- `apps/desktop/src/reclamation-metrics.ts` にMain側 `ReclamationLedger` とRenderer側 `RendererReclamationQueue`。厳密なschema、接続世代、上限付き履歴を持ち、本文・URL・生の例外を収集しない。Rendererの報告は保存済み通読範囲に限定する。
- MainのMemoryGuardからnativeプロセス計測を受け、整理の前と完了後1秒・5秒・15秒の完全な観測を関連付ける。許容する観測遅延は各5秒、直前の観測も最大5秒。1つの観測を複数の後続時点へ重複利用しない。欠測を0byteと扱わない。
- `text-cache.ts` と `continuous-manuscript.tsx` で参照を外した件数、保持推定量、再取得時間を記録。取得開始時の接続世代を固定する。
- `research-browser.ts` でwebContentsのdestroyedとReader子プロセスのclose、再取得の時間を記録。URL等の照合hashは局所の上限付き記憶に留め、計測結果へ含めない。
- `main.ts` の `resources.reclamation.status/report`、Core索引整理・索引読取り、ブラウザの計測hook。Core接続の終了で計測世代を更新する。
- `renderer.tsx` から低優先で小分け送信し、`reclamation-panel.tsx` を端末設定へ接続。破棄確認、RSSの推移、プロセス別の値、再取得時間を表示する。`scripts/build.mjs` に計測モジュールのbundle対象を追加。

保持参照の破棄確認と、OSへメモリが返ったことは区別する。RSSの差には他の作業やGCも含まれる。再取得と直前の整理の関連付けも時間上の対応で、因果関係の証明ではない。この観測だけで自動設定を変更しない。

### 初回保存時に残っていた箇所

1. `ReclamationLedger.reset()` が `lastFrame` を初期化するだけなので、reset前の時刻を持つ遅延sampleが新しい世代に入り得る。reset時刻を保持し、それ以前のnative観測を除外する。前回この修正のpatchは文脈不一致で失敗し、追加されていない。
2. Readerの `worker.on("close")` は現在、一律に `confirmed: 1` として再取得用記憶を更新している。spawn失敗で `worker.pid` がない場合まで実在したプロセスの破棄確認としないよう修正する。取得失敗の記録と後片付けは維持する。
3. `tests/reclamation-metrics.test.mjs` を追加する。現在このファイルは存在しない。完全/不完全/古い観測、同じ観測の重複利用禁止、resetをまたぐ遅延、Rendererの権限、schema外の本文やURL拒否、履歴上限、順不同の到着、queue失敗と世代変更、TextCacheの実際の破棄と再取得を対象にする。**まだ実行しない。**
4. `tests/e2e/bridge-research-resume.spec.ts` のloopback資料をReaderで読める合成記事へ拡充する。再開2回目にReader表示と資料表示への復帰を通し、browser/readerの破棄確認と再取得記録、URL・本文が計測へ混入しないことを確認する定義を追加する。現在の定義にはこれらのB136照合はない。
5. B136の実装先と状態を台帳・実装記録へ反映する。`verified: false` と検証証拠なしを維持する。

## 後で実行するテスト

全実装前は、テスト定義の追加とソース整形までに留める。Bridge作業中のPrettier/rustfmt実行は検証成功の証拠ではない。1.3.1以前の合格記録を、現在の未コミット変更の合格へ流用しない。

作業コピーにある主な専用定義は次のとおり。これらのBridge追加分は未実行。

- `tests/boundary-maintenance.test.mjs`、`tests/reading-policy.test.mjs`
- `tests/test_bridge_retention.py`
- `tests/test_bridge_research_resume.py`、`tests/e2e/bridge-research-resume.spec.ts`
- `tests/test_bridge_memory_resume.py`、`tests/e2e/bridge-memory-resume.spec.ts`
- `tests/test_bridge_node_deletion.py`、`tests/e2e/bridge-node-deletion.spec.ts`
- `milestone_context.rs` / `bridge.rs` のRust検査定義と、変更した `tests/e2e/report.spec.ts` 等

メモリ再開のE2Eは計測値注入による保護経路の検査定義で、実RSS4GiB到達の実測とは区別する。検査は人工の作品と設定を隔離して行い、利用者の実原稿を使わない。

全案の実装と接続監査後に、実際のpackage scripts・build出力と照合して、CLIから型検査、ビルド、Rust/clippy、Core Python、Node、Playwrightを実行する。`npm test` は現状RustとPythonのみを呼ぶので、追加した `.test.mjs` とE2Eを別途実行対象に含める。コマンド、結果、失敗修正の証拠を保存し、合格後に2.0.0の版情報・手元の成果物・アップデートノートを更新する。

## この引き継ぎ保存の範囲

実装ファイルや既存成果物は変更せず、この再開資料、作業コピー一覧、`HANDOFF.md` と `docs/handoff/latest.md` の入口を保存した。アプリをビルド・起動したり、テスト・commit・push・Releaseを実行したりしていない。会話で報告された切断エラーの原因は特定していない。

## 次のチャットへ渡す依頼文

```text
C:\Users\fumih\Documents\Codex\Dovel-IDE\docs\handoff\restart-2026-10-15-bridge.md を読んで引き継いでください。
実際の作業先は C:\Users\fumih\Documents\Codex\Dovel-IDE です。Documents\小説 配下の古いコピーを使わないでください。
未コミット・未追跡の実装を保持し、まずB136の中断地点と台帳との差を確認してから、Bridgeの全案を段階実装してください。
テストは全実装後にコマンドラインから実行し、Computer Useや委任は使わないでください。
全実装と検証が終わったらVer2.0正式版とアップデートノートを作成してください。公開配布はしません。
```
