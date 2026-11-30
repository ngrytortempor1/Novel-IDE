import React, { useState } from "react";
import {
  ChevronDown,
  ExternalLink,
  Moon,
  Palette,
  PictureInPicture2,
  RotateCcw,
  Save,
  Sun,
  Trash2,
} from "lucide-react";
import type { UIPreferences } from "./workbench-settings";
import {
  BUILT_IN_LAYOUT_PRESETS,
  UI_FONT_PRESETS,
  UI_THEME_STYLES,
  type BuiltInLayoutPreset,
  type FloatingWindowKind,
  type UIThemeStyle,
  type WorkspaceUISettings,
} from "./ui-themes";

export function AppearancePopover(p: {
  theme: string;
  ui: UIPreferences;
  workspaceUI: WorkspaceUISettings;
  detachedCount: number;
  changeTheme(next: "light" | "dark"): void;
  changeUI(next: UIPreferences): void;
  changeWorkspaceUI(patch: Partial<WorkspaceUISettings>): void;
  onApplyPreset(preset: BuiltInLayoutPreset): void;
  onSaveCustomLayout(name: string): void;
  onApplySavedLayout(id: string): void;
  onDeleteSavedLayout(id: string): void;
  onOpenFloating(kind: FloatingWindowKind): void;
  onOpenDetached(kind: FloatingWindowKind): void;
}) {
  const [layoutName, setLayoutName] = useState("");
  const currentPreset =
    UI_FONT_PRESETS.find((f) => f.stack === p.ui.custom.fontFamily)?.id ||
    (p.ui.custom.fontFamily ? "custom" : "system");

  const windowTargets: { kind: FloatingWindowKind; label: string }[] = [
    { kind: "reference", label: "参照資料" },
    { kind: "preview", label: "縦横プレビュー" },
    { kind: "scratchpad", label: "一時メモ" },
    { kind: "outline", label: "章アウトライン" },
  ];

  return (
    <details className="appearance-popover">
      <summary
        aria-label="見た目・ウィンドウ・配置メニュー"
        title="テーマ・文字サイズ・レイアウト・別ウィンドウ"
      >
        <Palette size={14} aria-hidden="true" />
        <span>見た目・配置</span>
        {p.detachedCount > 0 && (
          <span className="appearance-badge" title="別ウィンドウ表示中">
            {p.detachedCount}
          </span>
        )}
        <ChevronDown size={12} aria-hidden="true" />
      </summary>
      <div className="appearance-popover-panel">
        <div className="appearance-section">
          <div className="appearance-section-head">
            <span>テーマ（4スタイル）</span>
            <div className="appearance-mode-switch" role="group" aria-label="明暗切替">
              <button
                type="button"
                aria-pressed={p.theme === "light"}
                onClick={() => p.changeTheme("light")}
              >
                <Sun size={12} />
                ライト
              </button>
              <button
                type="button"
                aria-pressed={p.theme === "dark"}
                onClick={() => p.changeTheme("dark")}
              >
                <Moon size={12} />
                ダーク
              </button>
            </div>
          </div>
          <div className="appearance-theme-grid">
            {(Object.keys(UI_THEME_STYLES) as UIThemeStyle[]).map((id) => {
              const meta = UI_THEME_STYLES[id];
              const active = p.workspaceUI.uiStyle === id;
              return (
                <button
                  key={id}
                  type="button"
                  className={`appearance-theme-card${active ? " active" : ""}`}
                  aria-pressed={active}
                  onClick={() => {
                    p.changeWorkspaceUI({ uiStyle: id });
                    p.changeTheme(meta.recommendedTheme);
                    p.changeUI({
                      ...p.ui,
                      custom: { ...p.ui.custom, radius: meta.radius },
                    });
                  }}
                >
                  <span className="appearance-swatches" aria-hidden="true">
                    {meta.swatches.map((hex, i) => (
                      <span
                        key={i}
                        style={{ backgroundColor: hex }}
                      />
                    ))}
                  </span>
                  <span className="appearance-theme-text">
                    <strong>{meta.label}</strong>
                    <small>{meta.tagline}</small>
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="appearance-section">
          <div className="appearance-section-head">
            <span>UI フォント・大きさ（可変UI）</span>
            <button
              type="button"
              className="appearance-reset-btn"
              onClick={() => {
                p.changeWorkspaceUI({ uiScale: 100 });
                p.changeUI({
                  ...p.ui,
                  custom: { ...p.ui.custom, fontFamily: "", fontSize: 12 },
                });
              }}
            >
              <RotateCcw size={11} />
              標準へ戻す
            </button>
          </div>
          <div className="appearance-controls-grid">
            <label>
              <span>UIの書体</span>
              <select
                aria-label="UI書体プリセット"
                value={currentPreset}
                onChange={(e) => {
                  const found = UI_FONT_PRESETS.find(
                    (f) => f.id === e.target.value,
                  );
                  if (found)
                    p.changeUI({
                      ...p.ui,
                      custom: { ...p.ui.custom, fontFamily: found.stack },
                    });
                }}
              >
                {UI_FONT_PRESETS.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.label}
                  </option>
                ))}
                {currentPreset === "custom" && (
                  <option value="custom">カスタム指定中</option>
                )}
              </select>
            </label>
            <label>
              <span>UI 文字サイズ（{p.ui.custom.fontSize} px）</span>
              <input
                type="range"
                min={10}
                max={20}
                step={1}
                value={p.ui.custom.fontSize}
                onChange={(e) =>
                  p.changeUI({
                    ...p.ui,
                    custom: {
                      ...p.ui.custom,
                      fontSize: Number(e.target.value),
                    },
                  })
                }
              />
            </label>
            <label>
              <span>画面全体拡大率（{p.workspaceUI.uiScale}%）</span>
              <input
                type="range"
                min={80}
                max={150}
                step={5}
                value={p.workspaceUI.uiScale}
                onChange={(e) =>
                  p.changeWorkspaceUI({ uiScale: Number(e.target.value) })
                }
              />
            </label>
          </div>
        </div>

        <div className="appearance-section">
          <div className="appearance-section-head">
            <span>レイアウトプリセット・マイ配置</span>
          </div>
          <div className="appearance-preset-row">
            {BUILT_IN_LAYOUT_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                title={preset.description}
                onClick={() => p.onApplyPreset(preset)}
              >
                {preset.label}
              </button>
            ))}
          </div>
          <div className="appearance-save-row">
            <input
              type="text"
              aria-label="保存する配置の名前"
              value={layoutName}
              maxLength={40}
              placeholder="現在の配置に名前を付けて保存…"
              onChange={(e) => setLayoutName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  const trimmed = layoutName.trim() || "マイレイアウト";
                  p.onSaveCustomLayout(trimmed);
                  setLayoutName("");
                }
              }}
            />
            <button
              type="button"
              onClick={() => {
                const trimmed = layoutName.trim() || "マイレイアウト";
                p.onSaveCustomLayout(trimmed);
                setLayoutName("");
              }}
            >
              <Save size={12} />
              保存
            </button>
          </div>
          {!!p.workspaceUI.savedLayouts.length && (
            <div className="appearance-saved-list">
              {p.workspaceUI.savedLayouts.map((saved) => (
                <div key={saved.id} className="appearance-saved-item">
                  <button
                    type="button"
                    onClick={() => p.onApplySavedLayout(saved.id)}
                  >
                    {saved.name}
                  </button>
                  <button
                    type="button"
                    aria-label={`${saved.name}を削除`}
                    onClick={() => p.onDeleteSavedLayout(saved.id)}
                  >
                    <Trash2 size={11} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="appearance-section">
          <div className="appearance-section-head">
            <span>子ウィンドウ（画面内）／ 別ウィンドウ（マルチ画面）</span>
          </div>
          <div className="appearance-window-list">
            {windowTargets.map((item) => (
              <div key={item.kind} className="appearance-window-row">
                <span>{item.label}</span>
                <div>
                  <button
                    type="button"
                    onClick={() => p.onOpenFloating(item.kind)}
                  >
                    <PictureInPicture2 size={12} />
                    子ウィンドウ
                  </button>
                  <button
                    type="button"
                    onClick={() => p.onOpenDetached(item.kind)}
                  >
                    <ExternalLink size={12} />
                    別ウィンドウ
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="appearance-section appearance-rhythm">
          <label className="checkbox">
            <input
              type="checkbox"
              checked={p.ui.typewriter}
              onChange={(e) =>
                p.changeUI({ ...p.ui, typewriter: e.target.checked })
              }
            />
            タイプライター中央固定
          </label>
          <label className="checkbox">
            <input
              type="checkbox"
              checked={p.ui.textFocus === "paragraph"}
              onChange={(e) =>
                p.changeUI({
                  ...p.ui,
                  textFocus: e.target.checked ? "paragraph" : "none",
                })
              }
            />
            段落フォーカス
          </label>
          <label className="checkbox">
            <input
              type="checkbox"
              checked={p.workspaceUI.proseGuide}
              onChange={(e) =>
                p.changeWorkspaceUI({ proseGuide: e.target.checked })
              }
            />
            40字ガイド線
          </label>
          <label className="checkbox">
            <input
              type="checkbox"
              checked={p.workspaceUI.floatingSelectionBar}
              onChange={(e) =>
                p.changeWorkspaceUI({
                  floatingSelectionBar: e.target.checked,
                })
              }
            />
            選択範囲の書式バー
          </label>
        </div>
      </div>
    </details>
  );
}
