import { GuideButton } from "./guide-button";
import React, { useEffect, useRef, useState } from "react";

const emptyChecks = () => ({
  drafts: false,
  revisions: false,
  questions: false,
  proposals: false,
});
const stateNames: Record<string, string> = {
  unchanged: "記録時と同じ",
  changed: "変更あり",
  unavailable: "未確認",
  same: "記録時と同じ",
  not_pending: "現在の未適用一覧にはありません",
};
export function MemoryResumePanel(p: {
  locked: boolean;
  drafts: () => Promise<void>;
  task: (stage: any) => Promise<void>;
  proposals: (ids: string[]) => Promise<void>;
}) {
  const [snapshot, setSnapshot] = useState<any>(),
    [comparison, setComparison] = useState<any>(),
    [checks, setChecks] = useState(emptyChecks),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const epoch = useRef(0),
    working = useRef(false);
  async function refresh() {
    const generation = ++epoch.current;
    const result = await window.novel.system("memory.resume.status");
    if (generation !== epoch.current) return;
    setSnapshot(result);
    setComparison(undefined);
    setChecks(emptyChecks());
  }
  useEffect(() => {
    let alive = true;
    const update = () =>
      void refresh().catch((e) => {
        if (alive) setError(e.message);
      });
    update();
    const off = window.novel.onEvent(({ event }) => {
      if (event === "memory-resume.changed") update();
    });
    return () => {
      alive = false;
      epoch.current++;
      off();
    };
  }, []);
  async function work(action: () => Promise<void>) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (e: any) {
      setError(e.message);
    } finally {
      working.current = false;
      setBusy(false);
    }
  }
  const pending = snapshot?.items.filter((row: any) => !row.acknowledged) ?? [];
  if (!pending.length && !snapshot?.failed && !error) return null;
  const ticket = comparison?.ticket;
  return (
    <section className="recovery-notice memory-resume-notice" aria-label="メモリ保護からの作業再開">
      <h3>メモリ保護からの作業再開</h3>
      <GuideButton guide="18-09" label="作業再開の確認方法" />
      <p>
        未保存原稿、保存済み版、工程と質問、未適用提案の順に確認してください。復旧用原稿の適用・提案の採用・AIの実行は自動再開しません。
      </p>
      {error && <p role="alert">{error}</p>}
      {snapshot?.failed && (
        <p role="alert">
          再開票の保存を確認できませんでした。画面の本文を保持し、復旧用原稿と工程を個別に確認してください。
        </p>
      )}
      {(snapshot?.failed || error) && (
        <button disabled={busy || p.locked} onClick={() => void work(p.drafts)}>
          退避記録を個別に確認
        </button>
      )}
      {pending.map((row: any) => (
        <button
          key={row.id}
          disabled={busy || p.locked}
          onClick={() =>
            void work(async () => {
              const result = await window.novel.call("memory.resume.inspect", {
                id: row.id,
              });
              setComparison(result);
              setChecks(emptyChecks());
            })
          }
        >
          {new Date(row.time).toLocaleString("ja-JP")}の中断を照合
        </button>
      ))}
      <button disabled={busy} onClick={() => void work(refresh)}>
        再開票を再読込
      </button>
      {ticket && (
        <div>
          {ticket.partial && (
            <p role="alert">
              一部の退避は未確認です。IME未確定・競合・容量制限・通信失敗の可能性があるため、画面の本文と復旧用原稿を比較してください。
            </p>
          )}
          {!!ticket.omitted && (
            <p>{ticket.omitted}件は一度の退避対象上限のため未確認です。</p>
          )}
          <ol>
            <li>
              未保存原稿の退避
              <ul>
                {ticket.drafts.map((d: any) => (
                  <li key={d.project_id + ":" + d.node_id}>
                    原稿 {d.node_id.slice(0, 8)} ·{" "}
                    {d.verified ? "退避を照合済み" : "退避は未確認"} ·
                    現在の復旧用原稿: {stateNames[d.recovery_state]}
                  </li>
                ))}
              </ul>
              <button
                disabled={busy || p.locked}
                onClick={() => void work(p.drafts)}
              >
                復旧用原稿を比較
              </button>
            </li>
            <li>
              保存済み原稿の版
              <ul>
                {ticket.drafts.map((d: any) => (
                  <li key={d.project_id + ":" + d.node_id}>
                    原稿 {d.node_id.slice(0, 8)}: {stateNames[d.disk_state]}
                  </li>
                ))}
              </ul>
            </li>
            <li>
              工程・質問・会話チェックポイント
              {ticket.stage ? (
                <div>
                  <p>
                    工程: {stateNames[ticket.stage.task_state] ?? "未指定"} ·
                    会話の保存版:{" "}
                    {ticket.stage.checkpoint_revision === ""
                      ? "保存済みチェックポイントなし"
                      : (stateNames[ticket.stage.checkpoint_state] ?? "未確認")}
                    {ticket.stage.question_id ? " · 未回答質問の記録あり" : ""}
                  </p>
                  {ticket.stage.task_id && (
                    <button
                      disabled={busy || p.locked}
                      onClick={() => void work(() => p.task(ticket.stage))}
                    >
                      工程と質問を確認
                    </button>
                  )}
                </div>
              ) : (
                <p>中断時に実行中のAI工程は記録されていません。</p>
              )}
            </li>
            <li>
              未適用提案
              <ul>
                {ticket.proposals.map((proposal: any) => (
                  <li key={proposal.id}>
                    {proposal.id.slice(0, 8)}:{" "}
                    {stateNames[proposal.pending_state]}
                    {" · 原稿: "}
                    {stateNames[proposal.source_state]}
                  </li>
                ))}
              </ul>
              {!!ticket.proposals.length && (
                <button
                  disabled={busy || p.locked}
                  onClick={() =>
                    void work(() =>
                      p.proposals(ticket.proposals.map((v: any) => v.id)),
                    )
                  }
                >
                  未適用提案の比較へ
                </button>
              )}
            </li>
          </ol>
          {(
            [
              ["drafts", "未保存原稿を確認した"],
              ["revisions", "保存済み版の違いを確認した"],
              ["questions", "工程と質問を確認した"],
              ["proposals", "未適用提案を確認した"],
            ] as const
          ).map(([key, label]) => (
            <label key={key}>
              <input
                type="checkbox"
                checked={checks[key]}
                onChange={(e) =>
                  setChecks((current) => ({
                    ...current,
                    [key]: e.target.checked,
                  }))
                }
              />
              {label}
            </label>
          ))}
          <button
            disabled={busy || p.locked || !Object.values(checks).every(Boolean)}
            onClick={() =>
              void work(async () => {
                await window.novel.call("memory.resume.acknowledge", {
                  id: ticket.id,
                  revision: comparison.revision,
                  checks,
                });
                await refresh();
              })
            }
          >
            4項目を確認して再開票を閉じる
          </button>
        </div>
      )}
    </section>
  );
}
