import { GuideButton } from "./guide-button";
import React, { useEffect, useRef, useState } from "react";

export function ReviewListeningPanel(p: {
  projectId: string;
  review: any;
  save: () => Promise<boolean>;
  openWriting: () => void;
}) {
  const [selected, setSelected] = useState<string[]>([]),
    [prepared, setPrepared] = useState<any>(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [saved, setSaved] = useState(false);
  const scope = useRef(0),
    working = useRef(false),
    request = useRef<any>(undefined);
  const rows: any[] = p.review.results.flatMap((r: any) =>
    r.artifact_id && !r.failed && !r.cancelled && !r.waiting
      ? r.findings
          .filter((f: any) => f.sources?.length)
          .map((f: any) => ({ key: `${r.run_id}:${f.id}`, run: r, finding: f }))
      : [],
  );
  const call = (method: string, params: any) =>
    window.novel.call(method, { project_id: p.projectId, ...params });
  function invalidate() {
    setPrepared(undefined);
    request.current = undefined;
    setSaved(false);
  }
  useEffect(() => {
    scope.current++;
    setSelected([]);
    invalidate();
    setError("");
    return () => {
      scope.current++;
    };
  }, [p.projectId, p.review.id]);
  useEffect(
    () =>
      window.novel.onEvent(({ event, data }) => {
        if (
          data.project_id === p.projectId &&
          [
            "document.saved",
            "dependencies.changed",
            "project.changed",
            "speech.dictionary.changed",
          ].includes(event)
        )
          invalidate();
      }),
    [p.projectId],
  );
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
  if (!rows.length) return null;
  return (
    <section className="writing-card" aria-label="レビュー候補の聴読待ち">
      <h4>レビュー候補を耳で確認</h4>
      <GuideButton guide="20-12" label="レビュー聴読の使い方" />
      <p>
        長文や繰返しなど、聞いて確かめたい指摘を選びます。本文を修正するかどうかは著者が判断します。
      </p>
      {error && <p role="alert">{error}</p>}
      <fieldset disabled={busy || p.review.busy}>
        <label>
          指摘を選択（最大16件）
          <select
            multiple
            value={selected}
            onChange={(e) => {
              setSelected(Array.from(e.target.selectedOptions, (o) => o.value));
              invalidate();
            }}
          >
            {rows.map((row) => (
              <option key={row.key} value={row.key}>
                {row.finding.claim.slice(0, 120)}
              </option>
            ))}
          </select>
        </label>
        <button
          disabled={!selected.length || selected.length > 16}
          onClick={() =>
            void work(async () => {
              invalidate();
              const epoch = scope.current;
              if (!(await p.save()))
                throw Error("原稿の保存を確認してください");
              if (epoch !== scope.current) return;
              const references = selected.map((key) => {
                const row = rows.find((r) => r.key === key);
                if (!row) throw Error("レビュー結果が変わりました");
                return {
                  task_id: row.run.task_id,
                  artifact_id: row.run.artifact_id,
                  run_id: row.run.run_id,
                  finding_id: row.finding.id,
                };
              });
              const params = {
                kind: "review",
                title: "レビュー候補の聴読",
                rate: 0,
                findings: references,
              };
              const result = await call("speech.course.preview", params);
              if (epoch !== scope.current) return;
              request.current = {
                ...params,
                course_id: crypto.randomUUID(),
                preview_digest: result.digest,
              };
              setPrepared(result.data);
            })
          }
        >
          原文付きの聴読順を確認
        </button>
        {prepared && (
          <>
            <ol>
              {prepared.items.map((row: any, index: number) => (
                <li key={index}>
                  {row.title} · {row.label} · {row.start}–{row.end}
                  （コードポイント）
                  <blockquote>
                    {row.excerpt}
                    {row.excerpt_only ? "…" : ""}
                  </blockquote>
                </li>
              ))}
            </ol>
            <button
              onClick={() =>
                void work(async () => {
                  if (!request.current)
                    throw Error("聴読順を再確認してください");
                  const epoch = scope.current;
                  await call("speech.course.save", request.current);
                  if (epoch !== scope.current) return;
                  invalidate();
                  setSaved(true);
                })
              }
            >
              確認した順序を聴読コースに保存
            </button>
          </>
        )}
        {saved && (
          <p role="status">
            コースを保存しました。「執筆管理 → 日本語読み上げ →
            保存したコース」で再生できます。
            <button onClick={p.openWriting}>執筆管理を開く</button>
          </p>
        )}
      </fieldset>
    </section>
  );
}
