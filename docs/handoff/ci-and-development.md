# CI・開発の引き継ぎ

## ソース取得

Git、Git LFS、Node.js 24、Rust stableを用意する。WindowsではVisual Studio Build Toolsの「C++によるデスクトップ開発」、Python 3.12を用意し、Developer PowerShellで作業する。LinuxではPython、Xvfb、Electron用のGTK/NSS/ALSA等が必要。

```powershell
git lfs install
git clone https://github.com/ngrytortempor1/Dovel-IDE.git
cd Dovel-IDE
git switch main
git lfs pull
npm ci
python -m pip install PyMuPDF
npm run build
npm run check
cargo clippy --workspace --all-targets -- -D warnings
npm test
```

Windows Core/Converterはbuildで用意する。Windows専用の子プロセス検査を実行する場合:

```powershell
cl /nologo /W4 /DUNICODE tests/fixtures/windows-converter.c /Fe:target/windows-converter.exe
npm run test:platform
npm run test:runtime
npm run test:self-care
npm run test:memory
npm run test:windows
npm run test:e2e
```

Linuxでは `node --test tests/*.test.mjs` と `xvfb-run -a npm run test:e2e`。GUIテストと画面性能測定は並列に動かさない。再検査では対象commitと結果を記録し、過去の成功を流用しない。

## 初回CIの失敗と修正の履歴

[run 38122252838](https://github.com/ngrytortempor1/Dovel-IDE/actions/runs/38122252838)、対象commit `d7b203bbbf95030054be5e8646e1659c3a45ee00`。

| job | 最初の失敗 | job ID | 状態 |
|---|---|---|---|
| linux | npm test（Rust/Pythonのどのケースか全文ログで確認） | 114419222843 | failed |
| windows | npm run test:windows（どのケースか全文ログで確認） | 114419222765 | failed |

Actions画面の失敗ステップを開くか、認証済みGitHub CLIを使える通常の開発PCで以下を実行する。

```powershell
gh run view 38122252838 --repo ngrytortempor1/Dovel-IDE --log-failed > ci-failures.txt
```

このクラウド環境ではログ取得先のAzure Blobホストから403が返った。GitHub APIでジョブと失敗ステップ、annotationsは読めるが、annotationsには終了コード1しか含まれず、この記録時点では原因を確定できなかった。2026-10-12に通常のWindows開発PCで全文ログを取得し、Linux Pandocの外部データ依存とWindows検査の同期削除を修正した。後続のGUI・PID再利用の修正も含む検査結果は [iteration-6](../quality/iteration-6.json) に記録する。別ホストへのアクセス拒否を回避する設定変更や、資格の表示/流用は行わない。

ログからテスト名・assertion・実測値を抽出し、同じソースで最小ケースを再現する。CI固有の不足と製品の障害を区別し、製品の障害なら先に修正する。終了コードを無視したり、未知のケースをskipしたり、閾値だけ緩めたりしない。原因・修正・再検査を品質記録へ残す。

## 配布版の検査

Windows: `npm run package:win` → `node scripts/verify-package.mjs win32` → `NOVEL_TEST_EXECUTABLE` を実際の `release/win-unpacked/Novel IDE.exe` の絶対パスへ設定して `npm run test:e2e`。インストーラーも実機の使い捨てテストアカウントで [Windows確認表](windows11-acceptance.md) に従う。

Linux: `npm run package:linux` → `node scripts/verify-package.mjs linux` → `NOVEL_TEST_EXECUTABLE` を実際の `release/linux-unpacked/novel-ide` に設定して `xvfb-run -a npm run test:e2e`。

保存/権限/復旧のコードを変更した場合は対応する障害テストを用意する。配布物のソース識別とSHA-256を記録する。旧版の合格を新しい配布版へ流用しない。

## 次の開発担当への指示文

> HANDOFF.md、docs/quality/goal.json、docs/release-1.0.mdを読み、mainの未コミット変更を維持してください。認証は明示的な保留解除まで使用しません。最新のrun 38224064278とiteration-6の結果を確認してください。初回CIの失敗は修正済みです。次はWindowsの手動受け入れ、依存/ライセンス/対応ソースと製品条件を進めてください。原稿のUTF-8/CRLF、IME、Undo、原子保存、版照合、レビュー後の承認、Pi権限分離を維持してください。実機で確認できない項目はnot_run/blockedとして記録し、1.0へ番号だけ変更しないでください。実施した検査と対象ソース/配布物ハッシュを記録してcommitし、通常のfast-forwardで指定の非公開リポジトリへpushしてください。


2026-10-12: 上記の初回失敗と後続のGUI/プロセス実体の修正後、[run 38224064278](https://github.com/ngrytortempor1/Dovel-IDE/actions/runs/38224064278)のLinux/Windows全工程が成功。ソースGUIと配布GUIは各64件。対象commitとstep別結果は [ci-0.4.2.json](../quality/ci-0.4.2.json)。
