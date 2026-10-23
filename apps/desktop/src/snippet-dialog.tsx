import React from "react";
import { GuideButton } from "./guide-button";
import type { SnippetDraft } from "./snippet-panel";

export function SnippetDialog(p: {
  draft: SnippetDraft | null;
  visible: boolean;
  busy: boolean;
  error: string;
  change(d: SnippetDraft): void;
  save(): void;
  hide(): void;
  discard(): void;
}) {
  const d = p.draft;
  if (!d) return null;
  const field = (
    key: "name" | "prefix" | "body" | "description",
    value: string,
  ) => p.change({ ...d, [key]: value, changed: true });
  return (
    <div className="overlay snippet-dialog-overlay" hidden={!p.visible}>
      <section
        className="modal snippet-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="スニペットを編集"
      >
        <h2>{d.original ? "スニペットを編集" : "スニペットを作成"}</h2>
        <fieldset disabled={p.busy}>
          <label>
            スニペット名
            <input
              autoFocus
              aria-label="スニペット名"
              maxLength={128}
              value={d.name}
              onChange={(e) => field("name", e.target.value)}
            />
          </label>
          <label>
            呼出語
            <textarea
              aria-label="呼出語"
              rows={2}
              maxLength={1032}
              value={d.prefix}
              onChange={(e) => field("prefix", e.target.value)}
            />
          </label>
          <small>複数の呼出語は改行で区切れます。</small>
          <label>
            スニペットの説明
            <input
              aria-label="スニペットの説明"
              maxLength={1000}
              value={d.description}
              onChange={(e) => field("description", e.target.value)}
            />
          </label>
          <label>
            スニペット本文
            <textarea
              aria-label="スニペット本文"
              className="snippet-body-input"
              maxLength={32_000}
              value={d.body}
              onChange={(e) => field("body", e.target.value)}
            />
          </label>
          <p className="muted">
            {"${1:初期値}"}、{"${2}"}、{"${0}"}
            で入力位置を指定。同じ番号は連動します。選択文から登録した本文はそのまま挿入されます。
          </p>
          <label className="check">
            <input
              type="checkbox"
              checked={d.favorite}
              onChange={(e) =>
                p.change({ ...d, favorite: e.target.checked, changed: true })
              }
            />
            お気に入り
          </label>
        </fieldset>
        {p.error && <p role="alert">{p.error}</p>}
        <div className="snippet-actions">
          <button className="primary" disabled={p.busy} onClick={p.save}>
            スニペットを保存
          </button>
          <button onClick={p.hide}>閉じて入力を保持</button>
          <GuideButton guide="05-01" label="定型文作成の使い方" />
          <button disabled={p.busy} onClick={p.discard}>
            この入力を破棄
          </button>
        </div>
      </section>
    </div>
  );
}
