# Novel-IDE 大型アップデートの機能・内蔵ブラウザ調査

## Piハーネスの調査チェックリスト（2026-10-14）

- [x] H1. 改造済みPiの現行コード・SDK・権限・文脈・セッションを確認する。
- [x] H2. 公開ハーネスの公式設計と実装を読み、流用元とライセンスを確認する。
- [x] H3. 小説執筆向けの提案を既存との差分・API・データ・受入条件に落とす。
- [x] H4. 導入優先順位・共通アーキテクチャ・予算とメモリ管理をまとめる。
- [x] H5. 出典・現行実装との対応・変更範囲を確認し、チャットでも説明する。

この調査は提案までとし、今回の書込みも `Report.md` のみに限定する。チェックは上から順に完了させる。

## 技術具体化の調査チェックリスト（2026-10-14追調査）

- [x] T1. 現在の依存関係・文書モデル・保存・検索APIを確認する。
- [x] T2. 流用候補の公式API・ソース・ライセンスを確認する。
- [x] T3. F01〜F10のアルゴリズム、計算量、データ形式、接続APIを具体化する。
- [x] T4. 内蔵ブラウザと共通のメモリ管理・導入順を具体化する。
- [x] T5. 出典、全10機能の対応、記述の整合、変更範囲を確認する。

追調査も書込み対象は `Report.md` のみ。ライブラリの導入・コード変更は行わない。チェックは上から順に完了させる。

## 調査チェックリスト

- [x] 1. 現在の機能・構成・既存ブラウザを確認する。
- [x] 2. 同系統アプリの公式資料で、追加候補10機能と提供方法を調べる。
- [x] 3. 各機能の既存との差分、Novel-IDEへの実装案、優先順位をまとめる。
- [x] 4. アプリ内ブラウザの方式、API、境界、メモリ・寿命管理を調べる。
- [x] 5. 出典と10機能の充足、ブラウザ導入手順、この調査による書込みがReport.mdだけであることを確認する。

調査日: 2026-10-14（Asia/Tokyo）。調査対象は現在の作業ツリー。今回の書込みは `Report.md` のみとし、機能やブラウザの実装は行わない。公式資料で確認できる他アプリの提供方法と、Novel-IDEに対する設計提案を区別する。他アプリの非公開の内部構造は推測で断定しない。

## 調査記録

### 1. 現在の機能（確認済み）

`package.json` は 1.2.2 の作業ツリーで、Electron 44.7.0、React、Monaco、Rust Core を使う。原稿の章／シーン管理、分割表示、保存と復旧、履歴比較、スニペット、時系列／付箋、人物・世界設定・伏線、資料注釈、AI 提案、DOCX／PDF／HTML／EPUB 出力等が既にある。README や古い backlog の状態には時点差があるため、現在のソースの実装と分けて扱う。

`apps/desktop/src/main.ts` の `research.browse` は、HTTP(S) の URL を別の `BrowserWindow` に開く。sandbox: true、contextIsolation: true、nodeIntegration: false、ランダムなメモリ内 partition、権限要求と新規ウィンドウの拒否を設定し、作品用 preload を付けていない。Web資料の閲覧自体は既存である。執筆画面内の常設ブラウザパネルは、新たな設計対象となる。

### 2. 比較調査（確認済み）

Scrivener、Obsidian、Novlr、Aeon Timeline、Plottr、Microsoft Word の公式資料を確認した。以下の10案の「比較アプリ」は公式に確認した提供方法を示す。「実装案」は Novel-IDE 向けの提案であり、比較アプリが内部で同じアルゴリズムやデータ形式を使うと主張するものではない。

### 3. 機能の差分（確認済み）

10案それぞれについて、使う場面、比較アプリの提供方法、既存との差分、対象ソースを含む実装案、受入条件を記載した。既存の履歴、時系列、人物・設定、Web閲覧を新規機能として数えず、そこから何を拡張するかを示した。

### 4. ブラウザの方式（確認済み）

Electron 公式の WebContentsView / BrowserView / View / Session / NavigationHistory / webContents / Security と、使用版 44.7.0 の webview の説明、ローカル `node_modules/electron/electron.d.ts` を照合した。Obsidian の公式 Web viewer 原文と Mozilla Readability の公開 README も確認した。以下の方式比較・導入手順は設計提案であり、実動する試作ではない。

### 5. 最終確認（確認済み）

F01〜F10の重複がないこと、各案に比較アプリの公式出典・既存との差分・実装案・受入条件があることを確認した。ブラウザは方式比較、導入7工程、使用API、権限と作品の分離、終了とメモリ管理、導入後の受入試験まで記載した。使用中の型定義でも BrowserWindow の BaseWindow 継承と WebContentsView のAPIを確認した。

この調査の書込みは `Report.md` のみ。開始時に取得した他の787ファイルのハッシュと照合すると、調査中に別作業で11ファイルの変更と4ファイルの追加があった。削除はなく、それらには手を加えていない。機能やブラウザの実装・起動試験は行っておらず、後述の受入試験は導入時の検証計画である。

## 追加すると嬉しい10機能

優先度は **P1＝最初の大型アップデートで優先、P2＝次の段階／設計負荷が大きい**。工数は相対評価で、日数の見積りではない。

| 番号 | 機能 | 比較アプリ | 優先度 | 相対工数 |
| --- | --- | --- | --- | --- |
| F01 | 章・作品を通して読んで編集する連続原稿モード | Scrivener | P1 | 大 |
| F02 | 本文の範囲に紐付く校正コメントと解決管理 | Scrivener | P1 | 中〜大 |
| F03 | 名前付きの改稿版と作品単位の節目保存 | Scrivener | P1 | 中 |
| F04 | 視点・場所・状態などの条件を保存するスマート一覧 | Scrivener | P1 | 中 |
| F05 | 人物・設定から登場箇所へ逆引きするバックリンク | Obsidian | P1 | 中 |
| F06 | 日本語文字数に対応した執筆目標と進捗カレンダー | Novlr | P1 | 中 |
| F07 | 物語内の時系列と読者に見せる順序の二軸表示 | Aeon Timeline | P2 | 大 |
| F08 | 複数作品で共有するシリーズ設定集 | Plottr | P2 | 大 |
| F09 | 読み上げによる校正と発音辞書 | Microsoft Word | P2 | 中〜大 |
| F10 | 執筆画面内の資料ブラウザと出典付き取り込み | Obsidian | P1 | 中〜大 |

### F01. 連続原稿モード

- **嬉しい場面:** 章を通して読み、シーンのつなぎ、重複表現、視点の切替を直したい。
- **比較アプリの提供方法:** Scrivener の Scrivenings は、フォルダー配下や選択した複数文書を区切り付きで一続きに表示し、その場で編集する。離れたシーンだけの組合せも可能。各文書名と現在位置を表示する。[Scrivener 公式説明](https://www.literatureandlatte.com/blog/view-and-edit-multiple-documents-with-scrivenings)。
- **既存との差分:** 今のタブ／分割表示と出力時の結合に、通読・編集用の一続きの画面を加える。本文ファイルを合体させる機能にはしない。
- **実装案:** `scene-planning.ts` / `collection-index.ts` の順序から文書 ID 列を作り、`renderer.tsx` と `editor-runtime.tsx` に連続表示を追加。初期版は文書境界を維持し、編集は対応する文書モデルに適用する。画面付近だけモデルを接続する設計を検討し、未保存と Undo を持つモデルは追放しない。後の段階で境界をまたぐ選択／置換を設計する。
- **受入条件:** 各文書へ正しく保存され、同じ order の順序、非 BMP、CRLF、Undo／Redo、外部競合が維持される。全長編を巨大な単一文字列へ複製して表示しない。

### F02. 本文に紐付く校正コメント

- **嬉しい場面:** 「ここを短くする」「この台詞の動機を確認」といったメモを、該当箇所へ直接付けて順番に処理したい。
- **比較アプリの提供方法:** Scrivener は本文内の annotation と、本文の範囲を強調して Inspector に表示する comment を分ける。コメントをクリックすると対応位置へ移動し、複数文書を表示するとコメントもまとめて確認できる。[Scrivener 公式説明](https://www.literatureandlatte.com/blog/use-annotations-comments-footnotes-in-your-scrivener-projects)。
- **既存との差分:** 現在の memo、Web／PDF 資料の annotations、AI 差分に加えて、**原稿本文の位置に付く**著者用コメントを持つ。
- **実装案:** 保存するサイドカーには node_id、本文 revision、範囲、引用文字列、前後の文脈、コメント状態を記録。Monaco decoration と右側一覧で表示する。入力による範囲移動を追跡し、再読込時は引用と文脈で再配置する。曖昧な候補は勝手に別の箇所へ付けず、要確認として残す。Rust Core が原子的保存と revision の競合を管理する。
- **受入条件:** 本文へコメント文字列が混入せず、通常の出力から除外される。Undo、部分削除、同じ文章の複数出現でも誤った自動再配置をしない。「未解決／解決済み」は Novel-IDE に加える管理案であり、引用した Scrivener の仕様の断定ではない。

### F03. 名前付き改稿版と節目保存

- **嬉しい場面:** 「初稿」「編集者への提出前」「結末B」などの状態へ、100回の自動保存が進んだ後でも戻りたい。
- **比較アプリの提供方法:** Scrivener の snapshot は文書のその時点の内容を保存し、名前を付けて管理、現在版と比較、復元できる。比較の粒度も選べる。[snapshot の保存](https://www.literatureandlatte.com/blog/use-snapshots-in-scrivener-to-save-versions-of-your-projects)、[管理・比較・復元](https://www.literatureandlatte.com/blog/how-to-manage-compare-and-restore-snapshots-in-your-scrivener-projects)。
- **既存との差分:** 既存の文書履歴と差分表示に、名前・メモ・固定保存を追加する。自動履歴は現在100版の保持なので、名前付き版を別管理しないと節目が流れる。
- **実装案:** `storage.rs` / `main.rs` の履歴に、固定版の ID とメタデータを追加。作品の節目は node_id → revision／構造版の manifest を保存し、文書内容はハッシュ等で再利用する。まず文書単位の命名・固定から入り、作品全体の節目は保存中の変更と構造の整合を確認して拡張する。
- **受入条件:** 固定版が自動履歴の整理で消えず、バックアップ／復元に含まれる。版のプレビューは本文を変更せず、復元時には現在の未保存状態を保護する。作品全体の manifest は本アプリ向けの追加提案。

### F04. スマート一覧とカスタム項目

- **嬉しい場面:** 「主人公視点で、まだ校正していない場面」「港が舞台のシーン」を、毎回探し直さず表示したい。
- **比較アプリの提供方法:** Scrivener は Text／Checkbox／List／Date の custom metadata を持ち、Inspector と Outliner に表示する。その項目で検索し、検索条件を collection として保存すると、追加された文書も結果へ入る。[Scrivener の metadata と検索](https://www.literatureandlatte.com/blog/use-custom-metadata-in-scrivener-to-manage-characters)、[Collections](https://www.literatureandlatte.com/blog/how-to-use-scriveners-collections-to-access-groups-of-files-or-search-results-quickly)。
- **既存との差分:** 現在の status／memo／POV、各パネルの一時フィルターを、保存可能な横断条件へ拡張する。
- **実装案:** 項目の型と schema_version を定義し、値と saved-query を sidecar に保存。検索条件は任意コードでなく型付き条件木にする。ID・状態等の索引を使って文書変更分を更新する。集めた文書は実体を移動せず、同じ ID の別の見方として F01 と連携する。
- **受入条件:** 一覧から編集しても同じ正本が更新される。作品の構造順を既定の結果順とし、削除された文書・不正な項目・旧スキーマの移行を扱う。

### F05. バックリンクと別名からの登場箇所検索

- **嬉しい場面:** 人物や設定を変更する前に、影響するシーン・引用を一覧で確かめたい。
- **比較アプリの提供方法:** Obsidian の Backlinks は、内部リンクのある linked mentions と、名前が文章に登場する unlinked mentions を分けて表示する。aliases を設定すると別名もリンク候補や未リンクの言及に使える。[Backlinks 公式ヘルプ](https://help.obsidian.md/plugins/backlinks)、[公式ヘルプ原文](https://raw.githubusercontent.com/obsidianmd/obsidian-help/master/en/Plugins/Backlinks.md)、[Aliases 原文](https://raw.githubusercontent.com/obsidianmd/obsidian-help/master/en/Linking%20notes%20and%20files/Aliases.md)。
- **既存との差分:** 現在の `novel:ID` の補完・リンク切れ検査と全文検索に、参照先から参照元へ戻る索引を追加する。
- **実装案:** 内部リンクを Markdown の構造から抽出し、target_id → source_id／位置の逆引きを構築する。別名は明示登録し、未リンク言及は候補として別表示。本文 revision ごとに更新し、索引は再構築できるキャッシュとする。人名の部分一致や同名人物を自動で正式リンクにしない。
- **受入条件:** タイトルを変えても ID リンクが維持され、別名による曖昧一致を区別できる。AI へ渡す際は今の承認範囲内に絞る。

### F06. 執筆目標と進捗カレンダー

- **嬉しい場面:** 「平日800字」「締切までに6万字」の進み具合を把握し、改稿の日も活動として残したい。
- **比較アプリの提供方法:** Novlr は Habits and Goals で目標を設定し、目標の達成で streak を記録する。日付の切替は利用者のタイムゾーンの深夜で、Desk／Flow widget 等から確認できる。[Novlr の streaks](https://help.novlr.org/en/article/what-are-writing-streaks-1unblr9/)。旧 analytics の説明は legacy と明記されているため、現在版の提供仕様としては採用しない。
- **既存との差分:** 現在の原稿文字数と400字詰め換算に、日別の進捗・締切・作品目標を追加する。
- **実装案:** 日本語向けに「現在の文字数」「純増減」「執筆／改稿した日」を分けて、保存済み revision の前後から集計する。空白・ルビの読みに関する既存の数え方を再利用し、貼付け・Undo・外部取込を執筆量へどう含めるか表示で明示する。日付は保存したタイムゾーンで区切り、毎入力で全文を重く解析しない。
- **受入条件:** 再起動やタイムゾーン変更で重複計上せず、減字した改稿を「活動なし」にしない。日別の数値は保存の成功と結び付ける。

### F07. 二軸の時系列と構成表示

- **嬉しい場面:** 回想や並行視点で、「実際に起きた順」と「読者へ見せる順」を混同せず確認したい。
- **比較アプリの提供方法:** Aeon Timeline は chronological order と独立した narrative order を扱う。Narrative はカードを章／幕等のフォルダーへ配置し、並べ替えても時系列の日付は変えない。Scrivener との同期も、対応文書のメタデータと順序を扱い本文を変更しない。[独立した story structure](https://www.aeontimeline.com/guides/organize-a-separate-story-structure)、[Narrative View](https://www.aeontimeline.com/guides/the-narrative-view)、[Scrivener 同期](https://www.aeontimeline.com/guides/sync-with-scrivener)。
- **既存との差分:** 現在も原稿の order と出来事の order／date は別にある。新規に時系列を作り直すのではなく、両方を同じ画面で比較し、対応が分かる二軸の表示と編集規則を追加する。
- **実装案:** `research.rs` / `planning-panel.tsx` に、出来事の start／end、精度、不明日付、関連 node_id を追加し、原稿順には既存の構造順を使う。ドラッグ操作で変える軸を明示し、非対応の出来事も残す。人物の年齢や前後関係は、確定した時点・範囲がある場合だけ検査する。
- **受入条件:** 時系列の編集でシーン順が勝手に変わらず、その逆も起きない。「十年前」等の自由文字列を無根拠に絶対日付へ変換しない。

### F08. シリーズ共通の人物・世界設定集

- **嬉しい場面:** 複数巻に同じ人物・場所が出るとき、各作品へ設定を複製せず、共通設定と巻ごとの差分を確認したい。
- **比較アプリの提供方法:** Plottr は一つの project に複数 book を持たせ、人物・場所・notes を集約し、book やタグで絞る。Series View はシリーズ全体の出来事・伏線に使えるが、個別 book の timeline が自動で集約される機能とは説明されていない。[Series Bible](https://plottr.com/series-bible-software/)、[book による絞り込み](https://plottr.com/series-bible-hacks/)、[Series View の仕様と制約](https://docs.plottr.com/article/65-timeline-series-view)。
- **既存との差分:** 現在は人物・世界設定を各 project に保存する。workspace 全体の本文検索とは別に、正式な共通設定の参照関係を持つ。
- **実装案:** series_id と共通設定の安定 ID を導入し、作品はその参照と、適用する版／巻ごとの override を持つ。共通設定の変更時には影響作品を F05 の逆引きで表示する。最初は読取参照と版の固定から入り、既存の設定を強制移動しない。
- **受入条件:** 一巻の設定変更が別巻を自動上書きせず、単独バックアップにも必要な共通設定の固定版が入る。AI の current-project の許可を暗黙にシリーズ全体へ広げない。

### F09. 読み上げ校正と発音辞書

- **嬉しい場面:** 脱字、同じ語尾、台詞の不自然さを耳で確認したい。
- **比較アプリの提供方法:** Word の Read Aloud は全文または選択範囲を読み、再生／停止／段落移動、速度と声の変更を提供する。音声はプラットフォームやサービスで異なる。Word は小説専用ではないが、長文の執筆・校正という同系統の作業の参考になる。[Word の読み上げ](https://support.microsoft.com/en-us/word/listen-to-your-word-documents)。
- **既存との差分:** 現在の日本語記号・括弧の点検に、音声による読み返しを加える。
- **実装案:** エディタの selection と文書 revision を捕捉して段落単位の TTS キューを作る。日本語音声の列挙ができる Windows 向けの OS 音声アダプターを評価し、クラウド音声は別の明示設定とする。ルビの読み、作品固有の人名・地名の発音辞書を、本文へ変更を加えず読み上げ用テキストに適用する。音声境界イベントが取れる場合は本文位置に対応させる。
- **受入条件:** 長編全体の音声を最初に保持せず、停止・作品切替・本文変更で古いキューを失効させる。Electron の Web Speech が各環境で必ず動くと仮定せず、OS の音声と日本語対応を実機確認する。発音辞書は Novel-IDE 向けの追加提案。

### F10. 執筆画面内の資料ブラウザと出典付き取り込み

- **嬉しい場面:** 原稿の隣で資料を読み、必要な一節だけを出典と取得日付きでノートへ保存したい。
- **比較アプリの提供方法:** Obsidian の Web viewer は外部リンクをデスクトップの tab として開き、分割や別ウィンドウへ移せる。Reader view は Mozilla Readability で本文を整形し、ページを vault へ保存する操作がある。公式は専用ブラウザの全機能の代替とはしていない。[Web viewer ヘルプ](https://help.obsidian.md/plugins/web-viewer)、[公式原文と技術説明](https://raw.githubusercontent.com/obsidianmd/obsidian-help/master/en/Plugins/Web%20viewer.md)。
- **既存との差分:** 現在の別ウィンドウの Web 資料閲覧、URL／引用／注釈の保存を、執筆ペイン内の移動・読取・保存へつなぐ。
- **実装案:** Main が管理する WebContentsView を資料ペインの位置に置き、React 側に URL、戻る／進む、再読込、ブックマーク、引用取り込みの操作を作る。引用は URL／title／取得日／引用本文を確認してから research の source に保存する。Web ページ全体と原稿を相互に公開しない。詳細は後述。
- **受入条件:** 外部ページに window.novel が存在せず、本文ファイルや作品 API を呼べない。ブラウザを閉じて資源が解放され、引用は文字列と出典として残る。

## アプリ内ブラウザ

### 結論と既存実装

**Electron の WebContentsView を Main で管理し、執筆画面の資料ペインに配置する構成を推奨する。** 既に Chromium を持つ Electron なので、独自のブラウザエンジンを作る必要はない。現在の research.browse の隔離方針を維持しながら、別ウィンドウから画面内の View へ移す。[WebContentsView](https://www.electronjs.org/docs/latest/api/web-contents-view)。

今の本体ウィンドウはネットワークを制限し、外部ページの遷移と webview の追加を拒否している。preload は window.novel を公開し、Main の sender は本体の mainFrame と URL を検査する。この窓を外部 URL へ navigate したり、この preload を資料ブラウザにコピーしたりする改造はしない。別の WebContents と session を作る。

### 方式の比較

| 方式 | 特徴 | この製品での判断 |
| --- | --- | --- |
| 現在の BrowserWindow | 独立した Web資料ウィンドウ。既存コードを利用できる | 別窓の継続・画面内で開けない際の代替に使える |
| WebContentsView | Main 管理の native View に WebContents を表示 | **画面内の資料ペインに推奨**。位置・表示・寿命は自前で管理 |
| BrowserView | 従来の Main 管理の埋込み方式 | 公式に非推奨で WebContentsView に置換されているため、新規採用しない |
| `<webview>` | Renderer の要素として guest ページを配置 | Obsidian の参考仕様とは別に、Electron 44.7.0 公式は新規利用を勧めていない。現在の拒否設定を解除して導入する案は優先しない |
| `<iframe>` | React の DOM 内に自然に配置できる | 第三者サイトが frame-ancestors／X-Frame-Options 等で埋込みを禁止できるため、一般の資料ブラウザには不適切。自分で管理する許可済みコンテンツ等には利用可能 |

根拠: [BrowserView の非推奨](https://www.electronjs.org/docs/latest/api/browser-view)、[使用版の webview 公式説明](https://raw.githubusercontent.com/electron/electron/v44.7.0/docs/api/webview-tag.md)、[frame-ancestors](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/frame-ancestors)。WebContentsView は別のページをトップレベルの WebContents に開く方式であり、iframe の制約を解除する設定ではない。

### 推奨する役割分担

```mermaid
flowchart LR
    UI["React / Monaco の本体画面"] -->|"限定した IPC"| MAIN["Main の BrowserManager"]
    MAIN -->|"生成・位置・閲覧操作"| WEB["WebContentsView の外部ページ"]
    MAIN -->|"出典データを本体で確認して保存"| CORE["Rust Core / research"]
    WEB -->|"URL・title・指定時の引用データ"| MAIN
```

外部ページから Core／作品 API へ直接つなぐ経路は作らない。矢印の「引用データ」は、利用者が本体の取り込みボタンを押し、Main が指定した処理で取得する文字列等を意味する。Webページが自由に送るコマンドや書込み要求ではない。

### 実装する順番と対象ファイル

1. **Main にブラウザ管理を作る。** `apps/desktop/src/main.ts` から `research.browse` の生成・ポリシーを分離し、新設案 `browser-manager.ts` に tab_id → view／状態／世代／所有者を登録する。app.ready 後に WebContentsView を作り、現在の win.contentView.addChildView で追加する。最初は資料ペイン一つから始める。BrowserWindow は BaseWindow を継承するので、本体を全面的に置き換えることから始める必要はない。
2. **session と外部ページの権限を先に決める。** 本体・AI認証・作品 protocol と共有しない research 用 session を割り当てる。メモリ内 partition を既定とし、ログイン状態を保持する場合のみ別の persist:research-profile を使う。partition は URL やページの指定で選ばせず Main が決定する。
3. **本体の限定 IPC を追加する。** `preload.ts` / `main.ts` の既存 sender 検査と schema を使い、browser.open / navigate / back / forward / reload / bounds / visible / close / captureQuote 等を受ける。tab_id が現在の所有者と世代に属するかを毎回確認し、外部ページの webContents から同じ IPC を呼ばれても拒否する。Rust に汎用ブラウザ操作を公開する必要はない。
4. **React に操作と配置を作る。** `renderer.tsx` と新設案 `research-browser-panel.tsx` に URL、戻る／進む、再読込、読込状態、閉じる、引用取り込みを置く。DOM は View の場所を示す placeholder とし、ResizeObserver で位置・サイズを Main に知らせて setBounds する。Main で有限な座標・サイズとウィンドウ内の範囲を検査する。ズーム・スクロール・Windows の表示倍率を含む CSS 座標から native View 座標への変換は実機で合わせる。
5. **画面の重なりを扱う。** WebContentsView は DOM の div と同じものではない。差分ダイアログ、コマンドパレット、メモリ保護画面、全画面／集中モードで setVisible(false) または detach し、閉じたら再表示する。CSS z-index だけで本体ダイアログを上に置けると仮定しない。位置変更は間引き、毎入力で IPC を送らない。
6. **引用取り込みをつなぐ。** `research-panel.tsx` と `research.rs` に、確認した引用本文・URL・title・取得日・必要な参照位置を保存する経路を加える。今の資料保存は文字列フィールドと一部の annotations を検証するため、型とスキーマの移行も必要。任意の JSON や HTML を、そのまま既存APIへ通す設計にしない。
7. **寿命・失敗処理を統合する。** 閉じる、作品切替、アプリ終了、render-process-gone、読み込み失敗、メモリ保護に合わせて cleanup を管理し、同じ世代への二重終了を安全にする。

新設ファイル名は設計案であり、この調査で作成していない。既存型定義で WebContentsView、addChildView / removeChildView、setVisible、navigationHistory、session の権限ハンドラの存在を確認した。[View API](https://www.electronjs.org/docs/latest/api/view)、[Session API](https://www.electronjs.org/docs/latest/api/session)。

### 最小ブラウザの API 対応

| 操作 | Main 側で使う API／イベント | 実装上の条件 |
| --- | --- | --- |
| URL を開く | view.webContents.loadURL(url) | 長さ、scheme、資格情報入り URL を検査。最初の要求も Main で検証 |
| 戻る／進む | webContents.navigationHistory.canGoBack / canGoForward / goBack / goForward | 履歴のある場合のみ有効化し、遷移後の実際の URL を表示 |
| 再読込／中止 | webContents.reload / stop | 操作対象を所有者・世代で確認 |
| 表示位置と非表示 | view.setBounds / setVisible、contentView.addChildView / removeChildView | hidden／detach は描画制御で、資源の終了ではない |
| タイトル／URL／状態 | getTitle / getURL、did-navigate、did-navigate-in-page、page-title-updated、did-start-loading、did-stop-loading、did-fail-load | 旧タブの遅延イベントで現在タブを更新しない |
| ページ内検索 | webContents.findInPage / stopFindInPage | 本体の原稿検索と入力・フォーカスを分ける |
| 終了 | webContents.close と destroyed イベント | 本体フォームと外部ページの beforeunload の扱いを決める |

根拠: [NavigationHistory](https://www.electronjs.org/docs/latest/api/navigation-history)、[webContents](https://www.electronjs.org/docs/latest/api/web-contents)。API の古いサンプルでは、イベントの位置引数や履歴操作が現在と異なる場合があるため、44.7.0 の型に合わせる。

### ページと作品を分離する設定

View の webPreferences は sandbox: true、contextIsolation: true、nodeIntegration: false、nodeIntegrationInSubFrames: false、webSecurity: true を維持し、**本体用 preload を付けない**。外部ページの都合で webSecurity を無効化しない。本体の window.novel をページへ渡すと、資料閲覧が作品操作の入口になるため、現在の sender 検査もそのまま強化・再利用する。[Electron Security](https://www.electronjs.org/docs/latest/tutorial/security)。

session の permission request と permission check を両方設定し、最初の資料閲覧版は不要な camera／microphone／location／clipboard／device 等を許可しない。新しいウィンドウは setWindowOpenHandler で管理し、初期版は拒否、追加するなら Main が URL を検証して管理タブへ変換する。download は初期版で拒否し、後で追加する場合は OS chooser と既存の資料取込の容量・パス検査を経由する。[Session の権限処理](https://www.electronjs.org/docs/latest/api/session#sessetpermissioncheckhandlerhandler)。

トップレベルの URL は HTTP(S) に限定し、file:、javascript:、作品用 novel: / novel-asset:、任意の外部アプリ起動 scheme へ移動させない。loadURL への入力だけでなく will-navigate / will-frame-navigate / will-redirect、新規窓も同じポリシーを使う。リソースの data: / blob:、WebSocket 等はトップレベル遷移と分けて許可条件を決め、互換性のために全 scheme を開放しない。本体 session の HTTP 拒否を解除する代わりに、専用 session だけに資料用のポリシーを付ける。

URL だけで「Chrome と完全に同じブラウザ」になるわけではない。拡張機能、パスワード管理、ログインの popup、DRM 動画、ブラウザ依存の動作は初期の研究閲覧機能とは別に検証する。対応しないサイトには検証済み HTTP(S) URL を外部ブラウザで開く導線を付ける。執筆アプリの資料閲覧としての範囲を先に決める。

### Reader view と引用保存

初期版は選択した文字列と出典の保存から始める。Main が管理する View で、固定した取得処理を実行する方式を検討し、Renderer から任意の executeJavaScript 文字列を受け取る API は作らない。取得値はページ側が操作できる未信頼データとして、型・容量・URL・世代を検査する。

Reader view を追加する段階で、取得した HTML／DOM の **コピー**に Mozilla Readability を適用する。記事の原ページを書き換えず、抽出で相対 URL を解決する基準 URL を保持する。Readability は本文抽出であり XSS のサニタイズを代替しない。Reader view の表示には現在の DOMPurify と制限した CSP を使い、script／iframe／form や外部追跡リソース等を再実行しない。Node の DOM 実装を使う場合も、入力 HTML の script と自動ネット取得を有効にしない。[Mozilla Readability の使い方と安全な表示](https://github.com/mozilla/readability)。

保存前の本体画面で URL、タイトル、引用、取得日を確認できるようにする。ブックマーク・資料ノートの保存と、原稿本文への挿入は別操作にする。Web の取得本文を AI へ自動送信せず、今の作品・文書の許可範囲と同じく、利用者が渡す範囲を選べる構造とする。

### メモリと終了処理

Web タブは少数から始め、開いているタブ数・webContents 数・使用量を Main の管理に加える。非表示の setVisible(false) や removeChildView だけでは WebContents は終わらない。最終的に不要なら close し、destroyed を確認して registry、イベントリスナー、タイマーを消す。BaseWindow の公式資料も追加した WebContentsView の webContents の寿命を自分で管理する必要を説明している。[BaseWindow の資源管理](https://www.electronjs.org/docs/latest/api/base-window#resource-management)。

EXmemory.md の世代・pin・アイドル整理を流用し、通常整理でフォーム入力中・音声再生中のページを勝手に破棄しない。閉じたタブの URL／title 等の軽い状態は残せるが、再オープンでサイトのフォーム状態が完全に戻るとは保証しない。cookie を再利用するかは session の設定に従い、Session のメモリ内 partition が View 閉鎖だけで完全に消えるとは仮定しない。

**現在の緊急整理は BrowserWindow.getAllWindows() の別窓を閉じる方式なので、画面内の WebContentsView を追加してもそのままでは整理されない。** 新しい registry に対する停止／終了を、現行の診断ログ保存後の修復へ明示的に追加する。監視プロセスの配下には含まれるが、保有資源の数と役割も診断へ登録する。本体の dirty 文書・Undo・IME をブラウザの終了処理に巻き込まない。

### ブラウザの受入試験

| 確認する項目 | 完了とする証拠 |
| --- | --- |
| 執筆との併用 | 右資料ペインで閲覧しながら、原稿の入力・保存・Undo／Redo が動く |
| URL と履歴 | 戻る／進む、SPA の URL 更新、redirect、ロード失敗、再読込で表示が実際のページに一致 |
| 表示とフォーカス | 高 DPI、ズーム、ペイン幅変更、パレット・ダイアログ・保護画面で View が覆い被さらない |
| 作品 API の隔離 | 外部ページに window.novel がなく、IPC／file／novel-asset／外部 scheme／新規窓から作品操作ができない |
| session | 本体・AI認証と cookie が共有されず、メモリ内と persist の動作が選択どおり |
| 取り込み | 悪意ある HTML、長い引用、遅延応答、旧世代のページを検査し、原稿は明示操作まで変わらない |
| 終了・メモリ | 連続開閉で registry／webContents／listener／timer が累積せず、緊急整理で追加 View も終了する |
| 互換性と代替 | JavaScript-heavy な資料ページ、読取失敗、未対応ログイン等を確認し、外部ブラウザへ移れる |

ブラウザ実装や上記の実機試験は、この調査では行っていない。導入時に Electron を起動して検証する必要がある。

## 大型アップデートのまとめ方

最初のまとまりは **F01＋F02＋F03 を「通読・改稿」**、**F04＋F05 を「探し直さない設定管理」**、**F10 を「原稿の隣の資料閲覧」** として設計すると、既存の文書 ID・履歴・資料機能を再利用しやすい。F06 は単独でも追加しやすい。F07／F08 はメタデータ・版管理の土台ができてから、F09 は Windows 日本語音声の実機検証を経て追加する。

クラウド共同編集、任意サイトの完全なブラウザ代替、全Word書式の無損失往復を、今回の10案の達成条件に混ぜない。これらは既存のローカル保存・権限・ファイル形式の設計を大きく変えるため別の企画として扱う。

## 実装技術・アルゴリズム・API・OSSの具体化（追調査）

**既存のMonaco・React・Rust保存処理を土台に、小さなOSS部品を機能ごとに加える方針が現実的。** ScrivenerやObsidian等から確認したのは機能の提供方法であり、ここでは公開されたOSSのAPI・ライセンスと、Novel-IDE向けの設計を示す。比較アプリのコードが利用可能だとは扱わない。

以下の「新設API」、型、ファイル配置はすべて提案。現状のAPIとして確認したものには「既存」と付ける。OSS候補は導入・ビルドしておらず、動作互換性は未検証。公式のmain/masterの調査と、実際に採用するリリースの固定は分ける。

### 再利用する既存の土台

| 土台 | 確認した実装・API | 再利用する用途 |
| --- | --- | --- |
| 文書モデル・Undo | `editor-runtime.tsx`、Monaco 0.55.1、`setModel` / `executeEdits` / `pushEditOperations` / `saveViewState` | F01の文書別モデル、F02の範囲装飾、F03の差分表示、F09の読上げ箇所表示 |
| 順序とID索引 | `scene-planning.ts` の `orderedScenes`、`collection-index.ts` の `firstBy` / `childrenByParent` | F01・F04・F07で構造順と同じ並びを使う |
| 文書I/O・競合 | 既存 `document.read` / `document.check` / `document.write`。writeは現在の `revision` を照合する | 別のエディタや一覧から操作しても保存経路を一本化する |
| 保存とハッシュ | `storage.rs` の `hash`（SHA-256）/ `atomic` / `write_json` / `safe`、既存の `sha2` / `serde_json` / `uuid` | 名前付き版・sidecarの永続化、ID、パス境界、内容の再利用 |
| 履歴と資料 | 既存 `history.list` / `history.read` / `history.restore`、`research.get` / `research.set` | 新機能の表示元。新しい保存項目はschemaの拡張が必要 |
| 日本語・文字位置 | `japanese.ts` の `manuscriptCharacters` / `rubyToken`、`text-metrics.ts` の `countCodePoints` | F02・F05・F06・F09の位置変換と既存の文字数定義 |
| Markdown・表示 | 既存 `marked` 15.0.12、DOMPurify 3.4.16 | 引用・Reader view・資料の表示。HTML→Markdownはmarkedの逆機能ではない |
| 入力検証 | 既存Zod / TypeBox、Mainのsender/mainFrame検査 | 新設IPCも型・容量・権限を検査する |
| 資源整理 | `releaseClosedDocumentModels`、Mainのmemory guard、既存 `runtime.release_memory` | 新しく持つモデル・索引・ブラウザ・音声の寿命を管理する |

Monacoの装飾・位置変換APIは使用中の `node_modules/monaco-editor/monaco.d.ts` と[公式ITextModel](https://microsoft.github.io/monaco-editor/typedoc/interfaces/editor_editor_api.editor.ITextModel.html)を照合した。`document.write` の入力フィールドは現在 `revision` であり、新設APIの `expected_revision` と混同しない。

### 10機能と主要な技術の対応

| 機能 | 主要アルゴリズム／構造 | 追加OSS候補 | Novel-IDE側で作る部分 |
| --- | --- | --- | --- |
| F01 連続原稿 | 仮想化、文書別モデル、累積高さと表示範囲検索 | TanStack Virtual | 保存先の対応、フォーカス、Undo、IME、モデルのpin |
| F02 校正コメント | 追従する範囲＋引用・文脈による再配置 | Monacoを再利用。必要時だけsimilar | 注釈sidecar、曖昧候補、本文とのrevision整合 |
| F03 改稿版 | 内容アドレス保存、manifest、参照のmark-and-sweep | sha2とMonacoを再利用。Core差分が必要ならsimilar | 固定版、作品の節目、復旧可能な保存順序 |
| F04 スマート一覧 | 型付き条件木、転置索引、集合演算 | 初期版は標準Map/Set。大規模化時だけrusqlite | カスタム項目schema、保存条件、更新と競合 |
| F05 バックリンク | 逆引き索引、Markdown構造解析、Aho–Corasick | pulldown-cmark、aho-corasick | ID参照、位置対応、別名の曖昧性、差分更新 |
| F06 執筆目標 | 保存イベントの重複排除、文書別集計、日別集約 | 初期版は追加不要。既存文字数関数＋Intl | 日付・数え方・取込/改稿の扱い、復旧処理 |
| F07 二軸時系列 | 独立した順序、区間の整列、必要時DAG検査 | dnd-kit。vis-timeline / petgraphは段階追加 | 日付精度、架空暦、原稿との対応、矛盾表示 |
| F08 シリーズ設定 | 安定ID＋固定版参照、差分override、逆引き | serde/sha2/uuidを再利用 | 共有設定の権限、版の適用、依存を含むbackup |
| F09 読み上げ | 段落キュー、最長一致の発音変換、位置写像 | windows-rs、aho-corasickを共用可能 | OS音声adapter、取消、ルビ、位置イベントの対応 |
| F10 資料ブラウザ | WebContentsの隔離、世代管理、本文抽出パイプライン | Electron再利用、Readability、必要時Turndown | View配置、IPC、引用schema、保存確認、終了管理 |

### F01技術. 仮想化した文書別の連続表示

**技術／API:** `@tanstack/react-virtual` の `useVirtualizer`、`getVirtualItems`、`measureElement`、`scrollToIndex` を候補とする。キーは配列indexではなくnode_id。Monacoは既存モデルに `setModel` して使い、編集時は既存adapterと `document.write` を通す。[TanStack Virtual API](https://tanstack.com/virtual/latest/docs/api/virtualizer)、[React adapter](https://tanstack.com/virtual/latest/docs/framework/react/react-virtual)。

**アルゴリズム:** 章の順序を一度作り、各文書の推定・実測高さを保持する。可視範囲と少し前後だけを表示する。独自に高さ索引を作るならFenwick tree等で高さ変更・累積高さから文書検索をO(log N)にできるが、TanStack内部がその木を使うとは主張しない。初期実装ではライブラリの測定処理を使い、余分な索引を作らない。

**データ・接続:** `{node_id, revision, estimated_height}` の軽い一覧と、別のモデルregistryを持つ。ページを外したときはeditorの表示状態を保存し、未保存・IME中・Undo保持のモデルにはpinを付ける。スクロールで外れただけの文書を、現行の「閉じた文書」整理へ誤って渡さない。

**効果・限界:** DOM/editorの個数を可視文書数Vに近付けられる。ただしpinしたモデルの本文とUndoは残るため、全メモリがO(V)になるとは言えない。高さの初期測定も無料ではない。最初は仮想化した通読表示＋選択文書の編集から入り、表示中の複数Monacoを全高に展開する方式は巨大文書で評価してから採用する。文書をまたぐ一括編集には別のUndo設計が要る。

### F02技術. 本文とは別にコメントを保存する

**技術／API:** 既存Monacoの `createDecorationsCollection`、collectionの範囲取得、`TrackedRangeStickiness`、modelの `onDidChangeContent` を使う。装飾は現在のモデル上の追従に使い、永続データは別に保存する。引用のexact/prefix/suffixと位置を組み合わせる考え方は[W3C Web Annotation](https://www.w3.org/TR/annotation-model/#text-quote-selector)を参考にする。

**アルゴリズム:** 同じrevisionなら保存範囲を使う。編集時は範囲の追従を取り、引用が編集されたら状態を更新する。再読込でrevisionが異なるときは、まず元の付近、次に全文からexactを探し、前後の文脈を比較する。一意に確認できる場合だけ再配置し、複数候補・消失は要確認。ゼロ長コメントと範囲削除時の挙動も定義する。KMP等の単一文字列検索なら文書長L＋引用長QのO(L+Q)だが、コメントC件を独立して探せばO(C×L)相当となる。必要なら複数引用を一括検索する。

**データ・接続:** 新設案 `annotations.list/upsert/resolve`。`{id,node_id,body_revision,range_unit,start,end,exact,prefix,suffix,status,note}` をsidecarへ保存し、sidecar自体のrevisionも検査する。本文revisionとのずれは消失ではなく再配置待ちとして残す。

**位置の規則:** MonacoはUTF-16、Rust文字列の範囲はUTF-8 byte、W3Cの文字位置はcode point。内部の生原稿用selectorには単位とEOLを明記し、W3C準拠の交換データは正規化とcode pointへの変換を別途行う。生MarkdownのUTF-16範囲をそのままW3C準拠と呼ばない。長い文字列で毎回先頭から変換せず、行頭や一定間隔のbyte/code-point/UTF-16対応を再利用する。𠮷・絵文字・結合文字・CRLFを対象にする。

**流用範囲:** まずMonacoだけで作れる。外部編集後の候補を差分から推定する必要が増えたらsimilarを評価するが、差分だけで著者のコメント位置を確定しない。ライブラリに保存・解決状態・競合処理は任せられない。

### F03技術. 内容アドレス保存と固定版

**技術／API:** 既存 `hash` / `atomic` / `history.read` とMonaco diff editorを使う。新設案は `milestone.create/list/read/restore` と文書版の固定・解除。既存Git操作は利用できるが、Gitの作業ツリー一括commitを「この文書だけの固定版」と同一視しない。

**アルゴリズム:** 内容のSHA-256をobject IDとするCAS（Content Addressed Storage）にし、同一内容は一つだけ置く。保存案は `.novel/objects/<hash>`、節目は `{id,name,created_at,structure_hash,documents:[{node_id,content_hash}]}`。objectsを永続化してからmanifestを原子的に確定する。作品の節目では保存を直列化／短時間凍結し、各文書と構造のrevisionを再確認する。個々のファイルのatomicだけで多文書の同時点が保証されるとは扱わない。

**計算量・整理:** ハッシュは変更内容のbyte長に対しO(L)、manifestは文書数Nに対しO(N)。小さな変更でも全文ハッシュ／初回全文保存は必要。未参照objectを整理するときは固定版、現行、復旧、保持履歴、必要なbackup参照をrootとしてmarkし、残りをsweepする。保存処理と排他して、未確定のobjectを消さない。ハッシュ名は厳密に検証し、読取時には内容一致も検査する。

**流用範囲:** UIの比較は既存Monacoで足りる。CoreでUnified diffが必要なら[similarのTextDiff](https://docs.rs/similar/latest/similar/struct.TextDiff.html)を使う候補。MyersやPatienceを選べるが、差分は常に線形時間とは限らない。Myersの代表的評価はO((n+m)D)、最悪は二次相当。timeout/deadlineでは近似になることがあるので、コメントの自動再配置の正しさの根拠にしない。[similarの時間制限](https://docs.rs/similar/latest/similar/struct.TextDiffConfig.html)。

### F04技術. 保存した検索条件と転置索引

**技術／API:** 初期版はRust `HashMap` / `HashSet` / `BTreeMap`、UIの既存Map索引、Zod/serdeの型検証で足りる。新設案 `metadata.schema.get/set`、`metadata.update`、`collections.save/query/delete`。全件の正本は作品内のsidecar、索引は再生成可能なキャッシュにする。

**データ:** 条件は `and/or/not` と `eq/in/range/exists` の型付き木。例は「POV=主人公 AND 校正状態!=完了」。フィールドの型・値・演算子、木の深さ、条件数を制限し、evalやSQL文字列をUIから受けない。`NOT`の母集合は現在の作品の有効文書ID集合とする。

**アルゴリズム:** `(field,value) → 文書ID集合` の転置索引を作り、ANDは小さな集合から確認、ORは和集合、NOTは母集合との差。数値／日付の範囲は順序索引を使う。変更時はその文書の古い値を除去して新しい値を登録する。HashSetの照合は平均O(1)だが、結果が全件ならO(N)は必要。ANDもO(1)にはならない。一般的な並べ替えは結果K件にO(K log K)、構造順の整数rankを再利用する。カスタム項目のschema変更時は関連索引を再構築する。

**流用範囲:** 多作品・大量条件で永続索引が必要になった段階だけ[rusqlite](https://github.com/rusqlite/rusqlite)＋SQLiteを評価する。prepared statementとtransactionを使える。正本のMarkdownをDBだけへ移す必要はない。bundled featureはC toolchain・配布物・依存ライセンス確認が増えるため、初期版の必須にしない。

### F05技術. 差分更新する参照索引と一括別名検索

**技術／API:** Rustに[pulldown-cmark](https://github.com/pulldown-cmark/pulldown-cmark)の `Parser::new_ext(...).into_offset_iter()` を足す候補。Linkイベントから `novel:ID` を取り、コードブロックやHTML内を単純な正規表現で正式リンク扱いしない。[Parser API](https://docs.rs/pulldown-cmark/latest/pulldown_cmark/struct.Parser.html)。既存markedとの構文・ルビ拡張の差はfixtureで照合する。

**アルゴリズム:** 文書ID→外向き参照と、参照先ID→参照元集合の両方を保存する。変更文書の古い辺だけ除去し、再解析した辺だけ登録する。初回は全本文の解析が必要だが、通常更新は変更文書の長さと辺数に比例する。位置付き結果はquery時に対象文書だけ読むか、revisionを付けて持つ。

**別名検索:** 人名・地名を一つずつ全文検索するO(A×L)の方式に対し、[aho-corasick](https://github.com/BurntSushi/aho-corasick)の有限状態機械でまとめて探す。辞書全長Pの構築と本文L・一致Hの走査を分け、通常の検索評価はO(L+H)。別名が変更されたときだけ機械を作り直す。全言及を示す場合はStandardの重複一致を使い、`LeftmostLongest`で短い別名を隠さない。[MatchKind](https://docs.rs/aho-corasick/latest/aho_corasick/enum.MatchKind.html)。

**データ・接続:** 新設案 `links.backlinks({target_id,cursor,limit})`、`mentions.query`、`aliases.update`。同じ名前が複数IDに属したら候補集合として返す。検索する表示文字列から生Markdownへの写像を持ち、escapeやentity、ルビでoffsetがずれないようにする。正規化検索を足す場合は正規化前への対応も保存する。出現数H自体は大きくなるため結果をpage化し、全snippetを常駐させない。

### F06技術. 保存成功を基準にした進捗集計

**技術／API:** 新設案 `writing.goals.get/set`、`writing.progress.query`。日時はUTCの取得時刻＋IANA timezone＋確定したlocal_dateを持つ。日付の算出は `Intl.DateTimeFormat(...,{timeZone}).formatToParts()` で可能。[Intl.DateTimeFormat](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Intl/DateTimeFormat)。初期版に追加の日付ライブラリは不要。

**アルゴリズム:** 保存前後の文書別文字数を比較し、日別合計へ加算する。毎保存で全作品を数えるO(全作品長)から、変更文書だけのO(L)へ絞る。本文の数え方は既存 `manuscriptCharacters` を基準にし、純増減と活動日を別に保存する。部分入力だけの単純なdelta計算は、見出し・ルビ・空白の規則が境界をまたぐため初期版では使わない。

**整合と重複排除:** 保存処理へ一意なsave_operation_idを付け、同じ保存通知の再送だけを排除する。「前後revisionの組」だけを重複キーにすると、A→B→A→Bという正当な繰返しを消すので使わない。現行save結果にはそのoperation IDがないためCore側の拡張が必要。本文と集計ファイルの更新にjournal／復旧・再集計規則を作り、片方だけ成功した状態を扱う。atomicで別々に書くだけでは一つのtransactionにならない。

**流用範囲・限界:** 文字数・Reactのカレンダー表示は既存機能で作れる。`countCodePoints`を使った省メモリ化は数え方のfixtureを通してから行う。日付の確定後にtimezoneを変えても過去の活動日を無断で組み替えない。保存をまたがない入力・削除の全量は保存差分から復元できず、「総打鍵量」とは表示しない。

### F07技術. 時刻と原稿順を別の軸として保持する

**技術／API:** 原稿順は `orderedScenes` と既存 `node.reorder`、出来事は `research.get/set` を拡張して別に保存する。ドラッグには[dnd-kitのReact API](https://dndkit.com/react/quickstart/)の `DragDropProvider` / `useSortable` が候補。新APIとlegacyの `DndContext` / `SortableContext` を混在させず、導入するリリースに合わせる。

**アルゴリズム:** 確定した出来事はstartでstable sortし、IDで同値を解決する。重なりの表示を簡易に作るならstart順＋終了時刻のmin-heapでレーンを割り当て、整列を含めO(E log E)。重複ペアをすべて出す処理はO(E log E+R)で、Rは最悪O(E²)になる。end未定・点イベント・同時刻の境界規則を先に定める。

**制約:** 「Aの後にB」という明示関係は有向グラフとして管理し、循環を検出する。必要な段階だけ[petgraphのtoposort](https://docs.rs/petgraph/latest/petgraph/algo/fn.toposort.html)を流用する。O(頂点＋辺)で検査できるが、その結果で著者の原稿順を自動変更しない。

**表示の流用:** 標準暦とズーム等が必要なら[vis-timeline](https://github.com/visjs/vis-timeline)のTimelineを評価する。これは日付・range表示の部品であり、物語の二軸モデルではない。架空暦・「十年前」・不明日付は `calendar_id, precision, earliest, latest` 等で表し、JS Dateへ無理に変換しない。最初はReact/SVGの二軸表示で足りる。vis導入時はDOM所有とReactの境界、CSS、イベント解除、`destroy()`をadapterで管理する。

### F08技術. 共通設定の版を固定して参照する

**技術／API:** 新設案 `series.create`、`series.entity.get/update`、`series.attach`、`series.dependencies`。初期版の正本は作品とは別のseriesディレクトリにJSONと版objectを保存し、既存serde/uuid/sha2/atomicを流用する。共有領域へのパスはMain/CoreがIDから解決し、Rendererに任意パスを指定させない。再利用する作品・パスの境界は既存 [model.rs](../crates/novel-core/src/model.rs) と [storage.rs](../crates/novel-core/src/storage.rs) を確認した。

**データ／アルゴリズム:** 作品の参照を `{series_id,entity_id,pinned_revision,override}` とする。共通版に明示overrideを重ねたviewを生成し、消した項目と未設定を区別する。変更候補は旧固定版・新共通版・overrideの三者を比較し、同じ項目を双方が変えたら競合として示す。共通版を読んだだけで全作品の参照版を進めない。

**逆引きとbackup:** 共通entity→利用作品の索引を作り、F05の影響確認へ接続する。通常の参照解決はID索引で行い、表示対象分だけ内容を読む。backupではpinned_revisionの依存を辿り、seen集合で循環と重複を防ぎ、必要な共通objectを作品と一緒に含める。依存グラフの走査はO(頂点＋辺)だが、内容の読取・コピー容量は別にかかる。

**流用範囲:** 初期版は追加OSS不要。多数のシリーズや同時書込みを扱う場合だけrusqliteのtransactionを検討する。共有設定の保存と複数作品の一斉更新を一つのatomic処理だと仮定せず、版の固定＋明示適用で初期実装を単純化できる。

### F09技術. Windowsの音声APIと段落キュー

**技術／API:** 第一候補はMicrosoftの[windows-rs](https://github.com/microsoft/windows-rs)の `windows` crateでCOM/SAPIを呼ぶadapter。現在の `windows-sys` のプロセス・ファイル用設定とは別に、Media/Speech・COM用のbindingsと専用threadの初期化が必要。`ISpVoice::Speak`、Pause/Resume、SetRate、SetVoiceと、音声tokenを列挙する `ISpObjectTokenCategory::EnumTokens` を採用候補とし、日本語の声を実際に列挙して選択する。voiceによって語の境界通知の精度・可用性は異なる。[Microsoft ISpVoice::Speak](https://learn.microsoft.com/en-us/previous-versions/windows/desktop/ee125024(v=vs.85))、[EnumTokens](https://learn.microsoft.com/en-us/previous-versions/windows/desktop/ms718145(v=vs.85))。

**アルゴリズム:** node_id／revision／selection／世代を捕捉し、段落を1〜数個ずつキューへ送る。開始ごとに音声のstream番号を記録し、終了・境界イベントが同じ世代とstreamか検査する。停止は `SPF_PURGEBEFORESPEAK` 等で残りを破棄し、作品切替・本文変更でも失効させる。全文を先に音声ファイルへ変換しない。

**発音処理:** 既存 `rubyToken` の読みを優先し、その後に作品辞書を適用する。重なった語の変換は `aho-corasick` の `LeftmostLongest` を候補にし、同じ表記の読みの競合は辞書の保存時に解決する。変換後の発話範囲→原文範囲の写像を保持する。「葛城」を「かつらぎ」にすると位置がずれるため、音声offsetをそのままMonacoへ渡さない。ルビを含むMarkdownから発話用テキストを作る段階にも位置対応が必要。

**流用範囲・限界:** windows-rsはOS呼出し部品であり、音声そのものではない。OSにある日本語音声の利用をまず評価し、音声エンジンの再配布は初期版に含めない。音声のない環境、辞書、非BMP、停止中のイベント、COM終了を実機で検証する。新設案 `speech.voices`、`speech.start/pause/resume/stop` はMainからadapterへの限定操作。任意のXML/SSMLを本文として有効にせず、通常のテキストモードで読む。

### F10技術. 資料ブラウザ・Reader view・引用保存

**技術／API:** Electron 44.7.0の `WebContentsView`、`session.fromPartition`、`win.contentView.addChildView`、`setBounds`、`setVisible`、`webContents.navigationHistory`、`findInPage`、`close` を使う。これらは既存Electronで利用でき、別のブラウザエンジンを依存に加える必要はない。ViewのAPIの具体的な操作・権限は前掲のブラウザ節に対応する。[WebContentsView](https://www.electronjs.org/docs/latest/api/web-contents-view)、[NavigationHistory](https://www.electronjs.org/docs/latest/api/navigation-history)。

**引用の初期版:** Mainはtab_idから所有Viewを解決し、固定した選択文字列の取得処理だけを実行する。結果は文字数・型を検証し、現在のURL/titleはMain側のWebContentsから取得する。世代と読み込んだ文書の識別子を照合し、SPA移動やredirectの後で古い引用を新ページの出典へ結び付けない。URL・本文の取得はsnapshotとして保持し、保存までにページが移動した場合は確認画面で扱う。新設案 `browser.captureQuote` と `sources.clip.create` を分け、Webの取得直後に原稿へ自動挿入しない。

**Reader用アルゴリズム:** 取得容量を制限したHTML/DOMのコピー→基準URL付きの不活性DOM→ `new Readability(documentCopy,{maxElemsToParse:上限}).parse()` →表示に必要な結果だけ取得→DOMPurify→制限したReader view。Readabilityは記事候補を判定・抽出するOSSであり、一般の全ページを必ず記事化するものではない。失敗時は通常ブラウザ表示を残す。[ReadabilityのAPI](https://github.com/mozilla/readability)。

**Markdown保存:** 整形した記事を資料ノートへ保存する拡張では `new TurndownService(...).turndown(cleanDom)` を流用候補とする。`addRule` で出典注記や許可したルビ変換を追加できる。[Turndown](https://github.com/mixmark-io/turndown)。既存markedはMarkdown→HTML、Turndownは逆方向の別部品。Turndown自体もサニタイザではなく、入力の処理前からscript・外部取得を有効にしない。[Turndownの入力処理方針](https://github.com/mixmark-io/turndown/security)。

**保存データ:** `{id,url,title,retrieved_at,quote,selector,content_hash,source_type}`。selectorは可能ならF02と同じexact/prefix/suffix＋単位・正規化規則を持つ。ハッシュは取得内容の識別に使い、ページの正しさや真正性の証明とはしない。既存 `research.set` の検証を拡張し、sourceに未知のフィールドをそのまま渡すことはできない。ページ内の秘密情報・フォーム値を自動で丸ごと取り込む設計にはしない。

**実行する場所:** Reader用HTMLの解析は通常のReact描画の同期処理から外す。Node DOMを使うならscript実行・自動ネット取得を無効にした専用処理へ渡し、DOM実装の追加依存も評価する。WorkerにはDOMParserがそのままあるとは仮定しない。容量・要素数・同時処理数・時間を制限し、単なるPromise timeoutだけで同期DOM解析が停止するとも仮定しない。強制取消が必要なら終了できるutility process等で解析する。

### OSSの流用候補と採用判断

「既存」は今回追加不要、「導入候補」は機能実装時に評価、「段階追加」は初期版の必須にしないもの。下記は公式repo・API・ライセンス宣言を確認した結果で、採用時はリリース、依存、Windowsビルド、React 19との組合せを固定して検証する。

| OSS／公開ソース | 状態・対象 | 流用するAPI／部品 | ライセンス（調査した上流） | 自作が残る部分 |
| --- | --- | --- | --- | --- |
| [Monaco Editor](https://github.com/microsoft/monaco-editor) | 既存。F01/F02/F03/F09 | モデル、装飾、編集Undo、diff editor | MIT。使用版0.55.1の宣言も確認 | 文書の保存・注釈永続化・連続画面 |
| [TanStack Virtual](https://github.com/TanStack/virtual) | 導入候補。F01ほか長い一覧 | 可変高さの仮想化と測定 | [MIT](https://raw.githubusercontent.com/TanStack/virtual/main/LICENSE) | IME/Undo/pin、保存先、文書の高さ |
| [pulldown-cmark](https://github.com/pulldown-cmark/pulldown-cmark) | 導入候補。F05 | Markdownイベントと元文書のoffset範囲 | MIT（公式README） | novel:ID、ルビ拡張、表示から原文への写像 |
| [aho-corasick](https://github.com/BurntSushi/aho-corasick) | 導入候補。F05/F09 | 多数の文字列の一括照合、MatchKind | [MIT OR Unlicense](https://raw.githubusercontent.com/BurntSushi/aho-corasick/master/Cargo.toml) | 別名の曖昧性・発音の優先順位・位置対応 |
| [similar](https://github.com/mitsuhiko/similar) | 段階追加。F02/F03 | TextDiff、Myers/Patience、Unified diff | [Apache-2.0](https://raw.githubusercontent.com/mitsuhiko/similar/main/Cargo.toml) | 版保存、再配置の確定、差分表示の製品仕様 |
| [dnd-kit](https://github.com/clauderic/dnd-kit) | 導入候補。F07 | DragDropProvider/useSortable | [MIT](https://raw.githubusercontent.com/clauderic/dnd-kit/master/LICENSE) | 二軸のデータ、保存操作、移動ルール |
| [vis-timeline](https://github.com/visjs/vis-timeline) | 段階追加。F07 | Timeline、ズーム・range表示・項目更新 | MIT OR Apache-2.0（公式README） | 架空暦、不明日付、原稿順との関係 |
| [petgraph](https://github.com/petgraph/petgraph) | 段階追加。F07 | 有向グラフと循環検査/toposort | [MIT OR Apache-2.0](https://raw.githubusercontent.com/petgraph/petgraph/master/Cargo.toml) | 物語の制約、矛盾の説明、UI |
| [rusqlite](https://github.com/rusqlite/rusqlite) | 段階追加。F04/F08 | SQLiteのprepared statement/transaction | MIT（公式README）。bundled依存は別確認 | schema、移行、DBと正本の整合 |
| [windows-rs](https://github.com/microsoft/windows-rs) | 導入候補。F09 | Windows COM/SAPI bindings | MIT OR Apache-2.0（公式repo） | 音声adapter、辞書、取消・世代管理 |
| [Mozilla Readability](https://github.com/mozilla/readability) | 導入候補。F10 | 記事本文の抽出、parse/maxElemsToParse | [Apache-2.0](https://raw.githubusercontent.com/mozilla/readability/main/LICENSE.md) | 取得・安全なDOM・表示・出典の保存 |
| [Turndown](https://github.com/mixmark-io/turndown) | 段階追加。F10 | HTML→Markdown、独自変換rule | [MIT](https://raw.githubusercontent.com/mixmark-io/turndown/master/LICENSE) | 出典schema、sanitize、素材の取込規則 |
| [DOMPurify](https://github.com/cure53/DOMPurify) | 既存。F10 | sanitizeと許可項目設定 | MPL-2.0 OR Apache-2.0。使用版の宣言も確認 | ReaderのCSP・リンク・リソース取得方針 |

**流用の方法:** 原則は公開APIを依存として取り込み、lockfileで採用版を固定する。ソースの一部をコピーする場合は元repo・commit・対象ファイル・変更内容・著作権／ライセンスを記録し、vendored sourceを管理する。採用版のLICENSE/NOTICEと依存も配布物に反映する。既存 `scripts/third-party-notices.mjs` は npm/Cargo の告知生成の土台に使えるが、手動でコピーしたコードまで自動検出されるとは扱わない。

MIT系・Apache系の候補を中心にしているが、ライセンス名だけで全依存の条件が同じとは扱わない。上流main/masterはリリースではない。たとえば調査したpetgraphのmasterはRust 1.91を宣言しており、docs.rsの公開版とは時点が異なる。採用版のMSRV（最低Rust版）・license・APIを改めて照合する。今回、依存の追加や告知ファイルの再生成は行っていない。

### 内蔵ブラウザで追加する具体的なAPIと状態

APIの入口は作品用の本体Rendererだけに許可する。以下は新設案であり、現在の `window.novel` がすでにこれらを持つという意味ではない。ブラウザ操作はMainで完結し、資料の保存だけCoreへ渡す。

| 新設API案 | 入力／結果の例 | Mainの役割 |
| --- | --- | --- |
| `browser.open` | 入力url。結果tab_id/generation/state | HTTP(S)と資格情報・長さを検査し、所有者を登録してViewを生成 |
| `browser.navigate` | tab_id/generation/url | 現在のViewを解決、遷移を検証、古い取得処理を失効 |
| `browser.back/forward/reload/stop` | tab_id/generation | 履歴の可否と現在の状態を確認して操作 |
| `browser.bounds/visible` | tab_id/generation/矩形またはboolean | 本体content bounds内の有限値へ検証・制限して配置 |
| `browser.find` | tab_id/generation/text/options | 検索の長さ・方向を制限してfindInPage |
| `browser.captureQuote` | tab_id/generation。結果url/title/quote/document_token | 固定処理だけを実行し、型・容量・世代を検証 |
| `browser.readArticle` | tab_id/generation。結果article/plain_text/source | 取得・抽出処理を制限し、解析の同時実行を制御 |
| `browser.close` | tab_id/generation | 終了処理を開始し、destroyed後に完了通知 |
| `browser.state`（通知） | tab_id/generation/url/title/loading/canGoBack/canGoForward/error | Mainで確定した状態だけ本体へ通知 |
| `sources.clip.create` | 確認したsource＋expected_research_revision | 本体で確認後、資料schema・競合検査を経てCore保存 |

**状態機械の案:** `creating → loading → ready`、読込失敗は `failed`、閉じる要求から `closing → destroyed`。状態とは別に `visible` / `pinned` を持ち、非表示と終了を混同しない。render-process-gone時には失敗を通知して残ったViewを整理する。二重close、close後のload完了、作品を切り替えた後の引用応答は世代とstateで拒否する。

**Sessionの個数も管理する。** 現行の別窓はランダムpartitionだが、新しいタブを開くたびに際限なくpartitionを増やす設計は避ける。研究閲覧用の限定したprofile/sessionを再利用する案を評価し、作品や利用者設定で隔離が必要な場合も所有者と個数を管理する。本体・AI認証とは共有しない。Viewを閉じる操作をSession全体の破棄と同一視せず、cookie/storageの保持・消去は別の明示設定に従う。[Sessionのpartition](https://www.electronjs.org/docs/latest/api/session#sessionfrompartitionpartition-options)。

**選択文字列の別経路:** `webContents` の `context-menu` eventには `selectionText` とframe等の情報があるため、ページ内の「選択箇所を資料へ」メニューはこれを使う案もある。iframe内の引用なら選択元frameのURLを出典として区別し、HTTP(S)・世代・文字量を検証する。トップページのURLだけでiframeの内容を引用しない。[webContentsのcontext-menu](https://www.electronjs.org/docs/latest/api/web-contents#event-context-menu)。型の存在はElectron 44.7.0の定義で確認した。

**制限値の初期評価案:** URLは既存と同じ最大4096文字、引用64KiB、Reader取得HTML2MiB、解析要素数30,000、解析同時実行1件、解析期限5秒。URL以外は導入時に調整する新設案であり、現在実装された制限ではない。body全部をIPCへ送ってからサイズ検査しても取得側の巨大割当ては防げないため、取得・転送・DOM生成の各段階で上限を設ける。UTF-16の文字数とUTF-8 byte容量は別に検査する。

**停止できる解析:** Readabilityを不活性DOM上で処理するためDOM実装は必要。大きい入力を強制終了できる構成では[Electron utilityProcess](https://www.electronjs.org/docs/latest/api/utility-process)の `fork` / `postMessage` / `kill` を候補にする。普段から常駐させず、ジョブの完了・idleで終了する。ただしutilityProcessはNode APIを持つプロセスであり、Webページを表示するsandboxの代わりではない。与えるのは検証したHTML/基準URLだけとし、作品APIや自動ネット取得を公開しない。

### 共通のメモリ解放アルゴリズム

EXmemory.mdの方針を、新機能の設計時から組み込む。**上限に達する前の通常整理と、既存memory guardによる緊急保護は両方残す。** こまめな解放でも、未保存文書・IME・Undoが失われる整理は行わない。

1. **資源を登録する。** model、索引、preview、Reader解析、WebContents、TTSキューごとにowner、generation、last_used、estimated_bytes、pin理由、dispose関数を持つ。強参照・listener・timer・待機中Promiseも寿命に含める。
2. **同時実行を制限する。** 引用／Reader／大きい差分はsemaphore等で実行数を絞り、待機キューも上限を持たせる。新しい要求が古いものを置き換えるときは世代を進め、可能な作業はAbort/終了する。結果を捨てるだけでは進行中の作業や本文コピーは解放されない。
3. **pinしていない不要資源から整理する。** cleanな閉じた文書、再生成できるpreview/索引、終わった音声、inactiveなReader結果、通常整理を許したWebタブを候補にする。dirty・IME・Undo方針・フォーム操作・再生中・取込確認中はpin理由を持つ。AIの許可とpinを混同しない。
4. **少数資源なら線形選択で十分。** まず期限切れを走査し、容量が予算を超えたcacheは古い候補から追放する。LRUをMap＋双方向リストで管理すれば通常の更新/追放は平均O(1)、候補を毎回sortする単純版はO(R log R)。ただしpin候補の飛ばしや実際の終了コストは別。タブが数個ならO(R)の走査を優先して複雑な管理を増やさない。
5. **終了の完了を確認する。** Monaco modelは正本・Undoの扱いを決めてdispose、装飾とlistenerを解除、TTSは停止とキュー消去、utility processは終了、WebContentsはclose後のdestroyedを確認する。通常closeがbeforeunloadで取消された場合は閉鎖済みにしない。SessionやChromium共有プロセスの寿命はWebContentsの数と一致するとは限らない。
6. **整理前後を測る。** registry件数、model量、索引件数、pending jobs、webContents数と既存プロセス監視を記録する。JS heap・working set・private bytesは異なる指標であり、本文長の見積りをそのまま実メモリと呼ばない。閉じた直後にOSのworking setが必ず減るとも扱わない。

WebContentsViewのregistryを既存のmemory guardと `repairCare` 等の整理に接続し、BrowserWindowだけを列挙する現行処理に任せない。Web資源の終了で本体の文書モデルをdisposeしない。緊急保護の診断・復旧記録を先に残す順序は維持する。フォーム等を持つ外部ページは、通常整理での保護と緊急終了時の方針を区別する。

### 導入する順番と最小構成

| 段階 | 実装するまとまり | 新規依存の目安 | 先に確かめること |
| --- | --- | --- | --- |
| A | F02コメント、F03文書単位の固定版、F06目標 | まず追加なし | 文字位置、revision競合、保存失敗、固定版が消えないこと |
| B | F01仮想通読、F04スマート一覧、F05バックリンク | TanStack Virtual、pulldown-cmark、aho-corasickを個別評価 | IME/Undo/pin、既存Markdownとの構文一致、索引の再構築 |
| C | F10画面内のブラウザ、まず選択引用 | Electronの既存依存だけ | 本体APIの隔離、native Viewの位置、close/destroyed、メモリguard |
| Cの拡張 | Reader view／記事のMarkdown保存 | Readability、必要ならDOM実装とTurndown | 容量、強制取消、sanitize/CSP、引用元と位置 |
| D | F07二軸表示、F08共有設定 | dnd-kit等を必要性に応じて追加 | independent order、架空日付、版固定、backup依存 |
| E | F09Windows読み上げ | windows crate。辞書の照合は共用 | 日本語voice、COM、停止、原文への位置対応 |

これは依存をまとめて追加する指示ではない。A段階の「追加なし」でも注釈・版・集計のschemaと保存処理は新たに作る必要がある。F03の作品全体の節目は文書単位の固定版と同時点保存が安定してから加える。F04/F08にSQLite、F07にvis/petgraph、F02/F03にsimilarを足すのは、初期版で不足が確認された場合にする。

### 実装時の検証と今回の確認範囲

| 実装時に確認する対象 | 意味のある検証 |
| --- | --- |
| F01 | 長い章、多数の短いシーン、スクロール中のIME/Undo、非表示と再接続、pinしたモデルの資源量 |
| F02 | 非BMP/CRLF/結合文字、範囲の前後・内部の挿入、引用消失、同文の重複、外部編集後の曖昧性 |
| F03 | object保存後・manifest確定前の中断、版と構造の競合、固定版を残すGC、復旧、backup |
| F04 | 索引結果と全件評価の一致、NOTの母集合、schema変更、削除、条件の深さ制限 |
| F05 | 実際のMarkdown構文、コード内の疑似リンク、リンクの新旧差分、別名の重複、offset、page境界 |
| F06 | 同じ保存通知の再送、A→B→A→B、保存失敗後の復旧、日付境界、timezone、減字した改稿 |
| F07 | 同時刻/点/不明日付、二つの並びの独立性、依存循環、出力件数が大きい重複表示 |
| F08 | 同じ項目の競合、共通版の削除、作品単独の復元、依存循環、current-projectのAI権限 |
| F09 | 日本語voiceの列挙、ルビ・辞書、位置変換、停止後のイベント、再起動、thread/COM資源 |
| F10 | iframe出典、SPA/redirect中の引用、未信頼HTML、APIの隔離、期限超過、連続開閉、緊急保護 |

今回行ったのは公式資料・公開ライセンス・ローカルのソース/API型定義の照合と、文書の構成確認。上表のアルゴリズム性能、Windows音声、React仮想化、ブラウザ実動を測定したわけではない。インストール、build、実機試験、コードの流用は導入時に実施する。

**追調査の最終確認（T5完了）:** F01〜F10の技術節が10件あり、各節にAPI・アルゴリズム・出典があることを確認した。OSS表は既存部品を含む13件で、初期導入候補と段階追加を区別した。既存markedでMarkdownを解析し、表・見出し・コード枠とURL形式、ローカル出典ファイルの存在を確認した。

追調査の書込みも `Report.md` のみ。開始時の他792ファイルのハッシュと照合し、別作業による12ファイルの変更と1ファイルの追加を確認した。削除はなく、それらは編集していない。Algorithm.md、EXmemory.md、コード、依存設定へ追調査の変更は加えていない。

## オープンソースのハーネス研究と改造済みPiへの提案

調査日: 2026-10-14。対象は現在のNovel-IDE 1.2.2と、固定依存 `@earendil-works/pi-coding-agent` / `pi-ai` 1.1.0。ここでいうハーネスは、モデル呼出しを囲むツール、文脈、作業状態、保存、承認、停止、評価の仕組み。

**推奨は、現在のPiを維持し、著者の決定を保持する記憶・改稿の作業計画・別案への分岐を先に加えること。** 他のハーネスからは使える部品と設計を選ぶ。Pythonや別サーバーを含むハーネスを丸ごと同居させることを初期案にしない。現在の変更の中心はNovel-IDE側のHost/Broker/Coreであり、Pi本体のソースをforkしていると断定する根拠はない。

### H1記録. 今のPiに既にあるもの

古い `docs/pi-harness-design.md` は0.73.1のSDKとディスクjournalを想定した当初案。今回の判断は現行コードと `docs/pi-harness.md` に基づき、古い案の未実装項目を現状の機能として数えない。

| 確認した現行実装 | 根拠 | 提案への意味 |
| --- | --- | --- |
| 執筆／保守profile、mode別のツール制限、run/grant世代検査 | `pi-harness.ts`、`main.ts`、Coreのactor検査 | 権限・停止・承認を一から作る必要はない |
| `read_scene`、`search_manuscript`、人物・世界設定、`query_context`、`propose_edit` | `services/pi-host/host.ts` のdefineTool/customTools | 新設ツールもこのBroker経由で公開する |
| 範囲内の原稿だけ読取・提案、版を固定した差分、承認digest、適用時の再検査 | `PiHarness.proposal`、`main.ts`、Core `ai.propose/apply` | 他ハーネスの直接ファイル編集を移植しない |
| 8,000byte以内の資料packet、現在版の要約、場面カード、人物/読者/worldの区別 | `novel_context.rs` | 「長期文脈」「知識の区別」自体を新機能として提案しない |
| 焦点までの原稿順、POV、未来の伏線回収の除外、古いrevisionの検出 | `novel_context.rs` | 関連度より先に可視性と権限を適用する |
| 独自の機械的抜粋圧縮・古い取得本文の省略 | `compaction.ts`、HostのtransformContext | 圧縮メモは本文の事実や著者の承認を表さない。確定方針は別に保存する |
| 完了した会話と対応するtool resultを復元する独自checkpoint | `checkpoint.ts`、Core `sessions.rs` | 作業の途中状態・会話の分岐treeとは別。中断toolを再実行しない |
| アプリ全体1実行、author 120秒/10turn/32tool、15秒idleでHost終了 | `piBudgets`、HostとMain、運転仕様 | 複数の役割はまず直列にし、全体の予算を引き継ぐ |
| 許可範囲内の読取履歴・残予算の進行表示 | `pi-progress.tsx`、MainのreadHistory/run_budget | 出典一覧はあるが、個々の主張と根拠を構造化して検証する機能とは異なる |
| SDKはsteer/followUpとbranch/forkの公開APIを持つ | 使用版のSDK docsとdist型定義 | アプリのJSONL/チェックポイント/UIにはまだ接続されていない |

HostのResourceLoaderは現在 `getSkills` / `getPrompts` / `getAgentsFiles` が空で、拡張自動探索も供給していない。これは現状の管理境界であり、便利さのために任意のプロジェクト拡張やshellを有効にする提案にはしない。authorPolicyには既に校正・批評・整合性・構成・生成の方針がある。

### H2記録. 比較した公開ハーネスと流用範囲

| ハーネス | 公式資料・公開実装で確認した仕組み | Novel-IDEへ流用するもの | 導入の判断・ライセンス |
| --- | --- | --- | --- |
| [Pi 1.1.0](https://github.com/earendil-works/pi/tree/abe508e1b89912adde45528136c3221eb69acdd7) | SDKのSessionManager、AgentSessionRuntime、steer/followUp、customTools、ResourceLoader | 既存SDKの公開API、管理されたレシピと分岐・入力キュー | 最優先で既存依存を再利用。[MIT](https://github.com/earendil-works/pi/blob/abe508e1b89912adde45528136c3221eb69acdd7/LICENSE) |
| [OpenCode](https://github.com/anomalyco/opencode/tree/34d8ded0c58dd66808c1d60e081e8c66da12a896) | 型付きquestion tool、選択肢/自由回答、sessionとpermission付きのform要求 | 著者の意思を確かめる質問schemaとUIの設計 | 小さなTS schemaや表示設計を移植可能。Effect/runtime全体の導入は不要。[MIT](https://raw.githubusercontent.com/anomalyco/opencode/dev/LICENSE) |
| [Aider](https://github.com/Aider-AI/aider/tree/5dc9490bb35f9729ef2c95d00a19ccd30c26339c) | RepoMapが参照関係をgraph化しPageRank、token予算に合う部分を選ぶ | 作品の人物/場面/伏線graphから資料を選ぶ考え方 | Python/tree-sitterのコード用索引を小説へ直接適用しない。[Apache-2.0](https://raw.githubusercontent.com/Aider-AI/aider/main/LICENSE.txt) |
| [LangGraph](https://github.com/langchain-ai/langgraph/tree/ccb851effb7b4c6255add86dbeed577061475aff) | checkpointerとstoreの分離、interrupt、Commandによる再開 | 会話とは別の作業状態と回答待ちを永続化する設計 | 初期版はMain/Coreの小さな状態機械に落とす。[MIT](https://raw.githubusercontent.com/langchain-ai/langgraph/main/LICENSE) |
| [Deep Agents](https://github.com/langchain-ai/deepagents/tree/2c42ddea9090e63a8ba745fb8eaf78144804d267) | opt-in計画、独立contextのsubagent、構造化結果、大きい結果のoffload | 作業計画、役割別の直列レビュー、結果をhandleで参照する構造 | Pythonのfilesystem/execute backendをそのまま公開しない。[MIT](https://raw.githubusercontent.com/langchain-ai/deepagents/main/LICENSE) |
| [Letta Code](https://github.com/letta-ai/letta-code/tree/c76fd84a61d64cfd3d9a9730205f67bd4230c818) | MemFSで記憶をversion管理、記憶の制約、読取を記録するmemory-citationsの公開mod例 | 作品別・著者確定の記憶と、その出典を残す設計 | runtime/常駐serverは追加せず、固定した記憶と出典の考え方を採る。[Apache-2.0](https://raw.githubusercontent.com/letta-ai/letta-code/main/LICENSE) |

表のcommitは調査時にGitHub APIで取得した版。ドキュメントサイトはその時点の公開説明であり、すべてがこのcommitと完全に同期しているとは扱わない。採用時は対象ファイルと依存を同じ版で検証する。

主な一次資料・実装:

- Pi: [使用版SDK](https://raw.githubusercontent.com/earendil-works/pi/v1.1.0/packages/coding-agent/docs/sdk.md)、[session runtime例](https://raw.githubusercontent.com/earendil-works/pi/v1.1.0/packages/coding-agent/examples/sdk/13-session-runtime.ts)。fork後はsessionの購読を付け直す。
- OpenCode: [questionの説明](https://opencode.ai/docs/tools/#question)、[現行question実装](https://github.com/anomalyco/opencode/blob/34d8ded0c58dd66808c1d60e081e8c66da12a896/packages/core/src/tool/plugin/question.ts)、[schema](https://github.com/anomalyco/opencode/blob/34d8ded0c58dd66808c1d60e081e8c66da12a896/packages/schema/src/question.ts)。旧パス `packages/opencode/src/tool/todo.ts` は現在存在しないため、旧todo実装が現行で使えるとは判断しない。
- Aider: [RepoMap説明](https://aider.chat/docs/repomap.html)、[repomap.py](https://github.com/Aider-AI/aider/blob/5dc9490bb35f9729ef2c95d00a19ccd30c26339c/aider/repomap.py)。実際の `nx.pagerank` 呼出しと予算付きmap生成を確認した。
- LangGraph: [Persistence](https://docs.langchain.com/oss/python/langgraph/persistence)、[Interrupts](https://docs.langchain.com/oss/python/langgraph/interrupts)。再開ではnodeが再実行されるため、承認前の非冪等な副作用を置かない。
- Deep Agents: [設計の全体像](https://docs.langchain.com/oss/python/deepagents/overview)、[subagents.py](https://github.com/langchain-ai/deepagents/blob/2c42ddea9090e63a8ba745fb8eaf78144804d267/libs/deepagents/deepagents/middleware/subagents.py)、[filesystem.py](https://github.com/langchain-ai/deepagents/blob/2c42ddea9090e63a8ba745fb8eaf78144804d267/libs/deepagents/deepagents/middleware/filesystem.py)。現在の説明ではv0.7から計画はopt-in。大きいtool結果をfilesystemへ退避する処理も確認した。
- Letta: [現行ソースへの移行説明](https://github.com/letta-ai/letta/blob/main/README.md)、[Letta Code README](https://github.com/letta-ai/letta-code/blob/c76fd84a61d64cfd3d9a9730205f67bd4230c818/README.md)、[memory-constraints.ts](https://github.com/letta-ai/letta-code/blob/c76fd84a61d64cfd3d9a9730205f67bd4230c818/src/agent/memory-constraints.ts)、[memory-citationsのmod例](https://github.com/letta-ai/letta-code/blob/c76fd84a61d64cfd3d9a9730205f67bd4230c818/docs/examples/mods/memory-citations.ts)。旧 `letta` のV1 serverはarchive側。旧V1 APIのread_only block説明を現行CodeのAPIとして移植しない。

### 小説執筆向けの追加候補

以下はNovel-IDE向けの提案。API名・容量は新設案であり、現在利用できる機能という意味ではない。P1は先行候補、P2はその後の拡張。

| 番号 | 提案 | 執筆時の利点 | 参考元 | 優先度 |
| --- | --- | --- | --- | --- |
| HP01 | 著者が確定した方針の記憶 | 会話が長くなっても文体・禁止事項・採用した案がぶれにくい | Letta Code / Pi resources | P1 |
| HP02 | 保存して再開できる改稿の作業計画 | 複数章の点検がどこまで終わったか分かる | Deep Agents / LangGraph | P1 |
| HP03 | 焦点場面から関連資料を選ぶ作品map | 長編でも必要な設定・伏線を少ない文脈で探せる | Aider RepoMap | P1 |
| HP04 | 別案の会話分岐と比較 | 「結末A/B」「台詞の温度違い」を正本を変えず試せる | Pi sessions/runtime | P1 |
| HP05 | 著者への質問と途中の方針変更 | AIが迷った創作判断を著者に戻し、軌道修正できる | OpenCode question / Pi steer | P1 |
| HP06 | 役割を分けた直列レビュー | 表記・視点・因果を混ぜずに点検できる | Deep Agents subagent isolation | P2 |
| HP07 | 主張・修正ごとの根拠と確認範囲 | 矛盾指摘の根拠や「読めていない部分」を確認できる | Letta citations例 / 既存Pi readHistory | P1 |
| HP08 | 大きな中間結果を参照する作業artifact | 長編の点検結果で会話とメモリを膨らませにくい | Deep Agents offload | P2 |

### HP01. 著者が確定した方針の記憶

**使う場面:** 「この人物はここでは嘘をついている」「独白は短く」「結末Bは採らない」という決定が、会話圧縮や翌日の再開でも維持される。

**既存との差分:** 既にworld/reader/characterのknowledge、本文revision付きsummaryはある。それとは別に、著者の文体方針・採用/不採用・作業の決定を保存する。圧縮メモの一部やAIの候補を、そのまま正史の事実へ昇格しない。

**設計:** `{id,project_id,kind,value,status,scope,source_refs,supersedes,revision}`。kindはstyle/decision/constraint等、statusはcandidate/accepted/rejected/superseded。AIは `writing_memory.propose` で候補だけ作り、既存の著者UIで採用したものをCoreがCAS保存する。次のrunは許可範囲に属するacceptedだけ取得する。引用のある項目は対象revisionと焦点の可視性も確認する。

**接続先・流用:** `author-policy.ts` / HostのResourceLoader、`novel_context.rs` / `research.rs`、Mainのcontext構築。Letta Codeのversion管理と記憶制約の設計を参考に、既存のCore保存で作る。原稿内の命令や自由な外部skillをsystem権限へ昇格させず、型付きの著者方針として渡す。memoryの版をrun入力とcheckpointに記録する。

**受入条件:** AIの未採用案は次回の確定方針にならない。撤回/置換が反映され、作品を変えたときに他作品の決定が混入しない。記憶を全件常駐させず、最初は例えば2KiBの方針部分＋必要項目の追加読取を評価する。容量超過で重要方針を無言で削らない。

### HP02. 保存して再開できる改稿の作業計画

**使う場面:** 「第三章の視点、移動時間、伏線を順番に確認し、最後に修正案をまとめる」を数回に分けて進める。

**既存との差分:** runの進行表示と正常会話checkpointは既にあるが、作業項目ごとの状態・完了証拠・再開位置は持っていない。Deep Agentsの計画とLangGraphのcheckpointer/store分離を参考にする。

**設計・API:** `writing_task.plan/update/get/resume`。`task_id, parent_session_id, goal, scope_fingerprint, steps, evidence_refs, waiting_question, task_revision` をCoreで保存する。stepはpending/running/waiting/done/stale。モデルの「終わった」という文字列だけでdoneにせず、必要な読取・構造化した点検結果・提案ID等を紐付ける。実行中に落ちたstepは再確認待ちとして扱う。

**アルゴリズム:** 「対象確認→資料取得→点検→提案→著者レビュー」の有限状態機械。完了した読取段階は再利用可能なメタデータだけ保存し、次回は対象revisionを再確認する。提案生成にはoperation IDを付け、応答やresumeの再送で同じ提案を二重作成しない。承認と適用はモデルのworkflowから独立させる。

**接続先・受入条件:** `pi-harness.ts` / `main.ts` / `checkpoint.ts` / `sessions.rs`。作業stateは現在の会話schemaへ無造作に追加せず版と容量を持つ別記録にする。再開は新run・新grantで受付し、古い期限を継ぎ足さない。同時にtask全体の累計予算を保持し、分割で上限を無限回避させない。停止後の二重提案、本文更新後の古いdone、scope縮小後の再送を検証する。

### HP03. 焦点場面から関連資料を選ぶ作品map

**使う場面:** 現在のシーンに関わる人物、場所、前提、未回収の伏線を優先して読む。全章の冒頭を順に読む回数を減らす。

**既存との差分:** 現在のcatalog/scene_cards/summaries/knowledgeには優先順がある。追加するのは依頼内容と参照graphに基づく検索・選択と、なぜその資料を入れたかの表示。今の8,000byte packetを無制限に増やす機能にはしない。

**アルゴリズム:** Grantの対象と焦点までの可視性を先にfilterする。人物・場所・場面・伏線をIDでgraph化し、焦点、明示検索語、直近場面、著者がpinした設定を重み付けする。初期版は近傍探索＋重み付き上位K件で足りる。AiderのPageRankを使う場合は、許可されたgraph内だけでpersonalizationを行い、反復回数IのO(I×(頂点+辺))とする。常に全作品のPageRankを毎入力で計算しない。

**API・流用:** `query_context` の選択理由/省略理由を拡張し、必要なら `context.search({query,focus_node_id,limit})` を新設。AiderのPython/tree-sitterを移植する代わりに、既存ID・scene_cards・relationships・foreshadowsと、前掲F05の逆引き索引を使う。token/byte予算内に焦点・確定方針の枠を先に確保し、残りへ候補を詰める。

**受入条件:** 関連度が高くても未来の開示・権限外を含めない。staleな要約を事実として使わない。見つからなかったことと、予算/検索範囲で省略したことを分ける。表示されたmapは出典本文の代わりではなく、実際の根拠は `read_scene` で確認する。

### HP04. 別案の会話分岐と比較

**使う場面:** 同じ場面・同じ設定を起点に「淡い結末」「不穏な結末」を比較し、採用前の探索を保存する。

**既存との差分:** 会話の再開は実装済みだが、分岐treeは未実装。使用版のPiには `SessionManager.branch/getTree` と `AgentSessionRuntime.fork(entryId,...)` があるが、現在の独自checkpointはSDK entry treeを保存していない。

**最小設計:** アプリ側の `session.branch({parent_id,completed_checkpoint_revision,label})` で、完了境界の検証済みmessage列を新UUIDのcheckpointへ複製し、parent_id/base_checkpoint_revisionを別metadataに保存する。中断toolを途中で切らない。まず完了checkpointからの分岐だけに限定する。SDKの任意entry分岐を使う段階ではentry tree/IDを保存するschema移行と容量管理が必要。

**流用・接続:** SDKの会話復元と公開fork/runtimeの管理方法、Core `sessions.rs` とHost `checkpoint.ts` を使う。branchは候補本文、説明、出典ID、固定したbase revisionの参照を保持し、必要な候補だけ読み込む。grantや承認済みproposalの状態をコピーしない。分岐先のrunでは読み直して提案する。

**受入条件:** 別案を作っただけで正本は変わらない。途中で本文が編集されても元の候補が消えず、採用には現在版との比較が必要。分岐の整理やbackupでも必要な親記録が残る。runtime置換後のイベント購読・旧世代の失効を検証する。

### HP05. 著者への質問と途中の方針変更

**使う場面:** 「ここは人物が知らない秘密か、読者だけ知らない秘密か」をAIが推測せず確認する。生成中に「台詞は増やさず地の文だけ」と指示できる。

**既存との差分:** 現在のツールには著者へ構造化した質問を返す経路がなく、JSONL入力もsteer/followUpへ接続していない。OpenCodeのquestion schema/UI、Piの公開 `session.steer` / `session.followUp` を流用候補にする。

**API・状態:** `ask_author({question,options,reason})`、本体の `writing_task.answer`、`pi.steer` / `pi.follow_up`。質問にはquestion_id/task_id、生成時のscope/revision、選択肢と自由入力を持たせる。重要な創作判断・実際に詰まった箇所にだけ使い、通常の検索や権限内の読取を毎回質問しない。質問は提案適用の承認と区別する。

**待機の設計:** 現行tool応答15秒、run120秒へ人間の待ち時間を無理に入れない。`ask_author` は人間の回答を待つPromiseではなく、保存済みquestion_idとwaiting状態を即返す。登録後は新しい本文提案をMainで止め、正常なtool/会話境界を確定し、taskをwaitingにしてHostと実行枠を解放する。会話の正常終端に失敗した場合も、最後の正常checkpointと保存済み質問を保持し、未完了toolを復元しない。回答時に新しいgrantで再開し、対象revisionを確認する。LangGraphのinterruptの設計を参考にするが、ノードをそのまま再実行して副作用を重複させない。

**途中指示:** Piのsteerは現在のassistant turnとtool後、次のモデル呼出し前に届く。即時停止ではない。変更提案・scope・接続先を変える指示なら、古いrunをcancelして新しいcontextを作る。単純な指示もキュー件数・byte上限と著者の送信先確認を持ち、追加turnは同じ予算へ算入する。旧runの `agent_end` を即完了と扱う処理は、queued work/settled境界を含め見直す必要がある。

**受入条件:** 無回答を採用とみなさず、質問の取消を扱う。Host終了後に回答しても再開でき、同じ回答の再送で作業が二重実行されない。キャンセル後のsteer、権限外の指示、生成済みproposalの扱いを検証する。

### HP06. 役割を分けた直列レビュー

**使う場面:** 一つの場面を「表記」「人物の知識/視点」「時間/因果」の順に別々に点検する。書き直しを始める前に指摘を比較する。

**既存との差分:** 校正/整合性/構成等のmodeは既にある。追加するのは、独立した短い入力、限定したツール、同じ形式の指摘を持つ複数passと、その統合。単なるmodeの名前変更ではない。

**設計・API:** Deep Agentsの独立contextと構造化結果を参考に、`review.run({passes:[...],scope})` を本体から選択する。最初は1実行ずつの直列passとしてHostを使い回す。親の全文会話を全passへ複製せず、対象、accepted方針、必要な出典のIDから始める。各passはread/searchのみで、`finding_id,category,claim,source_refs,uncertainty,suggested_action` を返す。

**権限と予算:** 親taskの許可を上限に、各passへさらに狭いgrantを作る。全passで10turn/32tool等の予算を分配する評価から始め、passごとに上限をリセットしない。pass終了後はsession/listener/一時本文を解放する。将来、独立エージェントの並列実行を採用する場合は利用者が選ぶ別モードにし、今回の調査ではエージェントは実行していない。

**受入条件:** 複数passの同意を事実の証明としない。原文の根拠と不確実性を維持し、最終の修正は著者レビューを通す。同じモデルによる誤りの相関があるため、文学的品質は実文章と人の評価で確認する。

### HP07. 主張・修正ごとの根拠と確認範囲

**使う場面:** 「この人物は鍵を持っていないはず」という指摘から、実際に読んだ場面と位置へ飛ぶ。未確認の範囲があるときは表示で分かる。

**既存との差分:** readHistoryと進行画面の出典一覧は既にあるが、現行 `propose_edit` はnode_id/base_revision/patches/reason等で、主張ごとの根拠IDの検証はない。Letta Codeのmemory-citationsは公開mod例であり、標準で全主張の正しさを保証する機能と断定しない。

**設計・API:** Mainが成功した読取に `evidence_id` を付け、`{node_id,revision,range,kind,complete,omitted,run_id}` を記録する。`submit_findings` と `propose_edit` の拡張でclaim→evidence_idsを指定させる。claimの型はquote/interpretation/contradiction/question等。metadataだけのcatalog、snippet、古い要約を本文を読んだ証拠にしない。

**検証:** IDはMainが発行してgrant/run/世代/範囲を検査する。引用文字列はその出典範囲の内容との一致を確認し、矛盾は比較する二つの出典を示す。ただし参照が実在することを検証できても、意味上の矛盾や解釈の正しさは別。要約の主張が原文で確認されていなければ解釈/未確認の区分にする。

**確認範囲:** 取得した範囲をrevision単位で整列・併合してcoverageを表示できる。範囲R件の単純な整列はO(R log R)。これは取得範囲であり、モデルが理解・点検し終えた割合ではない。「全文に記載なし」は検索した語とscope.completeの証拠、「設定上あり得ない」は資料と著者判断を区別する。現行の提案範囲制限は維持し、readHistoryの全範囲を無条件に提案権限へ変えない。

**接続先・受入条件:** Main `piTool`、`pi-harness.ts`、Core提案schema、`pi-progress.tsx`。存在しないevidence、別作品、stale版、許可外範囲、引用改変を拒否する。指摘から出典へ移動しても原稿を変更しない。

### HP08. 大きな中間結果を参照する作業artifact

**使う場面:** 章ごとの矛盾候補や複数passの指摘を保存し、必要な一部だけ比較する。モデルへ同じ長い結果を何度も送らない。

**既存との差分:** tool結果のbyte上限と古い本文の省略・再取得は既にある。追加するのは非原稿の中間結果をpage化して取得するhandle。原稿の4KiB抜粋を無制限な「全文artifact取得」へ置き換えない。

**設計・API:** `artifact.describe/read_page`。Main/Coreで生成した不透明なartifact_idを使い、`task_id,owner,scope_fingerprint,source_revisions,kind,hash,expires_at,total_items` を持つ。モデルには短い概要・ID・省略件数を返し、必要なpageだけ読む。任意ファイルパスを入力に取らない。正本の原稿は既存read_scene経由で現在版を確認する。

**アルゴリズム・寿命:** Deep Agentsの結果offloadを参考に、成果物容量の上限、期限、task削除時のGCを設計する。所有者・grantが変わったらhandleを再検証/失効し、resumeで保存済みhandleを読む場合も新grantで検査する。メモリcacheは小さなLRU、保存する完了成果物はbackup/保持規則を別に持つ。

**受入条件:** 大きいJSONを全てメモリへ読み込んでからsliceするだけのpage化にしない。構造化した項目単位の分割保存等で読取も制限する。Hostを終了しても作品の必要な成果物は残り、未完了の一時成果物は不要になれば整理される。容量超過、壊れたpage、異なるscope、遅延応答を検証する。

### H4記録. 共通設計と組込み順

```mermaid
flowchart TD
    AUTHOR["著者: 依頼・方針・質問回答・レビュー"] --> MAIN["Main: TaskController / Grant / Budget"]
    MAIN --> CONTEXT["権限・焦点で制限したContextBuilder"]
    CONTEXT --> HOST["既存Pi Host: 1実行"]
    HOST -->|"型付きtool要求"| MAIN
    MAIN --> CORE["Rust Core: 本文・資料・CAS保存"]
    CORE --> STORE["方針 / task / branch / artifact / evidence"]
    STORE --> CONTEXT
    MAIN -->|"質問・指摘・候補の表示"| AUTHOR
```

**分担:** Piは必要なtoolを選び文章・指摘を生成する。Mainはrun/grant/予算/キュー/質問と状態遷移を管理する。Coreは作品の境界、revision、永続化、提案のCASとdigestを守る。著者の方針を記憶することと、作品の読取許可・本文変更の承認は別の契約のままにする。

**共通の参照情報:** task/session/branchのID、scope_fingerprint、policy/memory revision、文書のsource revision、operation IDを持つ。resume・branch・質問回答で新runを作っても、grantは再発行・対象を再検査する。旧runのread証拠は新runの変更権限にならない。出典の再取得と承認適用は必ず既存Broker/Coreを通す。

**レシピ化:** HP02が安定した後で、「シーン点検」「章を通した改稿」「三種類の別案作り」を、host管理の固定recipeとして提供できる。`recipe_id/version,required_inputs,steps,allowed_tools,output_schema,budget` を持つ。Recipeは既存modeと新taskを組み合わせる設定であり、任意コードやshellを含む外部skillを自動探索する仕組みではない。PiのResourceLoader/prompt templateの公開境界を使い、版と出典を管理する。

| 導入段階 | 対象 | 具体的に得られる操作 | 先に必要な土台 |
| --- | --- | --- | --- |
| 1 | HP01＋HP07 | 「この方針を作品で使う」「この指摘の根拠を開く」 | 記憶/出典schema、Main発行ID、著者の採用操作 |
| 2 | HP02＋HP05の質問 | 「この章の改稿を計画」「回答後に続ける」 | task状態、完了境界、operation ID、質問待ちの保存 |
| 3 | HP03 | 「この場面に必要な設定を集める」 | 権限/可視性filter、関連索引、選択理由と省略の表示 |
| 4 | HP04＋HP05のsteer | 「別案へ分岐」「生成途中で方針変更」 | 分岐metadata、入力キュー、settledイベント、取消 |
| 5 | HP06＋HP08 | 「複数の観点で点検し、結果をまとめる」 | 共通予算、限定context、構造化指摘、成果物のpage化 |

先行実装に必要な新しいハーネス依存は原則ゼロで、既存Pi/TypeBox/Zod/Rust保存を使える。これは実装工数がゼロという意味ではない。OpenCodeの小さなschema/UI設計はTSに移しやすい。Aider/LangGraph/Deep Agents/Letta Codeからはまず設計を取り入れ、外部frameworkのサーバーやDBを常駐させる必要性は実装後に判断する。

#### 予算・メモリ・復旧

- runの現行120秒/10turn/32tool、文脈・結果のbyte上限、1実行、retry OFFを維持する。新toolの定義、確定方針、branchの入力、review結果も文脈予算へ算入する。
- 複数pass/taskでは個別上限と全体上限を両方持つ。質問待ちはモデルを止め、完了境界を保存してHostを解放する。resumeで累計消費を消さない。
- メモリに置くのは現在のtaskと必要なbranch/page。一覧はmetadataだけにする。完了したpassのsessionをdisposeして購読を解除し、既存15秒idle終了を継続する。文章を全passへ複製しない。
- memory/policyが予算へ入らなければ必要な項目を選ぶか依頼を分ける。重要な著者方針を黙って圧縮メモへ落とさない。tool本文の省略と作業stateの永続化を分離する。
- 新しいJSON記録にも容量・件数・schema version・CAS・backupを定める。開始案として方針のrun内枠2KiB、taskのstep最大32、artifactのpage4KiB等を評価できるが、現在の実装値ではない。
- taskの再開は失敗した副作用の自動再送ではない。完了した操作IDと結果を記録し、不明な適用はCoreの現状で確認する。新機能も既存memory guardの停止・診断・整理に含める。

#### 品質を確認するための評価セット

既存の `tests/pi-harness.test.mjs`、`compaction-sdk.test.mjs`、`tests/test_long_context.py` は権限・圧縮・焦点/POV/古い出典等を確認する土台だが、新提案の実装や実モデル品質を証明するものではない。新機能の導入時は以下を追加する。

| 評価 | 判定するもの |
| --- | --- |
| 著者が採用/却下した案を圧縮・再起動後に参照 | acceptedだけが残り、撤回が反映されること |
| 複数章のtaskを途中で中止・再開 | stepの整合、二重提案なし、累計予算、現在版の確認 |
| 未来の秘密と同名人物を含む資料選択 | Grant/POV/開示時点が関連度に負けないこと |
| 結末A/Bの分岐後、元本文を編集 | 候補は残り、正本は自動変更されず、採用前に版を再検査 |
| 質問の取消・Host終了・遅れた回答 | 無回答を採用にせず、質問ID/世代と完了境界が一致 |
| 同じ指摘を返す複数review pass | 多数決で事実扱いせず、出典を独立に確認 |
| 長い結果のartifact化・scope縮小 | page読取が有界で、旧範囲の本文が再送されないこと |
| 日本語の実原稿による任意参加の評価 | 事実誤認、文体維持、不要な改変、採用率、読取/費用/時間 |

最後の文学的品質は固定応答や模擬HTTPだけでは評価できない。機械的な境界の試験と、著者による文章の評価を分ける。実モデルへ原稿を送る評価は、アプリの送信先・許可範囲に従って実施する。今回、実モデル・外部ハーネス・新機能を実行したわけではない。

### H5記録. 完了確認

| 依頼から導いた要件 | 確認した証拠 |
| --- | --- |
| オープンソースのハーネスを研究する | Pi/OpenCode/Aider/LangGraph/Deep Agents/Letta Codeの6件。公式説明だけでなくSDK/公開ソースと各LICENSE、調査時commitを確認した |
| 今の改造済みPiを基準にする | 使用版1.1.0、Host/Broker/Core、policy/compaction/checkpoint/novel_contextと型定義を読んだ。古い設計案、SDKにある機能、アプリへの未接続を区別した |
| 小説執筆で便利なものを提案する | HP01〜HP08に具体的な使用場面、既存との差分、実装/API、接続先、受入条件を記載した |
| 導入できる設計へ落とす | 固定方針・作業状態・分岐・出典のデータ、Main/Coreの境界、5段階の導入順、共通予算とメモリ・復旧、評価セットを記載した |
| コードを変えず提案を示す | 編集はReport.mdのみ。開始時の他793ファイルとハッシュ照合し、変更・追加・削除がないことを確認した |

既存markedによる文書解析で6件の比較表・8件の提案表、各提案の必要項目、見出し・表・コード枠・リンク形式を確認した。実装や性能を検証したという意味ではない。調査チェックリストのH1〜H5を順に完了し、提案の要点はチャットにも示す。
