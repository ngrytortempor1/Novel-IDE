import React, { useEffect, useRef, useState } from "react";
import { GuideButton } from "./guide-button";
type Props = {
  projectId: string;
  nodes: { id: string; title: string }[];
  open: (id: string) => void;
};
export function TimelinePanel(p: Props) {
  const dragged = useRef<string | undefined>(undefined);
  const [data, setData] = useState<any>(),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [event, setEvent] = useState(""),
    [calendar, setCalendar] = useState("gregorian"),
    [start, setStart] = useState(""),
    [end, setEnd] = useState(""),
    [precision, setPrecision] = useState("day"),
    [after, setAfter] = useState<string[]>([]);
  const refresh = () =>
    window.novel
      .call("timeline.layout", { project_id: p.projectId })
      .then(setData);
  useEffect(() => {
    let alive = true;
    void window.novel
      .call("timeline.layout", { project_id: p.projectId })
      .then((d) => {
        if (alive) setData(d);
      })
      .catch((e) => {
        if (alive) setError(e.message);
      });
    const off = window.novel.onEvent(({ event, data }: any) => {
      if (
        ["research.changed", "project.changed"].includes(event) &&
        data.project_id === p.projectId
      )
        void refresh().catch((e) => setError(e.message));
    });
    return () => {
      alive = false;
      off();
    };
  }, [p.projectId]);
  const all = data?.narrative.map((r: any) => r.event) || [];
  function choose(id: string) {
    setEvent(id);
    const e = all.find((e: any) => e.id === id);
    setCalendar(e?.timeline_calendar || "gregorian");
    setStart(e?.timeline_start || "");
    setEnd(e?.timeline_end || "");
    setPrecision(e?.timeline_precision || "unknown");
    try {
      setAfter(JSON.parse(e?.timeline_after || "[]"));
    } catch {
      setAfter([]);
    }
  }
  return (
    <section aria-label="原稿順と作中時系列">
      <GuideButton guide="08-04" label="時系列を比べる使い方" />
      <p className="muted">
        原稿順と出来事の時点を別々に表示します。「十年前」などの自由な日付は、確定した時点へ置き換えません。
      </p>
      {error && <p role="alert">{error}</p>}
      <div className="timeline-axes">
        <section>
          <h3>原稿で見せる順</h3>
          <p className="muted">
            同じ階層の出来事をドラッグして原稿順を変更できます。作中の時点は変わりません。
          </p>
          <ol>
            {data?.narrative.map((r: any) => (
              <li
                key={r.event.id}
                draggable={!!r.event.node_id && !busy}
                onDragStart={() => {
                  dragged.current = r.event.node_id;
                }}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const source = dragged.current;
                  dragged.current = undefined;
                  if (
                    !source ||
                    !r.event.node_id ||
                    source === r.event.node_id ||
                    busy
                  )
                    return;
                  setBusy(true);
                  setError("");
                  void (async () => {
                    try {
                      const s = await window.novel.call("project.structure", {
                        project_id: p.projectId,
                      });
                      const a = s.nodes.find((n: any) => n.id === source),
                        b = s.nodes.find((n: any) => n.id === r.event.node_id);
                      if (!a || !b || a.parent !== b.parent)
                        throw new Error(
                          "同じ章・同じ階層の文書の間で並べ替えてください",
                        );
                      const ids = s.nodes
                        .filter((n: any) => n.parent === a.parent)
                        .sort((a: any, b: any) => a.order - b.order)
                        .map((n: any) => n.id);
                      ids.splice(ids.indexOf(source), 1);
                      ids.splice(ids.indexOf(b.id), 0, source);
                      await window.novel.call("node.reorder", {
                        project_id: p.projectId,
                        parent: a.parent,
                        revision: s._revision,
                        node_ids: ids,
                      });
                      await refresh();
                    } catch (e: any) {
                      setError(e.message);
                    } finally {
                      setBusy(false);
                    }
                  })();
                }}
              >
                <button
                  disabled={!r.event.node_id}
                  onClick={() => p.open(r.event.node_id)}
                >
                  {r.event.title || r.event.label || "出来事"}
                </button>
                <small>
                  {p.nodes.find((n) => n.id === r.event.node_id)?.title ||
                    "原稿未対応"}
                </small>
              </li>
            ))}
          </ol>
        </section>
        <section>
          <h3>作中で起きる順</h3>
          <ol>
            {data?.chronological.map((r: any) => (
              <li key={r.event.id} style={{ paddingLeft: r.lane * 12 }}>
                <button onClick={() => choose(r.event.id)}>
                  {r.event.title || r.event.label || "出来事"}
                </button>
                <small>
                  {r.calendar === "gregorian" ? "西暦" : r.calendar}：
                  {r.event.timeline_start}{" "}
                  {r.event.timeline_end ? "〜" + r.event.timeline_end : ""}（
                  {r.event.timeline_precision || "day"}）
                </small>
              </li>
            ))}
          </ol>
          <h4>時点未確定</h4>
          {data?.unknown.map((e: any) => (
            <button
              key={e.id}
              className="writing-result"
              onClick={() => choose(e.id)}
            >
              {e.title || e.label || "出来事"} · {e.date || "未定"}
            </button>
          ))}
        </section>
      </div>
      {!!data?.warnings.length && (
        <ul>
          {data.warnings.map((w: any, i: number) => (
            <li key={i}>{w.reason}</li>
          ))}
        </ul>
      )}
      <fieldset disabled={busy}>
        <label>
          出来事
          <select value={event} onChange={(e) => choose(e.target.value)}>
            <option value="">選んでください</option>
            {all.map((e: any) => (
              <option key={e.id} value={e.id}>
                {e.title || e.label || e.id}
              </option>
            ))}
          </select>
        </label>
        <label>
          暦
          <select
            value={calendar === "gregorian" ? "gregorian" : "custom"}
            onChange={(e) =>
              setCalendar(
                e.target.value === "gregorian"
                  ? "gregorian"
                  : "作品内の相対時点",
              )
            }
          >
            <option value="gregorian">西暦</option>
            <option value="custom">独自の暦・相対時点</option>
          </select>
        </label>
        {calendar !== "gregorian" && (
          <label>
            暦の名前
            <input
              value={calendar}
              maxLength={128}
              onChange={(e) => setCalendar(e.target.value)}
            />
          </label>
        )}
        <small>独自の暦や相対時点は名前を付け、整数で入力します。</small>
        <label>
          精度
          <select
            value={precision}
            onChange={(e) => setPrecision(e.target.value)}
          >
            <option value="day">日・確定した時点</option>
            <option value="month">月</option>
            <option value="year">年</option>
            <option value="unknown">未確定</option>
          </select>
        </label>
        <label>
          開始
          <input
            type={calendar === "gregorian" ? "date" : "number"}
            value={start}
            onChange={(e) => setStart(e.target.value)}
          />
        </label>
        <label>
          終了
          <input
            type={calendar === "gregorian" ? "date" : "number"}
            value={end}
            onChange={(e) => setEnd(e.target.value)}
          />
        </label>
        <label>
          先に起こる出来事
          <select
            multiple
            value={after}
            onChange={(e) =>
              setAfter([...e.target.selectedOptions].map((o) => o.value))
            }
          >
            {all
              .filter((e: any) => e.id !== event)
              .map((e: any) => (
                <option key={e.id} value={e.id}>
                  {e.title || e.label || e.id}
                </option>
              ))}
          </select>
        </label>
        <button
          disabled={!event}
          onClick={async () => {
            setBusy(true);
            setError("");
            try {
              await window.novel.call("timeline.update", {
                project_id: p.projectId,
                revision: data.revision,
                event_id: event,
                change: {
                  timeline_calendar: calendar,
                  timeline_precision: precision,
                  timeline_start: start,
                  timeline_end: end,
                  timeline_after: JSON.stringify(after),
                },
              });
              await refresh();
            } catch (e: any) {
              setError(e.message);
            } finally {
              setBusy(false);
            }
          }}
        >
          作中時点だけを保存
        </button>
      </fieldset>
    </section>
  );
}
