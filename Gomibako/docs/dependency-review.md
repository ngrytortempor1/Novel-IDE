# 依存の更新と配布ゲート

2026-10-10のver1.0に向けた監査。`npm audit --omit=dev --json` は指定日時のnpmアドバイザリー照合であり、実機検証や全依存の安全性保証とは異なる。

## 更新

- Electron 38.2.0から44.7.0へ更新。Linuxでの起動と画面回帰を確認し、Windows x64の同じ版の公式配布を取得した。Windows 11実機の確認は残る。
- DOMPurifyを3.4.16へ更新。Monaco内部の同依存も固定して古いサニタイザーを残さない。
- `basic-ftp` を6.2.3へ固定し、Piの間接依存で古い版を残さない。
- npmのproduction監査は指摘10件（high 8、moderate 2）から2件（high 2）へ減少。集計は間接依存の影響も含み、脆弱性の個別件数とは異なる。

## 未解消

監査時のPi SDK最新版は0.73.1で、以下の修正版は公開されていない。

- Piの一時拡張導入先: [GHSA-jfgx-wxx8-mp94](https://github.com/advisories/GHSA-jfgx-wxx8-mp94)
- Piのディスク認証ストレージ: [GHSA-r95r-rj6r-c39x](https://github.com/advisories/GHSA-r95r-rj6r-c39x)
- PiのHTMLセッション出力: [GHSA-7v5m-pr3q-6453](https://github.com/advisories/GHSA-7v5m-pr3q-6453)
- `extract-zip` 2.0.1のsymlink展開: [GHSA-jmr9-qjv8-65gv](https://github.com/advisories/GHSA-jmr9-qjv8-65gv)、[GHSA-7pqw-9j4j-h8q3](https://github.com/advisories/GHSA-7pqw-9j4j-h8q3)

現行 `services/pi-host/host.ts` は `AuthStorage.inMemory()`、固定したResourceLoader、`SessionManager.inMemory()` を使い、Piの拡張インストール・ディスクauth.json・HTMLセッション出力をアプリのIPCから公開しない。Mainは許可したツールだけを解決する。この到達経路の制限を、依存自体の修正として扱わない。将来のハーネス永続化や拡張で経路を増やす際に再評価する。

0.3.0の会話復元もこの制限を維持する。Core管理の制限付きJSONをMain/Hostで検証し、SDKのinMemoryへ公開APIのappendMessageで復元する。SDKのディスクjournal・拡張自動探索・HTML出力は有効にしない。[運転仕様](../../docs/pi-harness.md)。

ビルド用ZIP展開では公式配布元のバージョンとSHA-256を照合してから利用している。任意の利用者ZIPを `extract-zip` へ渡すAPIは用意しない。一般の作品バックアップはCoreの別経路でパス・symlink・容量を検査する。パッケージ依存としての指摘は残るため、公開前に修正版への移行または監査できる展開実装への置換が必要。

## 著作権表示

`npm run licenses` は、インストール済みproduction npm依存、対象OSの通常/build Rust依存、Electronのライセンス本文とハッシュを一覧にする。結果は `quality/third-party-inventory.json`、本文は `third-party-notices.txt`。配布物へ `THIRD-PARTY-NOTICES.txt` として同梱する。変換ツールとフォントは従来の表示にGPL-2.0/3.0の全文を加える。

MIT宣言だけで本文が含まれていないClipboardパッケージは、不足として明示する。著作権者や年を推測したライセンスは作らない。Pandocの対応ソースと同梱依存の範囲、VCランタイムの再配布条件、製品自身のライセンス・発行者、署名・更新は、[ver1.0の完成条件](../../docs/release-1.0.md)に残る。

生成した表示が、配布物全体の法的な確認完了を意味するわけではない。LinuxクロスビルドでインストールされていないWindows向けoptional npmパッケージは、そのOSのビルドでも確認する。


## 2026-10-12・0.4.3の再調査と更新

旧名 `@mariozechner/pi-coding-agent` には修正版が公開されないが、上流は `@earendil-works/pi-coding-agent` へ移行し、0.78.1以降で修正していた。現在公開されている1.1.0へ移行し、同版pi-aiとTypeBox 1.3.27を固定した。[上流の案内](https://github.com/advisories/GHSA-jfgx-wxx8-mp94)。前の「修正版未公開」は旧名のみを調べた記録で、現在の製品判断には使わない。

資格とモデルカタログは明示的なinMemoryへ、モデル設定パスはnullへ指定。カタログの初回通信、cache warming、provider/agent retry、automatic compactionを無効化する。SDK 1.xのシステム/ツール情報は現行のprofileと範囲から毎回再生成し、既存のチェックポイントにはユーザー・assistant・toolResult会話だけを保存する。入力チェックポイントにsystemメッセージを混ぜると拒否する。周辺の資格・設定・拡張を取り込まない回帰検査も追加した。

ZIPをElectronチームの `@electron-internal/extract-zip` 1.0.5へ置換。日本語の正常展開と、パス脱出・symlink・既存junctionからの書込を検査する。ビルド用electron-builder 26.15.3、Vite 8.3.4、esbuild 0.28.2へ更新し、Node 24で公開APIが同じ `@electron/get` 5.1.0へ固定して旧proxy/logger依存を除去した。[監査結果](../../docs/quality/dependency-audit-0.4.3.json)はproductionとdevを含め指摘0件。原稿・権限・会話・出力の検査と配布版/CI検査は[第7段階](../../docs/quality/iteration-7.json)を参照。監査0を未知の脆弱性や商用条件の完了と扱わない。

PiとChordはv1.1.0のroot MIT原文を取得し、元commit・SHA-256を[出典](../../resources/licenses/Pi-1.1.0.provenance.json)へ記録した。esbuildは同版の親パッケージ、AWSは実際にインストールされたSDKの原文を照合する。Clipboard依存は現行Piの依存系統から除去された。一方、proxy-agent-negotiate 1.1.0のパッケージ/該当ソースフォルダーには原文がなく、同リポジトリの別パッケージのMIT原文だけで完了扱いにしない。standardwebhooks 1.1.1はnpm宣言MITとnpm gitHeadのroot原文Apache-2.0が異なる。権利者・年を推測してMIT原文を作らず、上流確認/配布レビューの残件にする。
