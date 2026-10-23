# UIを自分で変更する

UIは再ビルドせず、ワークスペースの設定画面と拡張機能の2通りで変更できます。原稿や編集履歴を作り直す必要はありません。

## 設定画面

「設定 → UIのカスタマイズ → 自由なUI設定・拡張UIプロファイル」を開きます。

- 明暗別の背景・画面・サイドバー・文字・アクセント等12色。色は `#RRGGBB` または `#RGB`。空欄で標準色に戻ります。色欄は入力後にフォーカスを移すと反映します。
- UIと本文それぞれのフォントスタック、UI基準文字サイズ、ボタン・入力欄の角丸。フォントは端末にインストールされたものを指定します。
- サイドバーの左右配置。AIパネルの配置と独立して指定でき、リサイズ操作も配置に追従します。
- ナビゲーションの名前、順序、表示。設定ボタンは残ります。ボタンを非表示にしても機能は無効になりません。機能を無効にする場合は「同梱拡張のオン・オフ」を使います（[同梱拡張](builtin-extensions.md)）。

既存の配色プリセット、密度、本文幅・行間、ツールバー項目・順序等も併用できます。変更は即時反映し、既存のワークスペース設定と工程別の配置に保存します。

「自由なUI設定を初期値に戻す」はこの追加設定だけを初期化します。「UI設定を初期値に戻す」は既存のUI設定も含めて初期化します。原稿や機能の許可は変更しません。

## UI拡張を作る

`runtime: "ui"` の拡張は `manifest.json` だけで作れます。WASMの作成・コンパイルは不要です。サンプルは `plugins/novel.declarative-ui`、プロファイルの型と検証schemaは `packages/plugin-sdk/src/ui.ts` にあります。既存のWASM拡張にも引き続き `ui_profiles` を追加できます。

```json
{
  "plugin_id": "my.writing-ui",
  "name": "私の執筆机",
  "publisher": "me",
  "version": "1.0.0",
  "api_version": "1.0.0",
  "runtime": "ui",
  "capabilities": [],
  "ui_profiles": [{
    "id": "desk",
    "title": "自分用の配置",
    "ui": {
      "density": "compact",
      "assistantPosition": "left",
      "proseWidth": "40",
      "toolbarItems": ["bold", "dialogue", "ruby"],
      "custom": {
        "sidebarPosition": "right",
        "fontFamily": "\"Yu Gothic\", sans-serif",
        "editorFontFamily": "\"BIZ UDGothic\", monospace",
        "radius": 2,
        "colors": {
          "dark": { "surface": "#202630", "text": "#e0e8ed", "accent": "#91cbbb" },
          "light": { "surface": "#fffaf0", "text": "#302c24", "accent": "#476852" }
        },
        "navigation": [
          { "id": "research", "label": "資料庫" },
          { "id": "explorer", "label": "原稿" },
          { "id": "export", "visible": false }
        ]
      }
    }
  }]
}
```

このJSONをフォルダー内の `manifest.json` として保存します。`definePlugin` も同じUI宣言を検証します。UI専用では `entry` を指定せず、`capabilities` と `dependencies` は空配列、または省略します。プロファイルは1〜20個必要です。コマンド・操作・イベント・AIツール・Bridge・独自ビュー等の実行拡張項目を混在させると導入時に拒否します。

```sh
npm run build
node scripts/plugin-sdk.mjs plugins/novel.declarative-ui --test
```

`--test` でもUI専用拡張のコードは実行せず、宣言だけを検証します。「拡張 → フォルダから導入」でフォルダーを選ぶと、manifestだけがコピーされ、設定画面の「拡張UIプロファイル」に表示されます。プロファイルを選び「拡張UIを適用」を押すか、UI部品の組み合わせで選択します。同梱の「宣言だけの執筆UI」でも確認できます。

適用すると、宣言されたUI項目だけを現在の設定へコピーします。明暗の色は指定したトークンだけを置き換えます。ナビは指定IDを宣言順で先頭に置き、省略した名前・表示状態は既存設定を保持します。指定していない既存項目は、名前・表示状態を保ったまま末尾に補います。適用後は設定画面から個別に調整できます。拡張の更新で自動上書きはしません。再適用したときに新しい定義を取り込みます。コピー済みの設定は拡張の無効化・削除後も残ります。

UI宣言を取り込むためにWASMを実行したり、原稿共有を承認したりする必要はありません。既存の機能拡張の有効化・文書権限とは独立した操作です。UIプロファイルのIDは拡張内で一意です。未知の項目・色以外のCSS値・設定ボタンの非表示指定等はSDKで拒否します。拡張の任意JS/HTML/CSSは実行しません。任意の新規画面・React部品を差し込むAPIではなく、既存UIの見た目・配置・ナビゲーションを宣言する追加ポイントです。処理の実行や `views`・Bridgeビューが必要な拡張は、従来どおり `runtime: "wasm"` とWASM entryを使います。`novel.paper-ui` と `novel.ui-patterns` は既存WASM形式の互換例として残しています。

## カスタムCSSとJSON

設定画面の「上級者向けカスタムCSS・JSON」では、自分でCSSを記述して「CSSを適用」で反映できます。CSSは最大32Ki文字、アプリ全体へ最後に適用します。外部リソースの読み込みは既存のContent Security Policyに従います。

```css
[data-ui-region="titlebar"] { height: 60px; }
[data-ui-region="sidebar"] .panel-heading { letter-spacing: .1em; }
[data-ui-panel="research"] { color: #84bbaa; }
```

主要領域には `data-ui-region="app|titlebar|workbench|navigation|sidebar|editor|assistant|statusbar"`、ナビには `data-ui-panel="explorer|search|snippets|export|plugins|research|settings"` を付けています。内部DOMのクラスより、これらの属性を優先してください。本文エディタの書体と配色はMonacoにも設定から反映します。

「現在のUI設定をJSONに表示」で `{ "version": 1, "ui": ... }` を取得し、テキストとして保存・共有できます。UI部品を選択しているときは `"composition": { "profiles": ["拡張ID/部品ID", ...] }` も含み、選んだ順序を復元できます。未導入の部品は組み合わせ一覧で明示し、導入するか外すまで再適用を止めます。従来の `version` と `ui` だけのJSONも読み込めます。

編集したJSONは同じ欄に貼り「JSONを適用」で取り込みます。表示設定と選択リストを復元し、選択した部品の再適用は「組み合わせを適用」で行います。UI以外の原稿・接続情報・権限は対象に含みません。拡張の `ui_profiles` と異なり、ユーザー自身のJSONにはカスタムCSSも含められます。編集中のCSS・JSONは別パネルへ移っても保持します。アプリを終了する前にCSSを適用するか、JSONをファイルへ保存してください。

## 操作できなくなった場合

**Ctrl+Alt+Shift+Backspace** で自由なUI設定を停止し、設定画面を開きます。CSSで設定やナビを非表示にしてもこのショートカットは働きます。自由なUI設定の内容は消さず、標準表示に戻します。原稿・Undoは保持します。再起動後も停止状態を維持します。

「自由なUI設定・拡張UIプロファイル」を開いてCSSを解除・修正するか、「自由なUI設定を初期値に戻す」を使ってください。「自由なUI設定を有効にする」で保存した設定を再適用できます。

停止中に拡張の配色・書体を取り込んでも、保存済みCSSを含む自由なUI設定を自動で有効にはしません。緊急復旧後に別のUI拡張を試しても、停止したCSSで再び画面を隠すことはありません。

複数プロファイルの組み合わせ・任意の説明／分類・新しい表示設定は [使いやすさを組み合わせるUI](ui-patterns.md) を参照してください。
