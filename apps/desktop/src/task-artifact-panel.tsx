import { GuideButton } from "./guide-button";
import React, { useEffect, useRef, useState } from "react";
import { ArtifactRetentionPanel } from "./artifact-retention-panel";
export function TaskArtifactPanel({
  projectId,
  task,
  inspect,
}: {
  projectId: string;
  task: any;
  inspect?: (source: any) => Promise<void>;
}) {
  const [handles, setHandles] = useState<any>(),
    [artifact, setArtifact] = useState<any>(),
    [page, setPage] = useState<any>(),
    [error, setError] = useState("");
  const params = {
    project_id: projectId,
    task_id: task.id,
    node_ids: task.scope,
  };
  const generation = useRef(0);
  useEffect(() => {
    generation.current++;
    let alive = true;
    setHandles(undefined);
    setArtifact(undefined);
    setPage(undefined);
    setError("");
    void window.novel
      .call("artifact.list", params)
      .then((s) => {
        if (alive) setHandles(s);
      })
      .catch((e) => {
        if (alive) setError(e.message);
      });
    return () => {
      alive = false;
      generation.current++;
    };
  }, [projectId, task.id, task.scope_fingerprint]);
  useEffect(
    () =>
      window.novel.onEvent(({ event, data }) => {
        if (event === "document.saved" && data.project_id === projectId) {
          generation.current++;
          setPage(undefined);
          setError(
            "原稿が保存されました。成果物を開き直して出典の版を再照合してください。",
          );
        }
      }),
    [projectId],
  );
  async function read(a: any, index: number) {
    const gen = ++generation.current;
    try {
      setError("");
      setPage(undefined);
      const result = await window.novel.call("artifact.read_page", {
        ...params,
        artifact_id: a.artifact_id,
        page: index,
      });
      if (gen === generation.current) setPage(result);
    } catch (e: any) {
      if (gen === generation.current) {
        setError(e.message);
        setPage(undefined);
      }
    }
  }
  async function afterCollection() {
    const gen = ++generation.current;
    setPage(undefined);
    setArtifact(undefined);
    const result = await window.novel.call("artifact.list", params);
    if (gen === generation.current) setHandles(result);
  }
  return (
    <section aria-label="保存した作業成果物">
      <h4>保存した作業成果物</h4>
      <GuideButton guide="21-05" label="作業成果物の確認方法" />
      {error && <p role="alert">{error}</p>}
      {handles?.items.map((h: any) => (
        <button
          key={h.artifact_id}
          onClick={() => {
            void (async () => {
              const gen = ++generation.current;
              try {
                const a = await window.novel.call("artifact.describe", {
                  ...params,
                  artifact_id: h.artifact_id,
                });
                if (gen !== generation.current) return;
                setArtifact(a);
                await read(a, 0);
              } catch (e: any) {
                if (gen === generation.current) setError(e.message);
              }
            })();
          }}
        >
          指摘・出典 {h.artifact_id.slice(0, 8)} ({h.page_count}ページ)
        </button>
      ))}
      {!!handles?.omitted && (
        <p>ほか{handles.omitted}件は一覧の容量のため省略</p>
      )}
      {artifact && (
        <ArtifactRetentionPanel
          key={artifact.artifact_id}
          projectId={projectId}
          artifactId={artifact.artifact_id}
          collected={afterCollection}
        />
      )}
      {page && (
        <>
          <p>
            現在の出典の版と許可範囲を照合済み。過去の根拠IDは新しい実行の変更権限にはなりません。
          </p>
          {page.items.map((item: any, i: number) => (
            <article key={i} className="writing-card">
              {item.kind === "evidence" ? (
                <p>
                  出典文書 {item.source.node_id.slice(0, 8)} ·{" "}
                  {item.source.start}–{item.source.end} · 版{" "}
                  {item.source.revision.slice(0, 8)}
                  {inspect && (
                    <button
                      onClick={() => {
                        const gen = generation.current;
                        void inspect(item.source).catch((e) => {
                          if (gen === generation.current) setError(e.message);
                        });
                      }}
                    >
                      原文のこの範囲を確認
                    </button>
                  )}
                </p>
              ) : (
                <p>{item.claim || item.uncertainty || item.suggested_action}</p>
              )}
            </article>
          ))}
          <button
            disabled={page.page === 0}
            onClick={() => void read(artifact, page.page - 1)}
          >
            前のページ
          </button>
          <span>
            {" "}
            {page.page + 1}/{artifact.page_count}{" "}
          </span>
          <button
            disabled={page.next_page === null}
            onClick={() => void read(artifact, page.next_page)}
          >
            次のページ
          </button>
        </>
      )}
    </section>
  );
}
