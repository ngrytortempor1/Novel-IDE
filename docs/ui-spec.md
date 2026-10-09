# Workbench UIと操作

Activity Barに作品・検索・スニペット・出力・拡張・資料／構成・設定。Explorerから部／章／シーンと人物・世界観・用語・メモ・資料を開く。Main EditorとSecondary Editor、ShiftクリックのReference Editorを同時表示する。Bottomは出力ジョブと診断、Secondary SidebarはPi会話・提案、Statusは実保存結果・文字数・改行・UTF-8。

| 操作 | 既定キー |
|---|---|
| 明示保存 | Ctrl/Cmd+S |
| コマンドパレット | Ctrl/Cmd+Shift+P |
| Quick Open | Ctrl/Cmd+P |
| Sidebar表示 | Ctrl/Cmd+B |
| Bottom表示 | Ctrl/Cmd+J |
| 分割 | Ctrl/Cmd+\\ |
| 出力パネル | Ctrl/Cmd+Alt+E |
| AI表示 | Ctrl/Cmd+Alt+A |

設定でキー・テーマ・文字サイズ・折返し・行番号・内部リンク補完／簡易診断の有効状態を変更し永続化。IME composition中は保存・ショートカットを保留し、commit後の保存タイマーを再開。Monaco自体の検索／置換・Undo／Redo・snippet Tab停止を使う。

保存は編集→未保存→保存中→CoreでCAS／原子保存→保存済み。失敗は未保存を維持。外部版が変わったら差分比較、外部版の再読込、未保存分を別文書に保存から選ぶ。Core停止時もバッファを保持し、再接続後に版を再検査する。終了は未保存／保存中があれば警告する。

出力は形式→プリセット→対象と順序→submit→進捗→結果。失敗診断・キャンセル・再試行。PDFは内部iframe、成果物はOSで開く／別名保存。一括4形式は独立ジョブ。出力履歴は再起動後に復元し、中断ジョブは失敗状態にする。

AIは文書範囲と送信先を確認してからPiを起動する。提案はbefore/afterのDiffEditorで比較。承認→Coreの版検査→保存と履歴、却下→提案破棄。Undoで元の本文へ戻す。DOCX取込の変更も同じ承認の流れを使う。実モデルの認証は今回保留。

資料ビューは時系列・人物関係・伏線・Web/PDF引用注釈・要約。出典IDと版を保持。Web資料のウィンドウにはpreload、Node、作品APIを与えず、ポップアップ・OS permissionを拒否する。PDFの注釈は正本PDFを書き換えず作品のメタデータに保存する。

Pluginは導入後に現在文書への権限を確認して有効化。起動時に自動許可しない。実行とcancel、無効化／削除を提供。宣言的UIと隔離WASMを利用し、クラッシュを診断へ出して本文保存を継続する。
