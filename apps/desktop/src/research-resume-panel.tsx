import React, { useEffect, useRef, useState } from "react";

type Row = {
  id: string;
  source_id: string;
  task_id: string | null;
  title: string;
  url: string;
  status: "paused" | "done";
  source_current: boolean;
};
export function ResearchResumePanel(p: { projectId: string; taskId?: string }) {
  const [quote, setQuote] = useState<{
    id: string;
    text: string;
    hash: string;
  }>();
  const [snapshot, setSnapshot] = useState<{
      revision: string;
      items: Row[];
    }>(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [showDone, setShowDone] = useState(false),
    [offset, setOffset] = useState(0);
  const request = useRef(0),
    scope = useRef(0),
    working = useRef(false);
  async function refresh() {
    const generation = ++request.current;
    const result = await window.novel.call("research.resume.list", {
      project_id: p.projectId,
      ...(p.taskId ? { task_id: p.taskId } : {}),
    });
    if (generation === request.current) {
      setSnapshot(result);
      setQuote((current) =>
        current &&
        result.items.some(
          (row: Row) => row.id === current.id && row.source_current,
        )
          ? current
          : undefined,
      );
    }
  }
  useEffect(() => {
    const epoch = ++scope.current;
    setSnapshot(undefined);
    setQuote(undefined);
    setOffset(0);
    setError("");
    const update = () =>
      void refresh().catch((e) => {
        if (epoch === scope.current) setError(e.message);
      });
    update();
    const off = window.novel.onEvent(({ event, data }) => {
      if (
        ["research.resume.changed", "research.changed"].includes(event) &&
        data.project_id === p.projectId
      )
        update();
    });
    return () => {
      scope.current++;
      request.current++;
      off();
    };
  }, [p.projectId, p.taskId]);
  async function work(action: () => Promise<void>) {
    if (working.current) return;
    working.current = true;
    const epoch = scope.current;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (e: any) {
      if (epoch === scope.current) setError(e.message);
    } finally {
      working.current = false;
      if (epoch === scope.current) setBusy(false);
    }
  }
  const items =
    snapshot?.items.filter((i) => showDone || i.status !== "done") ?? [];
  const start = Math.min(
    offset,
    Math.max(0, Math.floor((items.length - 1) / 16) * 16),
  );
  return (
    <section aria-label="取材の再開票">
      <h4>取材の再開票</h4>
      <p>
        保存した引用とURLから取材へ戻れます。Webページは現在の内容を開きます。保存済みの引用は資料に残り、AIの実行・原稿への適用は自動再開しません。
      </p>
      {error && <p role="alert">{error}</p>}
      <label>
        <input
          type="checkbox"
          checked={showDone}
          onChange={(e) => {
            setShowDone(e.target.checked);
            setOffset(0);
          }}
        />
        確認済みも表示
      </label>
      <button disabled={busy} onClick={() => void work(refresh)}>
        再開票を再読込
      </button>
      {snapshot && !items.length && <p>保存した取材の再開票はありません。</p>}
      {items.slice(start, start + 16).map((row) => (
        <article key={row.id} className="writing-card">
          <strong>{row.title}</strong>
          <p>{row.url}</p>
          <small>
            引用ID {row.source_id.slice(0, 8)}
            {row.task_id
              ? ` · 工程 ${row.task_id.slice(0, 8)}`
              : " · 作品の取材"}
          </small>
          {!row.source_current && (
            <p>引用が変更・削除されています。資料一覧で確認してください。</p>
          )}
          <button
            disabled={busy || !row.source_current}
            onClick={() =>
              void work(async () => {
                const epoch = scope.current;
                const saved = await window.novel.call("research.resume.get", {
                  project_id: p.projectId,
                  id: row.id,
                });
                if (epoch === scope.current)
                  setQuote({
                    id: row.id,
                    text: saved.source.quote,
                    hash: saved.source.content_hash,
                  });
              })
            }
          >
            保存した引用を確認
          </button>
          {quote?.id === row.id && (
            <div>
              <blockquote style={{ whiteSpace: "pre-wrap" }}>
                {quote.text}
              </blockquote>
              <small>保存した引用の版 {quote.hash.slice(0, 12)}</small>
            </div>
          )}
          <button
            disabled={busy || !row.source_current}
            onClick={() =>
              void work(async () => {
                await window.novel.system("research.resume.open", {
                  project_id: p.projectId,
                  id: row.id,
                });
              })
            }
          >
            資料を開いて取材を再開
          </button>
          <button
            disabled={busy || !snapshot}
            onClick={() =>
              void work(async () => {
                await window.novel.call("research.resume.finish", {
                  project_id: p.projectId,
                  id: row.id,
                  revision: snapshot!.revision,
                  completed: row.status !== "done",
                });
                await refresh();
              })
            }
          >
            {row.status === "done"
              ? "再開待ちに戻す"
              : "この取材を確認済みにする"}
          </button>
        </article>
      ))}
      {items.length > 16 && (
        <nav aria-label="取材再開票のページ">
          <button disabled={start === 0} onClick={() => setOffset(start - 16)}>
            前の再開票
          </button>
          <span>
            {start + 1}–{Math.min(start + 16, items.length)}/{items.length}
          </span>
          <button
            disabled={start + 16 >= items.length}
            onClick={() => setOffset(start + 16)}
          >
            次の再開票
          </button>
        </nav>
      )}
    </section>
  );
}
