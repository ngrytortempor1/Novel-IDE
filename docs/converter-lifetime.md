# 変換処理の寿命管理

- **Linux**: 変換ごとに独立プロセスグループの監視役を起動。Core 終了時の `PR_SET_PDEATHSIG` とキャンセルの `SIGTERM` でエンジン＋子孫グループを確実に停止し、`waitid(WNOWAIT)` で PID 再利用による誤停止を防止。
- **Windows**: `KILL_ON_JOB_CLOSE` の Job Object へ変換・Git プロセスを割り当て、キャンセルおよび Core 異常終了時に子孫を一括停止（詳細は [Windows 11版の起動](windows11.md)）。
- **共通**: 引数はシェルを介さず配列渡し、監視役の stdin は閉じ、RPC token と Main PID は変換エンジンへ渡さない。
