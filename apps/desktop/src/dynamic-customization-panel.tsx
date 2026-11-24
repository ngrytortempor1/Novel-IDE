import React, { useState } from "react";
import {
  colorLabels,
  navigationDefaults,
  normalizeCustomUI,
  type CustomUI,
} from "./ui-customization";
import {
  applyPluginUIProfile,
  normalizeUI,
  type UIPreferences,
} from "./workbench-settings";
import {
  parseUICompositionProfile,
  serializeUICompositionProfile,
  type UIProfileOption,
} from "./ui-composition";
import type { UIAdvancedDraft } from "./ui-customization-draft";
import { UI_FONT_PRESETS } from "./ui-themes";
export type { UIProfileOption } from "./ui-composition";
export function DynamicCustomizationPanel(p: {
  ui: UIPreferences;
  theme: string;
  profiles: UIProfileOption[];
  changeUI(ui: UIPreferences): void;
  draft: UIAdvancedDraft;
  changeDraft: React.Dispatch<React.SetStateAction<UIAdvancedDraft>>;
  selectedProfiles: string[];
  restoreSelectedProfiles(selected: string[]): void;
}) {
  const palette = p.draft.palette || (p.theme === "light" ? "light" : "dark");
  const { selected, json } = p.draft;
  const css = p.draft.css ?? p.ui.custom.css;
  const setCSS = (css: string | undefined) =>
    p.changeDraft((draft) => ({ ...draft, css }));
  const setJSON = (json: string) =>
    p.changeDraft((draft) => ({ ...draft, json }));
  const [message, setMessage] = useState("");
  const change = (patch: Partial<CustomUI>) =>
    p.changeUI(normalizeUI({ ...p.ui, custom: { ...p.ui.custom, ...patch } }));
  const attempt = (work: () => void) => {
    try {
      work();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    }
  };
  return (
    <details
      className="dynamic-customization"
      open={p.draft.open}
      onToggle={(e) => {
        const open = e.currentTarget.open;
        p.changeDraft((draft) =>
          draft.open === open ? draft : { ...draft, open },
        );
      }}
    >
      <summary>自由なUI設定・拡張UIプロファイル</summary>
      <p className="muted">
        配色・書体・角丸・配置・ナビゲーションを再起動せずに変更できます。原稿と編集履歴は維持します。
      </p>
      {!p.ui.custom.enabled && (
        <p className="muted">
          現在は停止中です。拡張の配色を取り込んでも、保存済みCSSを含む自由なUI設定は自動で有効になりません。CSSを確認・修正してから有効にしてください。
        </p>
      )}
      <label className="checkbox">
        <input
          type="checkbox"
          checked={p.ui.custom.enabled}
          onChange={(e) => change({ enabled: e.target.checked })}
        />
        自由なUI設定を有効にする
      </label>
      <p className="muted">
        画面が操作できなくなったら Ctrl+Alt+Shift+Backspace
        で自由なUI設定を停止し、設定画面に戻れます。設定内容は保持します。
      </p>
      <h4>拡張機能から見た目と配置を取り込む</h4>
      <label>
        拡張UIプロファイル
        <select
          aria-label="拡張UIプロファイル"
          value={selected}
          onChange={(e) => {
            const selected = e.target.value;
            p.changeDraft((draft) => ({ ...draft, selected }));
          }}
        >
          <option value="">プロファイルを選択</option>
          {p.profiles.map(({ pluginId, pluginName, profile }) => (
            <option
              key={`${pluginId}/${profile.id}`}
              value={`${pluginId}/${profile.id}`}
            >
              {pluginName} / {profile.title}
            </option>
          ))}
        </select>
      </label>
      <button
        disabled={
          !p.profiles.some((v) => `${v.pluginId}/${v.profile.id}` === selected)
        }
        onClick={() =>
          attempt(() => {
            const contribution = p.profiles.find(
              (v) => `${v.pluginId}/${v.profile.id}` === selected,
            );
            if (!contribution) return;
            p.changeUI(applyPluginUIProfile(p.ui, contribution.profile));
            setMessage(
              `${contribution.profile.title}をUI設定に取り込みました。個別の設定で調整できます。`,
            );
          })
        }
      >
        拡張UIを適用
      </button>
      <p className="muted">
        導入済み拡張の宣言的な設定をコピーします。拡張の実行・原稿共有の許可は不要です。取り込んだ設定は拡張を削除しても保持します。
      </p>
      <h4>配置と書体</h4>
      <label>
        サイドバーの配置
        <select
          aria-label="サイドバーの配置"
          value={p.ui.custom.sidebarPosition}
          onChange={(e) =>
            change({ sidebarPosition: e.target.value as "left" | "right" })
          }
        >
          <option value="left">左側</option>
          <option value="right">右側</option>
        </select>
      </label>
      <label>
        UIの書体プリセット
        <select
          aria-label="UIの書体プリセット"
          value={
            UI_FONT_PRESETS.find((f) => f.stack === p.ui.custom.fontFamily)
              ?.id || "custom"
          }
          onChange={(e) => {
            const preset = UI_FONT_PRESETS.find((f) => f.id === e.target.value);
            if (preset) change({ fontFamily: preset.stack });
          }}
        >
          {UI_FONT_PRESETS.map((f) => (
            <option key={f.id} value={f.id}>
              {f.label}
            </option>
          ))}
          {!UI_FONT_PRESETS.some((f) => f.stack === p.ui.custom.fontFamily) && (
            <option value="custom">カスタム</option>
          )}
        </select>
      </label>
      <label>
        UIの書体（空欄で標準）
        <input
          aria-label="UIの書体"
          maxLength={256}
          value={p.ui.custom.fontFamily}
          placeholder={'"Yu Gothic", sans-serif'}
          onChange={(e) => change({ fontFamily: e.target.value })}
        />
      </label>
      <label>
        本文のカスタム書体（空欄で既存の書体設定）
        <input
          aria-label="本文のカスタム書体"
          maxLength={256}
          value={p.ui.custom.editorFontFamily}
          placeholder={'"BIZ UDGothic", monospace'}
          onChange={(e) => change({ editorFontFamily: e.target.value })}
        />
      </label>
      <label>
        UI基準文字サイズ
        <input
          type="range"
          aria-label="UI基準文字サイズ"
          min={10}
          max={20}
          value={p.ui.custom.fontSize}
          onChange={(e) => change({ fontSize: Number(e.target.value) })}
        />
        <span>{p.ui.custom.fontSize} px</span>
      </label>
      <label>
        ボタン・入力欄の角丸
        <input
          type="range"
          aria-label="ボタン・入力欄の角丸"
          min={0}
          max={24}
          value={p.ui.custom.radius}
          onChange={(e) => change({ radius: Number(e.target.value) })}
        />
        <span>{p.ui.custom.radius} px</span>
      </label>
      <details>
        <summary>自由な配色（明暗別）</summary>
        <label>
          配色の編集対象
          <select
            aria-label="配色の編集対象"
            value={palette}
            onChange={(e) => {
              const palette = e.target.value as "dark" | "light";
              p.changeDraft((draft) => ({ ...draft, palette }));
            }}
          >
            <option value="dark">暗いテーマ</option>
            <option value="light">明るいテーマ</option>
          </select>
        </label>
        <p className="muted">
          #RRGGBB または #RGB
          を指定します。空欄は標準配色を使います。編集中のテーマに切り替えると変更を確認できます。
        </p>
        {Object.entries(colorLabels).map(([key, label]) => (
          <label key={key}>
            {label}
            <input
              aria-label={`自由な配色: ${label}`}
              placeholder="#123456"
              maxLength={7}
              key={`${palette}/${key}/${p.ui.custom.colors[palette as "dark" | "light"][key as keyof typeof colorLabels] || ""}`}
              defaultValue={
                p.ui.custom.colors[palette as "dark" | "light"][
                  key as keyof typeof colorLabels
                ] || ""
              }
              onBlur={(e) => {
                const value = e.target.value.trim();
                if (value && !/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(value)) {
                  setMessage("色は #RRGGBB または #RGB で入力してください。");
                  return;
                }
                e.currentTarget.value = value;
                const colors = {
                  ...p.ui.custom.colors[palette as "dark" | "light"],
                };
                if (value) colors[key as keyof typeof colorLabels] = value;
                else delete colors[key as keyof typeof colorLabels];
                change({
                  colors: { ...p.ui.custom.colors, [palette]: colors },
                });
              }}
            />
          </label>
        ))}
      </details>
      <details>
        <summary>ナビゲーションの名前・順序・表示</summary>
        <p className="muted">
          設定ボタンは常に残ります。非表示は機能の無効化ではありません。
        </p>
        {p.ui.custom.navigation.map((item, index, items) => {
          const name = navigationDefaults.find(
            (entry) => entry.id === item.id,
          )!.label;
          const move = (delta: number) => {
            const next = [...items];
            [next[index], next[index + delta]] = [
              next[index + delta],
              next[index],
            ];
            change({ navigation: next });
          };
          return (
            <div
              className="navigation-preference"
              key={item.id}
              data-navigation-setting={item.id}
            >
              <label className="checkbox">
                <input
                  type="checkbox"
                  checked={item.visible}
                  aria-label={`${name}をナビに表示`}
                  onChange={(e) =>
                    change({
                      navigation: items.map((v) =>
                        v.id === item.id
                          ? { ...v, visible: e.target.checked }
                          : v,
                      ),
                    })
                  }
                />
                {name}
              </label>
              <input
                aria-label={`${name}のナビ名`}
                maxLength={40}
                defaultValue={item.label}
                key={item.label}
                onBlur={(e) => {
                  const next = normalizeCustomUI({
                    ...p.ui.custom,
                    navigation: items.map((v) =>
                      v.id === item.id ? { ...v, label: e.target.value } : v,
                    ),
                  });
                  e.currentTarget.value = next.navigation.find(
                    (entry) => entry.id === item.id,
                  )!.label;
                  change(next);
                }}
              />
              <button
                aria-label={`${name}を前へ`}
                disabled={index === 0}
                onClick={() => move(-1)}
              >
                ↑
              </button>
              <button
                aria-label={`${name}を後へ`}
                disabled={index === items.length - 1}
                onClick={() => move(1)}
              >
                ↓
              </button>
            </div>
          );
        })}
      </details>
      <details
        open={p.draft.codeOpen}
        onToggle={(e) => {
          const codeOpen = e.currentTarget.open;
          p.changeDraft((draft) =>
            draft.codeOpen === codeOpen ? draft : { ...draft, codeOpen },
          );
        }}
      >
        <summary>上級者向けカスタムCSS・JSON</summary>
        <p className="muted">
          CSSはUI全体に適用します。例: .titlebar {"{"} height: 60px; {"}"}
          。主要領域は data-ui-region、ナビは data-ui-panel で指定できます。
        </p>
        <label>
          カスタムCSS
          <textarea
            aria-label="カスタムCSS"
            rows={8}
            maxLength={32768}
            value={css}
            onChange={(e) => setCSS(e.target.value)}
            spellCheck={false}
          />
        </label>
        <button
          onClick={() => {
            change({ css });
            setCSS(undefined);
            setMessage("カスタムCSSを適用しました。");
          }}
        >
          CSSを適用
        </button>
        <button
          onClick={() => {
            change({ css: "" });
            setCSS(undefined);
          }}
        >
          CSSを解除
        </button>
        <button
          onClick={() => {
            setJSON(serializeUICompositionProfile(p.ui, p.selectedProfiles));
            setMessage("現在のUI設定と選んだ部品の順序をJSONに表示しました。");
          }}
        >
          現在のUI設定をJSONに表示
        </button>
        <label>
          UIプロファイルJSON
          <textarea
            aria-label="UIプロファイルJSON"
            rows={10}
            maxLength={131072}
            value={json}
            onChange={(e) => setJSON(e.target.value)}
            spellCheck={false}
          />
        </label>
        <button
          disabled={!json.trim()}
          onClick={() =>
            attempt(() => {
              const imported = parseUICompositionProfile(json);
              p.changeUI(imported.ui);
              p.restoreSelectedProfiles(imported.selected);
              setCSS(undefined);
              setMessage(
                imported.selected.length
                  ? "JSONからUI設定と部品の順序を取り込みました。組み合わせの一覧で利用できる部品を確認できます。"
                  : "JSONからUI設定を取り込みました。",
              );
            })
          }
        >
          JSONを適用
        </button>
        <p className="muted">
          JSONの対象はUI設定だけです。原稿、機能の許可、接続情報は含みません。
        </p>
        <p className="muted">
          編集中のCSS・JSONは、別のパネルに移ってもこのワークスペースを開いている間は保持します。再起動前にCSSを適用するか、JSONをファイルに保存してください。選んだ部品の順序もJSONに含まれ、未導入の部品は組み合わせの一覧に表示されます。
        </p>
      </details>
      <button
        onClick={() => {
          change(normalizeCustomUI({}));
          setCSS(undefined);
          setMessage("自由なUI設定を初期値に戻しました。");
        }}
      >
        自由なUI設定を初期値に戻す
      </button>
      {message && <p role="status">{message}</p>}
    </details>
  );
}
