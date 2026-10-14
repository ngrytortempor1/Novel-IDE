# Novel-IDE向けの初回ハードウェア最適化設計

## 調査チェックリスト

- [x] 1. 対象のStrataを特定し、公式の初回設定・校正処理と公開コードを確認する。
- [x] 2. Novel-IDEの現行バージョン、設定・計測・資源管理・処理の固定値を確認する。
- [x] 3. ハードウェア検出・性能計測に使うAPIと測定上の制約を確認する。
- [x] 4. Novel-IDE用の検出→計測→候補比較→設定生成→検証→再調整を設計する。
- [x] 5. 設定schema、接続先、例、導入順、受入条件を具体化する。
- [x] 6. 出典と依頼の充足、計算・記述の整合、変更範囲を最終確認する。

調査日: 2026-10-14（Asia/Tokyo）。この調査では `Strata.md` のみ編集する。コード、依存、端末・アプリの実設定は変更しない。設計例の数値は校正前の仮案であり、実際の最適化結果と区別する。

## 対象と成果物

ユーザーの説明と一致する、ローカル推論の [Niko1221/Strata](https://github.com/Niko1221/Strata) を調査対象とする。ハードウェアの特徴から初期候補を作り、その端末で計測して設定を確定するプロセスを、Novel-IDEの執筆・資料・検索・変換・Piの資源管理へ適用する。Strataの推論エンジンそのものを組み込む依頼とは扱わない。

**結論:** 起動を長いベンチマークで止めず、初回は機種情報から保守的な設定を作る。落ち着いた時に短い合成テストで候補を比較し、執筆の応答性とメモリに効果のある項目だけ確定する。以後は保存した設定を使い、電源状態・負荷・更新で必要な部分を再調整する。これは「その条件で試した候補の中で良かった設定」であり、数学的な大域最適を保証するものではない。

## 1. Strataで確認した初回設定・校正プロセス

調査したcommitは `296b59d2f73c8f04a805df29c2fa97655adace78`。GitHub APIで取得し、固定した [setup.py](https://github.com/Niko1221/Strata/blob/296b59d2f73c8f04a805df29c2fa97655adace78/setup.py) と [tools/calibrate.py](https://github.com/Niko1221/Strata/blob/296b59d2f73c8f04a805df29c2fa97655adace78/tools/calibrate.py) を読んだ。検索で出たforkの古い説明は採用しない。

### 実装から得られる流れ

1. **機種を検出する。** setupはCPU・RAM・GPU/VRAM・対応backendを調べ、初期のモデル・context・worker候補を選ぶ。ハイブリッドCPUのP/Eコアも考慮する。
2. **既定値を基準にする。** 校正では前の校正値を残したまま比較せず、対象の既定値を復元して試す。
3. **warm-up後に候補を反復計測する。** PCIe配分とdraft閾値は同じengineで候補順を入れ替えて3周し、中央値で選ぶ。既定値と候補の再比較も行う。
4. **起動条件が変わる項目は別計測する。** worker数とexpert cache候補はengineを再起動して測る。少ないworkerも候補に含める。
5. **十分な改善だけ保存する。** `pick` は中央値のdecode速度が基準より3%を超えて速い候補を採る。起動に失敗した後半候補は除外し、先に得た結果を残す。
6. **適用範囲を持って再利用する。** CPU/GPU/RAMに加え、モデル、context、画像入力を含む `hardware_key` で保存・復元する。

これは主にdecode速度の校正で、prefill全体やデスクトップの入力応答性まで最適化する試験ではない。全項目が同じ反復/交互比較になっているわけでもない。Novel-IDEでは目的と試験を置き換える。[校正の実装](https://github.com/Niko1221/Strata/blob/296b59d2f73c8f04a805df29c2fa97655adace78/tools/calibrate.py)。

### 取り入れるもの・Novel-IDEで変えるもの

| Strataの考え方 | Novel-IDE向けの適用 |
| --- | --- |
| ハードウェアから初期候補を作る | CPU/RAM/描画backend/表示倍率/保存先の計測条件から、軽い設定を仮生成 |
| 実際の処理を候補別に測る | 合成日本語原稿で検索・解析・通読表示・Reader・変換を測る |
| 既定値を基準に再比較する | 現行設定と候補を同じfixture・同じ条件で交互に比較 |
| 微小な差では変更しない | 速度の改善率だけでなく絶対差・ばらつき・入力遅延・メモリを判定 |
| PC＋モデル条件のkeyで保存する | ハードウェア＋アプリ/engine/fixtureの版＋機能別条件でprofileを保存 |
| 再起動が必要な設定を区別する | ElectronのGPU起動設定等は次回起動だけ。通常の実行設定は安全な境界で反映 |

Strataの `write_config` は一時ファイル＋replaceだが、同commitの `save_settings` は直接 `write_text` する。保存まで全て同じ耐障害性だとは扱わず、Novel-IDEでは既存のfsyncを含む原子保存とlast-known-goodを使う。setupの重いモデル準備やOS設定の助言は、執筆アプリの初回処理へ移植しない。

公開コードは [MIT](https://github.com/Niko1221/Strata/blob/296b59d2f73c8f04a805df29c2fa97655adace78/LICENSE)。流用候補は候補比較・warm-up・中央値・失敗候補の扱い。実装時にコードをコピーするならcommit/対象ファイル/変更と告知を記録する。Python環境や推論engineをNovel-IDEへ入れることは初期設計に含めない。

## 2. 現在のNovel-IDEとの対応

今回確認した `package.json` は **1.3.0**、Electron 44.7.0、React 19.2.0、Monaco 0.55.1、Pi 1.1.0。以前のReport.mdにある1.2.2時点の未実装項目を、そのまま現状の欠落として扱わない。

| 現行の仕組み・固定値 | 根拠ファイル | 最適化設計への接続 |
| --- | --- | --- |
| アプリ全体4GiBで保護、3.5GiB以下の再確認で再開 | `memory-guard.ts`、MainとCore監視 | この保護を残し、その手前の通常整理と新規処理受付を調整する |
| 自己点検60秒、Renderer閾値768MiB | `self-care.ts` | ハードウェアprofileとは別にユーザー設定を維持し、早期の資源整理を加える |
| 閉じた文書model/view stateの解放 | `editor-runtime.tsx` | 未保存/IME/Undoの保護と、再生成可能な資源の保持期間を設計する |
| ResourceRegistry/BoundedGateの実装はある | `resource-registry.ts` | 探索時に通常コードからの利用箇所は見つからなかった。全資源を既に管理しているとは数えず、配線を追加する |
| 資料ブラウザ最大3tab、Reader同時1件、5秒、HTML2MiB/30,000要素 | `research-browser.ts`、`research-reader-worker.ts` | 既存上限内の受付/idle整理・解析負荷を調整する。容量や隔離を外さない |
| 出力同時4件、同じ成果物への排他、出力ごとのthread | Core `export.rs` | 各jobの予約量と全体の処理枠を1/2/4から測る。既存4件の上限以内 |
| 通し原稿の仮想化、overscan=1 | `continuous-manuscript.tsx` | 余分に表示する量とcacheを応答性とメモリで比較できる |
| 検索debounce250ms、可視時だけMarkdown preview生成 | `renderer.tsx` | 検索の待ち時間とpreview解析の間引きを独立に調整 |
| 復旧journalの600ms debounce＋1500ms周期 | `renderer.tsx` | 速度のために復旧頻度や保存の耐障害性を自動で下げない |
| Pi全体1実行、idle15秒、authorの予算・context上限 | `main.ts`、`pi-harness.ts`、Host | idle保持だけを候補にし、ハードウェアを理由にGrant/モデル予算を拡大しない |
| webFrame資源cache量、アプリ配下process監視 | `preload.ts`、Main、`memory.rs` | heap・cache・resident/privateを区別した観測へ接続 |
| 開発用の合成原稿/UI benchmark | `scripts/benchmark-ui.mjs` | fixtureと測定方法を参考にするが、起動用校正runnerとは分離する |

開発benchmarkには500場面等のfixtureと `--disable-gpu` が含まれる。過去のWindows検索p95等も、そのデータと条件の結果であり、この端末の通常GPU描画や初回設定の根拠にしない。製品内の計測は使用するbackendと実際のpackaged buildで行う。

## 3. 検出・計測に使うAPI

### 3.1 ハードウェア情報

| 情報 | 使用候補API | 判断の注意点 |
| --- | --- | --- |
| OS/arch/実行runtime | Node `process.platform/arch/versions`、`os.release` | Electron内部のNode/V8と、開発用nodeを別に記録 |
| 使用可能な並列度 | `os.availableParallelism()` | 並列度の推定。`os.cpus().length`をそのままworker数にしない |
| 物理コア/ハイブリッドCPU | Windows `GetLogicalProcessorInformationEx`、`GetSystemCpuSetInformation` | 詳細を取得できなければunknown。OS schedulerに任せ、初期版でP/Eへの固定affinityを行わない |
| 物理RAM/空き/OS制約 | `os.totalmem/freemem`、`process.availableMemory/constrainedMemory`、Windows `GlobalMemoryStatusEx` | constraintの0は未制約/不明であり0byteのRAMではない。Mainだけの制約を全プロセスの枠と取り違えない |
| アプリ全体の制約 | 必要なら既存Windows Job/cgroupの上限を照会 | group全体を覆うことを確認できた上限だけ全体予算に使う |
| GPU描画の実状態 | Electron `app.getGPUFeatureStatus` / `getGPUInfo('basic'/'complete')` | completeの返り値はunknown。型と欠落を検証。GPU名だけで速さを推測しない |
| VRAM予算（必要な場合） | Windows `IDXGIAdapter3::QueryVideoMemoryInfo` 等 | 物理VRAM総量と、そのprocessのbudget/usageは別。初期のエディタ最適化では必須にしない |
| 画面 | `screen.getAllDisplays()` のscaleFactor/size/displayFrequency | refresh/倍率は描画の条件。display IDを端末の永続IDにしない |
| 電源・制限 | `powerMonitor.onBatteryPower`、on-ac/on-battery/suspend/resume、speed-limit-change | thermal stateはmacOS限定API。Windows等で温度が常に取得できるとは仮定しない |
| ストレージ | `fs.statfs`等で空き容量、限定したscratchの読取/原子書込で遅延 | 空き容量は速度ではない。SSD/HDDの表示名だけで決定せず、対象filesystemで測る |

根拠: [Node 22のOS API](https://raw.githubusercontent.com/nodejs/node/v22.19.0/doc/api/os.md)、[processの制約/空き](https://nodejs.org/docs/latest-v22.x/api/process.html)、[libuv並列度](https://docs.libuv.org/en/v1.x/misc.html#c.uv_available_parallelism)、[CPU topology](https://learn.microsoft.com/en-us/windows/win32/api/sysinfoapi/nf-sysinfoapi-getlogicalprocessorinformationex)、[CPU set](https://learn.microsoft.com/en-us/windows/win32/api/processthreadsapi/nf-processthreadsapi-getsystemcpusetinformation)、[RAM API](https://learn.microsoft.com/en-us/windows/win32/api/sysinfoapi/nf-sysinfoapi-globalmemorystatusex)、[VRAM budget](https://learn.microsoft.com/en-us/windows/win32/api/dxgi1_4/nf-dxgi1_4-idxgiadapter3-queryvideomemoryinfo)、[Electron app](https://www.electronjs.org/docs/latest/api/app)、[Display](https://www.electronjs.org/docs/latest/api/structures/display)、[powerMonitor](https://www.electronjs.org/docs/latest/api/power-monitor)、[statfs](https://nodejs.org/docs/latest-v22.x/api/fs.html#fspromisesstatfspath-options)。

### 3.2 アプリ側の測定

Main/Coreはmonotonicな `performance.now()` / `process.hrtime.bigint()` 等で処理時間を測り、Mainのevent-loop delayは `monitorEventLoopDelay({resolution:20})` 等で観測する。histogramの時間単位はnanosecondなのでmsへ変換する。新しいNode 26専用のhistogram機能を、Node 22で使えると仮定しない。[使用版に近いperf_hooks](https://raw.githubusercontent.com/nodejs/node/v22.19.0/doc/api/perf_hooks.md)。

Rendererは `PerformanceObserver` と機能検出したlongtask/event、rAFやMonacoの入力イベントを使う。Event Timingは最小のduration thresholdが16msで、全ての軽い入力を捕捉するものではない。rAFまでの時間も実際の画面の発光・全てのpaintの完了を保証しない。入力→表示の代理測定、検索IPC時間、検索結果のrender時間を別に記録する。[PerformanceObserver](https://developer.mozilla.org/en-US/docs/Web/API/PerformanceObserver)、[Event Timing](https://developer.mozilla.org/en-US/docs/Web/API/PerformanceEventTiming)。IMEの品質は別の実機受入確認とする。

メモリは既存のアプリ配下resident/private、Renderer heap、webFrame cache、registryの推定量を別々に記録する。residentの合計は共有pageを重複計上し得る。`app.getAppMetrics()`だけでRust Core/Pi/変換子processまで全て測れたとは扱わない。[ProcessMetric](https://www.electronjs.org/docs/latest/api/structures/process-metric)。

### 3.3 今回行った軽い読取確認

実行ホストでnodeの情報取得だけを行い、win32/x64、Node 22.19.0、logical CPU=32、availableParallelism=32、物理RAM約61.6GiB、constrainedMemory=0を確認した。CPUの全コアが同じ性能という証拠ではない。GPU、ストレージ性能、Electronの入力性能、最適worker数は測定していない。端末ID/serial/MACや原稿内容は取得しておらず、この値から実設定を生成・適用していない。

## 4. Novel-IDE用の初回最適化プロセス

### 4.1 状態と全体の流れ

```mermaid
flowchart TD
    START["起動: 既定値/last-known-goodを読む"] --> DETECT["軽い機種検出とprofileの照合"]
    DETECT -->|"一致"| USE["保存済みprofileで執筆を開始"]
    DETECT -->|"未作成/古い/不明"| SEED["保守的な仮設定で執筆を開始"]
    SEED --> READY["idle・保存/IME/実行状態を確認"]
    READY --> MEASURE["時間/容量を制限した合成テスト"]
    MEASURE --> COMPARE["基準と候補を交互比較"]
    COMPARE --> VALIDATE["正しさ・入力遅延・メモリを検証"]
    VALIDATE -->|"改善の証拠あり"| STORE["candidateを原子保存し安全な境界で反映"]
    VALIDATE -->|"差が小さい/不安定/失敗"| KEEP["基準を保持・未確認を記録"]
    STORE --> USE
    KEEP --> USE
    USE --> WATCH["軽い運転計測・電源/更新/負荷の確認"]
    WATCH -->|"必要な部分だけ"| READY
```

profileの状態は `provisional / calibrated / stale / failed`。校正runは `detecting / waiting_idle / measuring / validating / committing / done / cancelled / failed`。値を初期生成しただけのprovisionalを「計測済み」と表示しない。機能ごとの校正状態を持ち、検索が済んでもGPUや出力まで測定済みにしない。

### S0. 起動を遅らせない仮設定

- 起動に必須なのは小さなprofileの読取・schema検査と、軽いCPU/RAM情報。GPUの詳細やnative topologyは期限付きで後から取得する。
- 新端末や破損profileは既定/保守的な仮設定で起動する。検出に失敗しても入力を待たせない。
- 初回の自動計測は例えば合計10秒以内の軽いCore解析/検索等に限定する。これは設計上の上限案で、所要時間の実測値ではない。
- 実画面の通読表示、描画backend切替、変換、保存先I/Oの比較は、利用者が「詳しく調整」を開始した校正画面で30〜60秒を上限案とする。終わらなかった項目は未確認のまま残す。
- 起動自体が速いことも計測対象。profile読取や毎回の機種検出が新しい待ち時間にならないよう、startup overheadを記録する。

### S1. 再利用可能な条件をfingerprintにする

CPU/arch/使用可能な並列度、RAMの容量帯、確認できたgroup制約、GPUのbackend/driver、app/Core/Electron/Monacoの版、profile/fixture/selectorの版をcanonicalなJSONからhash化する。serial/MAC/host名は不要。固定条件と、今の空きRAM・CPU負荷・電源等の動的条件を分ける。

画面倍率や保存先filesystem、local-model条件は機能別のsubkeyを持つ。画面を変えたら表示部分だけ、保存先を変えたらI/O部分だけをstaleにする。一時的な空きRAMの変化でprofileを毎回作り直さない。GPU情報がunknownなら「既知と一致」と扱わず、その機能だけ保守的な値にする。

### S2. 機種情報から安全な候補集合を作る

最初は `conservative / balanced / responsive` 程度の内部seedで十分。seedは候補を減らすための分類であり、名前で性能を保証しない。全項目の直積を試すと候補数が爆発するため、機能ごとの有限集合にする。

- 出力枠は現行上限以内の `{1,2,4}`。CPUの並列度が小さい/空きRAMが少ない場合は `{1,2}` または `{1}` から始める。
- 将来追加する検索/解析workerは `{1,2,4}` と使用可能並列度でcap。現行の単一Core検索へprofileの数字だけ渡して並列化できるわけではない。
- 通読overscanは `{0,1,2}` を表示試験で比較する。読み落とし/空白/フォーカス異常の候補は失格。
- 検索debounceは `{150,250,400}`ms。待ちを含むend-to-end latencyを測り、IPCの処理だけが速い候補を選ばない。
- 新しいpreviewの解析間引きは `{100,200,350}`msを候補とし、本文更新後の最終描画と世代の整合を保つ。
- Pi idle保持は `{5,15,30}`秒を候補にできる。起動頻度と使用量の両方を観測し、未完了/質問待ち等の状態に終了を誤適用しない。

少ないworkerが速い場合を残す点をStrataから取り入れる。CPU名からP/Eコアへ固定affinityしたり、OSの電源プラン・pagefile・driverを変更する初回処理にはしない。

### S3. 合成fixtureで能力を計測する

実作品の全文を校正用に読み集めない。固定seedの日本語、CRLF、非BMP、ルビ、長い段落、同名の語を含む合成workspaceと文書を使う。Coreを使う場合も独立したscratch workspace/専用token/有限容量にし、作品の正本・通常のsettingsへ書かせない。

| 試験 | 目的・metric | 正しさを確認するもの |
| --- | --- | --- |
| 小文書＋長い文書のMonaco | 入力→次frameの代理時間、longtask、frame間隔 | テキスト、Undo、選択、CRLF/非BMP。IMEは別の実機検証 |
| 多数sceneの検索 | 問い合わせ→結果表示、Core時間、IPC/JSON量 | hitのID/offset/順序/省略状態が基準と一致 |
| Markdown/文字数/リンク解析 | 処理時間、ピーク/終了後heap | 同じ文字数、ルビ、リンク、原文の位置 |
| 通読表示/スクロール | 可視範囲の安定性、blank frame、cache量 | 順序、文書ID、表示中の内容、保存先の対応 |
| Reader処理 | 子process起動/抽出時間、peak resident、終了 | 同じ許可内容/出典、容量検査、script/ネット取得なし |
| 合成原稿のDOCX/PDF出力 | 単独と並行時の時間、入力の遅延、peak | 本文/順序/ルビ/指定書式。可変metadataと本文を区別 |
| 同filesystemの小さい原子書込 | 完了/fsync/rename時間、失敗 | 書込後のhashと復旧可能性。fsyncは省略しない |
| 資源の連続開閉 | 終了後のregistry/process/model件数、再取得の時間 | listener/handle/モデルが累積せず、pinを消さない |

描画の試験は表示されている校正用の専用画面で行う。hidden BrowserWindowや非表示DOMの処理時間を、通常のpaint速度として採用しない。GPU無効を固定した開発benchmarkも、そのまま初回描画校正として呼ばない。ユーザーが通常画面で入力を始めたら校正を中止/延期する。

ストレージ試験は対象filesystemでのみ意味がある。OS tempが別volumeなら作品保存先の速度を証明しない。初期版は例えば合計16MiB以下のscratch容量を上限案とし、容量不足/共有/ネットワーク/読取専用では書込試験を省略し、既定値を維持する。破棄するscratchのルートと所有IDを固定し、既存の作品ファイルを試験や削除の対象にしない。

### S4. ばらつきと候補の相互作用を測る

1. fixtureの生成・JIT・初回DOM等をwarm-upし、初回とwarmの値を分ける。必要な起動コストを結果から隠さない。
2. まず少数sampleの中央値で候補を絞る。基準と候補の順序を交互/反転し、CPU温度やOS cacheの時間ドリフトが片方だけに乗らないようにする。
3. 検証段階では中央値、MAD（中央値からの偏差の中央値）、p95、最大、error、終了後の資源数を記録する。p95はnearest-rank等の方式とsample数を固定する。
4. 少数sampleのp95を安定した推定値と扱わない。入力など多数sampleが取れる項目は100件以上を検証目標にし、Reader/出力等で不足なら `insufficient_samples` を記録する。
5. 一群ずつ選ぶcoordinate searchにし、最後に採用候補を組み合わせた「検索＋preview＋資料」の複合試験をする。単独で速くても、組合せで遅くなるなら直前の基準へ戻す。
6. timeout/子process crash/不正な出力は候補失格。校正自体の期限や電源変化で中断した結果を、低速の確定値として平均へ入れない。

候補数K、反復R、測定時間Tなら主な計測コストはO(K×R×T)。workerを増やして校正候補まで並列に走らせると負荷条件が崩れるため、候補試験は直列。集計のsortはsample数nにO(n log n)。時間/byte上限に達したら測れた群だけを保存し、未計測の組合せまで校正済みとしない。

### S5. 執筆を優先する候補の採用条件

**制約を先に通す。** 本文/出力の正しさ、Undo/IMEの既定動作、Grant/世代、保存の原子性、既存の容量と4GiB guard、pin/終了処理を破る候補は速度に関係なく失格。

遅延指標では `gain = 1 - candidate_median / baseline_median`、必要差は仮に `max(基準の5%, 2ms, 2×両群のMADの最大)` とする。Strataの3%をそのまま執筆処理へ移植せず、絶対差とばらつきも使う。これは統計的な有意性の証明ではなく、不要な切替を減らす工程上の判定。測定不足や高いばらつきでは基準を維持する。

基準中央値から候補中央値を引いた改善量が、この必要差を**超える**場合だけ速度改善として採用する。閾値と同じ差は基準維持とする。

基準中央値が0以下/非有限、sampleが未取得、測定条件が不一致の場合は採用判定をしない。欠落値を0で埋めて改善率を計算しない。

速度を採る場合は、入力p95の悪化が仮の許容差 `max(2ms, 基準p95の5%)` 以下、peakが予算内、error/blank frame/残存資源が増えないことも必要。同じ性能なら少ない処理枠/少ないcacheを優先する。メモリを減らす候補は、例えばresident指標で15%以上かつ32MiB以上減り、代理入力p95と検索の待ちが許容内のとき採れる。resident減少が実物理RAMの減少と一致するとは保証しない。

未知の条件は既定値を残す。測定が失敗した端末を「高速/低速」と断定しない。テスト内だけの最良値を保存する前に組合せを再確認し、常用ではlast-known-goodに戻せるようにする。

### S6. 検証済み設定だけ保存・反映する

profileは著者の作品と別の `app.getPath('userData')` 配下を候補とする。機種依存profileを作品backupと一緒に別PCへ自動適用しない。設定は `default → 校正profile → 明示override` の順に合成し、最後にhard cap/整合検査で制限する。著者のテーマ/フォント/キー/作品設定、自己点検OFF等を校正で上書きしない。

candidateと測定reportを検証して一時ファイルに書き、fsync・原子置換でprofileを確定する。activeとprevious/last-known-goodを持ち、checksum/版/schema/rangeを検査する。新runにはprofile_revisionを固定し、実行途中でReader/出力の枠を変更しない。source settingsと生成profileは別にする。

GPUの `disableHardwareAcceleration` 等はready前に必要な設定なので、測った直後に動的切替しない。変更する場合は次回起動の候補とし、起動完了markerと失敗回数で一度失敗した設定を戻す。起動とrollbackを繰り返すloopは作らない。初期版ではGPU backendを自動で変更せず、検出・記録と問題時の代替案に留める。[Electron app API](https://www.electronjs.org/docs/latest/api/app)。

### S7. 通常運転では軽い制御だけ行う

直近の入力/保存/IME、CPU制限、空きRAM、待機job、資源数を観測する。入力直後や電池/制限状態では、新しい重いbackground処理の受付を下げ、再生成可能なcacheを整理する。保存/復旧を止めたり、dirtyモデルやUndoを自動で追放したりしない。

例えば悪化が3観測窓続いたら枠を一段下げ、少なくとも60秒のcooldown。戻すときは5分程度の安定を確認して一段ずつ上げる案とする。これらも未測定の初期値。動的な縮小は運転中の状態であり、恒久profileを空きRAMの1sampleで書き換えない。停止したjobを成功として扱わず、解除不能なpinしか残らない場合は新規backgroundを待たせる。

### S8. 再校正する条件

- アプリ/engine/fixture/selectorの互換性が変わった、CPU/RAMの容量帯/制約/GPU driverが変わった場合は対応群をstaleにする。
- 電源切替・suspend/resume・外部displayやDPI変更は運転制御/描画群の再評価へ。全部の計測を毎起動で再実行しない。
- 同じ負荷で継続的な悪化がある、または利用者が「再調整」を選んだ場合だけ限定した比較を再開する。
- 壊れたprofile/不正値/取得不能は保守的なfallbackへ。OS設定を変更してprofileに合わせようとしない。

## 5. 生成する裏側の設定

### 5.1 調整対象と固定する境界

候補のdomainは初期設計案。いずれも現行コードの固定値を設定入力へ変える実装が必要で、JSONを置くだけで反映されるものではない。

| 設定案 | 候補/生成規則 | 適用先・状態 |
| --- | --- | --- |
| `memory.softTargetMiB` | 次節の予算式。4GiBより手前の通常整理目標 | 新設controller。現在の768MiBのRenderer閾値とは別の指標 |
| `cache.reproducibleMiB` | 0〜256MiBの初期cap、機能別の小さい枠へ分配 | registry/preview/通読cacheを配線。モデルの正本・Undoは別 |
| `reclaim.idleMs` | 15,000/30,000/60,000ms | 再生成可能でpinのない資源。web form/再生中は保護 |
| `export.concurrentJobs` | 1/2/4。現行4件以下 | Coreの既存出力capを設定化し、有限の受付gateに接続 |
| `background.analysisWorkers` | 1/2/4と検出並列度の小さい方 | 将来の解析queue/pool。現行検索を自動並列化済みとは扱わない |
| `preview.debounceMs` | 100/200/350ms | Rendererの可視previewに新設。最後の内容を必ず反映 |
| `search.debounceMs` | 150/250/400ms | 現行250msの設定化。入力から結果表示までの応答性で比較 |
| `continuous.overscan` | 0/1/2 | 現行1。仮想化部品の範囲/世代/cacheを検証 |
| `pi.idleMs` | 5,000/15,000/30,000ms | 現行15,000ms。正常checkpointと取消境界を維持 |
| `reader.concurrentJobs` | 初期版は1で固定 | 現行worker管理に受付/終了の計測を追加 |
| `browser.maxLiveTabs` | 初期版は現行3を上限、低RAM時は新規受付を抑制 | 既存の開いたtabを数の都合だけで強制終了しない |
| `graphics.backend` | 初期版は検出値を記録、変更なし | 必要時のrestart候補。GPU/CPUのスコアだけで自動無効化しない |

調整対象外は **4GiB guardと診断/復旧順序、保存fsync/原子性、復旧journalの頻度、未保存/IME/Undo、本文/引用/Reader/IPC等の容量・権限、AIのGrantと予算、Readerの5秒の終了、出力の書式・内容**。profileはこの境界を上げたり無効化したりできない。計測時に同じ結果が得られない変更も採用しない。

### 5.2 RAM予算の計算案

すべてbyteで計算し、UI/保存のMiBは最後に変換する。`R`は物理RAM、`A`は検出時の利用可能量の保守的な推定、`G`は確認できたアプリgroup全体のlimit。Mainだけのprocess limitをGにしない。未取得値はunknown、constraintの0は制約なし/不明として項を除外する。

```text
B_target = min(2048 MiB, 0.15 * R, 0.50 * A, 0.50 * G [Gが既知の場合だけ])
C_cache  = max(0, min(256 MiB, B_target - M_baseline - J_reserve))
```

`M_baseline`は空の校正用画面で観測した既存アプリのresident指標、`J_reserve`は予定する並行jobの推定ピーク＋余裕。現在のアプリ全体monitorと同じ指標に揃える。ただしR/AはOS、Mは共有pageを含むprocess指標なので、この式は経験的な予算決めであり、物理RAMの厳密な割当て式ではない。cacheの推定byteも使用量の証明ではなく、運転計測で再確認する。

| 説明用条件 | B_target | 意味 |
| --- | --- | --- |
| R=4GiB、A=2GiB、Gなし | 約614MiB | 少ないRAMの初期目標。基礎使用量だけで超える可能性あり |
| R=8GiB、A=4GiB、Gなし | 約1229MiB | background処理とcacheを制限する |
| R=16GiB、A=8GiB、Gなし | 2048MiB | 高いRAMでも通常目標は2GiB以下から評価 |
| R=64GiB、A=32GiB、Gなし | 2048MiB | 大きなRAMを理由に4GiB保護を緩めない |
| R=64GiB、A=0.5GiB、Gなし | 256MiB | 他アプリ/local modelの圧迫を優先する |
| R=16GiB、A=8GiB、G=3GiB | 1536MiB | group制限が確実ならそれも考慮 |

**B_targetは強制終了や入力停止の線ではない。** 基礎使用量やpinだけで超える場合、cacheは0、backgroundの新規受付を下げる。dirty文書を捨てたり、起動を拒否したりはしない。R/A取得が失敗した場合は、小さな既定cache・処理枠1から始め、観測なしで容量を増やさない。

例えば16GiBの説明条件でM_baseline=1024MiB、J_reserve=768MiBならC_cache=256MiB。この全体枠をpreview128/通読64/索引64MiB等へ配る案にできる。機能の枠を各々256MiBにして合計が膨らむ設計にしない。pinがある資源やOS/Chromiumの保持量までcache枠だけで制限できるとは扱わない。

現行 `ResourceRegistry.trim(now,idleMs,targetBytes)` のtargetBytesは「解放したい推定byte量」であり、残すcache上限ではない。配線時には `bytesToRelease=max(0,eligibleCacheEstimate-C_cache)` 等として渡し、終了を確認してからregistryを減らす。pinのない対象が不足すれば、未解放量を記録して新規backgroundを抑え、pinを外して帳尻を合わせない。

### 5.3 CPU・受付枠

CPUの使用可能並列度を `P` とし、新しいbackground workerの試験capは `max(1,min(4,floor(P/2)))` を初期案にする。worker=1/2/4をこのcap内で試す。P=1でも1、P=32でも最初のcapは4で、32個の処理を同時に始めない。Pの推定値とコアの性能が等価ではないため、選ぶのは実測値。

出力の受付枠はCoreの現行4件以内で、CPUだけでなくメモリ予約と入力状態も満たす場合にpermitを与える。Reader、検索、preview、出力が別々にcapまで起動すると全体が過負荷になるので、Main/Core間の共通admission ledgerにjob class/予約byte/重さを記録する。重い変換の内側のthread数はengineに別の制約があり、アプリのjob数を1にしても全CPU使用が防げるとは限らない。

優先順は入力・保存/復旧、著者が待つ操作、background整備。実行枠を下げるときは新規受付から適用し、進行中の保存や成果物生成を途中で壊さない。待機キューにも件数・byte・取消を持たせる。

## 6. 設定schema・保存・APIの具体案

### 6.1 profile例

**以下は16GiB/8GiB available等の人工条件による説明用JSON。今回の61.6GiBホストの測定結果ではなく、適用していない。** 数値の単位と仮設定/校正済みの区別を示す。

```json
{
  "schema_version": 1,
  "selector_version": 1,
  "profile_revision": 1,
  "fingerprint": "0000000000000000000000000000000000000000000000000000000000000000",
  "compatibility": {
    "app": "1.3.0",
    "electron": "44.7.0",
    "fixture": "ja-writing-v1"
  },
  "calibration": {
    "state": "provisional",
    "mode": "seed_only",
    "evidence": null
  },
  "settings": {
    "memory": { "softTargetMiB": 2048 },
    "cache": { "reproducibleMiB": 256 },
    "reclaim": { "idleMs": 30000 },
    "export": { "concurrentJobs": 1 },
    "background": { "analysisWorkers": 1 },
    "search": { "debounceMs": 250 },
    "preview": { "debounceMs": 200 },
    "continuous": { "overscan": 1 },
    "pi": { "idleMs": 15000 },
    "reader": { "concurrentJobs": 1 },
    "graphics": { "backend": "observed_default", "requiresRestart": false }
  }
}
```

このfingerprintを本物の端末keyとして使わない。生成時には実条件から作る。provisionalの設定は比較のseedで、evidenceなしにcalibratedへ変更できない。機能別の結果は `{fixture_hash,condition_key,n,warmup,median_ms,mad_ms,p95_ms,peak_resident_bytes,correctness_hash,decision,reason}` 等を持ち、全体profileには小さい要約と参照だけ置く。

### 6.2 保存契約

- 新設案: `userData/hardware-profile-v1.json`、previous/last-known-good、校正report。作品内の通常settings.jsonとは分離する。
- 起動時profileは例えば64KiB、reportは1MiB、保持reportは5件等を初期上限案にする。sample配列・HTML・原稿・秘密値を無制限に保存しない。
- Zod等で有限整数、enum、MiB/msのrange、fingerprintの64hex、compatibility、profile_revisionを検証する。未知keyを任意engine引数やenvへ変換しない。
- 書込はunique temp＋fsync＋atomic replace、previousを保持。Main所有の生成世代/CASで古い校正の完了が新profileを上書きしない。
- 保存envelopeは `{body: 上記profile, checksum: SHA-256(canonical(body))}` 等にする。上記JSONはbodyの例。checksumは破損検出であり、任意コードや設定の信頼性を保証する署名ではない。canonical化のkey順・数値・単位はMain/Coreで一致させる。
- 固定guard・権限・保存耐障害性はprofileに書換可能fieldとして公開しない。overrideも既知keyだけで、hard capは常に最後に適用する。
- 起動前の読取とready後の詳しい検出を分け、破損/未知版なら既定値で立ち上げる。壊れたprofileを全作品settingsの初期化へ拡大しない。

### 6.3 新設API案

| API | 入力/返却 | 担当 |
| --- | --- | --- |
| `hardware.status` | 機能別校正状態、適用profile_revision、stale理由 | Main。UI向けに小さな情報だけ返す |
| `hardware.calibrate` | `mode: quick/full`、対象群。返却calibration_id | Mainが状態・電源・実行枠・memory guardを検査して開始 |
| `hardware.cancel` | calibration_id/generation | runner/子processを取消、結果は未確定のまま破棄 |
| `hardware.reset` | expected_profile_revision | 生成profileだけ既定へ。作品や著者設定を初期化しない |
| `hardware.override` | 既知keyの値、expected_profile_revision | 型/range/hard cap検査、明示overrideとして保存 |
| `hardware.progress`（通知） | stage、対象群、計測数、取消可能、結果概要 | 旧世代の通知を本体へ反映しない |
| Coreの内部 `runtime.configure` 案 | 検証済み実行枠、profile_revision | Main専用/actor限定。AIやPluginのtoolへ公開しない |

既存の `window.novel.system` / Mainのsender/mainFrame/schema検査を使い、ページ/資料ブラウザから開始・設定変更できないようにする。Piのモデルへ機種名やraw計測ログを自動で送らない。校正はアプリの固定処理で行え、モデル判断は不要。

### 6.4 接続するファイル

| 接続先 | 行う設計変更 |
| --- | --- |
| 新設案 `apps/desktop/src/hardware-profile.ts` | schema、互換性、default/profile/overrideの合成、状態 |
| 新設案 `hardware-calibration.ts` | fixture runner、候補生成・選択、取消、report |
| `main.ts` | ready前のprofile読取、ready後のcollector、admission/API、起動rollback |
| `preload.ts` / `renderer.tsx` | 限定UI、状態/取消、校正画面、検索/previewの設定入力 |
| `resource-registry.ts` / `editor-runtime.tsx` | registryを実資源へ配線、pin/終了確認、cache枠 |
| `continuous-manuscript.tsx` | overscan/cacheをprofileから取得、再表示の整合 |
| `research-browser.ts` / Reader worker | 新規受付・idle・終了の計測、現在の隔離/容量/期限は維持 |
| `self-care.ts` / `memory-guard.ts` | 通常の早期整理と固定guardを区別。guard値は変えない |
| Core `export.rs` / `main.rs` | 現行4件cap以内のpermit/予約、内部configureと状態 |
| `scripts/benchmark-ui.mjs` | 製品校正とは別にfixture/selectorの開発検証を共有 |

新設名は提案であり、この調査でコードファイルを作成していない。

## 7. 電源・GPU・保存先・AIの扱い

### 電源/低負荷運転

同じ機種でもAC/電池、熱制限、他アプリ、ブラウザ動画やlocal modelで条件が変わる。恒久profileと運転modeを分け、powerMonitor等から重い受付を抑える。Windowsで `os.loadavg()==0` を「idle」の証拠にしない。CPU time差分やprocess指標、最近の入力・キューも見る。利用者のOS電源設定を上書きしない。

### GPU

エディタの通常描画はChromiumのbackendを使う。CUDAのVRAM/PCIe最適値をMonacoへそのまま持ち込む意味はない。複数GPU/remote desktop/virtual display/driver問題は、取得値と実描画の結果で扱う。GPU情報の取得失敗、macOS以外のthermal state、headless条件はunknownとして記録する。

### 保存先

ローカルSSDで得た値をUSB/ネットワーク/同期folderへ無条件に再利用しない。保存先が遅ければbackground索引/変換の受付を下げ、保存・復旧は優先する。fsyncを外して速く見せたり、復旧間隔を伸ばしたりする自動最適化は行わない。

### Pi/クラウドAI/外部のStrata

ローカルPCの性能からクラウドモデルのcontext窓・tok/sを決められない。今回のprofileは主にHostのidleとアプリの前後処理を扱う。既存のmodel/provider/endpoint、送信範囲、context/turn/tool/output上限は別に管理する。

利用者が別途Strata等のlocal endpointを使う場合、モデルの速度・RAM/VRAM・contextは **そのengine側のprofile** で扱う。Novel-IDE側の4GiB guardへ外部server全体が含まれるとは仮定せず、OSの空きRAM変化を運転制御へ反映する。応答品質やモデルを勝手に変更しない。モデルへの試験prompt送信、model/engineの起動/校正は、このアプリの初回ハードウェア検出から自動実行しない。

## 8. 導入順と受入条件

| 段階 | 導入するもの | 完了の証拠 |
| --- | --- | --- |
| 1 | 計測・profile schema・fallback | 検出失敗/壊れたJSONでも通常起動。未知値と未計測が表示で区別される |
| 2 | 有限cache/registry/admissionの配線 | dirty/IME/Undo/pinを保持し、解放確認と有限キューが動く |
| 3 | quick校正と基準/候補selector | 固定fixtureで反復・順序反転・ばらつき判定、終了/取消・失格が正しい |
| 4 | full校正の描画/Reader/出力/I/O | 同じ内容と書式、UIの代理p95、peak、終了後件数を検証 |
| 5 | last-known-good/部分stale/運転mode | 更新・電源切替・scope変更・起動失敗で戻せ、再校正loopを作らない |

端末の受入matrixは、4/8/16/64GiB、1/2/多コア/ハイブリッドCPU、iGPU/dGPU/software/remote desktop、AC/電池、SSD/遅いUSB/共有/読取専用、cold/warm、監視/API不明を含める。全機種を実測したとの主張にはしない。hard capや未知APIはinjectした単体試験でも確認し、IMEと描画はWindowsの実機試験で確認する。

特に検証する失敗条件:

- profile書込中断/容量不足/未知schema/checksum不一致。last-known-goodが残ること。
- worker増加が逆に遅い、速度差がノイズ内、CPU負荷/電源が途中で変わる。基準を残すこと。
- jobが完了していないのに設定変更、取消後に遅延応答、すべての資源がpinされている。本文と作業を壊さないこと。
- scope/actor外から内部configure、原稿/外部サイトから校正を呼ぶ。Main/Coreが拒否すること。
- profileによる4GiB/Reader容量/復旧頻度/AI予算の改変。許可しないこと。
- 小さい試験で速い設定が長編で悪化する。複合fixtureと運転観測で戻せること。

性能の合格は「全部速くなる」ではなく、同じ結果・保護を保ち、比較した条件で入力の代理応答性と資源量が改善/許容内であること。計測不能な項目も未確認として明示できることを完成条件に含める。

## 9. 調査記録と完了確認

| 依頼の要件 | 完了の根拠 |
| --- | --- |
| Strataのような初回ハードウェア最適化を調べる | 対象をNiko1221/Strataと特定。固定commitのsetup/校正コード、hardware key、保存、LICENSEを読んだ |
| ハードウェアの特徴を考慮する | CPU/RAM/制約/GPU/表示/電源/保存先のAPIとunknown/metricの違いを確認。実行ホストでは軽いNode情報だけ取得 |
| Novel-IDE向けにプロセスを改造する | 1.3.0の現行値と対応し、S0〜S8で入力・保存優先の検出/計測/候補選択/生成/反映/再調整を設計 |
| 裏側の設定を具体化する | 12設定、RAM/CPUの予算、profileのJSON/envelope、限定API、接続ファイル、5段階の導入順を記載 |
| Strata.mdにまとめる | この文書に出典と設計を保存。Markdown/JSONの構造と予算式・判定例を確認 |

確認した計算はRAM予算6条件、cache配分1条件、候補判定7条件。判定例は「差が小さい→維持」「十分な差→採用」「ノイズが大きい→維持」「速くても入力p95悪化→拒否」「結果不一致→拒否」「閾値ちょうど→維持」「基準0→判定不可」を人工sampleで確認した。実機の最適化・校正結果ではない。

既存markedでMarkdownを解析し、9工程・12設定・JSON例・出典URL形式・コード枠を確認した。起動/Reader/出力/IMEの受入試験は導入後の計画であり、今回実行していない。今回の操作は読取とこの文書の作成で、Strataのsetup/calibrateを実行したりOS/アプリ設定を変更したりしていない。

開始時の他833ファイルをハッシュで記録し、照合時点では別作業による8ファイルの変更と1ファイルの追加があった。これらには書き込んでいない。該当する現行コードの固定値と、ハードウェアprofile/APIがまだ新設案であることを再確認した。今回の編集対象は `Strata.md` のみで、Algorithm.md、EXmemory.md、Report.md、コード、依存設定を編集していない。
