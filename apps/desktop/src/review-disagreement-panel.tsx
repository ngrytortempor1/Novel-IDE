import { GuideButton } from "./guide-button";
import React, { useEffect, useRef, useState } from "react";

export function ReviewDisagreementPanel(p: {
  projectId: string;
  review: any;
  current?: { id: string; pid: string };
  save: () => Promise<boolean>;
  inspect: (source: any) => Promise<void>;
}) {
  const [first, setFirst] = useState(""),
    [second, setSecond] = useState("");
  const [decisions, setDecisions] = useState(["hold", "hold"]),
    [reason, setReason] = useState("");
  const [prepared, setPrepared] = useState<any>(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [created, setCreated] = useState(false);
  const scope = useRef(0),
    working = useRef(false),
    request = useRef<any>(undefined);
  const rows = p.review.results.flatMap((r: any) =>
    r.artifact_id && !r.failed && !r.cancelled && !r.waiting
      ? r.findings.map((f: any) => ({
          key: `${r.run_id}:${f.id}`,
          run: r,
          finding: f,
        }))
      : [],
  );
  const call = (method: string, params: any) =>
    window.novel.call(method, { project_id: p.projectId, ...params });
  function invalidate() {
    setPrepared(undefined);
    request.current = undefined;
    setCreated(false);
  }
  useEffect(() => {
    scope.current++;
    invalidate();
    setFirst("");
    setSecond("");
    setReason("");
    setError("");
    setBusy(false);
    return () => {
      scope.current++;
    };
  }, [p.projectId, p.review.id, p.current?.id]);
  useEffect(
    () =>
      window.novel.onEvent(({ event, data }) => {
        if (
          data.project_id === p.projectId &&
          [
            "document.saved",
            "project.changed",
            "dependencies.changed",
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
  if (rows.length < 2) return null;
  return (
    <section className="writing-card" aria-label="指摘の割れを比較する机">
      <h4>指摘の割れを比較する机</h4>
      <GuideButton guide="20-10" label="指摘比較の使い方" />
      <p>相反すると考える2件を選び、同じ原文と並べて判断します。</p>
      {error && <p role="alert">{error}</p>}
      {created && (
        <p role="status">
          採否理由を執筆記憶の候補に保存しました。「執筆管理 →
          執筆記憶」で確認・確定できます。
        </p>
      )}
      <fieldset disabled={busy || p.review.busy}>
        {[first, second].map((selected, index) => (
          <div key={index}>
            <label>
              指摘 {index + 1}
              <select
                value={selected}
                onChange={(e) => {
                  (index === 0 ? setFirst : setSecond)(e.target.value);
                  invalidate();
                }}
              >
                <option value="">選んでください</option>
                {rows.map((row: any) => (
                  <option key={row.key} value={row.key}>
                    {
                      (
                        {
                          orthography: "表記・文体",
                          perspective: "人物の知識・視点",
                          causality: "時間・因果",
                        } as Record<string, string>
                      )[row.run.pass]
                    }{" "}
                    · {row.finding.claim.slice(0, 120)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              著者の判断
              <select
                value={decisions[index]}
                onChange={(e) => {
                  setDecisions(
                    decisions.map((v, i) => (i === index ? e.target.value : v)),
                  );
                  invalidate();
                }}
              >
                <option value="hold">保留</option>
                <option value="adopt">採用</option>
                <option value="reject">却下</option>
              </select>
            </label>
          </div>
        ))}
        <label>
          採否理由
          <textarea
            maxLength={2048}
            value={reason}
            onChange={(e) => {
              setReason(e.target.value);
              invalidate();
            }}
          />
        </label>
        <button
          disabled={
            !first ||
            !second ||
            first === second ||
            !reason.trim() ||
            !p.current ||
            p.current.pid !== p.projectId
          }
          onClick={() =>
            void work(async () => {
              invalidate();
              const epoch = scope.current;
              const selected = [first, second].map((key) =>
                rows.find((r: any) => r.key === key),
              );
              if (
                selected.some((r) => !r) ||
                selected[0].run.run_id === selected[1].run.run_id
              )
                throw Error("異なる実行のレビューを選んでください");
              if (!(await p.save()))
                throw Error("原稿の保存を確認してください");
              if (epoch !== scope.current) return;
              const doc = await call("document.read", {
                node_id: p.current!.id,
              });
              if (epoch !== scope.current) return;
              const params = {
                node_id: p.current!.id,
                body_revision: doc.revision,
                reason,
                findings: selected.map((r, index) => ({
                  task_id: r.run.task_id,
                  artifact_id: r.run.artifact_id,
                  run_id: r.run.run_id,
                  finding_id: r.finding.id,
                  decision: decisions[index],
                })),
              };
              const result = await call(
                "revision.disagreement.preview",
                params,
              );
              if (epoch !== scope.current) return;
              request.current = {
                ...params,
                memory_id: crypto.randomUUID(),
                preview_digest: result.digest,
              };
              setPrepared(result.data);
            })
          }
        >
          原文と指摘を並べて確認
        </button>
        {prepared && (
          <>
            <p>
              本文版：<code>{prepared.body_revision}</code> · 位置{" "}
              {prepared.start}–{prepared.end}（コードポイント）
            </p>
            <blockquote>{prepared.exact}</blockquote>
            {prepared.excerpt_only && (
              <p>共通範囲の冒頭8192文字を表示しています。</p>
            )}
            <button
              onClick={() =>
                void work(() =>
                  p.inspect({
                    node_id: prepared.node_id,
                    revision: prepared.body_revision,
                    start: prepared.start,
                    end: prepared.end,
                  }),
                )
              }
            >
              現在の原文を読む
            </button>
            {prepared.comparisons.map((c: any) => (
              <article key={c.reference.finding_id}>
                <p>{c.claim}</p>
                <p>不確実性：{c.uncertainty || "記載なし"}</p>
                <p>助言：{c.suggested_action || "記載なし"}</p>
                <p>
                  著者の判断：
                  {
                    (
                      { adopt: "採用", reject: "却下", hold: "保留" } as Record<
                        string,
                        string
                      >
                    )[c.reference.decision]
                  }
                </p>
              </article>
            ))}
            <p>採否理由：{prepared.reason}</p>
            <button
              onClick={() =>
                void work(async () => {
                  const params = request.current;
                  if (!params) throw Error("指摘の比較を再確認してください");
                  const epoch = scope.current;
                  await call("revision.disagreement.propose", params);
                  if (epoch !== scope.current) return;
                  invalidate();
                  setCreated(true);
                })
              }
            >
              確認した判断を記憶候補にする
            </button>
          </>
        )}
      </fieldset>
    </section>
  );
}
