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
  const [library, setLibrary] = useState<any>();
  const [libraryNotes, setLibraryNotes] = useState<any[]>([]);
  const [libraryNote, setLibraryNote] = useState<any>();
  useEffect(() => {
    let live = true;
    setLibraryNote(undefined);
    setLibraryNotes([]);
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
  useEffect(() => {
    let live = true;
    const timer = setTimeout(
      () =>
        void (async () => {
          const branch = await window.novel.call("world_branch.get", {
            project_id: p.projectId,
          });
          if (!live) return;
          const library_id = branch.data.library_id;
          setLibrary(library_id);
          if (library_id) {
            const found = await window.novel.call("library.catalog", {
              library_id,
              query,
            });
            if (live) setLibraryNotes(found.notes.slice(0, 15));
          } else setLibraryNotes([]);
        })().catch((e) => live && setIndexError(describeError(e).message)),
      200,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [p.projectId, query]);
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
            setLibraryNote(undefined);
          }}
        />
      </label>
      {!selected && (
        <div className="quick-reference-results">
          {matching.slice(0, 30).map((node) => (
            <button
              key={node.id}
              onClick={() => {
                setLibraryNote(undefined);
                setSelected(node.id);
              }}
            >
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
      {!selected && !libraryNote && libraryNotes.length > 0 && (
        <div className="quick-reference-results">
          <strong>作品の資料庫</strong>
          {libraryNotes.map((n) => (
            <button
              key={n.id}
              onClick={() => {
                const gen = generation.current;
                void window.novel
                  .call("library.note.read", {
                    library_id: library,
                    note_id: n.id,
                  })
                  .then((value) => {
                    if (gen === generation.current) setLibraryNote(value);
                  })
                  .catch((e) => setError(describeError(e).message));
              }}
            >
              {n.title}
            </button>
          ))}
        </div>
      )}
      {libraryNote && (
        <article>
          <h3>{libraryNote.data.title}</h3>
          <small>参考資料 · {libraryNote.revision.slice(0, 8)}</small>
          <pre className="reference-excerpt">
            {Array.from(libraryNote.data.content as string)
              .slice(0, 2048)
              .join("")}
          </pre>
          <p className="muted">
            採用設定と参考資料は別に扱います。編集は「資料庫と世界観」で行えます。
          </p>
          <button onClick={() => setLibraryNote(undefined)}>
            資料庫の候補へ戻る
          </button>
        </article>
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
