import React from "react";
import {
  featureLabels,
  type Feature,
  type FeatureSettings,
  type UIPreferences,
} from "./workbench-settings";

export function CustomizationPanel(p: {
  ui: UIPreferences;
  changeUI(value: UIPreferences): void;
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
      <p className="muted">
        変更はすぐに反映され、このワークスペースに自動保存されます。
      </p>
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
      <button onClick={p.reset}>UI設定を初期値に戻す</button>
      <h3>機能のオン・オフ</h3>
      <p className="muted">
        オフにした機能はボタン・コマンド・ショートカットから起動しません。保存済みの原稿や設定は保持します。使用中の画面は保存して閉じてからオフにしてください。拡張機能は「拡張」で個別に切り替えられます。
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
