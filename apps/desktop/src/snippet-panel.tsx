import React, { useState } from "react";
import { GuideButton } from "./guide-button";
import {
  findSnippets,
  snippetBody,
  snippetPrefix,
  writingTemplates,
  type Snippet,
  type Snippets,
} from "./snippets";
export type SnippetDraft = {
  original: string | null;
  name: string;
  prefix: string;
  body: string;
  description: string;
  favorite: boolean;
  changed: boolean;
};
export function SnippetPanel(p: {
  data: Snippets;
  json: string;
  jsonDirty: boolean;
  pending: boolean;
  busy: boolean;
  insert(name: string, snippet: Snippet): void;
  edit(name: string | null, snippet?: Snippet, suggestedName?: string): void;
  fromSelection(): void;
  resume(): void;
  favorite(name: string): void;
  remove(name: string): void;
  changeJSON(text: string): void;
  saveJSON(): void;
  discardJSON(): void;
  reload(): void;
}) {
  const [query, setQuery] = useState(""),
    [templates, setTemplates] = useState(false),
    [favorites, setFavorites] = useState(false),
    [page, setPage] = useState(0),
    [deleting, setDeleting] = useState("");
  const matches = findSnippets(
    templates ? writingTemplates : p.data,
    query,
  ).filter(([, s]) => !favorites || s.favorite);
  const offset =
    Math.min(page, Math.max(0, Math.ceil(matches.length / 40) - 1)) * 40;
  return (
    <div
      className="panel-content snippet-library"
      role="region"
      aria-label="スニペット管理"
    >
      <GuideButton section="05" label="定型文の使い方" />
      <p className="muted">
        定型文を挿入し、Tabで入力位置を移動。Ctrl+Alt+Sで検索して挿入できます。
      </p>
      <div className="snippet-actions">
        <button onClick={() => p.edit(null)} disabled={p.busy}>
          スニペットを作成
        </button>
        <button onClick={p.fromSelection} disabled={p.busy}>
          選択文から登録
        </button>
        {p.pending && <button onClick={p.resume}>編集中の定義に戻る</button>}
      </div>
      <div className="snippet-tabs">
        <button
          aria-pressed={!templates}
          onClick={() => {
            setTemplates(false);
            setQuery("");
            setPage(0);
            setFavorites(false);
          }}
        >
          作品の定型文
        </button>
        <button
          aria-pressed={templates}
          onClick={() => {
            setTemplates(true);
            setQuery("");
            setPage(0);
            setFavorites(false);
          }}
        >
          おすすめ定型文
        </button>
      </div>
      <label>
        スニペットを検索
        <input
          aria-label="スニペットを検索"
          value={query}
          maxLength={256}
          onChange={(e) => {
            setQuery(e.target.value);
            setPage(0);
          }}
          placeholder="名前・呼出語・説明"
        />
      </label>
      {!templates && (
        <label className="check">
          <input
            type="checkbox"
            checked={favorites}
            onChange={(e) => {
              setFavorites(e.target.checked);
              setPage(0);
            }}
          />
          お気に入りのみ
        </label>
      )}
      <small>
        {matches.length}件 · {offset + (matches.length ? 1 : 0)}〜
        {Math.min(offset + 40, matches.length)}
      </small>
      {matches.slice(offset, offset + 40).map(([name, s]) => (
        <article className="snippet-entry" key={name}>
          <strong>
            {s.favorite ? "★ " : ""}
            {name}
          </strong>
          <kbd>{snippetPrefix(s)}</kbd>
          {s.description && <p className="muted">{s.description}</p>}
          <pre>
            {snippetBody(s).slice(0, 400)}
            {snippetBody(s).length > 400 ? "\n…" : ""}
          </pre>
          <div className="snippet-actions">
            <button
              aria-label={`挿入 ${name}`}
              onClick={() => p.insert(name, s)}
            >
              挿入
            </button>
            <button
              aria-label={`${templates ? "作品に追加" : "編集"} ${name}`}
              onClick={() => p.edit(templates ? null : name, s, name)}
              disabled={p.busy}
            >
              {templates ? "作品に追加" : "編集"}
            </button>
            {!templates && (
              <>
                <button
                  aria-label={`お気に入り ${name}`}
                  aria-pressed={!!s.favorite}
                  onClick={() => p.favorite(name)}
                  disabled={p.busy || p.jsonDirty}
                >
                  {s.favorite ? "★" : "☆"}
                </button>
                <button
                  aria-label={`削除 ${name}`}
                  onClick={() => setDeleting(name)}
                  disabled={p.busy || p.jsonDirty}
                >
                  削除
                </button>
              </>
            )}
          </div>
          {deleting === name && (
            <div role="alert">
              この定型文を削除しますか？
              <button
                onClick={() => {
                  p.remove(name);
                  setDeleting("");
                }}
              >
                削除を確定
              </button>
              <button onClick={() => setDeleting("")}>取消</button>
            </div>
          )}
        </article>
      ))}
      {!matches.length && <p className="muted">一致する定型文がありません。</p>}
      {matches.length > 40 && (
        <div className="snippet-actions">
          <button
            disabled={!offset}
            onClick={() => setPage(Math.max(0, page - 1))}
          >
            前の40件
          </button>
          <button
            disabled={offset + 40 >= matches.length}
            onClick={() => setPage(page + 1)}
          >
            次の40件
          </button>
        </div>
      )}
      <button onClick={p.reload} disabled={p.busy}>
        最新版を読み込む（入力保持）
      </button>
      <details>
        <summary>高度な編集（JSON）{p.jsonDirty ? " · 未保存" : ""}</summary>
        <label>
          ユーザー定義（JSON）
          <textarea
            aria-label="ユーザー定義（JSON）"
            className="json-editor"
            disabled={p.busy}
            maxLength={1_000_000}
            value={p.json}
            onChange={(e) => p.changeJSON(e.target.value)}
          />
        </label>
        <button className="primary" onClick={p.saveJSON} disabled={p.busy}>
          定義を保存
        </button>
        <button onClick={p.discardJSON} disabled={p.busy || !p.jsonDirty}>
          JSON入力を破棄
        </button>
      </details>
    </div>
  );
}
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
