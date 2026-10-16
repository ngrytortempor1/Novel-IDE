import { GuideButton } from "./guide-button";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { describeError } from "./errors";
import { workflowLabels, type WorkbenchLayout } from "./workbench-settings";
export type DeskProfile = {
  node_id: string;
  reference_ids: string[];
  task_id: string | null;
  focus: boolean;
  show_task: boolean;
  theme: "dark" | "light";
  font_size: number;
  wrap: boolean;
  line_numbers: boolean;
  workbench?: { workflow: string; layout: WorkbenchLayout };
};
type Node = { id: string; title: string; kind: string };
const taskStates: Record<string, string> = {
  pending: "準備",
  running: "進行中",
  waiting: "回答待ち",
  stale: "再確認",
  interrupted: "中断",
  done: "完了",
  cancelled: "取消",
};
export function TodayDeskPanel(p: {
  projectId: string;
  nodes: Node[];
  display: Omit<
    DeskProfile,
    "node_id" | "reference_ids" | "task_id" | "show_task"
  >;
  locked: boolean;
  busy: (value: boolean) => void;
  apply: (params: any) => Promise<void>;
}) {
  const [data, setData] = useState<any>(),
    [saved, setSaved] = useState<any>(),
    [error, setError] = useState("");
  const [query, setQuery] = useState(""),
    [referenceQuery, setReferenceQuery] = useState(""),
    [referencePage, setReferencePage] = useState(0);
  const [draft, setDraft] = useState<DeskProfile>({
    ...p.display,
    node_id: "",
    task_id: null,
    reference_ids: [],
    show_task: true,
  });
  const [selected, setSelected] = useState<any>(),
    [busy, setBusy] = useState(false),
    [stale, setStale] = useState(false),
    [ack, setAck] = useState(false);
  const [selectedRevision, setSelectedRevision] = useState("");
  const alive = useRef(true),
    working = useRef(false),
    generation = useRef(0),
    operation = useRef(""),
    operationKey = useRef("");
  const call = (method: string, args: any = {}) =>
    window.novel.call(method, { project_id: p.projectId, ...args });
  const load = async (offset = 0, revision?: string, search = query) => {
    const gen = ++generation.current;
    const results = await Promise.allSettled([
      call("desk.candidates", {
        offset,
        limit: 20,
        query: search,
        ...(revision ? { revision } : {}),
      }),
      call("desk.saved"),
    ]);
    if (!alive.current || gen !== generation.current) return;
    if (results[0].status === "rejected") throw results[0].reason;
    if (results[1].status === "rejected") throw results[1].reason;
    setData(results[0].value);
    setSaved(results[1].value);
    setStale(false);
    setAck(false);
    operation.current = "";
  };
  useEffect(() => {
    alive.current = true;
    void load().catch((e) => {
      if (alive.current) setError(describeError(e).message);
    });
    return () => {
      alive.current = false;
      generation.current++;
    };
  }, [p.projectId]);
  useEffect(
    () =>
      window.novel.onEvent(({ event, data }: any) => {
        if (
          data.project_id === p.projectId &&
          [
            "dependencies.changed",
            "desk.changed",
            "project.changed",
            "document.saved",
          ].includes(event) &&
          !working.current
        )
          setStale(true);
      }),
    [p.projectId],
  );
  const work = async (fn: () => Promise<void>) => {
    if (working.current || p.locked) return;
    working.current = true;
    setBusy(true);
    p.busy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      if (alive.current) setError(describeError(e).message);
    } finally {
      working.current = false;
      if (alive.current) {
        setBusy(false);
        p.busy(false);
      }
    }
  };
  const change = (values: Partial<DeskProfile>) => {
    setDraft((prev) => ({ ...prev, ...values }));
    operation.current = "";
  };
  const select = (row: any) => {
    setSelected(row);
    setSelectedRevision(data.data_revision);
    change({
      node_id: row.node_id,
      task_id: row.tasks[0]?.id || null,
      reference_ids: (row.tasks[0]?.scope_ids || [])
        .filter(
          (id: string) =>
            id !== row.node_id && p.nodes.some((n) => n.id === id),
        )
        .slice(0, 3),
    });
  };
  const refs = useMemo(
    () =>
      p.nodes.filter(
        (n) => n.id !== draft.node_id && n.title.includes(referenceQuery),
      ),
    [p.nodes, draft.node_id, referenceQuery],
  );
  const submit = async (restore: boolean) => {
    if (!data || !saved) return;
    const profile = restore ? saved.selection.profile : draft;
    if (!restore && selectedRevision !== data.data_revision)
      throw new Error("候補の変更を確認して場面を選び直してください");
    const key = JSON.stringify({
      profile,
      restore,
      data_revision: data.data_revision,
      revision: saved.revision,
      validation_revision: saved.validation?.revision,
      ack,
    });
    if (operationKey.current !== key) {
      operation.current = "";
      operationKey.current = key;
    }
    const params = {
      project_id: p.projectId,
      revision: saved.revision,
      operation_id: operation.current || crypto.randomUUID(),
      data_revision: data.data_revision,
      profile,
      ...(restore
        ? {
            restore_from_revision: saved.revision,
            validation_revision: saved.validation.revision,
            acknowledge_changes: ack,
          }
        : {}),
    };
    operation.current = params.operation_id;
    await p.apply(params);
  };
  return (
    <div className="today-desk" aria-busy={busy}>
      <GuideButton guide="18-05" label="今日の執筆机の使い方" />
      {data && (
        <div role="status">
          <strong>{data.local_date}の執筆</strong>
          <p>
            作品の締切：{data.goals.deadline || "未設定"}
            {data.days_remaining === null
              ? ""
              : data.days_remaining < 0
                ? `（${-data.days_remaining}日経過）`
                : `（あと${data.days_remaining}日）`}{" "}
            · 一日の目標：{Number(data.goals.daily_target).toLocaleString()}文字
          </p>
          <p className="muted">
            {data.urgent
              ? "締切が近いため、未完了の作業と回答待ちを優先して候補を並べています。"
              : "進行中の作業・回答待ち・未完了数・物語順から候補を並べています。"}
            場面ごとの締切は推定しません。
          </p>
          {data.missing_task_references > 0 && (
            <p>
              工程から参照する文書のうち{data.missing_task_references}
              件が構成にありません。執筆管理で確認してください。
            </p>
          )}
        </div>
      )}
      {saved?.selection && (
        <details>
          <summary>
            保存した机：
            {p.nodes.find((n) => n.id === saved.selection.profile.node_id)
              ?.title || "構成にない場面"}
          </summary>
          <p>
            {saved.selection.local_date}
            に保存。文字表示・参照文書・作業をまとめて開きます。
          </p>
          <ul>
            {saved.validation.documents.map((doc: any) => (
              <li key={doc.node_id}>
                {doc.title}：
                {doc.state === "same"
                  ? "保存時と同じ"
                  : doc.state === "missing"
                    ? "文書がありません"
                    : "本文が変更されています"}
              </li>
            ))}
          </ul>
          {saved.validation.task_changed && (
            <p>作業の状態または内容が変更されています。</p>
          )}
          {saved.validation.goals_changed && (
            <p>締切・目標が変更されています。</p>
          )}
          {saved.validation.structure_changed && (
            <p>構成や文書名が変更されています。</p>
          )}
          {saved.validation.different_day && (
            <p>保存した日から日付が変わっています。</p>
          )}
          {saved.validation.has_changes && (
            <label className="checkbox">
              <input
                disabled={busy || p.locked}
                type="checkbox"
                checked={ack}
                onChange={(e) => {
                  setAck(e.target.checked);
                  operation.current = "";
                }}
              />
              変更を確認し、現在版で開く
            </label>
          )}
          <button
            disabled={
              busy ||
              p.locked ||
              stale ||
              saved.validation.unavailable ||
              saved.validation.task_missing ||
              (saved.validation.has_changes && !ack)
            }
            onClick={() => void work(() => submit(true))}
          >
            保存した机を開く
          </button>
          {(saved.validation.unavailable || saved.validation.task_missing) && (
            <p>
              消えた文書や作業があります。下の現在の候補から選び直してください。
            </p>
          )}
        </details>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void work(() => load(0, undefined, query));
        }}
      >
        <label>
          今日書く場面を探す
          <input
            value={query}
            maxLength={300}
            disabled={busy || p.locked}
            onChange={(e) => {
              setQuery(e.target.value);
              setStale(true);
            }}
          />
        </label>
        <button disabled={busy || p.locked}>候補を読み直す</button>
      </form>
      {stale && (
        <p role="status">
          作業・原稿・検索条件に変更があります。開く前に候補を読み直してください。
        </p>
      )}
      <div role="list" aria-label="今日の場面候補">
        {data?.items.map((row: any) => (
          <div key={row.node_id} role="listitem" className="plugin-card">
            <strong>{row.title}</strong>
            <small>
              {row.reason} · 未完了{row.task_count}件
            </small>
            <button
              aria-pressed={draft.node_id === row.node_id}
              disabled={busy || p.locked}
              onClick={() => select(row)}
            >
              この場面を選ぶ
            </button>
          </div>
        ))}
      </div>
      {data?.items.length === 0 && (
        <p>
          候補の場面がありません。場面を追加するか検索条件を変えてください。
        </p>
      )}
      {data?.total > 20 && (
        <nav aria-label="場面候補のページ">
          <button
            disabled={busy || p.locked || !data.offset}
            onClick={() =>
              void work(() =>
                load(Math.max(0, data.offset - 20), data.revision),
              )
            }
          >
            前の場面
          </button>
          <span>
            {Math.floor(data.offset / 20) + 1} / {Math.ceil(data.total / 20)}
          </span>
          <button
            disabled={busy || p.locked || data.next_offset === null}
            onClick={() =>
              void work(() => load(data.next_offset, data.revision))
            }
          >
            次の場面
          </button>
        </nav>
      )}
      {draft.node_id && (
        <fieldset disabled={busy || p.locked}>
          <legend>
            {p.nodes.find((n) => n.id === draft.node_id)?.title || "選んだ場面"}
            の机
          </legend>
          <label>
            一緒に確認する作業
            <select
              value={draft.task_id || ""}
              onChange={(e) => {
                const task = selected?.tasks.find(
                  (t: any) => t.id === e.target.value,
                );
                change({
                  task_id: e.target.value || null,
                  reference_ids: (task?.scope_ids || [])
                    .filter(
                      (id: string) =>
                        id !== draft.node_id &&
                        p.nodes.some((n) => n.id === id),
                    )
                    .slice(0, 3),
                });
              }}
            >
              <option value="">作業を指定しない</option>
              {selected?.tasks.map((t: any) => (
                <option key={t.id} value={t.id}>
                  {taskStates[t.state]} · {t.goal}
                </option>
              ))}
            </select>
          </label>
          {selected?.tasks_omitted > 0 && (
            <p>
              この場面にはほかに{selected.tasks_omitted}
              件の未完了作業があります。執筆管理ですべて確認できます。
            </p>
          )}
          <label className="checkbox">
            <input
              type="checkbox"
              checked={draft.show_task}
              onChange={(e) => change({ show_task: e.target.checked })}
            />
            作業・目標のペインを開く
          </label>
          <label className="checkbox">
            <input
              type="checkbox"
              checked={draft.focus}
              onChange={(e) => change({ focus: e.target.checked })}
            />
            原稿と必要な参照に集中する
          </label>
          {draft.workbench && (
            <p className="muted">
              画面配置「{workflowLabels[draft.workbench.workflow]}
              」と本文幅・フォーカス・ツールバーも保存します。
            </p>
          )}
          <label>
            テーマ
            <select
              value={draft.theme}
              onChange={(e) =>
                change({ theme: e.target.value as DeskProfile["theme"] })
              }
            >
              <option value="dark">夜</option>
              <option value="light">昼</option>
            </select>
          </label>
          <label>
            文字サイズ
            <input
              type="number"
              min={10}
              max={40}
              value={draft.font_size}
              onChange={(e) => change({ font_size: Number(e.target.value) })}
            />
          </label>
          <label className="checkbox">
            <input
              type="checkbox"
              checked={draft.wrap}
              onChange={(e) => change({ wrap: e.target.checked })}
            />
            本文を折り返す
          </label>
          <label className="checkbox">
            <input
              type="checkbox"
              checked={draft.line_numbers}
              onChange={(e) => change({ line_numbers: e.target.checked })}
            />
            行番号を表示
          </label>
          <details>
            <summary>
              参照文書を選ぶ（{draft.reference_ids.length} / 7）
            </summary>
            {selected?.tasks.find((t: any) => t.id === draft.task_id)
              ?.scope_count > 8 && (
              <p>
                この作業は8件を超える文書を対象にしています。机には確認したい7件までを添えられます。全対象は作業ペインで確認できます。
              </p>
            )}
            <p className="muted">
              最初の参照を隣のペインに表示し、残りはタブに揃えます。
            </p>
            {draft.reference_ids.map((id, index) => (
              <div key={id}>
                <span>
                  {index === 0 ? "隣のペイン：" : "タブ："}
                  {p.nodes.find((n) => n.id === id)?.title || "構成にない文書"}
                </span>
                <button
                  onClick={() =>
                    change({
                      reference_ids: draft.reference_ids.filter(
                        (v) => v !== id,
                      ),
                    })
                  }
                >
                  選択を外す
                </button>
                {index > 0 && (
                  <button
                    onClick={() =>
                      change({
                        reference_ids: [
                          id,
                          ...draft.reference_ids.filter((v) => v !== id),
                        ],
                      })
                    }
                  >
                    隣に表示
                  </button>
                )}
              </div>
            ))}
            <input
              aria-label="机に添える参照文書を探す"
              value={referenceQuery}
              onChange={(e) => {
                setReferenceQuery(e.target.value);
                setReferencePage(0);
              }}
            />
            {refs
              .slice(referencePage * 20, referencePage * 20 + 20)
              .map((n) => (
                <label className="checkbox" key={n.id}>
                  <input
                    type="checkbox"
                    checked={draft.reference_ids.includes(n.id)}
                    disabled={
                      !draft.reference_ids.includes(n.id) &&
                      draft.reference_ids.length >= 7
                    }
                    onChange={() =>
                      change({
                        reference_ids: draft.reference_ids.includes(n.id)
                          ? draft.reference_ids.filter((id) => id !== n.id)
                          : [...draft.reference_ids, n.id],
                      })
                    }
                  />
                  {n.title}
                </label>
              ))}
            {refs.length > 20 && (
              <nav aria-label="参照文書のページ">
                <button
                  disabled={!referencePage}
                  onClick={() => setReferencePage(referencePage - 1)}
                >
                  前の参照
                </button>
                <span>
                  {referencePage + 1} / {Math.ceil(refs.length / 20)}
                </span>
                <button
                  disabled={(referencePage + 1) * 20 >= refs.length}
                  onClick={() => setReferencePage(referencePage + 1)}
                >
                  次の参照
                </button>
              </nav>
            )}
          </details>
          {data && selectedRevision !== data.data_revision && (
            <p>
              作業・構成・締切が更新されています。候補から場面を選び直してください。表示設定の入力は保持しています。
            </p>
          )}
          <button
            className="primary"
            disabled={
              stale ||
              selectedRevision !== data?.data_revision ||
              !Number.isInteger(draft.font_size) ||
              draft.font_size < 10 ||
              draft.font_size > 40
            }
            onClick={() => void work(() => submit(false))}
          >
            この机を保存して執筆を始める
          </button>
        </fieldset>
      )}
      {busy && <p role="status">作業机を準備しています…</p>}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
