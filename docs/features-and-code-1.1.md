# Novel IDE 1.1までの機能とコードの詳細

作成日: 2026-10-14（日本時間）。対象: 個人利用版1.1.0と、それまでに実装した機能。

本書は、利用者から見える機能と実装を対応させた資料です。要件原文の将来構想と、実際に動いているコードを区別して説明します。コードへのリンクは、配信済みの`v1.1.0`に対応するコミット`4fc1a76252dbab69feea72457e310389c729356b`に固定しています。コードブロックは、そのソースから抽出した実際の抜粋です。途中までの抜粋は、単独で実行するサンプルではありません。

完成品は[非公開GitHub Release v1.1.0](https://github.com/ngrytortempor1/Dovel-IDE/releases/tag/v1.1.0)。Windows ZIPを展開すると、Node.js・Rust・Pythonを別途導入せずに起動できます。通常の編集・保存・検索・出力はアカウントなしで利用でき、AIの接続を選んだ場合だけ認証やモデルへの通信が必要になります。

## 目次

1. [機能の全体像](#features-overview)
2. [アプリの構成と通信](#features-architecture)
3. [作品・階層・文書の管理](#features-projects)
4. [執筆画面とMarkdown編集](#features-editing)
5. [スニペットと執筆補助](#features-snippets)
6. [保存・競合・履歴](#features-saving)
7. [未保存原稿の復旧とバックアップ](#features-recovery)
8. [検索・文書移動・見出し](#features-search)
9. [構成ボード・時系列・資料](#features-planning)
10. [出力・プレビュー・DOCX取込](#features-export)
11. [Piによる執筆支援](#features-pi)
12. [Sign in with ChatGPT](#features-chatgpt)
13. [WASM拡張機能](#features-plugins)
14. [メモリ保護と自己改善ループ](#features-memory)
15. [セキュリティと権限](#features-security)
16. [保存先・API・コードの索引](#features-index)
17. [ビルド・検証・配信と対応範囲](#features-validation)

<a name="features-overview"></a>

## 1. 機能の全体像

| 分野 | 1.1までにできること | 主な実装 |
|---|---|---|
| 執筆画面 | 作品ツリー、タブ、タブ並べ替え、分割、資料ペイン、集中モード、テーマ、幅調整、ヘルプ | `renderer.tsx`、`panel-resizer.tsx`、`dialog-focus.ts` |
| 編集 | UTF-8 Markdown、日本語入力、CRLF/LF、Undo/Redo、検索置換、行番号、折返し、文字数、見出し移動 | `editor-runtime.tsx`、`document-headings.ts`、`text-metrics.ts` |
| 作品管理 | 複数作品、部・章・シーン、人物・世界観・用語・メモ、安定ID、階層・順序・状態 | `model.rs` |
| スニペット | 作成、編集、検索、お気に入り、プレースホルダー、選択文からの登録、おすすめ定型文 | `snippet-panel.tsx`、`snippets.ts`、`snippets.rs` |
| 保存 | 入力停止後2秒の自動保存、明示保存、版照合、原子置換、外部変更検出、履歴 | `renderer.tsx`、`model.rs`、`storage.rs` |
| 復旧 | 未保存本文の復旧記録、起動エラーの案内、設定退避、Core再接続、別文書への救出 | `recovery.rs`、`settings.rs`、`main.ts` |
| バックアップ | ワークスペースのZIP保存、復元、危険なZIP項目の拒否 | `backup.rs` |
| 検索 | 文書名のQuick Open、作品内・全作品の本文検索、結果の行への移動 | `renderer.tsx`、`model.rs` |
| 構成 | 色付き付箋、文書ノード、接続線、時系列の順序・レーン・メモ | `planning-panel.tsx`、`research.rs` |
| 資料 | 人物関係、伏線、Web/PDF出典、引用・注釈、文書の版に対応する要約 | `research-panel.tsx`、`research.rs` |
| 出力 | DOCX、PDF、HTML、EPUB、結合Markdown、範囲選択、一括処理、プリセット、テンプレート | `export.rs`、`renderer.tsx` |
| AI | 校正・批評・整合性・構成・生成、読取対象の承認、ツール実行、差分提案、会話継続、中止 | `host.ts`、`pi-harness.ts`、CoreのAI処理 |
| ChatGPT | 公式DevKitによるログイン、プラン利用許可、モデル一覧、アカウント切替、更新、失効 | `chatgpt-*.ts/tsx`、`vendor/siwc-local` |
| 拡張 | WASM、宣言的ビュー、コマンド、スニペット、検索・出力入口、Piツール | `plugin-host.ts`、Plugin SDK、CoreのPlugin処理 |
| 保守 | プロセス群の4GiB保護、診断ログ、未使用資源の解放、停止Coreの復旧、数値だけのAI分析 | `memory-guard.ts`、`memory.rs`、`self-care.ts` |
| Git | 作品ごとの任意のGit初期化・状態確認・ローカルcommit | `git.rs` |

「自己改善」は、ソースコードを自動で書き換えたり、新しい機能を勝手に追加したりする機能ではありません。実装済みの点検・資源整理・再接続を行う保守機能です。また、AIは最初から作品全体を外部へ送る設計ではなく、利用者が承認した文書を道具で取得します。

<a name="features-architecture"></a>

## 2. アプリの構成と通信

### 2.1 各部品の責任

```mermaid
flowchart LR
  U[利用者] --> R[React Renderer / Monaco]
  R <--> P[Preloadの限定API]
  P <--> M[Electron Main]
  M <-->|JSONL / private stdio| C[Rust Core]
  C <--> F[Markdown / TOML / JSON / 履歴]
  C --> X[Converter supervisor]
  X --> E[Pandoc / Typst / 任意LibreOffice]
  M <-->|private stdio| A[Pi Host]
  A --> B[MainのChatGPT中継]
  B --> O[公開Responses API]
  M --> W[WASM Host / Worker]
  N[独立メモリ監視] --> M
```

| 部品 | 主な仕事 | コード |
|---|---|---|
| Renderer | 入力・表示・未保存状態・操作の選択、承認ダイアログ | [App — renderer.tsx:169](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/renderer.tsx#L169) |
| Preload | 画面へ渡す通信機能の限定 | [window.novel — preload.ts:2](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/preload.ts#L2) |
| Main | OSダイアログ、送信元と引数の検査、Core/Pi/Pluginの起動、認証と保守 | [startCore — main.ts:754](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/main.ts#L754)、[rpc — main.ts:818](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/main.ts#L818) |
| Rust Core | 作品データ、版照合、保存、提案の承認適用、出力ジョブ、権限判定 | [Core — main.rs:34](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/crates/novel-core/src/main.rs#L34) |
| Pi Host | Pi SDKで会話・モデル・道具を実行。保存や権限の最終判断はMain/Coreへ依頼 | [prompt — host.ts:121](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/services/pi-host/host.ts#L121) |
| Plugin Host | 第三者のWASMを制限付きWorkerで実行 | [WASM Host — plugin-host.ts:8](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/plugin-host.ts#L8) |

Reactの状態管理とRustの正本管理を分けています。例えば、画面にある未保存の文字列と、ディスク上の保存済みMarkdownは別物です。Rendererが本文を表示していても、保存成功の応答がなければ「保存済み」とは扱いません。

### 2.2 画面からファイル操作まで

Preloadが公開するのは、Core操作の`call`、Main操作の`system`、イベント購読などです。任意のファイル操作やNode.js全体を画面へ渡していません。

実コード抜粋:

[抜粋元: apps/desktop/src/preload.ts:1](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/preload.ts#L1)

```typescript
import { contextBridge, ipcRenderer, webFrame } from "electron";
contextBridge.exposeInMainWorld("novel", {
  clearUnusedCache: () => webFrame.clearCache(),
  resourceCacheBytes: () =>
    Object.values(webFrame.getResourceUsage()).reduce(
      (n, value) => n + value.size,
      0,
    ),
  call: (method: string, params: object = {}) =>
    ipcRenderer.invoke("novel:call", method, params),
  system: (action: string, params: object = {}) =>
    ipcRenderer.invoke("novel:system", action, params),
  onEvent: (callback: (message: any) => void) => {
    const listener = (_event: any, data: any) => callback(data);
    ipcRenderer.on("novel:event", listener);
```

Mainの`novel:call`では、`sender(event)`で正しいメイン画面からの要求か確認し、登録済みのZod schemaで引数を検査します。その後`rpc()`がCoreのprivate stdinへJSONLを送ります。要求には操作名、要求ID、actor、Core用の秘密値、APIバージョンがあります。応答は要求IDで対応付けます。

Coreは通常のデータ操作用HTTPサーバーを公開しません。1.1のChatGPT用ループバック中継は、Coreの公開APIとは別で、実行専用の能力鍵を持つPiだけが使用します。

### 2.3 UIの隔離

Main画面は`nodeIntegration:false`、`contextIsolation:true`、`sandbox:true`、`webSecurity:true`です。本番Rendererの任意HTTP(S)通信、勝手なウィンドウ生成・画面遷移・webview追加を抑止します。

コード: [BrowserWindowの設定 — main.ts:1835](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/main.ts#L1835)、[送信元検査 — main.ts:866](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/main.ts#L866)。Web資料を表示する専用ウィンドウにはPreloadを渡さず、作品操作APIも与えません。

<a name="features-projects"></a>

## 3. 作品・階層・文書の管理

### 3.1 ワークスペースと複数作品

ワークスペースは複数作品を含むルートフォルダーです。作品ごとにUUIDを作り、`projects/<作品ID>`へ保存します。最後に使ったワークスペースの場所をMainが記憶し、次回起動時に使用します。画面の「ワークスペースを変更」から別のフォルダーへ切り替えられます。

Coreの`Workspace::new()`はフォルダーを準備し、`list()`は`project.toml`を読んで作品一覧を返します。`create()`は作品フォルダー、初期の構造、スニペット、出力プリセットを作ります。

コード: [Workspace::new — model.rs:11](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/crates/novel-core/src/model.rs#L11)、[Workspace::create — model.rs:46](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/crates/novel-core/src/model.rs#L46)、[ワークスペース選択 — main.ts:2036](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/main.ts#L2036)。

### 3.2 部・章・シーンと資料文書

部・章・シーン、人物、世界観、用語、メモ・参考資料などをノードとして管理します。ノードには`id`、`parent`、`kind`、`title`、`path`、`status`、`memo`、`order`があります。タイトルは表示名で、保存先は安定IDに基づくため、改題や並べ替えが参照先を変える理由になりません。

`add_node()`が文書を作り、`update_node()`が題名・親・状態・メモ・順序を変更します。親の種類と循環を検査します。`ordered()`は親から子を辿り、各階層の`order`を比較して出力順を作ります。

ノード削除は論理構造からの除去です。`delete_node()`は子孫も構造から外しますが、応答の`files_retained:true`が示すようにファイルを保持します。フォルダー内のMarkdownを即時に物理削除する処理とは区別します。

コード: [add_node — model.rs:187](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/crates/novel-core/src/model.rs#L187)、[update_node — model.rs:236](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/crates/novel-core/src/model.rs#L236)、[delete_node — model.rs:279](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/crates/novel-core/src/model.rs#L279)、[ordered — model.rs:377](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/crates/novel-core/src/model.rs#L377)。

### 3.3 構造の版と再構築

`.novel/structure.json`が階層の正本です。`structure()`は読み込んだバイト列のSHA-256を`_revision`として返します。`persist_structure()`は元の版を照合し、外部更新があれば`CONFLICT`にします。読み取り応答用の`_revision`自体は正本へ書き込みません。

構造ファイルが欠けたときは`recover()`でMarkdownから文書を再登録できます。見出しやファイル名から題名を作りますが、元の章階層・順序・状態を完全に推測するものではないため、再確認を求めます。既存の構造ファイルがある場合はこの再構築で上書きしません。

コード: [persist_structure — model.rs:168](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/crates/novel-core/src/model.rs#L168)、[recover — model.rs:88](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/crates/novel-core/src/model.rs#L88)。

<a name="features-editing"></a>

## 4. 執筆画面とMarkdown編集

### 4.1 ワークベンチと複数ペイン

画面は作品ツリー、中央エディタ、AIパネル、下部のジョブ・ログ・診断、ステータス表示で構成されます。原稿のタブを切り替え、順序をドラッグで変更し、別ペインへ移せます。主文書・第二文書・資料を並べて表示できます。

`App()`内の`tabs`、`active`、`secondary`、`reference`などの状態が表示対象を管理し、`openNode()`がCoreから本文と版を読み込みます。`renderEditor()`が文書IDとペインに対応するエディタを描画します。保存済み設定から、タブとレイアウトを復元します。

コード: [openNode — renderer.tsx:1378](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/renderer.tsx#L1378)、[renderEditor — renderer.tsx:2302](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/renderer.tsx#L2302)、[設定の正規化 — workbench-settings.ts:5](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/workbench-settings.ts#L5)。タブ移動の検証は[tab-drag.spec.ts](../tests/e2e/tab-drag.spec.ts)。

### 4.2 編集エンジンの境界

Monacoへの依存を`EditorEngine`という操作インターフェースで包みます。本文側のコードは、フォーカス、行移動、スニペット挿入、選択文の囲み、Undo可能な全文置換、Unicode範囲の取得を通じてエディタを操作します。

[抜粋元: apps/desktop/src/editor-runtime.tsx:9](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/editor-runtime.tsx#L9)

```typescript
export interface EditorEngine {
  readonly path: string;
  focus(): void;
  setReadOnly(value: boolean): void;
  jump(line: number): void;
  insertSnippet(body: string): void;
  surroundSelection(before: string, after: string): void;
  replaceAllUndoable(text: string): void;
  selection(): { text: string; start: number; end: number } | null;
}
```

`editor-adapter.tsx`は`React.lazy`、`Suspense`、動的`import()`を使い、必要なときにエディタ本体を読み込みます。初回画面や構成ボードだけを開く段階では、Monaco全体を先に読み込みません。補完の登録も待ち行列に置き、不要になった登録は読み込み前でも破棄できます。

コード: [loadRuntime — editor-adapter.tsx:12](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/editor-adapter.tsx#L12)、[adapter — editor-runtime.tsx:19](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/editor-runtime.tsx#L19)。

### 4.3 日本語、改行、IME、Undo

CoreはUTF-8を読み、CRLFが含まれるかによって`eol`を返します。Monacoのモデルにはその改行形式を設定します。入力、保存、提案適用では、JavaScriptの文字列、UTF-8バイト数、Unicodeコードポイントの範囲をそれぞれ用途に応じて扱います。

画面の文字数は`countNonWhitespace()`で空白・改行を除いたUnicodeコードポイントを数えます。非BMPの文字をUTF-16の2単位として二重に数えない処理があります。一方、結合文字を含む見た目の1字を必ず1として数えるgrapheme単位の計測ではありません。コード: [text-metrics.ts:14](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/text-metrics.ts#L14)。

IME変換開始・終了をRendererが追跡し、変換中の自動保存、ショートカット、スニペット挿入などを抑止します。メモリ保護が変換中に入った場合は、既に始まった変換を完了させてから整理へ進みます。これはブラウザーのcompositionイベントと画面側のガードによる実装です。

`replaceAllUndoable()`は`setValue()`による置換ではなく、Monacoモデルの`pushStackElement()`と`pushEditOperations()`を使います。1.1では、LFの提案をCRLFモデルへ適用すると、再描画時に空のUndoが一段増える問題を修正しました。モデルの改行に正規化してから、同じ本文なら追加編集を行いません。

実コード抜粋:

[抜粋元: apps/desktop/src/editor-runtime.tsx:60](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/editor-runtime.tsx#L60)

```typescript
    replaceAllUndoable: (text) => {
      const model = ed.getModel();
      if (!model) return;
      // Model edits normalize newlines. Comparing the incoming LF proposal to
      // a CRLF model otherwise creates a second, empty Undo step on render.
      const normalized = text.replace(/\r\n|\r|\n/g, model.getEOL());
      if (model.getValue() === normalized) return;
      // Approved replacements run while the UI is read-only. executeEdits
      // refuses that state; React's fallback value update would clear Undo.
      // Model edits preserve Undo without unlocking keyboard/IME input.
      model.pushStackElement();
      model.pushEditOperations(
        ed.getSelections() || [],
        [{ range: model.getFullModelRange(), text: normalized }],
        () => null,
      );
      model.pushStackElement();
    },
    selection: () => {
      const selection = ed.getSelection(),
```

コード: [IMEイベント追跡 — renderer.tsx:1921](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/renderer.tsx#L1921)、[UTF-8・改行・版の読取 — storage.rs:171](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/crates/novel-core/src/storage.rs#L171)。

### 4.4 表示設定と操作

ダーク／ライト、文字サイズ、折返し、行番号、執筆補助、パネル幅、キーバインドを保存できます。集中モードでは執筆領域へ集中し、Escで戻れます。F1ヘルプ、Quick Open、コマンドパレットを備えます。ダイアログはフォーカスを内部で循環させ、閉じた後の操作先を管理します。

| 既定操作 | キー |
|---|---|
| 保存 | Ctrl/Cmd+S |
| 文書を開く | Ctrl/Cmd+P |
| コマンドパレット | Ctrl/Cmd+Shift+P |
| 本文検索 | Ctrl/Cmd+Shift+F |
| スニペット検索挿入 | Ctrl+Alt+S |
| 集中モード | Ctrl+Alt+Enter、Escで戻る |
| 使い方 | F1 |

キー割当は設定から変更可能です。移動後のフォーカスは重要な仕様で、Quick Openで選んだ文書へ移った後に古いエディタや呼出元ボタンへ入力が戻らないよう扱います。

コード: [useDialogFocus — dialog-focus.ts:9](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/dialog-focus.ts#L9)、[PanelResizer — panel-resizer.tsx:10](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/panel-resizer.tsx#L10)。検証は[quality.spec.ts](../tests/e2e/quality.spec.ts)、[search-focus.spec.ts](../tests/e2e/search-focus.spec.ts)。

<a name="features-snippets"></a>

## 5. スニペットと執筆補助

### 5.1 管理と検索

作品の`snippets/user.json`に定型文を保存します。フォームで名前、呼出語、説明、本文、お気に入りを編集でき、JSONによる高度な編集もあります。一覧は検索と段階表示を使い、本文を全件大きく描画しません。

`validateSnippets()`はUI側の形式・件数・長さを確認し、Coreの`snippets::validate()`と`write()`が保存側でも検査します。保存時は元の版を照合します。フォームで編集中の定義を最新版へ反映する場合と、JSONで一覧全体を置換する場合を区別し、両者を自動で混ぜません。

コード: [validateSnippets — snippets.ts:16](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/snippets.ts#L16)、[findSnippets — snippets.ts:58](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/snippets.ts#L58)、[snippets::write — snippets.rs:81](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/crates/novel-core/src/snippets.rs#L81)、[画面実装](../apps/desktop/src/snippet-panel.tsx)。

### 5.2 挿入とプレースホルダー

`${1:初期値}`、`${2}`、`${0}`を利用できます。番号の位置をTabで移動し、同じ番号の入力位置を連動させます。Monacoのスニペット挿入処理と補完登録を使って実現します。

選択文から登録するときは、元の`$`、`}`、`\`をスニペット構文として解釈しないよう`escapeSnippetText()`でエスケープします。挿入先は最後に操作した編集ペインです。太字、斜体、会話括弧、内部リンクの挿入もUndo可能な編集として処理します。

おすすめ定型文は、会話と地の文、人物プロフィール、場面設計、世界設定、伏線メモ、推敲チェック、章構成の7種類です。`writingTemplates`の定義を表示し、挿入か作品への追加を利用者が選びます。

コード: [escapeSnippetText — snippets.ts:13](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/snippets.ts#L13)、[writingTemplates — snippets.ts:74](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/snippets.ts#L74)、[registerSnippets — editor-runtime.tsx:126](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/editor-runtime.tsx#L126)。

### 5.3 未保存入力の扱い

フォームを閉じても入力を保持して再開できます。作品切替・通常終了では、文書だけでなく未保存スニペットも保存対象です。保存失敗、競合、IME変換中、4GiB保護では、内容を捨てて成功したように扱いません。

件数は256件、JSON合計1MB、本文1件32KBなどの上限があります。詳しい項目別上限は[スニペット仕様](snippets.md)。Coreの検証は[test_snippets.py](../tests/test_snippets.py)、画面の保持とUndoは[snippets.spec.ts](../tests/e2e/snippets.spec.ts)。

<a name="features-saving"></a>

## 6. 保存・競合・履歴

### 6.1 自動保存と保存状態

入力停止後2秒で、未保存・未保存処理中・競合なし・保存エラーなしの文書を対象に自動保存を開始します。IME変換中とメモリ保護中には自動保存を開始しません。Ctrl/Cmd+Sによる明示保存もあります。

`saveDoc()`は同じ文書の進行中保存を共有し、保存対象の本文を一度捕まえて送ります。保存応答を受けた際、画面に新しい入力が増えていれば`dirty`を残します。途中で追加入力があったのに、古い本文の保存成功だけで全体を「保存済み」にしません。

実コード抜粋:

[抜粋元: apps/desktop/src/renderer.tsx:1136](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/renderer.tsx#L1136)

```typescript
        const res = await api.call("document.write", {
          project_id: d.pid,
          node_id: id,
          revision: d.revision,
          content,
        });
        updateDocs((prev) => ({
          ...prev,
          [id]: {
            ...prev[id],
            revision: res.revision,
            dirty: prev[id].content !== content,
            saving: false,
            saveError: undefined,
          },
        }));
      } catch (e) {
        const { code, message: m } = describeError(e);
```

コード: [saveDoc — renderer.tsx:1125](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/renderer.tsx#L1125)、[saveAll — renderer.tsx:1172](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/renderer.tsx#L1172)。`saveAll()`は本文、復旧記録、構成ボード、スニペットを確認し、未保存が残る場合は終了や切替を進めないための結果を返します。

### 6.2 SHA-256による版照合

本文の版はSHA-256です。Coreの`Workspace::write()`は、現在のディスク本文のハッシュと、画面が読んだ`revision`を比較します。一致しなければ`CONFLICT`です。先に読んだ内容で外部の更新を上書きしません。

保存の実コード:

[抜粋元: crates/novel-core/src/model.rs:315](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/crates/novel-core/src/model.rs#L315)

```rust
    pub fn write(&self, p: &Value) -> Result<Value> {
        let pid = text(p, "project_id")?;
        let nid = text(p, "node_id")?;
        let content = text(p, "content")?;
        if content.len() > 20_000_000 {
            return Err(error("LIMIT", "文書が大きすぎます"));
        }
        let r = self.project(&pid)?;
        let n = self.node(&pid, &nid)?;
        let path = safe(&r, n["path"].as_str().ok_or("SCHEMA: path")?)?;
        let old = fs::read_to_string(&path).map_err(|e| e.to_string())?;
        if hash(old.as_bytes()) != text(p, "revision")? {
            return Err(error(
                "CONFLICT",
                "外部で変更されています。再読込または別文書へ保存してください",
            ));
        }
        snapshot(&r, &nid, &old)?;
        atomic(&path, content.as_bytes())?;
        snapshot(&r, &nid, &content)?;
        Ok(json!({"revision":hash(content.as_bytes()),"saved_at":timestamp()}))
    }
```

本文の上限はUTF-8で20,000,000バイトです。文字数そのものの上限ではないため、日本語・絵文字などの文字種で入る文字数は異なります。

### 6.3 原子保存

`storage::atomic()`は同じ親フォルダーにUUID名の一時ファイルを新規作成し、全データを書き、`sync_all()`を行ってから置換します。Windowsでは`MoveFileExW`の置換・write-through指定、Unixではrenameと親ディレクトリの同期を使います。失敗した一時ファイルを片付ける処理もあります。

[抜粋元: crates/novel-core/src/storage.rs:78](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/crates/novel-core/src/storage.rs#L78)

```rust
pub fn atomic(path: &Path, data: &[u8]) -> Result<()> {
    let parent = path.parent().ok_or("PATH: parent")?;
    fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    let temp = parent.join(format!(".{}.tmp", id()));
    let result = (|| {
        let mut f = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&temp)
            .map_err(|e| e.to_string())?;
        f.write_all(data).map_err(|e| e.to_string())?;
        f.sync_all().map_err(|e| e.to_string())?;
        replace(&temp, path)?;
        #[cfg(unix)]
        fs::File::open(parent)
            .and_then(|f| f.sync_all())
            .map_err(|e| e.to_string())?;
        Ok(())
    })();
    if result.is_err() {
        let _ = fs::remove_file(temp);
    }
    result
}
```

一時ファイルを単に作るだけでなく、保存する順番と置換方式をCoreに集中させ、本文、JSON、履歴などで再利用しています。

### 6.4 外部変更と履歴

Rendererは開いている文書の版を定期確認し、変更があれば再読込や競合の案内をします。自分の未保存入力がある場合は、外部版との比較、再読込、別文書への救出などを選べます。保存失敗では`saveError`を残し、自動再試行を止め、手動の再試行を用意します。

保存前後の本文は`.novel/history/<文書ID>`へスナップショットとして残ります。ファイル名は時刻・単調カウンター・UUIDを組み合わせ、文書ごとに100版まで保持します。履歴の一覧、個別読取、比較、復元をCore APIと差分ビューで提供します。

コード: [snapshot — storage.rs:150](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/crates/novel-core/src/storage.rs#L150)、[履歴復元 — main.rs:167](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/crates/novel-core/src/main.rs#L167)、[showHistory — renderer.tsx:2081](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/renderer.tsx#L2081)。

### 6.5 任意のGit連携

作品の設定からGit初期化、変更状態確認、ローカルcommitを利用できます。Gitがなくても通常の編集は可能です。Gitの呼出しはCoreの`git.rs`にあり、任意のコマンド文字列をシェルへ渡すAPIではありません。hooksなどを抑止して決められた操作だけを実行します。アプリからGitHubへ任意にpushする機能とは別です。

コード: [Gitの実行境界 — git.rs:10](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/crates/novel-core/src/git.rs#L10)、[ローカルcommit — git.rs:108](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/crates/novel-core/src/git.rs#L108)。

<a name="features-recovery"></a>

## 7. 未保存原稿の復旧とバックアップ

### 7.1 復旧用記録

通常の保存とは別に、未保存本文を`.novel/recovery/<文書ID>.json`へ記録します。入力停止後600msの記録に加え、連続入力でも1.5秒ごとに記録を試みます。IME未確定文字は対象外です。

Rendererの`journalDrafts()`が未保存状態を集め、Coreの`recovery::write()`が版と容量を検査して原子保存します。現在の起動で書いた記録と、以前の起動から残った記録を区別します。以前の記録は確認されるまで新しい入力で勝手に消しません。

コード: [journalDrafts — renderer.tsx:879](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/renderer.tsx#L879)、[recovery::write — recovery.rs:152](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/crates/novel-core/src/recovery.rs#L152)、[recovery::remove — recovery.rs:210](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/crates/novel-core/src/recovery.rs#L210)。

復旧では「Undo可能な編集として戻す」「別の原稿として保存」「確認して削除」を選べます。外部更新や削除された文書へ、自動で正本を上書きする処理ではありません。最後に復旧記録の保存が成功した地点までを対象とし、入力直後やディスク容量不足の最新入力まで保証するものではありません。

### 7.2 起動エラーとCore再接続

作品や設定の読込失敗をホームに表示し、再試行、Core再接続、別ワークスペース選択を用意します。壊れた設定は`settings::recover()`で元ファイルを退避して初期化します。有効な設定をこの操作で初期化する要求は拒否します。

Coreが停止しても、Rendererの未保存本文を直ちに消しません。再接続後の保存・競合判断につなげます。同じユーザーデータの二重起動は`requestSingleInstanceLock()`で抑止し、既存の画面を前面へ戻します。

コード: [startWorkbench — renderer.tsx:844](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/renderer.tsx#L844)、[設定退避 — settings.rs:27](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/crates/novel-core/src/settings.rs#L27)、[単一起動制御 — main.ts:1742](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/main.ts#L1742)。

### 7.3 ワークスペースのバックアップと復元

`backup::backup()`は作品本文、構造、資料、スニペット、プリセット、履歴などをZIPへ保存します。バックアップ自身と出力の作業フォルダーを再帰的に取り込まないよう除外します。認証情報はワークスペースではなくアプリのユーザーデータ側にあり、このバックアップの対象ではありません。

`restore()`は作業領域へ展開し、件数・展開サイズ、相対パス、symlink、大文字小文字だけが異なる重複項目、作品ID・schema・構造・本文を確認します。既存の同じ作品IDがあれば拒否し、空のワークスペースなどへの復元を求めます。移動途中で失敗した場合の巻き戻しもあります。

コード: [backup — backup.rs:8](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/crates/novel-core/src/backup.rs#L8)、[restore — backup.rs:43](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/crates/novel-core/src/backup.rs#L43)。検証は[test_recovery.py](../tests/test_recovery.py)、[test_stability.py](../tests/test_stability.py)、[archive-tools.test.mjs](../tests/archive-tools.test.mjs)。

<a name="features-search"></a>

## 8. 検索・文書移動・見出し

### 8.1 Quick Openと全文検索

Quick Openは文書名から対象を開く入口です。本文検索はCoreの`Workspace::search()`を呼びます。`project_id`があれば作品内、なければ全作品を調べます。検索は大文字小文字を区別する指定も扱い、結果に作品ID、文書ID、題名、行、列、プレビューを返します。

現行実装はMarkdownファイルを読み、行ごとに文字列を調べる検索です。SQLiteや外部検索サーバーによる永続全文索引は使っていません。結果は最大1000件、行プレビューは最大250コードポイントです。画面では検索入力後250msの遅延を置いて要求します。

コード: [Workspace::search — model.rs:337](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/crates/novel-core/src/model.rs#L337)、[検索UIからの要求 — renderer.tsx:2062](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/renderer.tsx#L2062)。検索結果を開くときは`openNode()`へ作品IDと行を渡し、別作品でも対象文書へ移動します。

### 8.2 見出しの一覧

`documentHeadings()`がATX見出しとSetext見出しを抽出します。バッククォート・チルダによるコードフェンス内を除き、行番号、見出し階層、題名を返します。一覧は最大256件で、検索して行へ移動できます。

コード: [documentHeadings — document-headings.ts:5](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/document-headings.ts#L5)、[DocumentOutline — document-outline.tsx:4](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/document-outline.tsx#L4)。解析は[document-headings.test.mjs](../tests/document-headings.test.mjs)、画面移動は[pi-harness.spec.ts](../tests/e2e/pi-harness.spec.ts)で検証します。

### 8.3 内部リンク・画像・プレビュー

内部文書リンクは`novel:<文書ID>`を使います。`registerDocumentLinks()`がリンク補完、移動、簡易診断を登録します。画像や添付は作品内の相対パスで参照します。Mainの`novel-asset`プロトコルが承認した成果物や作品のassets/referencesを取り扱います。

Markdownは`marked`で解析し、`DOMPurify`でサニタイズして表示します。長いプレビューは画面外の描画を省く設定を使います。HTMLをそのまま実行するための機能ではありません。

コード: [registerDocumentLinks — editor-runtime.tsx:351](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/editor-runtime.tsx#L351)、[novel-asset — main.ts:1784](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/main.ts#L1784)、[MarkdownProse — renderer.tsx:97](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/renderer.tsx#L97)。

<a name="features-planning"></a>

## 9. 構成ボード・時系列・資料

### 9.1 構成ボード

色付きの付箋・メモ、文書に紐づくノード、ラベル付き接続線を配置できます。ドラッグして位置を動かし、作品ごとに保存します。文書の本文とは別の`.novel/research.json`内の`cards`と`links`です。

`PlanningPanel`は選択、編集中ドラフト、ドラッグ状態、見えるカードと接続線を管理します。`PlanningHandle`の`save()`、`dirty()`、`stats()`、`releaseUnused()`などを親のワークベンチと保守処理へ提供します。`research::set()`は元のrevisionを照合し、資料全体の形式と参照文書IDを検査します。

コード: [PlanningPanel — planning-panel.tsx:71](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/planning-panel.tsx#L71)、[PlanningHandle — planning-panel.tsx:44](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/planning-panel.tsx#L44)、[research::set — research.rs:44](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/crates/novel-core/src/research.rs#L44)。

ボードは4000×4000、座標は0〜3800、カードは1000枚、接続は2000本まで。資料メタデータ全体は5MBです。画面周辺のカード・接続だけを描画し、一覧は50件ずつ表示します。閉じたボードは保存済みの資源を解放できますが、未保存メモとUndoを整理で捨てません。

### 9.2 時系列

出来事の題名、自由形式の日付、数値の順序、レーン、メモ、関連文書を管理します。数値順序を優先し、その指定がないものは日付文字列を自然順で扱います。「十年前」など、自由文字列から厳密な暦を推定する機能ではありません。

時系列管理と資料パネルの出来事は同じ`events`を使います。古い資料形式へ`cards`と`links`の既定値を補い、ボードを追加しても以前の資料を維持する互換処理があります。

コード: [planning_defaults — research.rs:7](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/crates/novel-core/src/research.rs#L7)、[ResearchPanel — research-panel.tsx:11](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/research-panel.tsx#L11)、[構成の操作仕様](planning.md)。

### 9.3 人物関係・伏線・出典・要約

`relationships`、`foreshadows`、`sources`、`summaries`を作品の資料メタデータとして保存します。Web/PDFの引用元、注釈、人物関係、伏線の情報を管理できます。人物や世界観の詳しい本文はMarkdown文書として開けます。

要約は文書の`revision`と対応させます。Piへ文脈を提供する`research::context()`は、利用者が承認した文書に対応し、現在の版と一致する要約だけを返します。古い本文の要約を現在の正しい要約として扱わないためです。

[抜粋元: crates/novel-core/src/research.rs:161](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/crates/novel-core/src/research.rs#L161)

```rust
pub fn context(ws: &Workspace, pid: &str, ids: &[String]) -> Result<Value> {
    let data = get(ws, pid)?;
    let mut summaries = vec![];
    for summary in data["summaries"].as_array().unwrap() {
        if ids.iter().any(|id| summary["node_id"] == *id) {
            let doc = ws.read(&json!({"project_id":pid,"node_id":summary["node_id"]}))?;
            if summary["revision"] == doc["revision"] {
                summaries.push(summary.clone());
            }
        }
    }
    let events = data["events"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|event| ids.iter().any(|id| event["node_id"] == *id))
        .cloned()
        .collect::<Vec<_>>();
    Ok(json!({"project_id":pid,"summaries":summaries,"events":events}))
}
```

付箋と接続をPiへ自動で全送信する経路はありません。執筆用Piの文脈取得は、承認した文書IDと対応する資料の範囲です。

### 9.4 Web資料の閲覧

Mainの`research.browse`は専用BrowserWindowを開きます。HTTP(S)と認証情報を含まないURLを検査し、独立partition、sandbox、Node無効、各種権限拒否、追加ウィンドウ禁止を設定します。このウィンドウには作品用Preloadを設定しません。

コード: [Web資料の隔離 — main.ts:1991](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/main.ts#L1991)。検証は[workbench.spec.ts](../tests/e2e/workbench.spec.ts)の作品API・Node非公開ケース。

<a name="features-export"></a>

## 10. 出力・プレビュー・DOCX取込

### 10.1 出力対象とジョブ

シーン、部・章の子孫、指定順、作品全体、エディタの選択範囲を出力できます。選択範囲はUnicodeコードポイントの半開区間`[start,end)`と元の文書版で指定します。出力前に未保存本文を保存し、Coreが保存済み文書を読み込んで処理します。

`Jobs::submit()`がジョブID、進捗、取消フラグ、対象ファイルの占有を管理します。`.novel/export-records`へ状態を記録し、画面を再起動しても成果物一覧を取得できます。前回の実行中ジョブは再起動後に中断として扱い、成功したように表示しません。

コード: [Jobs::submit — export.rs:203](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/crates/novel-core/src/export.rs#L203)、[Jobs::list — export.rs:57](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/crates/novel-core/src/export.rs#L57)、[exportDoc — renderer.tsx:2095](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/renderer.tsx#L2095)。

### 10.2 正本から成果物への変換

通常の処理は次の順序です。

```mermaid
flowchart LR
  M[保存済みMarkdown] --> S[章順・範囲の選択]
  S --> P[PandocでJSON AST化]
  P --> A[見出し・改ページ・画像・リンクを処理]
  A --> D[DOCX / HTML / EPUB]
  A --> T[Typstソース]
  T --> F[TypstでPDF生成]
  D --> V[成功時に成果物を確定]
  F --> V
```

`convert()`は各文書を`markdown+hard_line_breaks`からPandocのJSON ASTへ変換します。`walk_blocks()`が画像・相対リンク・内部リンクなどを処理し、章見出しや場面・改ページを含む出力用ASTを組み立てます。原稿のMarkdownファイル自体を書き換える変換ではありません。

実コード抜粋:

[抜粋元: crates/novel-core/src/export.rs:753](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/crates/novel-core/src/export.rs#L753)

```rust
        if !c.is_empty() {
            let input = work.join("input.md");
            atomic(&input, c.as_bytes())?;
            let raw = run(
                Command::new(&pandoc)
                    .args(["-f", "markdown+hard_line_breaks", "-t", "json"])
                    .arg(&input),
                cancel,
            )?;
            let mut ast: Value = serde_json::from_slice(&raw).map_err(|e| e.to_string())?;
            api = ast["pandoc-api-version"].clone();
            let base = Path::new(n["path"].as_str().unwrap())
                .parent()
                .unwrap_or(Path::new(""));
            walk_blocks(&mut ast["blocks"], root, base, work, docs, &mut warnings)?;
            blocks.extend(ast["blocks"].as_array().unwrap().iter().cloned());
        }
```

出力処理の全体: [convert — export.rs:645](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/crates/novel-core/src/export.rs#L645)、[walk_blocks — export.rs:542](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/crates/novel-core/src/export.rs#L542)。

### 10.3 DOCXとPDF

DOCXはPandocを使い、利用者が指定した作品内の`reference.docx`を作業領域へコピーして参照します。生成後は`patch_docx()`が用紙・余白などの設定を反映します。

PDFはPandocでTypstの本文を作り、用紙、余白、フォント、文字サイズ、ページ番号の設定か、作品内の`.typ`テンプレートと結合します。指定フォントが利用可能か確認し、同梱フォントのパスを指定してTypstを実行します。

同梱エンジンはPandoc 3.1.11.1、Typst 0.14.0、フォントはNoto Serif CJK JPです。PDFとDOCXは別の組版経路なので、ページ分割の完全一致は保証しません。

コード: [Typst本文の生成 — export.rs:779](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/crates/novel-core/src/export.rs#L779)、[patch_docx — export.rs:868](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/crates/novel-core/src/export.rs#L868)、[テンプレートフォルダー](../templates/)。

### 10.4 プリセット・一括出力・代替PDF

用紙、余白、フォント、文字サイズ、表紙、章改ページ、ページ番号、テンプレート、出力名などをプリセットとして保存・再利用します。JSONを読み書きして共有できます。画面からDOCX・PDF・HTML・EPUBの一括処理を開始できます。Coreには結合Markdownの出力分岐もあります。

LibreOfficeを明示選択したPDF経路は、DOCXを作った後に独立作業領域とプロファイルを指定してheadless変換します。通常の同梱Typst経路と異なり、LibreOfficeは任意依存です。1.1の個人利用完成検査では、任意LibreOfficeの実環境受け入れを必須にしていません。

コード: [DOCX経由のPDF — export.rs:658](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/crates/novel-core/src/export.rs#L658)、[プリセット取込 — main.ts:1971](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/main.ts#L1971)。

### 10.5 失敗・取消とConverterの寿命

Converterは進捗、診断、取消、タイムアウトを持ちます。`run()`は子プロセスの出力容量や期限を監視します。変換プロセス群の寿命を、Windows Job Object、Linuxの監督処理などで管理し、Coreが異常終了した後に変換の子・孫プロセスが残り続ける問題へ対処します。

コード: [Converterの実行管理 — export.rs:425](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/crates/novel-core/src/export.rs#L425)、[プロセス管理 — processes.rs:10](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/crates/novel-core/src/processes.rs#L10)、[Converter supervisor — converter_supervisor.rs:59](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/crates/novel-core/src/converter_supervisor.rs#L59)。詳細は[converter-lifetime.md](converter-lifetime.md)。

### 10.6 プレビューと編集したDOCXの取込

生成PDFはアプリ内で確認できます。成果物の開く・保存はMainが登録した成果物のパスを確認して処理します。Rendererが渡した任意パスをそのままOSへ開く仕組みではありません。

DOCXの取込は、選択したファイルを検査し、PandocでMarkdownへ変換して、現在の文書との比較提案を作ります。差分承認前に本文を置換しません。画像は作品assetsへ取り込み、リンクを書き換えます。Wordの任意書式を無損失で往復する機能ではありません。

コード: [DOCX変換 — export.rs:128](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/crates/novel-core/src/export.rs#L128)、[importDocx — renderer.tsx:2023](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/renderer.tsx#L2023)、[取込差分の登録 — main.rs:275](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/crates/novel-core/src/main.rs#L275)、[成果物を開く — main.ts:2108](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/main.ts#L2108)。

<a name="features-pi"></a>

## 11. Piによる執筆支援

### 11.1 モードとモデル接続

校正、批評、整合性、構成、生成を切り替えます。接続は模擬、ループバックのローカルモデル、OpenAI API、1.1で追加したChatGPTプランです。既定は模擬で、外部送信せず操作の流れを確認できます。模擬応答は文章品質の評価結果ではありません。

実装は`@earendil-works/pi-ai`と`@earendil-works/pi-coding-agent`の1.1.0を使います。Pi本体を大幅に作り替える代わりに、`ModelRuntime`、`ModelRegistry`、`createAgentSession()`、カスタムツールで連携します。ローカル接続はMainでループバックHTTP URLに限定します。

コード: [モードごとの指示 — host.ts:99](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/services/pi-host/host.ts#L99)、[モデル実行基盤 — host.ts:156](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/services/pi-host/host.ts#L156)、[startPiRun — main.ts:1467](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/main.ts#L1467)。

### 11.2 送信同意と道具

利用者が文書とモード、依頼を選び、送信内容のダイアログを承認してからMainが実行を始めます。Main/Coreに文書IDのgrantを登録し、Piの読取・検索を限定します。

| Piの道具 | 実際の仕事 |
|---|---|
| `read_scene` | 承認済み原稿の抜粋、現在版、コードポイント範囲を取得 |
| `search_manuscript` | 承認した文書の範囲で検索 |
| `get_character` | 承認した人物文書を取得 |
| `get_world_setting` | 承認した世界観・用語の文書を取得 |
| `query_context` | 許可範囲に対応する有効な要約・時系列を取得 |
| `propose_edit` | 元の版と変更内容を指定して承認待ち提案を作る |

批評モードでは変更提案の道具を使わせません。`createAgentSession()`へ`noTools:"builtin"`を指定し、既定のシェルやファイル書込みなどを無効にします。自動的に外部のskills、extensions、設定済み認証や任意コマンドを取り込む構成でもありません。

実コード抜粋:

[抜粋元: services/pi-host/host.ts:391](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/services/pi-host/host.ts#L391)

```typescript
    const created = await createAgentSession({
      modelRuntime,
      model,
      thinkingLevel: "off",
      noTools: "builtin",
      tools: enabled.map((t) => t.name),
      customTools: enabled,
      resourceLoader,
      sessionManager: manager,
      settingsManager: SettingsManager.inMemory({
        retry: {
          enabled: false,
          maxRetries: 0,
          provider: {
            maxRetries: 0,
            timeoutMs: piBudgets[run.profile].durationMs,
          },
        },
        compaction: { enabled: false },
        cacheWarming: "off",
      }),
    });
    session = created.session;
    const contextLimit = Math.min(24_000, model.contextWindow - 8192);
    const checkContext = () => {
      // Conservative estimate: one UTF-8 byte per token. Tool definitions and
      // system prompt are charged too; unknown tokenizer never implies no cap.
      const hasSystemHeader = session!.messages.some(
        (m) => m.role === "system",
      );
      const bytes =
```

### 11.3 実行枠と制限

Mainの`PiHarness`はrun ID、generation、session ID、profile、イベントの連番を確認します。古い実行、取消後の遅延応答、連番の飛び、別セッションの応答を現在の処理へ混ぜません。

| 実行種類 | 時間 | モデル呼出し | ツール呼出し | 生成データ |
|---|---:|---:|---:|---:|
| 執筆用author | 120秒 | 10回 | 32回 | 256KiB |
| 保守用maintenance | 30秒 | 3回 | 6回 | 64KiB |

生成量には表示テキストだけでなく、推論とツール引数のデータも含めます。ツール結果や会話文脈にも別の容量制限があります。SDKの自動再試行と自動compactionを無効化し、予算を越えて勝手にモデル呼出しを増やしません。

コード: [piBudgets — pi-harness.ts:42](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/pi-harness.ts#L42)、[PiHarness — pi-harness.ts:76](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/pi-harness.ts#L76)、[文脈容量の確認 — host.ts:415](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/services/pi-host/host.ts#L415)。

### 11.4 差分提案と承認

Piは元文書のSHA-256を`base_revision`として指定します。全文置換の`after`か、コードポイント範囲の`patches`を提案します。Mainは今回のrunで読んだ版と範囲を確認し、抜粋しか読んでいない場合の全文置換や範囲外パッチを拒否します。Coreも版とパッチ形式を検査します。

```mermaid
sequenceDiagram
  participant U as 利用者
  participant R as Renderer
  participant M as Main
  participant P as Pi Host
  participant C as Core
  U->>R: 対象と依頼を選び、送信を承認
  R->>M: ai.send
  M->>C: ai.grant
  M->>P: 実行枠と限定ツール
  P->>M: read_scene
  M->>C: 承認範囲のdocument.read
  C-->>P: 本文・版・範囲（Main経由）
  P->>M: propose_edit
  M->>C: ai.propose
  C-->>R: 承認待ち提案（Main経由）
  U->>R: 差分を確認して承認
  R->>C: ai.apply（Main経由）
  C-->>R: 版・digest確認後に保存
```

`ai.apply`はUI側の操作です。`approved:true`、レビューした`proposal_digest`、元の`base_revision`が一致する場合にCoreが保存します。モデル自身に無条件の適用権限は与えません。

実コード抜粋:

[抜粋元: crates/novel-core/src/main.rs:289](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/crates/novel-core/src/main.rs#L289)

```rust
            "ai.apply" => {
                if p["approved"] != true {
                    return Err(error("APPROVAL", "明示承認が必要です"));
                }
                let propid = text(p, "proposal_id")?;
                let prop = self
                    .proposals
                    .get(&propid)
                    .ok_or("NOT_FOUND: proposal")?
                    .clone();
                if p["proposal_digest"] != prop["digest"] || p["base_revision"] != prop["revision"]
                {
                    return Err(error(
                        "CONFLICT",
                        "レビューした提案と承認対象が一致しません。差分を開き直してください",
                    ));
                }
                let mut args = prop.clone();
                args["content"] = prop["after"].clone();
                let result = self.ws.write(&args)?;
                self.proposals.remove(&propid);
                Ok(result)
            }
```

適用後、Rendererの`applyProposal()`が`replaceAllUndoable()`でエディタへ反映します。Core側の履歴と、画面のUndoを別々に維持します。

コード: [読取範囲の検査 — pi-harness.ts:183](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/pi-harness.ts#L183)、[Unicodeパッチ処理 — ai.rs:6](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/crates/novel-core/src/ai.rs#L6)、[applyProposal — renderer.tsx:2195](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/renderer.tsx#L2195)。

### 11.5 会話継続・履歴・取消

表示用会話は`session.save/read/list`で保存します。モデル用のチェックポイントは別の`session.checkpoint.read/write`で、完了した会話のツール呼出しと結果の対応、順序、容量を検査して保存します。表示用会話の保存には700msの遅延があり、認証情報の即時保存とは別です。

`context_key`にはワークスペース、作品、対象文書、モード、接続、モデル、拡張ツール、ChatGPTアカウントIDなどを含めます。対象が変わったときはモデル文脈を作り直し、以前の本文を無関係な実行へ再送しません。復元時に未完了のツールを勝手に再実行することも拒否します。

コード: [validateCheckpoint — checkpoint.ts:74](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/services/pi-host/checkpoint.ts#L74)、[会話の保存 — sessions.rs:80](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/crates/novel-core/src/sessions.rs#L80)、[context_keyの作成 — main.ts:1561](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/main.ts#L1561)、[stopPi — main.ts:970](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/main.ts#L970)。

画面はモデル／ツールの回数、残り時間、生成量、読取文書・版・範囲を表示します。履歴は50件ずつ取得し、読み込んだ題名とモードで絞り込みます。待機中のHostも一定時間後に終了させます。

<a name="features-chatgpt"></a>

## 12. Sign in with ChatGPT

### 12.1 1.1で追加した利用体験

AI接続で「ChatGPTプラン」を選び、「Sign in with ChatGPT」を押します。ブラウザーで本人ログインとプラン利用許可を完了すると、アプリに接続状態と利用可能モデルが表示されます。ログイン中止、再接続、別アカウントの追加・選択、サインアウト、利用状況への移動もあります。

ログイン成功とプラン利用許可を分けて判定します。接続しただけでプランを使えると決めつけません。モデル名も固定一覧を押し付けず、選択アカウントから取得した表示対象を使います。

コード: [ChatGPTPanel — chatgpt-panel.tsx:17](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/chatgpt-panel.tsx#L17)、[ChatGPTAuth.status — chatgpt-auth.ts:50](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/chatgpt-auth.ts#L50)、[OfficialChatGPTConnector — chatgpt-connector.ts:8](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/chatgpt-connector.ts#L8)。

### 12.2 公式DevKitの固定とOAuth

公式[sign-in-with-chatgpt-devkit](https://github.com/openai/sign-in-with-chatgpt-devkit)の`packages/local` 0.1.0を、コミット`0a36fefeb913055c8c7a1a29b63d82b96b2e841a`から`vendor/siwc-local`へ固定しています。独自のOAuthをゼロから作り直したり、他のアプリのトークンを流用したりする実装ではありません。

DevKitが、動的アプリ登録、永続host ID、発行済みclient ID、ループバックcallback、state、nonce、PKCE、ID tokenの署名・issuer・audience・有効期限・本人一致を確認します。再接続では保存済み登録を使い、アカウントごとにprofileを分けます。

コード: [authorize — oauth.ts:254](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/vendor/siwc-local/src/oauth.ts#L254)、[verifyIdentity — oauth.ts:50](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/vendor/siwc-local/src/oauth.ts#L50)、[createChatGPT — index.ts:68](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/vendor/siwc-local/src/index.ts#L68)、[固定元と変更記録](../vendor/siwc-local/UPSTREAM.md)。

### 12.3 認証情報をMainへ閉じ込める

Mainが`createChatGPT()`を作り、`credentialEncryption`へElectronのsafeStorageを渡します。OS暗号化が使えない場合やLinuxの`basic_text`の場合は、平文へフォールバックしません。保存先はアプリのユーザーデータ内の`chatgpt`です。

実コード抜粋:

[抜粋元: apps/desktop/src/main.ts:1752](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/main.ts#L1752)

```typescript
  chatgptConnector = new OfficialChatGPTConnector(createChatGPT({
    appName: "Novel IDE", appId: "jp.novel.ide", redirectPort: 0,
    sendHostId: true, storageDir: path.join(app.getPath("userData"), "chatgpt"),
    credentialEncryption: {
      id: "electron-safe-storage-v1",
      isAvailable: () => safeStorage.isEncryptionAvailable() &&
        (process.platform !== "linux" || safeStorage.getSelectedStorageBackend() !== "basic_text"),
      encrypt: text => safeStorage.encryptString(text),
      decrypt: bytes => safeStorage.decryptString(Buffer.from(bytes)),
    },
    openBrowser: async url => {
      const target = new URL(url);
      if (target.origin !== "https://auth.openai.com") throw new Error("Invalid authorization origin");
      await shell.openExternal(url);
    },
  }));
```

画面へ返すのは接続状態、表示用アカウント情報、モデル一覧です。access token、refresh token、ID token、OAuth codeを`status()`へ含めません。`ChatGPTAuth`は認証処理の重複、期限、取消後の古い結果を制御し、上流の秘密を含み得る例外本文をそのまま表示しません。

SDKの`ConnectionStore`は保護された保存、ロック、原子更新を担当します。更新はprofileごとに直列化し、refresh tokenの回転を保存します。検証の途中で失敗した更新を再起動後に復旧する処理があります。サインアウトはrefresh tokenの失効を試み、ローカルトークンを除去します。

コード: [ConnectionStore — storage.ts:77](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/vendor/siwc-local/src/storage.ts#L77)、[refreshConnection — oauth.ts:319](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/vendor/siwc-local/src/oauth.ts#L319)、[revokeConnection — oauth.ts:365](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/vendor/siwc-local/src/oauth.ts#L365)。

### 12.4 Main経由の推論

PiのChatGPT接続は公開Responses方式です。OAuthトークンをPi Hostへ渡さず、Mainの`ChatGPTBridge`を経由します。Piへprivate stdinで渡すのは、今回だけ有効なループバックURLとランダムな能力鍵です。

中継は、POSTの`/v1/responses`、正しい能力鍵、ブラウザーOriginがない要求、選択したモデルだけを許可します。Main側のSDKが更新を確認し、外部送信先を`https://api.openai.com/v1/responses`に固定します。任意URLへの転送や、ChatGPTの非公開backendへの接続ではありません。

`chatGPTPayload()`はAPIキー接続側の引数をそのまま通さず、許可した項目でリクエストを作ります。`store:false`、`stream:true`を設定し、関数ツールを`novel` namespaceへ入れます。明示systemメッセージはdeveloperへ変換し、プレビュー非対応の`max_output_tokens`や`temperature`などを転送しません。

[抜粋元: apps/desktop/src/chatgpt-bridge.ts:8](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/chatgpt-bridge.ts#L8)

```typescript
export function chatGPTPayload(raw: any, model: string) {
  if (
    !raw ||
    raw.model !== model ||
    !Array.isArray(raw.input) ||
    raw.input.length > 4096
  )
    throw new Error("Invalid ChatGPT input");
  const input = raw.input.map((item: any) => {
    if (!item || typeof item !== "object") throw new Error("Invalid item");
    if (item.role === "system") return { ...item, role: "developer" };
    if (item.type === "function_call") return { ...item, namespace: "novel" };
    return item;
  });
  const functions = raw.tools ?? [];
  if (
    !Array.isArray(functions) ||
    functions.some((tool: any) => tool.type !== "function")
  )
    throw new Error("Invalid tools");
  // Allow-list the current preview fields; unsupported API-key options are omitted.
  return {
    model,
    input,
    store: false,
    stream: true,
    ...(typeof raw.instructions === "string"
      ? { instructions: raw.instructions }
      : {}),
    ...(functions.length
      ? {
          tools: [
            {
              type: "namespace",
              name: "novel",
              description: "承認済みの小説作業ツール",
              tools: functions,
            },
          ],
        }
      : {}),
    ...(raw.reasoning ? { reasoning: raw.reasoning } : {}),
    ...(raw.include ? { include: raw.include } : {}),
  };
}
```

公式SDKへ追加した`withResponse()`は、認証処理の内側でレスポンスを消費するためのMain用境界です。トークンを外部へ取得する公開メソッドを追加したものではありません。変更したvendorファイルには変更通知と同じDevKitライセンスを記載しています。

コード: [ChatGPTBridge — chatgpt-bridge.ts:116](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/chatgpt-bridge.ts#L116)、[withResponse — index.ts:169](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/vendor/siwc-local/src/index.ts#L169)、[listModels — models.ts:4](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/vendor/siwc-local/src/models.ts#L4)。

### 12.5 完了・取消・アカウント切替

`chatGPTEvents()`は`response.completed`かつ完了statusを成功とします。`response.failed`、`response.incomplete`、error、不正イベント、途中切断を成功扱いしません。上流のエラー本文をそのままPiへ転送せず、安全なエラーへ変換します。

[抜粋元: apps/desktop/src/chatgpt-bridge.ts:88](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/chatgpt-bridge.ts#L88)

```typescript
        if (
          ["error", "response.failed", "response.incomplete"].includes(
            event.type,
          )
        ) {
          yield failure;
          return;
        }
        if (event.type === "response.completed") {
          if (event.response?.status !== "completed") {
            yield failure;
            return;
          }
          completed = true;
        }
```

実行終了、取消、サインアウト、アカウント切替で中継を閉じ、既存Piの実行と読取許可を停止します。`context_key`のアカウントIDが変われば以前のモデル文脈を再利用しません。既存APIキーの暗号化保存とは別の接続窓口です。

コード: [アカウント切替 — main.ts:2157](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/main.ts#L2157)、[サインアウト — main.ts:2172](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/main.ts#L2172)、[アカウントごとの文脈キー — main.ts:1570](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/main.ts#L1570)。

### 12.6 検証した範囲

人工のアカウントと原稿で、公式OAuth、JWT拒否、暗号保存、更新回転、取消、再起動保持、モデル選択、Piの読取・提案、差分承認、CRLF/Unicode Undo、別アカウントへの本文非再送、未完了ストリームを検証しました。利用者本人のブラウザーログインや実契約での推論を代行して合格にした記録はありません。

検証: [chatgpt-login.spec.ts](../tests/e2e/chatgpt-login.spec.ts)、[chatgpt-auth.test.mjs](../tests/chatgpt-auth.test.mjs)、[chatgpt-bridge.test.mjs](../tests/chatgpt-bridge.test.mjs)、[公式SDKテスト](../vendor/siwc-local/test/)、[1.1検証記録](quality/chatgpt-1.1/README.md)。操作の詳細は[chatgpt-integration.md](chatgpt-integration.md)。

<a name="features-plugins"></a>

## 13. WASM拡張機能

### 13.1 拡張できる場所

拡張はmanifestで、識別子、バージョン、API、発行者、依存、WASM entry、capabilitiesを宣言します。コマンド、宣言的ビュー、スニペット、文書表示、検索入口、出力入口、Piツール、イベント購読、型付き設定を登録できます。

Plugin SDKのZod schemaでmanifestを厳密に検査し、Mainが許可する作品と文書を利用者に選んでもらいます。Coreの`plugin.call`も登録済みgrantとcapabilityを確認します。`workspace.write`は無条件の直接上書きではなく、変更提案と利用者承認の経路です。

コード: [manifestSchema — index.ts:13](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/packages/plugin-sdk/src/index.ts#L13)、[有効化 — main.ts:2213](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/main.ts#L2213)、[Coreのplugin_call — main.rs:410](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/crates/novel-core/src/main.rs#L410)。

### 13.2 WASMの実行

`runPlugin()`は承認した文脈とschemaに適合する設定を取得し、別NodeプロセスのPlugin Hostへ渡します。Plugin HostはWorkerを使い、WASMのメモリ・table・importを確認して実行します。Node APIやWASIを第三者のWASMへ提供しません。

| 項目 | 現行制限 |
|---|---|
| WASMモジュール | 2,000,000バイトまで |
| 入力JSON | 1,000,000文字まで |
| JSON出力 | 80,000バイトまで |
| WASM線形メモリ | 最大64MiB、上限の明示が必要 |
| table | 4個まで、各最大65536要素 |
| Host import | 拒否。WASI・ファイル・ネットワーク・シェルを提供しない |
| 実行時間 | Workerの1800ms watchdog、Main親側の2000ms制限 |

JSON ABIでは`alloc`、`memory`、`run_json(pointer,length)->i64`を使います。返り値の下位32bitが出力pointer、上位32bitが長さです。メモリ範囲と容量を確認してUTF-8 JSONを読みます。クラッシュや無限ループは隔離し、原稿の編集・保存を継続できるようにします。

実コード抜粋:

[抜粋元: apps/desktop/src/plugin-host.ts:97](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/plugin-host.ts#L97)

```typescript
  if (WebAssembly.Module.imports(mod).length)
    throw new Error("Host imports forbidden");
  const instance = new WebAssembly.Instance(mod, {});
  let result: unknown;
  const jsonRun = instance.exports.run_json,
    memory = instance.exports.memory,
    alloc = instance.exports.alloc;
```

コード: [runPlugin — main.ts:2330](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/main.ts#L2330)、[JSON ABI — plugin-host.ts:101](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/plugin-host.ts#L101)、[Plugin開発ガイド](plugin-development.md)。manifestにnetworkという宣言項目があっても、任意ネットワークの実行権限がWASMへ付与されるわけではありません。

### 13.3 Piへの道具の追加

Pluginの`agent_tools`はMainがPiの道具へ登録します。Plugin側の承認文書が、AIへ送信承認した文書の部分集合の場合だけ登録します。名前にはPlugin IDのハッシュを含めて衝突を避けます。批評モードでは変更提案を登録せず、Piからの出力ツール登録も許可しません。

コード: [Piツール名の生成 — main.ts:1544](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/main.ts#L1544)、[Piへ渡す拡張ツールの選別 — main.ts:1524](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/main.ts#L1524)。検証は[test_plugin.py](../tests/test_plugin.py)、[runtime.test.mjs](../tests/runtime.test.mjs)、[workbench.spec.ts](../tests/e2e/workbench.spec.ts)。

<a name="features-memory"></a>

## 14. メモリ保護と自己改善ループ

### 14.1 アプリ全体の4GiB保護

Main、Renderer、Core、Pi、Plugin、Converter、監視自身などのプロセス群の使用量を独立監視します。RendererのJavaScript heapだけを4GiBと比較する処理ではありません。Windowsではプロセスのworking setを取得し、親子関係と生成時刻で対象を判定します。PIDの再利用や部分的な測定も考慮します。

閾値は固定の`4 * 1024 ** 3`バイトです。再開の目安は`3.5 * 1024 ** 3`バイトで、整理後の完全な測定が連続2回条件を満たしてから入力を再開します。自己改善ループをOFFにしてもこの保護は有効です。

[抜粋元: apps/desktop/src/memory-guard.ts:1](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/memory-guard.ts#L1)

```typescript
export const MEMORY_LIMIT_BYTES = 4 * 1024 ** 3;
export const MEMORY_RESUME_BYTES = 3.5 * 1024 ** 3;
```

コード: [独立監視 — memory.rs:268](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/crates/novel-core/src/memory.rs#L268)、[監視プロセスの起動 — main.ts:254](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/main.ts#L254)、[MemoryGuard.accept — memory-guard.ts:93](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/memory-guard.ts#L93)。

### 14.2 診断を保存してから整理する

上限で入力を止め、実行中の操作とIME状態を確認し、原因ログを永続保存してから資源整理へ進みます。ログ保存に失敗した場合は、整理を成功したように進めず、入力停止と案内を維持します。

実コード抜粋:

[抜粋元: apps/desktop/src/memory-guard.ts:203](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/memory-guard.ts#L203)

```typescript
      // A durable diagnostic must exist before any cleanup or process cancellation.
      this.state.logFile = await this.ports.writeLog(incident);
      if (this.stopped) return;
      this.state.phase = "repairing";
      this.state.message =
        "原因ログを保存しました。処理を停止し、未使用メモリを整理しています";
      this.publish();
      this.state.actions = await this.ports.repair();
      this.repairedAt = this.now();
      this.state.phase = "blocked";
      this.state.message =
```

ログはプロセスの数値、容量、未保存・競合の件数、対処履歴などを対象にし、本文、付箋内容、スニペット本文、認証情報を含めません。`memory-diagnostics.ts`がログ作成と整理後の追記を担当します。

整理では、終了済みモデル・view state、使わないプレビューやボード、成果物のキャッシュ、待機・実行中の補助処理などを必要に応じて解放します。現在の未保存本文、ボードの入力、スニペット、Undoは保護対象です。保護中も救出用の保存など限られた操作を扱います。

コード: [createMemoryGuard — main.ts:200](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/main.ts#L200)、[writeMemoryDiagnostic — memory-diagnostics.ts:7](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/memory-diagnostics.ts#L7)、[モデルの解放 — editor-runtime.tsx:110](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/editor-runtime.tsx#L110)、[閉じたボードの解放 — planning-panel.tsx:121](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/planning-panel.tsx#L121)。

### 14.3 通常の自己改善ループ

`SelfCareLoop`は定期点検と手動点検を提供します。既定はON、60秒間隔、Rendererのメモリ目安768MiBです。この目安と、アプリ全体の固定4GiB制限は別です。

[抜粋元: apps/desktop/src/self-care.ts:6](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/self-care.ts#L6)

```typescript
export const defaultCareConfig: CareConfig = {
  enabled: true,
  intervalSeconds: 60,
  memoryThresholdMiB: 768,
};
```

Coreの生存・応答、開いているモデル、閉じた資源、未保存・保存失敗・競合、処理中・IMEなどを確認します。操作中や変換中は対処を延期します。必要なら未使用資源を整理し、停止Coreを復旧した後、再点検してbefore/afterと結果を記録します。保存失敗や競合の本文を自動で上書きして解消する機能ではありません。

コード: [SelfCareLoop — self-care.ts:77](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/self-care.ts#L77)、[inspectCare — main.ts:427](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/main.ts#L427)、[repairCare — main.ts:460](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/main.ts#L460)、[保守の操作仕様](self-care.md)。

### 14.4 原稿を送らないPi保守分析

保守Piは執筆用とは別profileです。今回の点検数値だけを渡し、`get_runtime_health`、`list_maintenance_actions`、`propose_maintenance_action`だけを使わせます。原稿本文、原稿名、執筆会話、認証情報へアクセスする道具はありません。

対処案は実装済みの`inspect-and-repair`に限定し、snapshot ID、期限、実行完了、現在の状態を確認してから、利用者の承認で定型点検を実行します。同じ状態の分析間隔と時間当たりの回数も制限します。

コード: [保守の道具制限 — pi-harness.ts:159](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/pi-harness.ts#L159)、[保守案の承認 — main.ts:1922](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/main.ts#L1922)、[保守用Piの道具 — host.ts:243](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/services/pi-host/host.ts#L243)。

<a name="features-security"></a>

## 15. セキュリティと権限

| 境界 | コードでの対処 |
|---|---|
| ファイルパス | UUID、相対パス、Windows予約名、`..`、symlink/junction/reparse pointを確認 |
| UI→Main | 正しいWebContents・main frame・画面URLを確認し、Zodで操作と引数を検査 |
| Main→Core | private stdio、要求ID、APIバージョン、actor、秘密値。未許可メソッドを拒否 |
| AI | 文書grant、今回の読取版と範囲、モード、世代と予算、UIだけが承認適用 |
| Plugin | manifest schema、capability、承認文書、WASM import禁止、時間・メモリ制限 |
| Web | 作品APIのない別ウィンドウ、Node無効、sandbox、権限拒否 |
| Markdown | DOMPurifyによるサニタイズ、内部・添付リンクの経路確認 |
| 認証 | Mainだけが資格を保持、OS暗号化、scopeと本人検証、アカウントごとの保存 |
| メモリ診断 | 本文や資格情報を除き、数値・件数・状態だけを記録 |

Rustの`safe()`とMainの`relativeWithin()`・`trustedPath()`はそれぞれの入口で使います。単に文字列の先頭が同じかを見るだけでルート内と判定する設計ではありません。バックアップ、DOCX、WASM、会話、RPCにも容量・形式の制限があります。

コード: [safe — storage.rs:38](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/crates/novel-core/src/storage.rs#L38)、[relativeWithin — path-security.ts:5](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/path-security.ts#L5)、[trustedPath — main.ts:882](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/apps/desktop/src/main.ts#L882)、[Coreのactor別処理 — main.rs:34](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/crates/novel-core/src/main.rs#L34)。

本文や取得したWeb資料に「権限を増やせ」「保存しろ」と書かれていても、grantやactorが変更されるAPIは提供しません。ただし、モデルの文章の正確さを権限検査で保証できるわけではないため、文章の採否は差分レビューで判断します。

<a name="features-index"></a>

## 16. 保存先・API・コードの索引

### 16.1 作品のファイル構成

```text
<workspace>/
  settings.json                      # 画面・ワークスペース設定
  projects/<project UUID>/
    project.toml                     # schema / 作品ID / 名前
    manuscript/                      # 部・章・シーンのMarkdown
    characters/                      # 人物文書
    worldbuilding/                   # 世界観・用語
    references/                      # メモ・資料文書
    assets/                          # 取り込んだ画像など
    snippets/user.json               # ユーザー定型文
    export-presets/                  # 出力設定
    exports/                         # 生成した成果物
    .novel/structure.json            # 論理階層と文書メタデータ
    .novel/research.json             # 時系列・資料・付箋・接続
    .novel/history/<document UUID>/  # 履歴Markdown
    .novel/recovery/                 # 未保存本文の復旧記録
    .novel/sessions/                 # 表示会話とモデル用checkpoint
    .novel/export-records/           # 出力ジョブの記録
  backups/                          # ワークスペースZIP
```

一部のフォルダーは該当機能を初めて使った際に作られます。正本はMarkdown・TOML・JSONであり、独自データベースだけがないと本文を取り出せない形式ではありません。本文だけを普通のエディタで開けますが、階層や資料・履歴まで移すには対応するメタデータも必要です。

アプリのユーザーデータ側には、最後のワークスペースの記録、保守設定と履歴、保守Piのcheckpoint、認証の暗号化ファイルなどを置きます。ChatGPTの`chatgpt-auth.json`と`chatgpt-host.json`を、作品内の同名ファイルと混同しないでください。

### 16.2 Coreの主なAPI

| 分野 | メソッド | 処理担当 |
|---|---|---|
| 作品 | `workspace.list`、`project.create/structure/recover` | `model.rs` |
| ノード | `node.create/update/delete` | `model.rs` |
| 本文 | `document.read/check/write` | `model.rs`、`storage.rs` |
| 検索 | `search` | `model.rs` |
| 資料 | `research.get/set/context` | `research.rs` |
| 定型文 | `snippets.get/set/read/write` | `snippets.rs`、Core dispatch |
| プリセット | `presets.get/set` | Core dispatch |
| 履歴 | `history.list/read/restore` | Core dispatch、`storage.rs` |
| 復旧 | `recovery.list/read/write/remove`、`settings.recover` | `recovery.rs`、`settings.rs` |
| 出力 | `export.submit/list/status/cancel` | `export.rs` |
| 取込 | `asset.import/import_file`、`document.import_docx/import_docx_file/propose` | Core dispatch、`export.rs` |
| バックアップ | `backup.create/restore/restore_file` | `backup.rs` |
| AI | `ai.grant/revoke/propose/proposals/apply/reject` | Core dispatch、`ai.rs` |
| 会話 | `session.save/read/list`、`session.checkpoint.read/write` | `sessions.rs` |
| Git | `git.init/status/commit` | `git.rs` |
| Plugin | `plugin.install/deactivate/uninstall/call/failure` | Core dispatch |
| 保守 | `runtime.release_memory`、`ping`、`diagnostics.list` | Core dispatch、`export.rs` |

この一覧はCoreの実装メソッドです。すべてをRendererやPluginへ無条件に公開するという意味ではありません。actor、Main側schema、現在のgrant、保護状態によって利用できる範囲が変わります。

### 16.3 Mainの主な操作

| 分野 | `window.novel.system`からの主な操作 |
|---|---|
| ワークスペース | `workspace.info/choose`、`core.restart`、`close` |
| OSとの取込・保存 | `import.text/asset/docx`、`artifact.open/save`、`backup.save/restore` |
| 資料 | `research.browse` |
| ChatGPT | `auth.chatgpt.status/signin/cancel/signout/profiles/select/models/usage` |
| APIキー | `auth.status/set/signout` |
| Pi | `ai.send/cancel/stop` |
| Plugin | `plugins.list/activate/deactivate/install/uninstall/run/cancel/search/export` |
| 保守 | `self-care.status/configure/run/ai-status/ai-analyze/ai-apply/ai-reject` |
| メモリ | `memory.status/retry/open-logs` |

`auth.chatgpt.signin`には新規profileや再同意の選択だけを渡し、画面からaccess tokenを注入する引数は受け付けません。公式SDKの`withResponse()`もRendererのAPIには公開していません。

### 16.4 読む順番

実装を追う場合は、次の順に読むと責任の境界を把握しやすくなります。

1. `renderer.tsx`と`preload.ts`: 画面が何を要求するか。
2. `main.ts`: 送信元、引数、プロセス、OS操作、grantの仲介。
3. `crates/novel-core/src/main.rs`: actorとメソッドによる入口の選別。
4. `model.rs`と`storage.rs`: 正本、版、履歴、原子保存。
5. `export.rs`、`research.rs`、`recovery.rs`: 各機能のデータ処理。
6. `pi-harness.ts`、`host.ts`、`checkpoint.ts`: AI実行の寿命と権限。
7. `chatgpt-auth.ts`、`chatgpt-connector.ts`、`chatgpt-bridge.ts`、vendor: 1.1の認証・推論。
8. `memory-guard.ts`、`self-care.ts`、`memory.rs`: 保護と保守。

<a name="features-validation"></a>

## 17. ビルド・検証・配信と対応範囲

### 17.1 ビルドと配布構成

ソースからの構築にはNode.js 24、Rustと各OSの開発環境が必要です。`scripts/build.mjs`がesbuildでMain・Preload・Plugin Host・Pi Hostを作り、ViteでRendererを生成し、Rust Coreをreleaseビルドします。`host.ts`がPiのソースで、`host.mjs`は生成された実行用コードです。

`scripts/package.mjs`はElectron、Core、変換ツール、フォント、テンプレート、サンプルPlugin、説明書、ライセンスをまとめます。`NOVEL_PACKAGE_OUTPUT`で出力先を分け、1.1は動いている1.0を置換せずに別フォルダーへ作成しました。通常のpackagingは`publish:"never"`です。GitHubへの保存は利用者の依頼に応じて別工程で行いました。

```sh
npm ci
npm run build
npm run check
node --test tests/*.test.mjs
npm run test:chatgpt
npm run test:e2e
npm run package:win -- --dir-only
```

GUI検査には画面環境が必要です。Windowsの1.1成果物と同じ出力先を使う場合は、PowerShellで`$env:NOVEL_PACKAGE_OUTPUT='release/chatgpt-1.1.0'`を設定してからpackagingします。既に起動中の配布フォルダーへ再ビルドする操作は避け、別の検証用出力先を使用します。

コード: [ビルド処理 — build.mjs:1](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/scripts/build.mjs#L1)、[packaging — package.mjs:110](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/scripts/package.mjs#L110)、[ASAR内容の照合 — verify-package.mjs:15](https://github.com/ngrytortempor1/Dovel-IDE/blob/4fc1a76252dbab69feea72457e310389c729356b/scripts/verify-package.mjs#L15)。

### 17.2 検証の対応表

| 機能 | 主な自動テスト |
|---|---|
| 本文・階層・保存・検索・出力 | `test_core.py`、`test_stability.py`、`workbench.spec.ts` |
| 画面、キーバインド、フォーカス、幅、タブ | `editor-controls.spec.ts`、`quality.spec.ts`、`search-focus.spec.ts`、`tab-drag.spec.ts` |
| IME・保存失敗・競合・Undo | `workbench.spec.ts`、`stability.spec.ts`、`memory.spec.ts` |
| スニペット | `test_snippets.py`、`snippets.spec.ts` |
| 構成・時系列・資料 | `test_planning.py`、`planning.spec.ts`、`memory-ui.spec.ts` |
| 復旧・設定・バックアップ | `test_recovery.py`、`recovery.spec.ts`、`archive-tools.test.mjs` |
| Pi権限・範囲・予算・チェックポイント | `test_ai_harness.py`、`test_sessions.py`、`pi-harness.test.mjs`、`pi-harness.spec.ts` |
| ChatGPT OAuth・暗号化・更新・接続 | `vendor/siwc-local/test`、`chatgpt-auth.test.mjs`、`chatgpt-bridge.test.mjs`、`chatgpt-login.spec.ts` |
| Plugin・WASM | `test_plugin.py`、`runtime.test.mjs`、`windows-processes.test.mjs` |
| メモリと保守 | `memory-guard.test.mjs`、`self-care.test.mjs`、`memory.spec.ts`、`self-care.spec.ts` |
| Converterの停止とパッケージ | `test_converter_lifetime.py`、`converter-tools.test.mjs`、`verify-package.mjs` |

| 成果物 | 確認済み結果 | 記録 |
|---|---|---|
| 個人利用1.0 | 本体GUI75、内容照合53、Rust19、Core Python73成功・適用外11、Node66 | [1.0完成監査](quality/personal-1.0-audit.json) |
| 1.1全ソースGUI | 78成功、失敗・skip・flaky 0 | [gui-source.json](quality/chatgpt-1.1/gui-source.json) |
| 1.1本体の認証・編集GUI | 3成功、失敗・skip・flaky 0 | [gui-packaged-auth.json](quality/chatgpt-1.1/gui-packaged-auth.json) |
| 1.1全Node | 74成功 | [node-tests.txt](quality/chatgpt-1.1/node-tests.txt) |
| 公式SDKと認証・中継 | 64成功、Windows適用外1 | [auth-tests.txt](quality/chatgpt-1.1/auth-tests.txt) |
| 1.1パッケージ内容 | 62項目成功 | [package-win32-1.1.0.json](quality/package-win32-1.1.0.json) |
| GitHub保存 | ZIP全803ファイルを本体と照合、添付5ファイルを再取得してSHA-256一致 | [github-delivery-1.1.0.json](quality/github-delivery-1.1.0.json) |

件数は各検査の実行結果です。「すべてのOS・アカウント・Word書式で完全に動く」という保証に読み替えません。1.1では、変更していないRust Coreを以前の1.0と同じSHA-256で同梱しています。1.1の全GUIと本体認証GUIも、同じテスト集合を二度全件実行したという意味ではありません。

利用者の指定により、テストコードで合格したケースに追加の実ケース計測を必須としていません。古い文書にある未完了・実機再確認の記述は、時点と検査の範囲を確認して読みます。

### 17.3 1.0と1.1の違い

1.0は個人利用の執筆、保存、検索、構成、出力、復旧、Piの道具と承認の流れを完成品として検証した版です。正式ChatGPT接続は、その時点では利用者指定で保留していました。

1.1では、その保留を新しい依頼で更新し、公式DevKitの実接続、ChatGPTプラン推論、モデル選択、アカウント追加・切替、再接続・取消・失効を組み込みました。CRLF原稿への提案適用で生じる空Undoも修正しています。1.0の本体とReleaseは変更せず保持しました。

| 識別 | 1.1の値 |
|---|---|
| 実装コミット | `a2820f41cc04a4a65cc6a820c93c1a0121d0ccbe` |
| Releaseタグのソース | `4fc1a76252dbab69feea72457e310389c729356b` |
| Windows EXE SHA-256 | `9a21a109d6bf821cb66e1f254d111b2fc2de19a50bdc6a1270e330864010a8ce` |
| app.asar SHA-256 | `9a0bdcdca28b7224bab5da53239d55d00a17e1bf6532797b9a24606bfeec7f9e` |
| GitHub ZIP SHA-256 | `5b77d8da754854414779db4e361d5985b2aee1955534bc7a83cc6bca0f8fe2e6` |

### 17.4 現在の範囲と残る制約

- 対象の完成品はWindows x64の個人利用版です。ソースに他OSの処理はありますが、1.1の本人ログイン受け入れや署名付きmacOS配布まで検証したとは扱いません。
- 縦書き・ルビ・任意のWord書式の無損失往復、DOCXとTypst PDFの完全なページ一致は保証しません。
- クラウド同期や共同編集、任意シェルを持つ自律エージェント、任意JavaScriptによる第三者UIは、この版の実装範囲ではありません。
- 過去のインストーラー作成機能と、今回の1.1 portable ZIPの配信を区別します。新しい1.1インストーラーの導入・削除受け入れを実施した記録はありません。
- 公式DevKitはNoncommercial License v1.0です。vendorの変更通知とライセンスを同梱しています。製品全体をMITとして一括して説明することはできません。
- GitHubリポジトリは非公開のままです。コード署名、公開配布や商用製品条件の保証は、この個人用保存の合格範囲に含めません。

要件原文・後続範囲は[requirements.md](requirements.md)、判断の履歴は[ADR.md](ADR.md)、現在の引継ぎは[handoff/latest.md](handoff/latest.md)を参照してください。本書は実装の説明資料であり、元の要件や歴代の検証記録を削除して置き換えるものではありません。
