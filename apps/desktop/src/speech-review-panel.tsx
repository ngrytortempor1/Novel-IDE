import { GuideButton } from "./guide-button";
import React, { useEffect, useRef, useState } from "react";

export function SpeechReviewPanel(p: {
  projectId: string;
  state: any;
  open: (id: string) => void;
  openTask: (id: string) => Promise<void>;
}) {
  const [marks, setMarks] = useState<any[]>([]),
    [selected, setSelected] = useState<string[]>([]);
  const [confirmations, setConfirmations] = useState<any>(),
    [error, setError] = useState("");
  const [busy, setBusy] = useState(false),
    [notice, setNotice] = useState("");
  const scope = useRef(0),
    loads = useRef(0),
    working = useRef(false),
    markRequest = useRef<any>(undefined),
    taskRequest = useRef<any>(undefined);
  const call = (method: string, params: any = {}) =>
    window.novel.call(method, { project_id: p.projectId, ...params });
  async function refresh(offset = 0) {
    const gen = ++loads.current;
    const [a, c] = await Promise.all([
      call("annotations.list"),
      call("speech.confirmation.list", { offset }),
    ]);
    if (gen !== loads.current) return;
    setMarks(
      a.data.items.filter(
        (a: any) => a.note.startsWith("音声確認：") && a.status !== "resolved",
      ),
    );
    setConfirmations(c);
  }
  useEffect(() => {
    const epoch = ++scope.current;
    setMarks([]);
    setSelected([]);
    setConfirmations(undefined);
    setError("");
    setNotice("");
    markRequest.current = undefined;
    taskRequest.current = undefined;
    void refresh().catch((e) => {
      if (epoch === scope.current) setError(e.message);
    });
    const off = window.novel.onEvent(({ event, data }) => {
      if (
        data.project_id === p.projectId &&
        [
          "speech.marked",
          "annotations.changed",
          "speech.confirmation.changed",
          "speech.dictionary.changed",
          "document.saved",
          "dependencies.changed",
        ].includes(event)
      )
        void refresh().catch((e) => {
          if (epoch === scope.current) setError(e.message);
        });
    });
    return () => {
      scope.current++;
      loads.current++;
      off();
    };
  }, [p.projectId]);
  async function work(action: () => Promise<void>) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError("");
    setNotice("");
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
  return (
    <section aria-label="音声確認と修正キュー">
      <h3>音声確認と修正キュー</h3>
      <GuideButton guide="23-16" label="確認印と音声確認の使い方" />
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      <fieldset disabled={busy}>
        <button
          disabled={
            !p.state?.playing ||
            !p.state?.node_id ||
            p.state?.source?.kind === "milestone" ||
            p.state?.project_id !== p.projectId
          }
          onClick={() =>
            void work(async () => {
              markRequest.current ||= {
                project_id: p.projectId,
                generation: p.state.generation,
                mark_id: crypto.randomUUID(),
              };
              const epoch = scope.current;
              await window.novel.system("speech.mark", markRequest.current);
              if (epoch !== scope.current) return;
              markRequest.current = undefined;
              setNotice(
                "再生位置の原文に確認印を保存しました。停止後に修正キューを確認できます。",
              );
              await refresh();
            })
          }
        >
          いま聞こえた箇所に確認印
        </button>
        {markRequest.current && (
          <button
            onClick={() => {
              markRequest.current = undefined;
              setNotice("次の確認印は現在の再生位置に付けます。");
            }}
          >
            前の保存要求を閉じて新しい位置へ
          </button>
        )}
        {!p.state?.playing && (
          <>
            <label>
              修正を検討する確認印（最大32件）
              <select
                multiple
                value={selected}
                onChange={(e) => {
                  setSelected(
                    Array.from(e.target.selectedOptions, (o) => o.value),
                  );
                  taskRequest.current = undefined;
                }}
              >
                {marks.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.exact.slice(0, 80)} ·{" "}
                    {a.status === "needs_review"
                      ? "位置の再確認"
                      : a.status === "updated"
                        ? "本文変更あり"
                        : "未確認"}
                  </option>
                ))}
              </select>
            </label>
            {marks.slice(0, 50).map((a) => (
              <article key={a.id} className="writing-card">
                <blockquote>{a.exact}</blockquote>
                <small>
                  本文版 {a.body_revision} · 位置 {a.start}–{a.end}
                  （コードポイント）
                </small>
                <button onClick={() => p.open(a.node_id)}>
                  原稿と注釈を確認
                </button>
              </article>
            ))}
            {marks.length > 50 && (
              <p>表示は先頭50件です。上の一覧から全件を選べます。</p>
            )}
            <button
              disabled={!selected.length || selected.length > 32}
              onClick={() =>
                void work(async () => {
                  const epoch = scope.current;
                  if (!taskRequest.current) {
                    const rows = marks.filter((a) => selected.includes(a.id));
                    if (rows.length !== selected.length)
                      throw Error("確認印を再読込してください");
                    taskRequest.current = {
                      task_id: crypto.randomUUID(),
                      scope: [...new Set(rows.map((a) => a.node_id))],
                      goal: `音声確認印を点検して修正の要否を決める。注釈ID：${selected.join("、")}`,
                      steps: [
                        "元の引用と現在版を照合",
                        "修正または保留を判断",
                        "著者が注釈と本文を再確認",
                      ],
                    };
                  }
                  const request = taskRequest.current;
                  let result = await call("writing_task.get", {
                    task_id: request.task_id,
                  });
                  if (epoch !== scope.current) return;
                  if (!result.data)
                    result = await call("writing_task.plan", request);
                  else if (
                    result.data.goal !== request.goal ||
                    result.data.scope.join("\n") !== request.scope.join("\n")
                  )
                    throw Error(
                      "CONFLICT: 確認工程IDが別の内容に使われています",
                    );
                  if (epoch !== scope.current) return;
                  taskRequest.current = undefined;
                  setSelected([]);
                  await p.openTask(result.data.id);
                })
              }
            >
              選んだ確認印の改稿工程を作る
            </button>
          </>
        )}
        <h4>全文再生した版の著者確認</h4>
        <p>
          段落を飛ばさず最後まで再生した版を、著者が確認済みにできます。本文や辞書が変わった場合は再確認になります。
        </p>
        {p.state?.completions
          ?.filter((t: any) => t.project_id === p.projectId)
          .map((t: any) => (
            <section key={t.ticket_id}>
              <p>
                文書 {t.node_id} · 本文版 {t.body_revision}
              </p>
              <button
                onClick={() =>
                  void work(async () => {
                    const epoch = scope.current;
                    await window.novel.system("speech.confirm", {
                      project_id: p.projectId,
                      ticket_id: t.ticket_id,
                    });
                    if (epoch !== scope.current) return;
                    setNotice(
                      "この本文版と発音辞書版の音声確認を記録しました。",
                    );
                    await refresh();
                  })
                }
              >
                この版を音声確認済みにする
              </button>
            </section>
          ))}
        {confirmations?.items.map((r: any) => (
          <section key={r.node_id} className="writing-card">
            <button
              disabled={r.state === "missing"}
              onClick={() => p.open(r.node_id)}
            >
              {r.title}
            </button>
            <p>
              {
                (
                  {
                    confirmed: "確認済み",
                    body_changed: "本文変更・再確認",
                    dictionary_changed: "辞書変更・再確認",
                    missing: "文書なし・再確認",
                  } as Record<string, string>
                )[r.state]
              }
            </p>
            <small>
              確認した本文版 {r.body_revision} ·{" "}
              {new Date(r.confirmed_at).toLocaleString("ja-JP")}
            </small>
          </section>
        ))}
        <button
          disabled={!confirmations?.offset}
          onClick={() =>
            void work(() => refresh(Math.max(0, confirmations.offset - 50)))
          }
        >
          確認版の前ページ
        </button>
        <button
          disabled={confirmations?.next_offset == null}
          onClick={() => void work(() => refresh(confirmations.next_offset))}
        >
          確認版の次ページ
        </button>
      </fieldset>
    </section>
  );
}
