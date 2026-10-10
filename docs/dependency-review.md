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

0.3.0の会話復元もこの制限を維持する。Core管理の制限付きJSONをMain/Hostで検証し、SDKのinMemoryへ公開APIのappendMessageで復元する。SDKのディスクjournal・拡張自動探索・HTML出力は有効にしない。[運転仕様](pi-harness.md)。

ビルド用ZIP展開では公式配布元のバージョンとSHA-256を照合してから利用している。任意の利用者ZIPを `extract-zip` へ渡すAPIは用意しない。一般の作品バックアップはCoreの別経路でパス・symlink・容量を検査する。パッケージ依存としての指摘は残るため、公開前に修正版への移行または監査できる展開実装への置換が必要。

## 著作権表示

`npm run licenses` は、インストール済みproduction npm依存、対象OSの通常/build Rust依存、Electronのライセンス本文とハッシュを一覧にする。結果は `quality/third-party-inventory.json`、本文は `third-party-notices.txt`。配布物へ `THIRD-PARTY-NOTICES.txt` として同梱する。変換ツールとフォントは従来の表示にGPL-2.0/3.0の全文を加える。

MIT宣言だけで本文が含まれていないClipboardパッケージは、不足として明示する。著作権者や年を推測したライセンスは作らない。Pandocの対応ソースと同梱依存の範囲、VCランタイムの再配布条件、製品自身のライセンス・発行者、署名・更新は、[ver1.0の完成条件](release-1.0.md)に残る。

生成した表示が、配布物全体の法的な確認完了を意味するわけではない。LinuxクロスビルドでインストールされていないWindows向けoptional npmパッケージは、そのOSのビルドでも確認する。
