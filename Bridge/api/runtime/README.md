# メモリ・資源・端末・更新

[Bridge入口](../../README.md) / [API別一覧](../README.md)

## 共通するAPI・接続先

- `runtime.trim_memory/release_memory`
- `hardware.*`
- `memory.*`
- `self-care.*`
- `update.*`

本体内の接続先を示す。プラグインから利用できる範囲は[現行SDKの境界](../../shared/plugin-boundary.md)と各案の分類を参照。スラッシュや * はAPI名の略記であり、その文字列をそのまま呼ぶ指定ではない。

## この系統の案

| ID・案 | 分類 | 主API |
| --- | --- | --- |
| [B100 更新前後の作品点検セット](B100.md) | C | [メモリ・資源・端末・更新](README.md) |
| [B129 整理前に参照中の成果物を保護](B129.md) | C | [メモリ・資源・端末・更新](README.md) |
| [B131 作業区切りでの小刻み解放](B131.md) | C | [メモリ・資源・端末・更新](README.md) |
| [B132 通読の先読みを負荷に合わせる](B132.md) | C | [メモリ・資源・端末・更新](README.md) |
| [B133 作業で使う資料を優先保持](B133.md) | C | [メモリ・資源・端末・更新](README.md) |
| [B134 重い出力を工程として待機](B134.md) | C | [メモリ・資源・端末・更新](README.md) |
| [B135 メモリ保護からの作業再開票](B135.md) | C | [メモリ・資源・端末・更新](README.md) |
| [B136 解放の効果を作業単位で測る](B136.md) | C | [メモリ・資源・端末・更新](README.md) |
| [B137 ブラウザを閉じても取材を続ける](B137.md) | C | [メモリ・資源・端末・更新](README.md) |
| [B138 成果物は読むページだけ保持](B138.md) | C | [メモリ・資源・端末・更新](README.md) |
| [B139 省電力時の執筆優先コース](B139.md) | C | [メモリ・資源・端末・更新](README.md) |
| [B140 作品規模別の軽量表示](B140.md) | C | [メモリ・資源・端末・更新](README.md) |
| [B149 手動送付できる診断票](B149.md) | C | [メモリ・資源・端末・更新](README.md) |

共通の実装パターン: [T12](../../patterns/T12.md)。

## 既存機能の定義

<a id="f39"></a>

### F39 セルフケア、診断、キャッシュ整理、Core再起動

診断と復旧の入口。未保存原稿と再取得できるキャッシュの区別が必要。

確認先: [self-care.ts](../../../apps/desktop/src/self-care.ts) / [self-care-panel.tsx](../../../apps/desktop/src/self-care-panel.tsx)

<a id="f40"></a>

### F40 4GiB監視・メモリ保護と解放/縮小の経路

`runtime.release_memory` / `runtime.trim_memory`。上限到達前の整理は拡張余地がある。

確認先: [memory-guard.ts](../../../apps/desktop/src/memory-guard.ts) / [memory.rs](../../../crates/novel-core/src/memory.rs)

<a id="f41"></a>

### F41 端末プロファイル、取得キャッシュの限定校正・電源配慮

`hardware.status/calibrate/cancel/reset/override/activity`。表示/出力/Reader/保存は未測定で、全面自動校正済みとはしない。

確認先: [hardware-profile.ts](../../../apps/desktop/src/hardware-profile.ts) / [hardware-runtime.ts](../../../apps/desktop/src/hardware-runtime.ts)

<a id="f42"></a>

### F42 アプリ更新確認、配布物の識別・取得確認

許可された配布元とサイズ/ハッシュを検証する経路。署名付き配布と同義ではない。

確認先: [updater.ts](../../../apps/desktop/src/updater.ts) / [update-panel.tsx](../../../apps/desktop/src/update-panel.tsx)
