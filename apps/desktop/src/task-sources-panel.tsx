import { GuideButton } from "./guide-button";
import React, { useEffect, useRef, useState } from "react";

type Source = {
  source_id: string;
  source_revision: string;
  title: string;
  url: string;
  current?: boolean;
};
type Snapshot = {
  revision: string;
  task_revision: string;
  step_id: string;
  step_active: boolean;
  references: Source[];
};
type Task = {
  id: string;
  steps: { id: string; title: string; state: string }[];
};
function excerpt(text: string, position: number) {
  let start = Math.min(position, text.length);
  if (start > 0 && /[\uDC00-\uDFFF]/.test(text[start] ?? "")) start--;
  let end = Math.min(start + 4000, text.length);
  if (end < text.length && /[\uDC00-\uDFFF]/.test(text[end])) end--;
  return { start, end, text: text.slice(start, end) };
}

export function TaskSourcesPanel(p: {
  projectId: string;
  task: Task;
  taskRevision: string;
}) {
  const [stepId, setStepId] = useState(
    () =>
      p.task.steps.find((s) => ["running", "pending"].includes(s.state))?.id ??
      p.task.steps[0]?.id ??
      "",
  );
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [catalog, setCatalog] = useState<{
    items: Source[];
    total: number;
    offset: number;
    research_revision: string;
  }>();
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [preview, setPreview] = useState<{ id: string; text: string }>();
  const [position, setPosition] = useState(0);
  const [held, setHeld] = useState(false);
  const viewId = useRef<string | undefined>(undefined);
  const epoch = useRef(0),
    request = useRef(0),
    catalogRequest = useRef(0),
    working = useRef(false);
  const base = { project_id: p.projectId, task_id: p.task.id, step_id: stepId };
  const current = snapshot?.step_id === stepId ? snapshot : undefined;
  const page = preview ? excerpt(preview.text, position) : undefined;
  function closePreview() {
    const id = viewId.current;
    viewId.current = undefined;
    if (id)
      void window.novel
        .system("research.source.view.close", { view_id: id })
        .catch(() => {});
    setPreview(undefined);
  }
  async function refresh() {
    if (!stepId) return;
    const generation = ++request.current;
    const result = await window.novel.call("writing_task.sources.get", base);
    if (generation === request.current) setSnapshot(result);
  }
  async function search(offset = 0) {
    const generation = ++catalogRequest.current;
    const result = await window.novel.call("sources.catalog", {
      project_id: p.projectId,
      query,
      offset,
      limit: 16,
      ...(offset && catalog
        ? { research_revision: catalog.research_revision }
        : {}),
    });
    if (generation === catalogRequest.current) setCatalog(result);
  }
  useEffect(() => {
    if (!p.task.steps.some((s) => s.id === stepId))
      setStepId(p.task.steps[0]?.id ?? "");
  }, [p.taskRevision]);
  useEffect(() => {
    const scope = ++epoch.current;
    setSnapshot(undefined);
    closePreview();
    setPosition(0);
    setError("");
    void refresh().catch((e) => {
      if (scope === epoch.current) setError(e.message);
    });
    void window.novel
      .system("research.task_sources.status")
      .then(({ active }) => {
        if (scope === epoch.current)
          setHeld(
            !!active &&
              active.project_id === p.projectId &&
              active.task_id === p.task.id &&
              active.step_id === stepId &&
              active.verified,
          );
      })
      .catch(() => {});
    const off = window.novel.onEvent(({ event, data }) => {
      if (event === "bridge.reset") {
        closePreview();
        setHeld(false);
        return;
      }
      if (event === "task.sources.protection") {
        setHeld(
          data.project_id === p.projectId &&
            data.task_id === p.task.id &&
            data.step_id === stepId &&
            data.verified,
        );
        return;
      }
      if (data.project_id !== p.projectId) return;
      if (event === "task.sources.changed" && data.task_id === p.task.id) {
        void refresh().catch((e) => {
          if (scope === epoch.current) setError(e.message);
        });
      }
      if (["research.changed", "dependencies.changed"].includes(event)) {
        closePreview();
        setCatalog(undefined);
        void refresh().catch((e) => {
          if (scope === epoch.current) setError(e.message);
        });
      }
    });
    return () => {
      epoch.current++;
      request.current++;
      catalogRequest.current++;
      const id = viewId.current;
      viewId.current = undefined;
      if (id)
        void window.novel
          .system("research.source.view.close", { view_id: id })
          .catch(() => {});
      off();
    };
  }, [p.projectId, p.task.id, p.taskRevision, stepId]);
  async function work(action: (scope: number) => Promise<void>) {
    if (working.current) return;
    working.current = true;
    const scope = epoch.current;
    setBusy(true);
    setError("");
    try {
      await action(scope);
    } catch (e: any) {
      if (scope === epoch.current) setError(e.message);
    } finally {
      working.current = false;
      setBusy(false);
    }
  }
  async function save(
    sources: Pick<Source, "source_id" | "source_revision">[],
    scope: number,
  ) {
    if (!current) return;
    const result = await window.novel.call("writing_task.sources.update", {
      ...base,
      revision: current.revision,
      task_revision: current.task_revision,
      operation_id: crypto.randomUUID(),
      sources: sources.map(({ source_id, source_revision }) => ({
        source_id,
        source_revision,
      })),
    });
    if (scope === epoch.current) setSnapshot(result);
  }
  return (
    <section aria-label="手順が参照する資料">
      <h4>手順が参照する資料</h4>
      <GuideButton guide="21-04" label="工程の資料参照の使い方" />
      <p>
        保存した資料のIDと版をこの手順へ結び付けます。資料の変更・削除後は原文を確認して参照する版を選び直してください。原稿の変更やAIへの送信は行いません。
      </p>
      {error && <p role="alert">{error}</p>}
      <label>
        資料を使う手順
        <select
          value={stepId}
          disabled={busy}
          onChange={(e) => setStepId(e.target.value)}
        >
          {p.task.steps.map((s) => (
            <option key={s.id} value={s.id}>
              {s.title} · {s.state}
            </option>
          ))}
        </select>
      </label>
      <button disabled={busy} onClick={() => void work(async () => refresh())}>
        工程の資料参照を再読込
      </button>
      {current && (
        <>
          <p>
            {held
              ? "この手順の資料を優先保持しています。"
              : "優先保持する作業は選択できます。"}
            表示中の資料は保護し、離れた表示キャッシュを小分けに整理します。保存した資料自体は削除しません。
          </p>
          <button
            disabled={
              busy ||
              !current.step_active ||
              current.references.some((s) => !s.current)
            }
            onClick={() =>
              void work(async () => {
                await window.novel.system("research.task_sources.activate", {
                  ...base,
                  task_revision: current.task_revision,
                  reference_revision: current.revision,
                });
              })
            }
          >
            この手順の資料を優先保持
          </button>
          <button
            disabled={busy || !held}
            onClick={() =>
              void work(async () => {
                await window.novel.system("research.task_sources.clear");
              })
            }
          >
            工程による優先保持を外す
          </button>
          {!current.step_active && (
            <p>
              この手順は現在の作業対象ではありません。参照を外すことはできます。
            </p>
          )}
          {!current.references.length && (
            <p>この手順の参照資料はありません。</p>
          )}
          {current.references.map((row) => (
            <article className="writing-card" key={row.source_id}>
              <strong>{row.title}</strong>
              <p>{row.url}</p>
              <small>
                資料 {row.source_id.slice(0, 8)} · 参照した版{" "}
                {row.source_revision.slice(0, 12)}
              </small>
              {!row.current && (
                <p>
                  資料が変更・削除されたか、保存版を読み取れません。現在の版として使いません。
                </p>
              )}
              <button
                disabled={busy || !row.current}
                onClick={() =>
                  void work(async (scope) => {
                    closePreview();
                    const id = crypto.randomUUID();
                    viewId.current = id;
                    const opened = await window.novel.system(
                      "research.source.view.open",
                      {
                        project_id: p.projectId,
                        source_id: row.source_id,
                        source_revision: row.source_revision,
                        view_id: id,
                      },
                    );
                    const result = opened.material;
                    if (scope === epoch.current) {
                      const text =
                        result.markdown ??
                        result.source.quote ??
                        result.source.text ??
                        result.source.note ??
                        "引用本文を持たない資料です。";
                      setPreview({
                        id: row.source_id,
                        text:
                          typeof text === "string"
                            ? text
                            : "本文の表示形式を確認できません。",
                      });
                      setPosition(0);
                    } else {
                      void window.novel
                        .system("research.source.view.close", { view_id: id })
                        .catch(() => {});
                    }
                  })
                }
              >
                資料の保存版を確認
              </button>
              <button
                disabled={busy}
                onClick={() =>
                  void work((scope) =>
                    save(
                      current.references.filter(
                        (s) => s.source_id !== row.source_id,
                      ),
                      scope,
                    ),
                  )
                }
              >
                この手順の参照を外す
              </button>
            </article>
          ))}
          {!!current.references.length && (
            <button
              disabled={busy}
              onClick={() => void work((scope) => save([], scope))}
            >
              この手順の資料参照をすべて外す
            </button>
          )}
        </>
      )}
      {preview && page && (
        <section aria-label="工程の資料の保存版">
          <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
            {page.text}
          </pre>
          <button
            disabled={position === 0}
            onClick={() => setPosition(Math.max(0, page.start - 4000))}
          >
            前の資料本文
          </button>
          <button
            disabled={page.end >= preview.text.length}
            onClick={() => setPosition(page.end)}
          >
            次の資料本文
          </button>
          <button onClick={closePreview}>資料本文を閉じる</button>
        </section>
      )}
      <label>
        参照資料を検索
        <input
          value={query}
          maxLength={64}
          onChange={(e) => {
            setQuery(e.target.value);
            setCatalog(undefined);
            catalogRequest.current++;
          }}
        />
      </label>
      <button disabled={busy} onClick={() => void work(async () => search())}>
        保存した資料を検索
      </button>
      {catalog && (
        <>
          {catalog.items.map((row) => (
            <article key={row.source_id}>
              <strong>{row.title}</strong>
              <small> · {row.source_revision.slice(0, 12)}</small>
              <button
                disabled={
                  busy ||
                  !current?.step_active ||
                  (current.references.length >= 32 &&
                    !current.references.some(
                      (s) => s.source_id === row.source_id,
                    ))
                }
                onClick={() =>
                  void work((scope) =>
                    save(
                      [
                        ...(current?.references.filter(
                          (s) => s.source_id !== row.source_id,
                        ) ?? []),
                        row,
                      ],
                      scope,
                    ),
                  )
                }
              >
                この版を手順で参照
              </button>
            </article>
          ))}
          <p>該当 {catalog.total}件</p>
          <button
            disabled={busy || catalog.offset === 0}
            onClick={() =>
              void work(async () => search(Math.max(0, catalog.offset - 16)))
            }
          >
            前の資料候補
          </button>
          <button
            disabled={busy || catalog.offset + 16 >= catalog.total}
            onClick={() => void work(async () => search(catalog.offset + 16))}
          >
            次の資料候補
          </button>
        </>
      )}
    </section>
  );
}
