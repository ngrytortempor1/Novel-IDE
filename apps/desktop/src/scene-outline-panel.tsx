import React, { useEffect, useMemo, useRef, useState } from "react";
import { orderedScenes, type PlanningNode } from "./scene-planning";
import { siblingPositions } from "./collection-index";
import { describeError } from "./errors";
import { GuideButton } from "./guide-button";

export function SceneOutlinePanel(p: {
  projectId: string;
  nodes: (PlanningNode & { status?: string })[];
  currentId: string;
  locked: boolean;
  open(id: string): Promise<any>;
  edit(id: string): Promise<void>;
  reorder(id: string, delta: number): Promise<void>;
  close(): void;
}) {
  const [cards, setCards] = useState<any[]>([]);
  const [epoch, setEpoch] = useState(0),
    [query, setQuery] = useState(""),
    [pov, setPOV] = useState(""),
    [character, setCharacter] = useState(""),
    [status, setStatus] = useState(""),
    [page, setPage] = useState(0);
  const [links, setLinks] = useState<Set<string>>(new Set()),
    [linksLoading, setLinksLoading] = useState(false);
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const root = useRef<HTMLElement>(null),
    pendingScroll = useRef(false);
  useEffect(
    () =>
      window.novel.onEvent(({ event, data }) => {
        if (
          data.project_id === p.projectId &&
          [
            "story.sources.changed",
            "project.changed",
            "dependencies.changed",
          ].includes(event)
        )
          setEpoch((v) => v + 1);
      }),
    [p.projectId],
  );
  useEffect(() => {
    let live = true;
    void window.novel
      .call("research.get", { project_id: p.projectId })
      .then((data) => {
        if (live) setCards(data.scene_cards || []);
      })
      .catch((e) => {
        if (live) setError(describeError(e).message);
      });
    return () => {
      live = false;
    };
  }, [p.projectId, epoch]);
  useEffect(() => {
    let live = true;
    setLinks(new Set());
    setLinksLoading(!!character);
    if (character)
      void (async () => {
        const ids = new Set<string>();
        let cursor = 0;
        for (let i = 0; i < 20; i++) {
          const data = await window.novel.call("links.backlinks", {
            project_id: p.projectId,
            target_id: character,
            cursor,
            limit: 100,
          });
          if (!live) return;
          data.items.forEach((item: any) => ids.add(item.node_id));
          if (data.next_cursor == null) break;
          if (i === 19)
            throw new Error(
              "参照が2,000件を超えています。人物の範囲を絞ってください。",
            );
          cursor = data.next_cursor;
        }
        if (live) {
          setLinks(ids);
          setError("");
        }
      })()
        .catch((e) => {
          if (live) setError(describeError(e).message);
        })
        .finally(() => {
          if (live) setLinksLoading(false);
        });
    return () => {
      live = false;
    };
  }, [character, p.projectId, epoch]);
  const scenes = useMemo(() => orderedScenes(p.nodes), [p.nodes]);
  const byId = useMemo(
    () => new Map(cards.map((c) => [c.node_id, c])),
    [cards],
  );
  const siblings = useMemo(() => siblingPositions(p.nodes), [p.nodes]);
  const nodeById = useMemo(
    () => new Map(p.nodes.map((n) => [n.id, n])),
    [p.nodes],
  );
  const filtered = scenes.filter((node) => {
    const card = byId.get(node.id);
    return (
      `${node.title}\n${card?.title || ""}\n${card?.text || ""}`
        .toLocaleLowerCase()
        .includes(query.toLocaleLowerCase()) &&
      (!pov || card?.pov_id === pov) &&
      (!status || nodeById.get(node.id)?.status === status) &&
      (!character || card?.pov_id === character || links.has(node.id))
    );
  });
  const pages = Math.max(1, Math.ceil(filtered.length / 50)),
    currentPage = Math.min(page, pages - 1);
  useEffect(() => {
    if (pendingScroll.current) {
      const frame = requestAnimationFrame(() => {
        root.current
          ?.querySelector('[aria-current="true"]')
          ?.scrollIntoView({ block: "nearest" });
        pendingScroll.current = false;
      });
      return () => cancelAnimationFrame(frame);
    }
  }, [page, query, pov, character, status, p.currentId]);
  const characters = p.nodes.filter((n) => n.kind === "character");
  const run = async (action: () => Promise<any>) => {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (e) {
      setError(describeError(e).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <aside ref={root} className="scene-outline-panel" aria-label="構成と本文">
      <div className="panel-heading">
        構成と本文
        <GuideButton guide="06-10" label="場面一覧の使い方" />
        <button aria-label="構成と本文を閉じる" onClick={p.close}>
          ×
        </button>
      </div>
      <button
        onClick={() => {
          setQuery("");
          setPOV("");
          setCharacter("");
          setStatus("");
          setPage(
            Math.max(
              0,
              Math.floor(scenes.findIndex((n) => n.id === p.currentId) / 50),
            ),
          );
          pendingScroll.current = true;
          requestAnimationFrame(() =>
            root.current
              ?.querySelector('[aria-current="true"]')
              ?.scrollIntoView({ block: "nearest" }),
          );
        }}
      >
        現在の場面へ
      </button>
      <label>
        構成の検索
        <input
          value={query}
          maxLength={200}
          onChange={(e) => {
            setQuery(e.target.value);
            setPage(0);
          }}
        />
      </label>
      <label>
        視点人物
        <select
          aria-label="構成の視点人物"
          value={pov}
          onChange={(e) => {
            setPOV(e.target.value);
            setPage(0);
          }}
        >
          <option value="">すべて</option>
          {characters.map((n) => (
            <option key={n.id} value={n.id}>
              {n.title}
            </option>
          ))}
        </select>
      </label>
      <label>
        人物（正式リンク・視点）
        <select
          aria-label="構成の人物"
          value={character}
          onChange={(e) => {
            setCharacter(e.target.value);
            setPage(0);
          }}
        >
          <option value="">すべて</option>
          {characters.map((n) => (
            <option key={n.id} value={n.id}>
              {n.title}
            </option>
          ))}
        </select>
      </label>
      <label>
        作業状態
        <select
          aria-label="構成の作業状態"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(0);
          }}
        >
          <option value="">すべて</option>
          {[...new Set(p.nodes.map((n) => n.status).filter(Boolean))].map(
            (value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ),
          )}
        </select>
      </label>
      {error && <p role="alert">{error}</p>}
      {linksLoading ? (
        <p role="status">人物の正式リンクを確認中…</p>
      ) : (
        <div className="scene-outline-list">
          {filtered
            .slice(currentPage * 50, currentPage * 50 + 50)
            .map((node) => {
              const card = byId.get(node.id),
                sibling = siblings.get(node.id)!;
              return (
                <article
                  key={node.id}
                  aria-current={node.id === p.currentId ? "true" : undefined}
                >
                  <button onClick={() => void run(() => p.open(node.id))}>
                    {node.title}
                  </button>
                  <p>{card?.title || "場面の目的は未記入"}</p>
                  {card?.pov_id && (
                    <small>視点：{nodeById.get(card.pov_id)?.title}</small>
                  )}
                  <button
                    disabled={busy || p.locked}
                    onClick={() => void run(() => p.edit(node.id))}
                  >
                    場面カードを編集
                  </button>
                  <button
                    aria-label={`${node.title}を上へ`}
                    disabled={busy || p.locked || sibling.index <= 0}
                    onClick={() => void run(() => p.reorder(node.id, -1))}
                  >
                    ↑
                  </button>
                  <button
                    aria-label={`${node.title}を下へ`}
                    disabled={
                      busy || p.locked || sibling.index >= sibling.count - 1
                    }
                    onClick={() => void run(() => p.reorder(node.id, 1))}
                  >
                    ↓
                  </button>
                </article>
              );
            })}
          {!filtered.length && <p>一致する場面がありません。</p>}
        </div>
      )}
      <nav aria-label="構成一覧のページ">
        <button
          disabled={!currentPage}
          onClick={() => setPage(currentPage - 1)}
        >
          前へ
        </button>
        {currentPage + 1}/{pages}
        <button
          disabled={currentPage + 1 >= pages}
          onClick={() => setPage(currentPage + 1)}
        >
          次へ
        </button>
      </nav>
      <small>
        目的の例：人物が何を求め、何が変わる場面か。読む順序と自由配置の座標は別に扱います。
      </small>
    </aside>
  );
}
