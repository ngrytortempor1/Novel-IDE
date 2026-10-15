# Pi共通ハーネス設計 v0.1

2026-10-10。対象: Novel IDE、Linux x64 / Windows 11 x64。ユーザーの選択は「執筆支援と自己改善の両方に、共通ハーネスと用途別の権限・ツールを持たせる」。本書は当初の設計案。0.3.0の実装範囲、SDK journalから制限付きチェックポイントへの変更、未完了項目は [運転仕様](../../docs/pi-harness.md) を参照。認証・実モデル品質の確認は保留を継続する。

## 1. 採用方針

Pi SDKのセッション・モデル呼出し・ツール実行・イベントを使い、Novel IDE側が実行範囲、上限、承認、保存、復旧を管理する。Pi本体はフォークしない。SDKは現在の `@mariozechner/pi-coding-agent` / `pi-ai` 0.73.1に固定し、更新時は互換テストを通す。

共通にするのはライフサイクル、セッション、イベント、予算、キャンセル、モデル接続、ツールブローカー。執筆と保守は別のセッション・コンテキスト・権限を持つ。保守に必要な診断へ原稿や執筆会話を混ぜない。

アプリの定期点検と安全な復旧は、追加した `SelfCareLoop` がモデルなしで継続する。Piは必要時に診断を解釈し、構造化した対処案を返す。Piの応答を直接OS操作や本文更新として実行しない。毎回の点検でモデルを呼び出す構成にはしない。

追加した [4GiBメモリ保護](../../docs/memory-safety.md) は両profileより優先する独立した受付制御。上限時はauthor/maintenanceとも新規runを止め、数値ログを先に保存し、Piを停止してから整理する。モデル分析で入力停止や固定上限を解除しない。

## 2. 現在の実装と差分

| 現在の根拠 | 実装済み | 共通ハーネスで補うもの |
|---|---|---|
| `services/pi-host/host.ts` | 実Pi SDK、カスタムツール、模擬/ローカル/OpenAIアダプター、120秒期限、abort | 用途別プロファイル、run ID、イベント順序、ターン・ツール・容量の上限 |
| 同Hostの `createAgentSession` | 組込ツールを供給せず、固定ResourceLoaderを使用 | セッションの継続・復元。現状は送信ごとにdispose→inMemoryセッション作成 |
| `main.ts` のPi中継 | Mainで許可を確認しCoreへ転送。カスタムツールはPluginとAI双方の許可を検査 | 全ツールでrun/grant世代を照合。現在の世代検査は主にPluginツールに適用 |
| Rust `ai.propose` / `ai.apply` | 提案・承認適用・履歴・適用時のCAS | AIが読んだ版を提案時にも固定。現在は提案時に原稿を再読込してその時点の版を保存 |
| Renderer + Core `session.save` | 表示用チャット履歴の保存 | SDKセッションの復元、実行状態の記録、履歴の一覧/本体の分離とページング |
| `self-care.ts` / 設定画面 | 点検→対処→再確認、重複実行抑止、上限付き履歴、失敗時停止 | 保守Piへの匿名化した診断入力、対処案のレビュー、既存Executorへの接続 |

`noTools: "builtin"`、固定の `ResourceLoader`、`AuthStorage.inMemory()` は継続する。要件AI-001〜010とADR-005の承認・範囲制限を維持する。

## 3. 構成

```mermaid
flowchart TD
    UI[執筆パネル / 自己改善パネル] --> Broker[Main: Harness Broker]
    Broker --> Policy[Run Registry / Grant / Budget]
    Broker --> Host[Pi Host: 共通ライフサイクル]
    Host --> Author[author profile: 執筆セッション]
    Host --> Care[maintenance profile: 保守セッション]
    Author --> Tools[型付きツール要求]
    Care --> Tools
    Tools --> Broker
    Broker --> Core[Rust Core: 読取・検索・提案・CAS・履歴]
    Broker --> Executor[SelfCareLoop: 定型対処・再確認]
    Core --> Review[原稿差分のレビュー]
    Executor --> ReviewCare[対処案と前後の計測]
    Review --> Approve[著者の明示承認]
    Approve --> Core
    Tick[モデル不要の定期点検] --> Executor
```

MainだけがCoreトークン、選択したモデルの接続設定、実行Grantを解決する。Hostへはそのrunに必要な設定と許可済みツールだけを渡す。LLMが出した `project_id`、パス、Grant、profileを権限の根拠にしない。Hostからのmethod文字列をそのままRPCへ転送せず、Mainの型付きツールカタログで解決する。Hostの環境は必要なOS変数と選択したモデルの一時資格に限定し、Mainの環境全体やCoreの秘密値を引き継がない。

初期はアプリ全体でPi runを1件に制限する。執筆依頼を優先し、保守のモデル分析は待機中に限る。同一プロファイルでは会話を継続し、切替時はチェックポイント保存後に前Hostを終了して次を復元する。モデル分析の並列化・サブエージェントは初期設計に含めず、必要になった段階で予算・キャンセルを拡張する。

## 4. 用途別の権限とツール

| 項目 | author | maintenance |
|---|---|---|
| 入力 | 著者の依頼、選択文書・許可済み資料 | 数値の状態、エラーコード、定型の対処結果 |
| 正本の読取 | Grant内の作品・文書・範囲 | なし |
| 検索 | Grant内、結果件数・抜粋の上限あり | 診断記録だけ |
| 提案 | 原稿のパッチ、出典・版・根拠 | 定型レシピID、対象コンポーネント、根拠・期待結果 |
| 実行 | UI承認後、CoreがCAS適用 | 既定の安全対処はExecutorの再検査後。その他はレビュー待ち |
| モデルに提供しない操作 | 本文の直接適用・shell・任意ファイル・任意ネットワーク・認証変更 | 原稿更新・原稿読取・任意コード実行・アプリのソース更新 |

### authorツール

- `read_scene_excerpt(nodeId, baseRevision?, range?)`: 最大32KiBの抜粋と、作品ID・文書ID・版・コードポイント位置を返す。
- `search_manuscript(query, cursor?)`: 許可範囲内の最大50件、各抜粋500コードポイント。続きは明示的にページ取得。
- `get_character` / `get_world_setting` / `query_context`: すべて同じ範囲・容量ゲートを通す。要約は出典版の一致を確認する。
- `propose_edit(nodeId, baseRevision, patches, reason, citations)`: 非重複の範囲パッチを提案する。Coreが現在版と読取版を検査してから比較用の全文を構成する。範囲はUnicodeコードポイントの半開区間で、元のLF/CRLF・全角空白・Unicodeを維持する。

校正・整合性・構成・生成では提案を許可し、批評では読取・検索だけ。ツール一覧を隠すだけでなくMainとCoreでも禁止操作を拒否する。Pluginツールは「profileの許可 ∩ AI Grant ∩ Plugin Grant ∩ Manifest capability」の共通範囲だけで実行する。

### maintenanceツール

- `get_runtime_health()`: Core生存/応答、待機数、使用メモリ、開いた文書/モデル数、未保存/失敗/競合の**件数**。
- `get_recent_diagnostics(cursor?)`: 操作区分、エラーコード、時刻、既知の対処結果を最大32件。原稿、会話、自由形式の例外、絶対パス、認証情報は渡さない。
- `list_maintenance_actions()`: 実装済みの定型対処、実行前条件、期待される計測を返す。
- `propose_maintenance_action(recipeId, healthSnapshotId, reason, expectedChecks)`: 実行せず、対処案を登録する。

定型レシピの初期候補は、閉じた文書のモデル・表示位置の解放、Rendererの未使用リソースキャッシュ整理、古い成果物参照の整理、**停止している**Coreの再起動。診断から起動中Coreの強制終了へ勝手に拡大しない。新しいレシピ登録はアプリの通常の開発・配布手順で行う。

## 5. Grantと実行ID

Mainが、各runについて次を生成・保持する。Hostの自己申告で変更しない。

```ts
type Profile = "author" | "maintenance";
type RunGrant = {
  grantId: string; runId: string; appSessionId: string;
  profile: Profile; workspaceId: string; projectId?: string;
  nodeScopes: { nodeId: string; revision: string; range?: [number, number] }[];
  allowedTools: string[]; destinationId: string;
  generation: number; expiresAt: number;
};
```

各ツールの受信時と副作用の直前に、runの存在、進行中状態、Grant世代、期限、profile、対象を検査する。キャンセル、サインアウト、ワークスペース切替、Core再起動、権限失効で世代を更新する。古い要求・遅延応答は `STALE_RUN` として破棄する。

CoreのAI許可は現行の単一Grantからrun単位のGrantへ移す。Grant IDはMainがCoreへ付与し、HostへCoreトークンを渡さない。提案対象と承認対象には `{proposalId, proposalDigest, baseRevision}` を固定し、レビュー後の内容差替えを拒否する。

原稿に未保存編集がある場合、最初の実装では正常保存してからauthor runを開始する。保存失敗や競合なら開始を止め、画面の本文を保持する。未保存バッファの一時送信は、別途draftHash・入力世代・差分のUndoを設計した後の拡張とする。

## 6. 状態機械とイベント契約

```mermaid
stateDiagram-v2
    [*] --> Idle
    Idle --> Preparing: 対象・送信先・Grantを確認
    Preparing --> Running: contextと予算を確定
    Running --> ToolWaiting: ツール要求
    ToolWaiting --> Running: 型検査・権限検査・結果
    Running --> Completed: 最終応答
    Running --> Canceling: cancel / 失効 / 上限
    ToolWaiting --> Canceling: cancel / 失効 / 上限
    Canceling --> Canceled: abort / 期限後Host終了
    Preparing --> Failed: 拒否
    Running --> Failed: モデル・Host障害
    Completed --> Idle
    Canceled --> Idle
    Failed --> Idle
```

生成runの完了と、提案の承認待ちは別の状態。モデルが提案を返した後もLLM実行を占有し続けない。提案は `proposed → approved/rejected/expired → applied/conflicted` の独立した状態を持つ。

JSONLの共通エンベロープ案:

```ts
type Envelope<T> = {
  protocolVersion: 1;
  runId: string; appSessionId: string;
  profile: Profile; generation: number;
  seq: number; type: string; payload: T;
};
```

コマンドは `run.start`, `run.cancel`, `session.resume`, `session.close`, `tool.result`。イベントは `run.started`, `text.delta`, `tool.started`, `tool.completed`, `proposal.created`, `checkpoint.saved`, `run.completed`, `run.failed`, `run.canceled`。

終端イベントは1runに1件。モデルエラー後に通常完了を送らない。`seq` の重複・逆順・runの不一致を検査し、遅延イベントで別の会話を更新しない。ACK前はUIを準備中とし、受付拒否と受付後の失敗を区別する。これはPi SDKの `prompt()` preflightとイベントストリームの区別に対応する。

## 7. コンテキストと予算

以下は実装時の初期値案。モデルの公称context windowも同時に適用する。

| 制限 | author | maintenance |
|---|---:|---:|
| 1runの実時間 | 120秒 | 30秒 |
| モデル呼出し/ターン | 10回 | 3回 |
| ツール呼出し | 32回 | 6回 |
| モデルへ渡すツール結果 | 1件256KiB、合計1MiB | 同左。ただし診断はより小さい定型データ |
| 生成テキスト | 256KiB | 64KiB |
| 承認待ち対処/編集 | 既存32件・64MiB内 | 8件・期限120秒 |
| HostのJSONL 1行 | 2MiB | 2MiB |

入力トークンの上限は `min(24,000, contextWindow - 出力予約 - ツール定義予約)` とし、初期の出力予約は4,096トークン。モデルのTokenizerが使えない場合は保守的なUTF-8サイズ見積もりを併用し、見積もりを超えたら範囲を縮める。トークン上限と上のバイト上限の両方を満たす。

全作品や全履歴は一括送信しない。章/場面の選択→関連資料の検索→現在版の要約→必要な抜粋、の順で構築する。取得したすべての引用に文書ID・版・範囲を添える。古い要約は再検査し、要約文に権限情報を委任しない。

SDKの自動retryは当初OFF。外部モデルの失敗を無限に再試行しない。compactionは明示的に1回まで、予算内で行い、Grantや提案の原本は会話要約と分離する。古いツール結果や本文が許可範囲の縮小後にモデルへ再送されないよう、狭い範囲へ変更する際はコンテキストを再構築して新セッションに分岐する。

## 8. セッション永続化と復元

表示用チャットとPiのSDKセッションを区別する。アプリの `appSessionId` を安定IDとし、SDK session IDと世代は対応表で管理する。送信ごとにSDKセッションを作り直さず、同一のprofile・scope・送信先では継続する。

SDK 0.73.1の公開APIを使用する:

- `createAgentSession` と `SessionManager` で会話・ツール結果を保持する。
- new/resume/fork/importは `AgentSessionRuntime` の責務。`AgentSession` に存在しない `resume()` 等を仮定しない。
- セッションを置換したらSDKイベント購読を解除・再登録する。
- 本文操作ツールは引き続き `defineTool` / `customTools`。`DefaultResourceLoader` の自動探索を有効にしない。

SDKのJSONL journalはMainが用意する専用アプリデータ領域に保存する。LLMには保存パスを選ばせない。SDKによるjournal保存を、正本ファイルへの書込み許可として扱わない。文書・資料・作品設定はCore経由だけで扱う。

作品側の `.novel/sessions` にはCore経由で版付きsnapshotと表示履歴を保存し、全体バックアップに含める。snapshotはMainがサイズ・スキーマを検査して固定したSDK journalから作成する。復元ではMainが専用領域へ検証済みJSONLを展開し、SDK公開APIで開く。保守セッションはユーザーデータ領域に分離し、作品バックアップへ診断だけを自動混入させない。

初期journal上限は1セッション16MiB。上限前にチェックポイントとコンテキスト圧縮を行い、破棄する履歴はユーザーへ示す。履歴一覧はID・題名・時刻等のメタデータだけ、会話本体は個別取得する。実行記録は100runまで、画面へのdeltaは短時間でまとめ、待機数とバイト数を制限する。

チェックポイントは安定したmessage/toolの完了境界で作る。中断したtool callに対応するresultがなければ「中断」を記録し、対話履歴の復元時に副作用を再実行しない。壊れたjournal末尾は退避して最後の整合したcheckpointから復元する。

認証情報はjournal・会話・診断へ保存せず、再開時にMainが接続設定と権限を再確認する。バックアップは保存中セッションを安定境界でsnapshot化してから作成する。SDKのJSONL roundtrip・compaction・分岐と、現行Coreバックアップとの整合は先行スパイクの受け入れ条件にする。

## 9. 承認と自己改善への接続

authorは `read r1 → propose(baseRevision=r1) → review(digest) → approve → Core CAS apply`。

例えばAIがr1を読み、外部編集でr2になった後に提案した場合、**提案登録の時点**で競合にする。現行の「提案時にr2を取得してr2の提案として保存する」経路を使わない。既存の適用時CASも維持する。適用はCore履歴とMonacoのUndo単位を作り、AIツールにapplyを公開しない。初期は1提案1文書とし、複数文書の承認では各結果を表示する。途中の競合を作品全体の適用成功として扱わない。

maintenanceは `匿名化snapshot → Pi分析 → 定型対処案 → 実行条件の再検査 → 対処 → 新しいsnapshotで評価`。

Pi分析を終えて実行枠を解放してからExecutorへ渡す。現在の `careBusy()` はPi実行中の対処を止めるため、モデルのツール実行中にExecutorを直接呼ぶと自己待機になる。この順序を契約に含める。

既存の自動改善ONが許可する対処は、その設定の範囲で実行できる。実行時にIME、入力直後、保存中、他の処理、Coreの世代・生存を再確認し、条件が変われば延期する。Piは設定をONへ変更したり、許可範囲を増やしたりしない。

メモリ整理後の数値が下がらなければ成功と断定せず「確認が必要」。同じメモリ整理は既存ループの5分間隔で抑止し、失敗3回で停止する。モデル分析も同じ障害指紋につき最大5分に1回、1時間6回まで。初期はユーザーが「Piで原因を分析」を押したときに実行する。定期モデル分析は送信先と予算への別の明示設定がある場合だけにする。

## 10. 停止・障害・復旧

| 条件 | 動作 |
|---|---|
| cancel / Grant失効 | 世代を失効→SDK abort→待機ツールをreject→2秒で止まらなければHost終了 |
| Host crash | 当該runを失敗で確定、未保存本文と提案表示を保持。再開はcheckpointからで、副作用を再送しない |
| Core停止 | author runを中断。許可と未確定ツールを失効。SelfCareLoopが安全条件下で復旧。新Grantで新runを開始 |
| モデル未認証・接続不可 | AIだけを失敗にする。編集・保存・検索・定期点検は継続 |
| 上限超過 | `BUDGET_EXCEEDED` で停止、取得済みの結果を保持。残りは新runとして明示再開 |
| 原稿版の不一致 | `CONFLICT`。自動上書きせず、再読取・再提案か著者の差分解決 |
| journal保存失敗 | 本文操作と切り離して表示。メモリ内のcheckpointを保持し、復元可能だと断言しない |
| Main強制終了 | Windows Job Object/Linuxプロセス管理でHostを終了。次回はrunを中断扱いにし、最後のcheckpointを提示 |

キャンセルを主因とするrunはモデルエラーや正常完了へ上書きしない。返ってきた古い `done` で次runのbusyを解除しない。キューは執筆1件＋保守1件まで、保守の古い依頼は最新に置換する。

## 11. UI

執筆パネルはモード、送信先、許可文書/資料、抜粋・推定量、進行中のツール、残り予算、停止を表示する。修正案は読取版・出典・差分・承認を表示する。会話履歴を表示することと、モデルへ再送することを区別する。

自己改善パネルは既存の点検結果・履歴を基盤に「Piで原因を分析」を追加する。送信前に、送る診断項目と接続先を表示する。分析結果は根拠となるsnapshot、対処レシピ、期待結果、実際の前後値を表示する。自動実行OFF時には明示的な実行操作まで対処しない。

初期の接続はmockを既定にし、実SDKが使うスクリプト付きProviderで執筆・保守の両方を検証する。認証・正式SIWC・実モデル品質の評価は保留のまま切り離す。

## 12. 実装単位と順序

以下は新設予定の配置。設計時点で存在するAPIとは区別する。

```text
packages/agent-harness/src/
  protocol.ts          # 型付きcommand/event、version、容量
  lifecycle.ts         # 状態機械、1終端イベント、キャンセル
  policy.ts            # profile / Grant / scope / generation
  budget.ts            # 時間・ターン・ツール・bytes
  context.ts           # 抜粋・版・出典・compaction
  sessions.ts          # app IDとSDK ID、checkpoint・復元
  profiles/author.ts
  profiles/maintenance.ts
services/pi-host/      # SDK Adapter、固定ResourceLoader、モデルProvider
apps/desktop/src/     # Main Broker、設定・レビュー・進行表示
crates/novel-core/     # run Grant、版固定のpatch提案、承認digest
```

1. **契約とライフサイクル**: 現行authorを共通run/eventへ移す。mockでID、取消、上限、旧応答の拒否を検証。現行の読取・提案・承認・Undoを維持する。
2. **セッションと読取版**: SDK journal/checkpointのroundtrip、二往復目で文脈が続くこと、Grant縮小、版固定パッチ、承認digestを実装する。
3. **maintenance profile**: 定型診断のツールと対処提案を追加し、SelfCareLoopで再検査・実行・計測する。原稿/執筆会話の非混入を検証する。
4. **運転制御とOS検証**: foreground優先、モデル予算・Host停止・保存失敗・バックアップを検証。Linux配布版とWindows用バイナリを確認し、Win11実機GUI/IME/DPAPIは別ゲートに残す。
5. **モデル接続**: ユーザーが保留を解除した後に公式資格・認証・利用条件と、実モデルでの品質・費用を検証する。

## 13. 受け入れテスト案

| ID | 検証 |
|---|---|
| H-01 | 同一会話で二往復し、二回目が一回目の結果を参照できる。アプリ再起動後も復元 |
| H-02 | maintenanceから原稿・人物・執筆会話の取得を要求しても拒否。送信フレームに本文・パス・資格情報を含めない |
| H-03 | critiqueで原稿提案を要求しても拒否。Plugin経由でも同じ制限 |
| H-04 | 範囲外ID、偽Grant、世代失効、未知ツール、過大JSONLを拒否 |
| H-05 | read r1→外部r2→propose r1を登録時に拒否。承認後のdigest差替えも拒否 |
| H-06 | cancel直後のtool result・text・doneを別runへ適用しない。終端イベントは1件 |
| H-07 | 無限tool loop、長時間Provider、大量delta、過大tool resultで上限停止し、次runを開始できる |
| H-08 | Pi提案のレシピ実行前にIME/入力/保存が始まったら延期。ON/OFF設定を迂回しない |
| H-09 | 整理・Core復旧前後で未保存本文とUndoが残る。メモリが下がらない場合は成功と断定しない |
| H-10 | Host/Core/Mainの停止とjournal末尾破損から復元。適用済みの編集・対処は再実行しない |
| H-11 | 権限縮小・送信先切替後に、旧会話から許可外データをモデルへ再送しない |
| H-12 | バックアップ・復元後のSDK会話と出典が整合し、絶対パスやSDK cwdへ依存しない |
| H-13 | セッション切替100回でHost・購読・タイマー・キューが残らない。履歴・メモリの上限を確認 |
| H-14 | 認証なし・AI無効でも編集、保存、出力、SelfCareLoopが動く |

mockの合格はフローの正しさの証拠とし、文章品質・実モデル費用・Windows実機の合格とは扱わない。

## 14. 参照

- 現行実装: `services/pi-host/host.ts`, `apps/desktop/src/main.ts`, `crates/novel-core/src/main.rs`
- 要件: [AI要件と構成](../../docs/requirements.md)、[設計判断](../../docs/ADR.md)
- 自己改善: `apps/desktop/src/self-care.ts`、[安定性検証](../../docs/stability.md)
- 調査したSDK一次資料: インストール済み `node_modules/@mariozechner/pi-coding-agent/docs/sdk.md` と同SDKの公開 `.d.ts`（session-manager / agent-session-runtime）。実ネットワークや認証は使用していない。
