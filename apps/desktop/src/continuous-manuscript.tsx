import React, { useEffect, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { BoundedGate } from "./resource-registry";
import { TextCache } from "./text-cache";
import type { HardwareSettings } from "./hardware-profile";
type Row = {
  node_id: string;
  title: string;
  revision: string;
  start: number;
  end: number;
};
export function ContinuousManuscript(p: {
  projectId: string;
  nodeIds?: string[];
  open: (id: string) => void;
  close: () => void;
  settings: HardwareSettings;
}) {
  const [rows, setRows] = useState<Row[]>([]),
    [error, setError] = useState(""),
    [epoch, setEpoch] = useState(0),
    [loading, setLoading] = useState(true);
  const [segment, setSegment] = useState(0);
  const [gate] = useState(() => new BoundedGate(2, 4));
  const scroll = useRef<HTMLDivElement>(null),
    generation = useRef(0),
    cache = useRef(
      new TextCache(
        p.settings.continuousCacheChunks,
        Math.min(1024 ** 2, p.settings.cacheMiB * 1024 ** 2),
      ),
    );
  useEffect(() => {
    cache.current.configure(
      p.settings.continuousCacheChunks,
      Math.min(1024 ** 2, p.settings.cacheMiB * 1024 ** 2),
    );
  }, [p.settings.continuousCacheChunks, p.settings.cacheMiB]);
  useEffect(() => {
    const gen = ++generation.current;
    setLoading(true);
    setRows([]);
    setSegment(0);
    cache.current.clear();
    void window.novel
      .call("manuscript.index", {
        project_id: p.projectId,
        ...(p.nodeIds ? { node_ids: p.nodeIds } : {}),
      })
      .then((index) => {
        if (gen !== generation.current) return;
        const rows: Row[] = [];
        for (const d of index.documents) {
          for (let chunk = 0; chunk < d.chunks; chunk++) {
            const start = chunk * 4096;
            rows.push({
              node_id: d.node_id,
              title: d.title,
              revision: d.revision,
              start,
              end: Math.min(start + 4096, d.codepoints),
            });
          }
        }
        setRows(rows);
        setLoading(false);
      })
      .catch((e) => {
        if (gen === generation.current) {
          setError(e.message);
          setLoading(false);
        }
      });
    return () => {
      generation.current++;
      cache.current.clear();
    };
  }, [p.projectId, p.nodeIds, epoch]);
  // Keep the actual CSS scroll height bounded even for very large manuscripts.
  const pageRows = rows.slice(segment * 256, (segment + 1) * 256),
    segments = Math.ceil(rows.length / 256);
  const virtual = useVirtualizer({
    count: pageRows.length,
    getScrollElement: () => scroll.current,
    estimateSize: () => 280,
    overscan: p.settings.continuousOverscan,
    getItemKey: (i) =>
      pageRows[i] ? `${pageRows[i].node_id}:${pageRows[i].start}` : i,
  });
  return (
    <section className="continuous-manuscript" aria-label="通し原稿">
      <div className="panel-heading">
        <strong>通し原稿</strong>
        <button
          onClick={() => {
            setError("");
            setEpoch((v) => v + 1);
          }}
        >
          保存済み原稿を再読込
        </button>
        <button onClick={p.close} aria-label="通し原稿を閉じる">
          ×
        </button>
      </div>
      <p className="muted">
        原稿順に通読します。編集は元の文書を開くため、文書ごとの保存とUndoを保ちます。
      </p>
      {loading && <p>保存済み原稿の順序を確認中…</p>}
      {error && <p role="alert">{error}</p>}
      {segments > 1 && (
        <nav aria-label="通し原稿の区間">
          <button
            disabled={!segment}
            onClick={() => {
              setSegment((v) => v - 1);
              scroll.current?.scrollTo(0, 0);
            }}
          >
            前の区間
          </button>
          <span>
            {" "}
            {segment + 1}/{segments}{" "}
          </span>
          <button
            disabled={segment + 1 >= segments}
            onClick={() => {
              setSegment((v) => v + 1);
              scroll.current?.scrollTo(0, 0);
            }}
          >
            次の区間
          </button>
        </nav>
      )}
      <div className="continuous-scroll" ref={scroll}>
        <div style={{ height: virtual.getTotalSize(), position: "relative" }}>
          {virtual.getVirtualItems().map((item) => {
            const row = pageRows[item.index];
            return (
              <div
                key={item.key}
                data-index={item.index}
                ref={virtual.measureElement}
                style={{
                  position: "absolute",
                  top: 0,
                  left: 0,
                  width: "100%",
                  transform: `translateY(${item.start}px)`,
                }}
              >
                <ReadChunk
                  key={`${row.node_id}:${row.revision}:${row.start}`}
                  projectId={p.projectId}
                  row={row}
                  cache={cache.current}
                  gate={gate}
                  open={p.open}
                />
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
function ReadChunk(p: {
  projectId: string;
  row: Row;
  cache: TextCache;
  gate: BoundedGate;
  open: (id: string) => void;
}) {
  const key = `${p.row.node_id}:${p.row.revision}:${p.row.start}`,
    [content, setContent] = useState(p.cache.get(key)),
    [error, setError] = useState("");
  useEffect(() => {
    let alive = true;
    const controller = new AbortController();
    const cached = p.cache.get(key);
    if (cached !== undefined) {
      setContent(cached);
      return;
    }
    void (async () => {
      const release = await p.gate.acquire(controller.signal);
      try {
        if (controller.signal.aborted) throw new Error("CANCELLED");
        return await window.novel.call("document.read_range", {
          project_id: p.projectId,
          node_id: p.row.node_id,
          revision: p.row.revision,
          start: p.row.start,
          end: p.row.end,
        });
      } finally {
        release();
      }
    })()
      .then((doc) => {
        if (!alive) return;
        p.cache.set(key, doc.content);
        setContent(doc.content);
      })
      .catch((e) => {
        if (alive && !controller.signal.aborted) setError(e.message);
      });
    return () => {
      alive = false;
      controller.abort();
    };
  }, [key, p.projectId]);
  return (
    <article className="continuous-chunk">
      {p.row.start === 0 && <h2>{p.row.title}</h2>}
      <button onClick={() => p.open(p.row.node_id)}>元の文書を編集</button>
      {error ? (
        <p role="alert">{error}</p>
      ) : (
        <pre>{content ?? "読み込み中…"}</pre>
      )}
    </article>
  );
}
