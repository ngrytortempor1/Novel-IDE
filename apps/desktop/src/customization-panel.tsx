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
      <h3>UIのカスタマイズ</h3>
      <GuideButton section="04" label="表示と配置の使い方" />
      <p className="muted">
        変更はすぐに反映され、このワークスペースに自動保存されます。
      </p>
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
      <p className="muted">
        字数は書体による目安です。原稿に改行は追加しません。
      </p>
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
      {select("assistantPosition", "AIパネルの配置", [
        ["right", "右側"],
        ["left", "左側"],
      ])}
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
      <label className="checkbox">
        <input
          type="checkbox"
          checked={p.sidebar}
          onChange={(e) => p.changeSidebar(e.target.checked)}
        />
        サイドバーを表示
      </label>
      <label className="checkbox">
        <input
          type="checkbox"
          checked={p.bottom}
          onChange={(e) => p.changeBottom(e.target.checked)}
        />
        ログパネルを表示
      </label>
      <label className="checkbox">
        <input
          type="checkbox"
          checked={p.aiVisible && p.features.ai}
          disabled={!p.features.ai}
          onChange={(e) => p.changeAIVisible(e.target.checked)}
        />
        AIパネルを表示
      </label>
      <label className="checkbox">
        <input
          type="checkbox"
          checked={p.ui.toolbar}
          onChange={(e) => p.changeUI({ ...p.ui, toolbar: e.target.checked })}
        />
        執筆補助ツールバーを表示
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
      <button onClick={p.reset}>UI設定を初期値に戻す</button>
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
      <h3>同梱拡張のオン・オフ</h3>
      <p className="muted">
        オフにした機能はボタン・コマンド・ショートカットから起動しません。保存済みの原稿や設定は保持します。使用中の画面は保存して閉じてからオフにしてください。「拡張」の同梱拡張一覧からも同じ設定を変更できます。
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
      <p className="muted">
        自動保存・原稿の復旧・メモリ保護は常に有効です。自己改善の自動実行は下の設定で変更できます。
      </p>
    </section>
  );
}
