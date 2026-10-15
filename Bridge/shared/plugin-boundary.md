# 現行プラグインSDKの境界

[Bridge入口](../README.md)

| 確認項目 | 実装上の事実 | 分類への影響 |
| --- | --- | --- |
| Core操作の許可表 | `plugin_call` が受けるのは `document.read`、`search`、`ai.propose`、`export.submit` の4種類。 | 既存機能のAPIが本体内にあることと、プラグインから利用できることは別。注釈・計画・系列設定等へ直接接続できない。 |
| 承認範囲 | Coreは作品とnode_idsを照合。現在の有効化UIは、権限を持つ拡張に原則として現在文書一件を渡す。検索も承認内、最大50件。 | 「作品全体を読み、人物/筋/巻を横断して集計できる」とはしない。複数文書の選択/承認UIとページ取得にも拡張が必要。 |
| WASMへの入力 | ホストが一つのoperationを事前処理し、`{api_version, settings, context}` を渡す。WASMはホストimportなし。 | WASM自身が複数APIを連続呼出ししたり、任意の作品ファイルを読むことはできない。 |
| 計算結果と書込み | WASM結果は表示に使う。`ai.propose` の本文/patchesはoperationのargsで指定し、base_revisionをCoreが確認する。 | 計算した差分を返すだけで自動的に提案登録や本文適用が起きる仕組みではない。現行workspace.writeも直接保存を意味しない。 |
| 表示 | commandsは同じ拡張の実行入口。viewsは宣言された内容中心で、timeline型に本体が文書ボタンを出す。document_providersは結果をtext/Markdown/JSON表示。 | 任意のReact画面、既存Monacoのメニュー/選択範囲操作、ペイン配置変更は提供されていない。型名relationsだけで動的な関係図を描けるとも扱わない。 |
| 通知と永続化 | 保存等のイベントを現在UIが記録・表示。SDKのsubscribeは公式UIのホスト統合用。設定はホスト側が保持するscalar項目。 | 第三者WASMの常駐コールバックや、計算結果による自由な状態保存があるとはしない。 |
| 実行と出力の制限 | WASI/ホストimport/ファイル/通信/シェルなし。WASM最大2MB、線形メモリ最大64MiB、入力100万文字、結果80KB。watchdog 1.8秒、親側2秒。 | 長時間の自動監視、OS制御、全原稿を常駐保持する解析は不可。networkというcapability名だけでも通信は実現しない。 |
| 出力入口 | providerの形式はmd/docx/pdf/epub/html。Coreが承認node_idsへ絞り、任意のreference.docx/Typstファイル指定は拒否する。 | 新しい生成内容、JSON/ZIPの任意書出し、テンプレートの自由な読込みは別の本体対応が必要。 |
| 固定版の保存範囲 | 現行milestoneはツリーと文書の内容を保存する。research内のボード/関係/知識やseries参照版を一式捕捉するmanifestではない。 | B026/B039/B060/B095の正確な過去比較は、単に読取APIを公開しても完成しない。先に本体の保存対象・版の対応を追加する。 |

確認先: [SDK schema・subscribe](../../packages/plugin-sdk/src/index.ts)、[Coreのplugin_call/validate_plugin](../../crates/novel-core/src/main.rs)、[runPlugin](../../apps/desktop/src/main.ts)、[有効化UI・結果表示・通知](../../apps/desktop/src/renderer.tsx)、[WASMホスト](../../apps/desktop/src/plugin-host.ts)、[固定版の保存処理](../../crates/novel-core/src/milestones.rs)、[開発ガイド](../../docs/plugin-development.md)。外部製品の一般的なプラグイン仕様ではなく、これらの現行実装で判定した。
