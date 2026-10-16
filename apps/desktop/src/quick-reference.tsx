import React, { useEffect, useRef, useState } from "react";
import { describeError } from "./errors";

export type Excerpt = {
  content: string;
  total: number;
  truncated: boolean;
  revision: string;
  dirty?: boolean;
};
export function QuickReference(p: {
  projectId: string;
  targetId?: string;
  query: string;
  keyboard: boolean;
  canPin: boolean;
  aiSelected: (id: string) => boolean;
  read(id: string): Promise<Excerpt>;
  pin(id: string): Promise<void>;
  close(): void;
}) {
  const [nodes, setNodes] = useState<{ id: string; title: string }[]>([]);
  const [aliases, setAliases] = useState<
    { node_id: string; names: string[] }[]
  >([]);
  const [query, setQuery] = useState(p.query);
  const [selected, setSelected] = useState(p.targetId || "");
  const [excerpt, setExcerpt] = useState<Excerpt>();
  const [error, setError] = useState("");
  const [indexError, setIndexError] = useState("");
  const generation = useRef(0);
  useEffect(() => {
    let live = true;
    setIndexError("");
    void Promise.all([
      window.novel.call("project.structure", { project_id: p.projectId }),
      window.novel.call("aliases.get", { project_id: p.projectId }),
    ])
      .then(([structure, aliases]) => {
        if (!live) return;
        setNodes(structure.nodes);
        setAliases(aliases.data.items);
      })
      .catch((e) => {
        if (live) setIndexError(describeError(e).message);
      });
    return () => {
      live = false;
    };
  }, [p.projectId]);
  useEffect(() => {
    setSelected(p.targetId || "");
    setQuery(p.query);
  }, [p.targetId, p.query]);
  useEffect(() => {
    const gen = ++generation.current;
    setExcerpt(undefined);
    setError("");
    if (selected)
      void p
        .read(selected)
        .then((value) => {
          if (generation.current === gen) setExcerpt(value);
        })
        .catch((e) => {
          if (generation.current === gen) setError(describeError(e).message);
        });
    return () => {
      generation.current++;
    };
  }, [selected, p.projectId]);
  const names = new Map(aliases.map((a) => [a.node_id, a.names]));
  const matching = nodes.filter((n) =>
    [n.title, ...(names.get(n.id) || [])].some((name) =>
      name.toLocaleLowerCase().includes(query.toLocaleLowerCase()),
    ),
  );
  return (
    <aside
      className="quick-reference"
      role="dialog"
      aria-label="設定資料のクイック参照"
      onKeyDown={(e) => {
        if (e.key === "Escape" && !e.nativeEvent.isComposing) {
          e.stopPropagation();
          p.close();
        }
      }}
    >
      <div className="panel-heading">
        設定資料のクイック参照
        <button aria-label="クイック参照を閉じる" onClick={p.close}>
          ×
        </button>
      </div>
      <p className="muted">閲覧のみ。AIの読取範囲は変更しません。</p>
      {indexError && <p role="alert">{indexError}</p>}
      <label>
        資料名・別名
        <input
          autoFocus={p.keyboard}
          value={query}
          maxLength={200}
          onChange={(e) => {
            setQuery(e.target.value);
            setSelected("");
          }}
        />
      </label>
      {!selected && (
        <div className="quick-reference-results">
          {matching.slice(0, 30).map((node) => (
            <button key={node.id} onClick={() => setSelected(node.id)}>
              {node.title}
            </button>
          ))}
          {!matching.length && <p>一致する資料がありません。</p>}
          {matching.length > 30 && (
            <p>最初の30件です。名前を絞ってください。</p>
          )}
          {query && matching.length > 1 && (
            <p>同名・別名の候補から選んでください。自動では確定しません。</p>
          )}
        </div>
      )}
      {selected && (
        <>
          <h3>
            {nodes.find((n) => n.id === selected)?.title || "リンク先の資料"}
          </h3>
          {error ? (
            <p role="alert">{error}</p>
          ) : !excerpt ? (
            <p role="status">読み込み中…</p>
          ) : (
            <>
              <small>
                {excerpt.dirty
                  ? "開いている未保存の本文"
                  : `保存版 ${excerpt.revision.slice(0, 8)}`}
              </small>
              <pre className="reference-excerpt">{excerpt.content}</pre>
              {excerpt.truncated && (
                <p>
                  冒頭2,048文字の抜粋です（全{excerpt.total.toLocaleString()}
                  文字）。
                </p>
              )}
              <small>
                AI対象の選択：
                {p.aiSelected(selected) ? "指定中（送信前に確認）" : "未指定"}
              </small>
              <button
                disabled={!p.canPin}
                onClick={() =>
                  void p
                    .pin(selected)
                    .catch((e) => setError(describeError(e).message))
                }
              >
                資料ペインへ固定
              </button>
            </>
          )}
          <button onClick={() => setSelected("")}>資料の候補へ戻る</button>
        </>
      )}
    </aside>
  );
}
