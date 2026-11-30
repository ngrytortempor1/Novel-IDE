import React from "react";
import { GuideButton } from "./guide-button";
import { UIComposerPanel } from "./ui-composer-panel";
import type { UICustomizationDraft } from "./ui-customization-draft";
import {
  DynamicCustomizationPanel,
  type UIProfileOption,
} from "./dynamic-customization-panel";
import {
  featureLabels,
  toolbarLabels,
  type Feature,
  type FeatureSettings,
  type UIPreferences,
} from "./workbench-settings";
import {
  UI_FONT_PRESETS,
  UI_THEME_STYLES,
  type UIThemeStyle,
  type WorkspaceUISettings,
} from "./ui-themes";

export function CustomizationPanel(p: {
  ui: UIPreferences;
  theme: string;
  profiles: UIProfileOption[];
  changeUI(value: UIPreferences): void;
  draft: UICustomizationDraft;
  changeDraft: React.Dispatch<React.SetStateAction<UICustomizationDraft>>;
  features: FeatureSettings;
  changeFeature(key: Feature, enabled: boolean): void;
  sidebarWidth: number;
  assistantWidth: number;
  changeSidebarWidth(value: number): void;
  changeAssistantWidth(value: number): void;
  sidebar: boolean;
  bottom: boolean;
  aiVisible: boolean;
  changeSidebar(value: boolean): void;
  changeBottom(value: boolean): void;
  changeAIVisible(value: boolean): void;
  reset(): void;
  workspaceUI?: WorkspaceUISettings;
  changeWorkspaceUI?(patch: Partial<WorkspaceUISettings>): void;
  changeTheme?(next: "light" | "dark"): void;
  editorBasics?: React.ReactNode;
  phase2Extra?: React.ReactNode;
  phase3Extra?: React.ReactNode;
  phase4Extra?: React.ReactNode;
}) {
  const select = (
    key: keyof UIPreferences,
    label: string,
    choices: [string, string][],
  ) => (
    <label>
      {label}
      <select
        aria-label={label}
        value={String(p.ui[key])}
        onChange={(e) => p.changeUI({ ...p.ui, [key]: e.target.value })}
      >
        {choices.map(([value, text]) => (
          <option key={value} value={value}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <section className="customization" aria-label="UIと機能のカスタマイズ">
      <section className="settings-phase" data-phase="1">
        <h3>
          執筆の基本設定 <span className="phase-pill" data-phase="1">Phase 1</span>
        </h3>
        <GuideButton section="04" label="表示と配置の使い方" />
        <p className="muted">変更はワークスペースに即時・自動保存されます。</p>
        {p.editorBasics}
        {select("editorFont", "本文の書体", [
          ["serif", "明朝体"],
          ["sans", "ゴシック体"],
          ["mono", "等幅"],
        ])}
        {select("proseWidth", "本文幅", [
          ["legacy", "従来の表示"],
          ["32", "32字相当"],
          ["40", "40字相当"],
          ["48", "48字相当"],
          ["fluid", "画面に合わせる"],
        ])}
        <p className="muted">字数は目安であり、原稿へ改行は挿入しません。</p>
        <label>
          本文の行間
          <input
            type="range"
            min="1.4"
            max="2.6"
            step="0.1"
            value={p.ui.lineHeight}
            aria-label="本文の行間"
            onChange={(e) =>
              p.changeUI({ ...p.ui, lineHeight: Number(e.target.value) })
            }
          />
          <span>{p.ui.lineHeight.toFixed(1)} 倍</span>
        </label>
        {select("textFocus", "本文内のフォーカス", [
          ["none", "なし"],
          ["paragraph", "段落"],
          ["sentence", "文"],
        ])}
        <label className="checkbox">
          <input
            type="checkbox"
            checked={p.ui.typewriter}
            onChange={(e) =>
              p.changeUI({ ...p.ui, typewriter: e.target.checked })
            }
          />
          入力行を中央に保つ
        </label>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={p.ui.progressVisible}
            onChange={(e) =>
              p.changeUI({ ...p.ui, progressVisible: e.target.checked })
            }
          />
          今日の進捗をステータスバーに表示
        </label>
        {p.workspaceUI && p.changeWorkspaceUI && (
          <>
            <label>
              UIテーマスタイル（4スタイル）
              <select
                aria-label="UIテーマスタイル"
                value={p.workspaceUI.uiStyle}
                onChange={(e) => {
                  const id = e.target.value as UIThemeStyle;
                  const meta = UI_THEME_STYLES[id];
                  p.changeWorkspaceUI?.({ uiStyle: id });
                  if (meta) {
                    p.changeTheme?.(meta.recommendedTheme);
                    p.changeUI({
                      ...p.ui,
                      custom: { ...p.ui.custom, radius: meta.radius },
                    });
                  }
                }}
              >
                {(Object.keys(UI_THEME_STYLES) as UIThemeStyle[]).map((id) => (
                  <option key={id} value={id}>
                    {UI_THEME_STYLES[id].label}（{UI_THEME_STYLES[id].eng}）
                  </option>
                ))}
              </select>
            </label>
            <label>
              UIの書体
              <select
                aria-label="UIの基本書体"
                value={
                  UI_FONT_PRESETS.find((f) => f.stack === p.ui.custom.fontFamily)
                    ?.id || "custom"
                }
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
                {!UI_FONT_PRESETS.some(
                  (f) => f.stack === p.ui.custom.fontFamily,
                ) && <option value="custom">カスタム</option>}
              </select>
            </label>
            <label>
              UIの文字サイズ
              <input
                type="range"
                min="10"
                max="20"
                step="1"
                value={p.ui.custom.fontSize}
                aria-label="UIの文字サイズ"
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
              <span>{p.ui.custom.fontSize} px</span>
            </label>
            <label>
              UI全体の大きさ（拡大率）
              <input
                type="range"
                min="80"
                max="150"
                step="5"
                value={p.workspaceUI.uiScale}
                aria-label="UI全体の大きさ"
                onChange={(e) =>
                  p.changeWorkspaceUI?.({ uiScale: Number(e.target.value) })
                }
              />
              <span>{p.workspaceUI.uiScale}%</span>
            </label>
            <label className="checkbox">
              <input
                type="checkbox"
                checked={p.workspaceUI.proseGuide}
                onChange={(e) =>
                  p.changeWorkspaceUI?.({ proseGuide: e.target.checked })
                }
              />
              原稿40字の目安ガイド線を表示
            </label>
            <label className="checkbox">
              <input
                type="checkbox"
                checked={p.workspaceUI.floatingSelectionBar}
                onChange={(e) =>
                  p.changeWorkspaceUI?.({
                    floatingSelectionBar: e.target.checked,
                  })
                }
              />
              文字選択時にクイック書式バーを表示
            </label>
          </>
        )}
      </section>

      <details className="settings-phase" data-phase="2">
        <summary>
          <span>画面レイアウト・執筆補助</span>
          <span className="phase-pill" data-phase="2">Phase 2</span>
        </summary>
        <div className="settings-phase-body">
          {select("accent", "アクセントカラー", [
            ["violet", "すみれ"],
            ["blue", "青"],
            ["green", "緑"],
            ["amber", "琥珀"],
          ])}
          {select("density", "表示密度", [
            ["comfortable", "標準"],
            ["compact", "コンパクト"],
          ])}
          <label className="checkbox">
            <input
              type="checkbox"
              checked={p.ui.toolbar}
              onChange={(e) => p.changeUI({ ...p.ui, toolbar: e.target.checked })}
            />
            執筆補助ツールバーを表示
          </label>
          <details>
            <summary>執筆補助ツールバーの項目と順序</summary>
            {Object.entries(toolbarLabels).map(([id, label]) => {
              const index = p.ui.toolbarItems.indexOf(id);
              const move = (delta: number) => {
                const next = [...p.ui.toolbarItems];
                [next[index], next[index + delta]] = [
                  next[index + delta],
                  next[index],
                ];
                p.changeUI({ ...p.ui, toolbarItems: next });
              };
              return (
                <div className="toolbar-preference" key={id}>
                  <label className="checkbox">
                    <input
                      type="checkbox"
                      checked={index >= 0}
                      onChange={(e) =>
                        p.changeUI({
                          ...p.ui,
                          toolbarItems: e.target.checked
                            ? [...p.ui.toolbarItems, id]
                            : p.ui.toolbarItems.filter((v) => v !== id),
                        })
                      }
                    />
                    {label}
                  </label>
                  <span>{index >= 0 ? index + 1 : "非表示"}</span>
                  <button
                    disabled={index <= 0}
                    aria-label={`${label}を前へ`}
                    onClick={() => move(-1)}
                  >
                    ↑
                  </button>
                  <button
                    disabled={index < 0 || index === p.ui.toolbarItems.length - 1}
                    aria-label={`${label}を後へ`}
                    onClick={() => move(1)}
                  >
                    ↓
                  </button>
                </div>
              );
            })}
          </details>
          <label className="checkbox">
            <input
              type="checkbox"
              checked={p.sidebar}
              onChange={(e) => p.changeSidebar(e.target.checked)}
            />
            サイドバーを表示
          </label>
          <label>
            サイドバー幅
            <input
              type="range"
              min="240"
              max="460"
              step="10"
              value={p.sidebarWidth}
              aria-label="サイドバー幅"
              onChange={(e) => p.changeSidebarWidth(Number(e.target.value))}
            />
            <span>{p.sidebarWidth} px</span>
          </label>
          {(
            [
              ["navigationLabels", "ナビゲーションに名前を表示"],
              ["commandHints", "操作ガイドを表示"],
              ["reduceMotion", "画面のアニメーションを減らす"],
            ] as const
          ).map(([key, label]) => (
            <label className="checkbox" key={key}>
              <input
                type="checkbox"
                checked={p.ui[key]}
                onChange={(e) => p.changeUI({ ...p.ui, [key]: e.target.checked })}
              />
              {label}
            </label>
          ))}
          {p.phase2Extra}
        </div>
      </details>

      <details className="settings-phase" data-phase="3">
        <summary>
          <span>AI・書き出し・ショートカット</span>
          <span className="phase-pill" data-phase="3">Phase 3</span>
        </summary>
        <div className="settings-phase-body">
          <label className="checkbox">
            <input
              type="checkbox"
              checked={p.aiVisible && p.features.ai}
              disabled={!p.features.ai}
              onChange={(e) => p.changeAIVisible(e.target.checked)}
            />
            AIパネルを表示
          </label>
          {select("assistantPosition", "AIパネルの配置", [
            ["right", "右側"],
            ["left", "左側"],
          ])}
          <label>
            AIパネル幅
            <input
              type="range"
              min="240"
              max="460"
              step="10"
              value={p.assistantWidth}
              aria-label="AIパネル幅"
              onChange={(e) => p.changeAssistantWidth(Number(e.target.value))}
            />
            <span>{p.assistantWidth} px</span>
          </label>
          {p.phase3Extra}
        </div>
      </details>

      <details className="settings-phase" data-phase="4">
        <summary>
          <span>バックグラウンド・システム・拡張UI</span>
          <span className="phase-pill" data-phase="4">Phase 4</span>
        </summary>
        <div className="settings-phase-body">
          <UIComposerPanel
            ui={p.ui}
            profiles={p.profiles}
            changeUI={p.changeUI}
            draft={p.draft.composition}
            changeDraft={(update) =>
              p.changeDraft((draft) => ({
                ...draft,
                composition:
                  typeof update === "function" ? update(draft.composition) : update,
              }))
            }
          />
          <DynamicCustomizationPanel
            ui={p.ui}
            theme={p.theme}
            profiles={p.profiles}
            changeUI={p.changeUI}
            draft={p.draft.advanced}
            changeDraft={(update) =>
              p.changeDraft((draft) => ({
                ...draft,
                advanced:
                  typeof update === "function" ? update(draft.advanced) : update,
              }))
            }
            selectedProfiles={p.draft.composition.selected}
            restoreSelectedProfiles={(selected) =>
              p.changeDraft((draft) => ({
                ...draft,
                composition: {
                  ...draft.composition,
                  selected,
                  undo: undefined,
                  open: selected.length > 0,
                },
              }))
            }
          />
          <h3>同梱拡張のオン・オフ</h3>
          <p className="muted">
            無効化するとメニュー・コマンドから外れます（原稿・設定は保持）。
          </p>
          {(Object.entries(featureLabels) as [Feature, string][]).map(
            ([key, label]) => (
              <label className="checkbox" key={key}>
                <input
                  type="checkbox"
                  checked={p.features[key]}
                  onChange={(e) => p.changeFeature(key, e.target.checked)}
                />
                {label}
              </label>
            ),
          )}
          <p className="muted">自動保存・復旧・メモリ保護は常時有効です。</p>
          <label className="checkbox">
            <input
              type="checkbox"
              checked={p.ui.experimentalTools}
              onChange={(e) =>
                p.changeUI({ ...p.ui, experimentalTools: e.target.checked })
              }
            />
            実験的・外部連携ツールをメニューに表示（Chimera・追い込み・X・Drive）
          </label>
          <label className="checkbox">
            <input
              type="checkbox"
              checked={p.bottom}
              onChange={(e) => p.changeBottom(e.target.checked)}
            />
            ログパネルを表示
          </label>
          {p.phase4Extra}
          <button onClick={p.reset}>UI設定を初期値に戻す</button>
        </div>
      </details>
    </section>
  );
}
