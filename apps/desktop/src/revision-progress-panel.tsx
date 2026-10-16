import { GuideButton } from "./guide-button";
import React, { useEffect, useRef, useState } from "react";

export function RevisionProgressPanel(p: {
  projectId: string;
  nodes: { id: string; title: string }[];
}) {
  const [snapshot, setSnapshot] = useState<any>(),
    [days, setDays] = useState<any[]>([]);
  const [condition, setCondition] = useState(""),
    [met, setMet] = useState(false);
  const [resolved, setResolved] = useState<string[]>([]),
    [held, setHeld] = useState<string[]>([]),
    [tasks, setTasks] = useState<string[]>([]);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const generation = useRef(0),
    scope = useRef(0),
    working = useRef(false),
    request = useRef<any>(undefined);
  const call = (method: string, params: any = {}) =>
    window.novel.call(method, { project_id: p.projectId, ...params });
  function invalidate() {
    request.current = undefined;
  }
  async function refresh() {
    const gen = ++generation.current;
    const [s, d] = await Promise.all([
      call("revision.progress.snapshot"),
      call("revision.progress.days"),
    ]);
    if (gen !== generation.current) return;
    setSnapshot(s);
    setDays(d);
    setResolved([]);
    setHeld([]);
    setTasks([]);
    invalidate();
  }
  useEffect(() => {
    const epoch = ++scope.current;
    setSnapshot(undefined);
    setDays([]);
    setCondition("");
    setMet(false);
    setError("");
    invalidate();
    void refresh().catch((e) => {
      if (epoch === scope.current) setError(e.message);
    });
    return () => {
      generation.current++;
      scope.current++;
    };
  }, [p.projectId]);
  async function work(action: () => Promise<void>) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError("");
    const epoch = scope.current;
    try {
      await action();
    } catch (e: any) {
      if (epoch === scope.current) setError(e.message);
    } finally {
      working.current = false;
      if (epoch === scope.current) setBusy(false);
    }
  }
  function label(id: string) {
    const a = snapshot?.labels.find((a: any) => a.id === id);
    return `${p.nodes.find((n) => n.id === a?.node_id)?.title || "文書"} · ${a?.note || id}`;
  }
  async function page(date: string, offset: number) {
    const gen = generation.current;
    const result = await call("revision.progress.days", {
      local_date: date,
      offset,
    });
    if (gen === generation.current && result[0])
      setDays((rows) =>
        rows.map((d) => (d.local_date === date ? result[0] : d)),
      );
  }
  return (
    <section aria-label="改稿の完了条件と進捗">
      <h3>改稿の完了条件と進捗</h3>
      <GuideButton guide="15-12" label="改稿記録の使い方" />
      <p>
        今日確認した解決済み注釈・残した保留・完了工程を選びます。日別で同じIDは1件として集計します。
      </p>
      {error && <p role="alert">{error}</p>}
      <fieldset disabled={busy}>
        <button onClick={() => void work(refresh)}>
          注釈・工程と改稿記録を再読込
        </button>
        <fieldset disabled={!snapshot}>
          <label>
            今回の改稿の完了条件
            <textarea
              value={condition}
              maxLength={8192}
              onChange={(e) => {
                setCondition(e.target.value);
                invalidate();
              }}
            />
          </label>
          <label>
            <input
              type="checkbox"
              checked={met}
              onChange={(e) => {
                setMet(e.target.checked);
                invalidate();
              }}
            />
            この条件を満たしたことを確認した
          </label>
          <label>
            確認した解決済み注釈（最大128件）
            <select
              multiple
              value={resolved}
              onChange={(e) => {
                setResolved(
                  Array.from(e.target.selectedOptions, (o) => o.value),
                );
                invalidate();
              }}
            >
              {snapshot?.resolved.map((id: string) => (
                <option key={id} value={id}>
                  {label(id)}
                </option>
              ))}
            </select>
          </label>
          <label>
            残した保留（最大128件）
            <select
              multiple
              value={held}
              onChange={(e) => {
                setHeld(Array.from(e.target.selectedOptions, (o) => o.value));
                invalidate();
              }}
            >
              {snapshot?.held.map((id: string) => (
                <option key={id} value={id}>
                  {label(id)}
                </option>
              ))}
            </select>
          </label>
          <label>
            確認した完了工程（最大128件）
            <select
              multiple
              value={tasks}
              onChange={(e) => {
                setTasks(Array.from(e.target.selectedOptions, (o) => o.value));
                invalidate();
              }}
            >
              {snapshot?.done_tasks.map((t: any) => (
                <option key={t.id} value={t.id}>
                  {t.goal.slice(0, 200)}
                </option>
              ))}
            </select>
          </label>
          <p>
            現在の未解決・本文変更ありの注釈：{snapshot?.open ?? "未取得"}
            件。記録は注釈や工程の状態を変更しません。
          </p>
          <button
            disabled={
              !condition.trim() ||
              Math.max(resolved.length, held.length, tasks.length) > 128
            }
            onClick={() =>
              void work(async () => {
                const gen = generation.current;
                request.current ||= {
                  operation_id: crypto.randomUUID(),
                  annotations_revision: snapshot.annotations_revision,
                  tasks_digest: snapshot.tasks_digest,
                  condition,
                  condition_met: met,
                  resolved_ids: resolved,
                  held_ids: held,
                  task_ids: tasks,
                };
                await call("revision.progress.record", request.current);
                if (gen !== generation.current) return;
                setCondition("");
                setMet(false);
                await refresh();
              })
            }
          >
            今日の改稿記録として保存
          </button>
        </fieldset>
      </fieldset>
      <ol>
        {days.map((day) => (
          <li className="writing-card" key={day.local_date}>
            <time>{day.local_date}</time>
            <p>
              確認した解決 {day.resolved_count}件 · 保留 {day.held_count}件 ·
              完了工程 {day.task_count}件
            </p>
            {day.records.map((r: any) => (
              <p key={r.id}>
                {r.condition_met ? "確認済み" : "継続中"}：{r.condition}{" "}
                <small>（{r.timezone}）</small>
              </p>
            ))}
            <p>
              {day.offset + 1}–{Math.min(day.offset + 20, day.record_total)} /{" "}
              {day.record_total}件
            </p>
            <button
              disabled={busy || !day.offset}
              onClick={() =>
                void work(() =>
                  page(day.local_date, Math.max(0, day.offset - 20)),
                )
              }
            >
              この日の前ページ
            </button>
            <button
              disabled={busy || day.offset + 20 >= day.record_total}
              onClick={() =>
                void work(() => page(day.local_date, day.offset + 20))
              }
            >
              この日の次ページ
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}
