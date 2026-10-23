import React, { useState } from "react";
import {
  composeUIProfiles,
  filterUIProfiles,
  profileKey,
  revertUIComposition,
  uiCategoryLabels,
  uiSettingLabel,
  uiSettingValue,
  type UIProfileOption,
} from "./ui-composition";
import { normalizeUI, type UIPreferences } from "./workbench-settings";
import type { UICompositionDraft } from "./ui-customization-draft";

export function UIComposerPanel(p: {
  ui: UIPreferences;
  profiles: UIProfileOption[];
  changeUI(ui: UIPreferences): void;
  draft: UICompositionDraft;
  changeDraft: React.Dispatch<React.SetStateAction<UICompositionDraft>>;
}) {
  const { selected, query, category, undo } = p.draft;
  const setSelected: React.Dispatch<React.SetStateAction<string[]>> = (
    update,
  ) =>
    p.changeDraft((draft) => ({
      ...draft,
      selected: typeof update === "function" ? update(draft.selected) : update,
    }));
  const setUndo = (undo: UICompositionDraft["undo"]) =>
    p.changeDraft((draft) => ({ ...draft, undo }));
  const [message, setMessage] = useState("");
  const byId = new Map(
    p.profiles.map((option) => [profileKey(option), option]),
  );
  const missing = selected.filter((key) => !byId.has(key));
  const options = selected.flatMap((key) =>
    byId.has(key) ? [byId.get(key)!] : [],
  );
  let result: ReturnType<typeof composeUIProfiles> | undefined;
  let error = "";
  try {
    result = composeUIProfiles(p.ui, options);
  } catch (cause) {
    error = cause instanceof Error ? cause.message : String(cause);
  }
  const visible = filterUIProfiles(p.profiles, query, category);
  const title = (key: string) => byId.get(key)?.profile.title || key;
  const move = (index: number, delta: number) =>
    setSelected((previous) => {
      const next = [...previous];
      [next[index], next[index + delta]] = [next[index + delta], next[index]];
      return next;
    });
  return (
    <details
      className="ui-composer"
      open={p.draft.open}
      onToggle={(e) => {
        const open = e.currentTarget.open;
        p.changeDraft((draft) =>
          draft.open === open ? draft : { ...draft, open },
        );
      }}
    >
      <summary>UIを組み合わせる</summary>
      <p className="muted">
        目的に合う部品を選び、変更内容を確認して適用します。下の部品ほど優先されます。適用後は個別設定でも調整できます。
      </p>
      <label>
        UI部品を検索
        <input
          type="search"
          aria-label="UI部品を検索"
          value={query}
          onChange={(e) => {
            const query = e.target.value;
            p.changeDraft((draft) => ({ ...draft, query }));
          }}
        />
      </label>
      <label>
        UI部品の分類
        <select
          aria-label="UI部品の分類"
          value={category}
          onChange={(e) => {
            const category = e.target.value;
            p.changeDraft((draft) => ({ ...draft, category }));
          }}
        >
          <option value="">すべて</option>
          {Object.entries(uiCategoryLabels).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <div
        className="ui-pattern-catalog"
        role="group"
        aria-label="組み合わせるUI部品"
      >
        {visible.map((option) => {
          const key = profileKey(option);
          return (
            <div className="ui-pattern-card" key={key}>
              <label className="checkbox">
                <input
                  type="checkbox"
                  aria-label={`UI部品: ${option.profile.title}`}
                  checked={selected.includes(key)}
                  disabled={!selected.includes(key) && selected.length >= 20}
                  onChange={(e) => {
                    setMessage("");
                    setSelected(
                      e.target.checked
                        ? [...selected, key]
                        : selected.filter((item) => item !== key),
                    );
                  }}
                />
                <strong>{option.profile.title}</strong>
              </label>
              <p>
                {option.profile.description ||
                  "この拡張の表示設定を取り込みます。変更する項目は下で確認できます。"}
              </p>
              <small className="muted">
                {option.pluginName} /{" "}
                {uiCategoryLabels[option.profile.category || "appearance"]}
              </small>
            </div>
          );
        })}
        {!visible.length && (
          <p role="status">
            該当するUI部品がありません。検索条件を変えるか、UIプロファイルを持つ拡張機能を導入してください。
          </p>
        )}
      </div>
      {!!selected.length && (
        <>
          <h4>選んだ部品・優先順</h4>
          <ol className="ui-pattern-order" aria-label="UI部品の適用順">
            {selected.map((key, index) => (
              <li key={key}>
                <span>
                  {title(key)}
                  {!byId.has(key) && "（利用できません）"}
                </span>
                <div>
                  <button
                    aria-label={`${title(key)}の優先度を下げる`}
                    disabled={index === 0}
                    onClick={() => move(index, -1)}
                  >
                    ↑
                  </button>
                  <button
                    aria-label={`${title(key)}の優先度を上げる`}
                    disabled={index === selected.length - 1}
                    onClick={() => move(index, 1)}
                  >
                    ↓
                  </button>
                  <button
                    aria-label={`${title(key)}を組み合わせから外す`}
                    onClick={() =>
                      setSelected(selected.filter((item) => item !== key))
                    }
                  >
                    外す
                  </button>
                </div>
              </li>
            ))}
          </ol>
          {!!missing.length && (
            <p role="alert">利用できなくなった部品を選択から外してください。</p>
          )}
          {error && (
            <p role="alert">UI部品の設定を読み取れませんでした。{error}</p>
          )}
          {!!result?.conflicts.length && (
            <details className="ui-pattern-conflicts" open>
              <summary>
                同じ項目への指定があります（{result.conflicts.length}件）
              </summary>
              <ul>
                {result.conflicts.map((conflict, index) => (
                  <li key={index}>
                    {uiSettingLabel(conflict.path)}：{title(conflict.previous)}{" "}
                    → {title(conflict.winner)}を優先
                  </li>
                ))}
              </ul>
              <p className="muted">
                ナビの順序は後の指定が先頭になります。省略された名前・表示状態は保持します。
              </p>
            </details>
          )}
          {result && (
            <details className="ui-pattern-changes">
              <summary>
                適用前に変更を確認（{result.changes.length}項目）
              </summary>
              {result.changes.length ? (
                <dl>
                  {result.changes.map((change) => (
                    <React.Fragment key={change.path}>
                      <dt>{uiSettingLabel(change.path)}</dt>
                      <dd>
                        {uiSettingValue(change.before)} →{" "}
                        <strong>{uiSettingValue(change.after)}</strong>
                      </dd>
                    </React.Fragment>
                  ))}
                </dl>
              ) : (
                <p>現在の設定と同じです。</p>
              )}
            </details>
          )}
        </>
      )}
      <div className="ui-pattern-actions">
        <button
          className="primary"
          disabled={
            !selected.length || !!missing.length || !result?.changes.length
          }
          onClick={() => {
            if (!result || missing.length) return;
            setUndo({
              before: normalizeUI(p.ui),
              applied: normalizeUI(result.ui),
            });
            p.changeUI(result.ui);
            setMessage(
              `${selected.length}個のUI部品を適用しました。選択を外すだけでは適用済みの設定は変わりません。戻す場合は「直前の組み合わせを戻す」を使ってください。`,
            );
          }}
        >
          組み合わせを適用
        </button>
        <button
          disabled={!undo}
          onClick={() => {
            if (!undo) return;
            p.changeUI(revertUIComposition(p.ui, undo.before, undo.applied));
            setUndo(undefined);
            setMessage(
              "直前の組み合わせを戻しました。適用した値から個別変更した項目は保持しています。",
            );
          }}
        >
          直前の組み合わせを戻す
        </button>
      </div>
      <p className="muted">
        表示設定は自動保存されます。部品の選択と取り消し履歴は、別のパネルに移ってもこのワークスペースを開いている間は保持します。下の「UIプロファイルJSON」で設定と選んだ部品の順序を保存・共有できます。
      </p>
      {!p.ui.custom.enabled && !!selected.length && (
        <p className="muted">
          自由なUI設定は停止中です。配色・カスタム書体・ナビ設定を使う場合は、保存済みCSSを確認してから「自由なUI設定を有効にする」を選んでください。
        </p>
      )}
      <p role="status" aria-live="polite">
        {message}
      </p>
    </details>
  );
}
