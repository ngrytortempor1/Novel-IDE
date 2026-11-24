import { LibraryPanel } from "./library-panel";
import { GuideButton } from "./guide-button";
import type { ResearchConnection } from "./library-contract";
import { WRITING_TAB_PHASE, type WritingTab } from "./ui-phases";
import React, { useEffect, useRef, useState } from "react";
import { DiffEditor } from "./editor-adapter";
import { TimelinePanel } from "./timeline-panel";
import { ReferencesPanel } from "./references-panel";
import { SpeechPanel } from "./speech-panel";
import { SeriesPanel } from "./series-panel";
import { TaskArtifactPanel } from "./task-artifact-panel";
import { TaskSourcesPanel } from "./task-sources-panel";
import { ResearchResumePanel } from "./research-resume-panel";
import { MilestoneContextPanel } from "./milestone-context-panel";
import { ChangeImpactPanel } from "./change-impact-panel";
import { KnowledgeDebuggerPanel } from "./knowledge-debugger-panel";
import { AnnotationRescuePanel } from "./annotation-rescue-panel";
import {
  RevisionReportPanel,
  RevisionReportArchive,
} from "./revision-report-panel";
import { RevisionProgressPanel } from "./revision-progress-panel";
import { FieldValue, PredicateEditor } from "./predicate-editor";
type Node = { id: string; title: string; kind: string };
type Props = {
  hidden?: boolean;
  aiConnection?: ResearchConnection;
  openProject?: (id:string)=>Promise<void>;
  openForkStudio?: (tab?: "create" | "lineage") => void;
  projectId: string;
  initialTaskId?: string;
  initialTaskKey?: number;
  initialTab?: "tasks" | "progress" | "annotations" | "metadata" | "milestones";
  initialViewKey?: number;
  current?: any;
  nodes: Node[];
  selection: () => { text: string; start: number; end: number } | null;
  save: () => Promise<boolean>;
  sourceVersion?: () => number;
  open: (id: string) => void;
  inspect?: (source: any) => Promise<void>;
  close: () => void;
  restore: (p: any) => Promise<void>;
  resume: (task: any) => Promise<void>;
  collection: (ids: string[]) => Promise<void>;
};
const labels: Record<WritingTab, string> = {
  library: "資料庫と世界観",
  impact: "設定変更の影響",
  knowledge: "知識と開示順",
  annotations: "注釈",
  milestones: "固定版",
  memory: "執筆記憶",
  metadata: "項目と絞り込み",
  progress: "目標・進捗",
  timeline: "二軸の時系列",
  references: "逆リンクと別名",
  speech: "日本語読み上げ",
  series: "シリーズ共通設定",
  tasks: "AI作業",
};
const tabOrder: WritingTab[] = [
  "annotations",
  "progress",
  "milestones",
  "timeline",
  "references",
  "speech",
  "library",
  "series",
  "knowledge",
  "impact",
  "memory",
  "metadata",
  "tasks",
];
const phase1Tabs = tabOrder.filter((key) => WRITING_TAB_PHASE[key] === 1);
const phase2Tabs = tabOrder.filter((key) => WRITING_TAB_PHASE[key] === 2);
const phase3Tabs = tabOrder.filter((key) => WRITING_TAB_PHASE[key] === 3);
const taskLabels: Record<string, string> = {
  pending: "準備",
  running: "実行中",
  waiting: "著者の回答待ち",
  done: "完了",
  cancelled: "取消",
  stale: "再確認",
  interrupted: "中断",
};
export function WritingPanel(p: Props) {
  const [tab, setTab] = useState<WritingTab>("annotations"),
    [advancedOpen, setAdvancedOpen] = useState(false),
    [snapshotValue, setSnapshot] = useState<any>(),
    [loadedTab, setLoadedTab] = useState<WritingTab>(),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const snapshot = loadedTab === tab ? snapshotValue : undefined;
  const [note, setNote] = useState(""),
    [name, setName] = useState(""),
    [kind, setKind] = useState("style"),
    [type, setType] = useState("text"),
    [options, setOptions] = useState(""),
    [field, setField] = useState(""),
    [value, setValue] = useState<any>(""),
    [matches, setMatches] = useState<string[]>([]);
  const [progress, setProgress] = useState<any>(),
    [preview, setPreview] = useState<any>(),
    [task, setTask] = useState<any>(),
    [answer, setAnswer] = useState("");
  const [condition, setCondition] = useState<any>({
    op: "eq",
    field: "",
    value: "",
  });
  const [anchorReview, setAnchorReview] = useState<any>();
  const [reportRefresh, setReportRefresh] = useState(0);
  const [unpin, setUnpin] = useState<any>();
  const [contextMilestone, setContextMilestone] = useState<any>();
  const [replaceMemory, setReplaceMemory] = useState<any>();
  const generation = useRef(0),
    alive = useRef(true);
  useEffect(
    () => () => {
      alive.current = false;
      generation.current++;
    },
    [],
  );
  const methods = {
    library: "world_branch.get",
    impact: "impact.list",
    knowledge: "knowledge.get",
    annotations: "annotations.list",
    milestones: "milestone.list",
    memory: "writing.memory.list",
    metadata: "metadata.schema.get",
    progress: "writing.goals.get",
    timeline: "timeline.layout",
    references: "aliases.get",
    speech: "speech.dictionary.get",
    series: "series.bindings",
    tasks: "writing_task.list",
  };
  async function refresh() {
    const gen = ++generation.current;
    const s = await window.novel.call(methods[tab], {
      project_id: p.projectId,
    });
    if (gen !== generation.current || !alive.current) return;
    setSnapshot(s);
    setLoadedTab(tab);
    if (tab === "progress") {
      const q = await window.novel.call("writing.progress.query", {
        project_id: p.projectId,
      });
      if (gen === generation.current && alive.current) setProgress(q);
    }
  }
  useEffect(() => {
    setSnapshot(undefined);
    setPreview(undefined);
    setContextMilestone(undefined);
    setAnchorReview(undefined);
    setError("");
    void refresh().catch((e) => setError(String(e.message || e)));
  }, [tab, p.projectId]);
  useEffect(() => {
    if (p.initialTab) setTab(p.initialTab);
  }, [p.initialTab, p.initialViewKey]);
  useEffect(() => {
    if (p.initialTaskId) setTab("tasks");
  }, [p.initialTaskId, p.initialTaskKey]);
  useEffect(() => {
    if (WRITING_TAB_PHASE[tab] === 3) setAdvancedOpen(true);
  }, [tab]);
  useEffect(() => {
    if (tab !== "tasks" || !p.initialTaskId) return;
    let current = true;
    void window.novel
      .call("writing_task.get", {
        project_id: p.projectId,
        task_id: p.initialTaskId,
      })
      .then((result) => {
        if (!result.data)
          throw new Error("NOT_FOUND: 中断時の工程が見つかりません");
        if (current) setTask(result);
      })
      .catch((e) => {
        if (current) setError(e.message);
      });
    return () => {
      current = false;
    };
  }, [p.projectId, p.initialTaskId, p.initialTaskKey, tab]);
  useEffect(
    () =>
      window.novel.onEvent(({ event, data }: any) => {
        if (
          data.project_id === p.projectId &&
          ((event === "annotations.changed" && tab === "annotations") ||
            event === "dependencies.changed")
        )
          void refresh().catch((e) => setError(e.message));
      }),
    [p.projectId, tab],
  );
  async function work(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await fn();
      if (alive.current) await refresh();
    } catch (e: any) {
      if (alive.current) setError(e.message || String(e));
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  const call = (method: string, params: any = {}) =>
    window.novel.call(method, { project_id: p.projectId, ...params });
  const revision = snapshot?.revision || "";
  const current = p.current;
  const variantMode = p.initialTab === "milestones";
  async function saved() {
    if (!(await p.save())) throw new Error("原稿の保存を確認してください");
  }
  async function capture() {
    await saved();
    const s = await call("project.structure"),
      revisions: Record<string, string> = {};
    for (const n of s.nodes) {
      revisions[n.id] = (
        await call("document.check", { node_id: n.id })
      ).revision;
    }
    return { structure_revision: s._revision, document_revisions: revisions };
  }
  return (
    <aside
      className="writing-panel"
      hidden={p.hidden}
      aria-label="執筆管理"
      aria-busy={busy}
    >
      <div className="panel-heading">
        <strong>執筆管理</strong>
        <button
          disabled={busy}
          onClick={() => void refresh().catch((e) => setError(e.message))}
        >
          保存済みの記録を再読込
        </button>
        <button onClick={p.close} aria-label="執筆管理を閉じる">
          ×
        </button>
      </div>
      <nav className="writing-sections" aria-label="執筆管理の項目">
        <div className="writing-phase-group" data-phase="1">
          <span className="writing-phase-label">すぐ使う</span>
          <div className="writing-phase-buttons">
            {phase1Tabs.map((key) => (
              <button
                key={key}
                aria-pressed={tab === key}
                disabled={busy}
                onClick={() => setTab(key)}
              >
                {labels[key]}
              </button>
            ))}
          </div>
        </div>
        <div className="writing-phase-group" data-phase="2">
          <span className="writing-phase-label">構成・参照・読み上げ</span>
          <div className="writing-phase-buttons">
            {phase2Tabs.map((key) => (
              <button
                key={key}
                aria-pressed={tab === key}
                disabled={busy}
                onClick={() => setTab(key)}
              >
                {labels[key]}
              </button>
            ))}
          </div>
        </div>
        <details
          className="writing-advanced-tabs"
          data-phase="3"
          open={advancedOpen}
          onToggle={(e) => setAdvancedOpen(e.currentTarget.open)}
        >
          <summary>高度な分析・資料庫・AI（{phase3Tabs.length}）</summary>
          <div className="writing-phase-buttons">
            {phase3Tabs.map((key) => (
              <button
                key={key}
                aria-pressed={tab === key}
                disabled={busy}
                onClick={() => setTab(key)}
              >
                {labels[key]}
              </button>
            ))}
          </div>
        </details>
      </nav>
      {tab === "metadata" && <GuideButton section="07" label="項目と絞り込みの使い方" />}
      {tab === "timeline" && <GuideButton guide="08-04" label="二軸の時系列の使い方" />}
      {tab === "references" && <GuideButton section="08" label="参照と別名の使い方" />}
      {error && (
        <p role="alert" className="writing-error">
          {error}
        </p>
      )}
      <div className="writing-panel-body">
        <fieldset disabled={busy || !snapshot}>
          {tab === "library" && <LibraryPanel {...p} />}
          {tab === "impact" && <ChangeImpactPanel {...p} />}
          {tab === "knowledge" && <KnowledgeDebuggerPanel {...p} />}
          {tab === "timeline" && (
            <TimelinePanel
              projectId={p.projectId}
              nodes={p.nodes}
              open={p.open}
            />
          )}
          {tab === "references" && (
            <ReferencesPanel
              projectId={p.projectId}
              currentId={current?.id}
              nodes={p.nodes}
              open={p.open}
            />
          )}
          {tab === "speech" && (
            <SpeechPanel
              projectId={p.projectId}
              nodes={p.nodes}
              current={current}
              selection={p.selection}
              save={p.save}
              open={(id) => {
                p.open(id);
                setTab("annotations");
              }}
              openTask={async (id) => {
                setTask(await call("writing_task.get", { task_id: id }));
                setTab("tasks");
              }}
            />
          )}
          {tab === "series" && <SeriesPanel projectId={p.projectId} />}
          {tab === "annotations" && (
            <>
              <GuideButton section="15" label="注釈と推敲の使い方" />
              <p className="muted">
                原稿の選択範囲に注釈を残します。本文や書き出しには入りません。
              </p>
              <label>
                注釈
                <textarea
                  value={note}
                  maxLength={16384}
                  onChange={(e) => setNote(e.target.value)}
                />
              </label>
              <button
                disabled={!current || !note.trim()}
                onClick={() =>
                  work(async () => {
                    const selection = p.selection();
                    if (!selection)
                      throw new Error("原稿の範囲を選択してください");
                    await saved();
                    const doc = await call("document.read", {
                      node_id: current.id,
                    });
                    let exact = "",
                      offset = 0;
                    for (const char of doc.content as string) {
                      if (offset >= selection.end) break;
                      if (offset >= selection.start) exact += char;
                      offset++;
                    }
                    if (exact !== selection.text)
                      throw new Error(
                        "本文が変わりました。選択し直してください",
                      );
                    await call("annotations.upsert", {
                      revision,
                      annotation: {
                        id: crypto.randomUUID(),
                        node_id: current.id,
                        body_revision: doc.revision,
                        range_unit: "codepoint",
                        start: selection.start,
                        end: selection.end,
                        exact: selection.text,
                        note,
                      },
                    });
                    setNote("");
                  })
                }
              >
                選択範囲に注釈を追加
              </button>
              {snapshot?.data.items.map((a: any) => (
                <section key={a.id} className="writing-card">
                  <button onClick={() => p.open(a.node_id)}>
                    {p.nodes.find((n) => n.id === a.node_id)?.title ||
                      "文書が見つかりません"}
                  </button>
                  <blockquote>{a.exact}</blockquote>
                  <p>{a.note}</p>
                  <small>
                    {
                      {
                        resolved: "解決済み",
                        updated: "本文変更あり",
                        needs_review: "位置の再確認",
                        open: "未解決",
                      }[a.status as string]
                    }
                  </small>
                  <div>
                    <button
                      onClick={() =>
                        work(async () => {
                          const location = await call("annotations.locate", {
                            annotation_id: a.id,
                          });
                          if (location.status !== "current") {
                            setAnchorReview(location);
                            p.open(a.node_id);
                            return;
                          }
                          p.open(a.node_id);
                        })
                      }
                    >
                      位置を確認
                    </button>
                    <button
                      onClick={() =>
                        work(async () => {
                          await call("annotations.resolve", {
                            revision,
                            annotation_id: a.id,
                            resolved: a.status !== "resolved",
                          });
                        })
                      }
                    >
                      {a.status === "resolved" ? "未解決に戻す" : "解決にする"}
                    </button>
                  </div>
                </section>
              ))}
              {anchorReview && (
                <AnnotationRescuePanel
                  key={anchorReview.annotation.id + anchorReview.revision}
                  review={anchorReview}
                  currentId={current?.id}
                  selection={p.selection}
                  save={p.save}
                  call={call}
                  work={work}
                  close={() => setAnchorReview(undefined)}
                />
              )}
            </>
          )}
          {tab === "milestones" && (
            <>
              <GuideButton section="16" label="固定版と別案比較の使い方" />
              {variantMode && (
                <>
                  <h3>
                    別案比較：{current?.node?.title || "原稿を開いてください"}
                  </h3>
                  <p>
                    ラベルと狙いを付けて候補を残し、現在の本文と比較できます。採用前の本文も候補として残すと、採用後に比較と理由を記録できます。
                  </p>
                </>
              )}
              <p className="muted">
                固定版は通常の保存履歴とは別に残ります。復元前に現在の原稿も保存します。
              </p>
              <label>
                版の名前
                <input
                  value={name}
                  maxLength={256}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
              <label>
                改稿メモ
                <textarea
                  value={note}
                  maxLength={16384}
                  onChange={(e) => setNote(e.target.value)}
                />
              </label>
              <button
                hidden={variantMode}
                disabled={!name.trim()}
                onClick={() =>
                  work(async () => {
                    await call("milestone.create", {
                      name,
                      note,
                      ...(await capture()),
                    });
                    setName("");
                  })
                }
              >
                作品全体を固定
              </button>
              <button
                disabled={!current || !name.trim()}
                onClick={() =>
                  work(async () => {
                    await call("milestone.create", {
                      name,
                      note,
                      node_id: current.id,
                      ...(await capture()),
                    });
                    setName("");
                  })
                }
              >
                {variantMode ? "候補として残す" : "この文書を固定"}
              </button>
              <button
                onClick={() =>
                  work(async () => {
                    const result = await call("milestone.gc");
                    setError(
                      `${result.released_objects}個の不要な内容を整理しました。24時間以内の内容と復旧記録は保持します。`,
                    );
                  })
                }
              >
                不要になった固定版の内容を整理
              </button>
              {Array.isArray(snapshot) &&
                snapshot
                  .filter(
                    (m: any) =>
                      !variantMode ||
                      (m.kind === "document" &&
                        m.node_ids?.includes(current?.id)),
                  )
                  .map((m: any) => (
                    <section className="writing-card" key={m.id}>
                      <strong>{m.name}</strong>
                      {m.note && <p>{m.note}</p>}
                      <button onClick={() => setUnpin(m)}>
                        固定解除を確認
                      </button>
                      <button onClick={() => setContextMilestone(m)}>
                        周辺情報の比較・復元前点検
                      </button>
                      <p>
                        {new Date(m.created_at).toLocaleString("ja-JP")} ·{" "}
                        {m.document_count}文書
                      </p>
                      <button
                        disabled={!current}
                        onClick={() =>
                          work(async () => {
                            const old = await call("milestone.read", {
                              milestone_id: m.id,
                              node_id: current.id,
                            });
                            const now = await call("document.read", {
                              node_id: current.id,
                            });
                            setPreview({ old, now, m, nodeId: current.id });
                            setContextMilestone(m);
                          })
                        }
                      >
                        {variantMode
                          ? "この別案と現在の本文を比較"
                          : "この文書と比較"}
                      </button>
                    </section>
                  ))}
              {unpin && (
                <section className="writing-card">
                  <p>
                    「{unpin.name}
                    」の固定を解除します。この版からの比較・復元はできなくなります。現在の原稿と復旧記録は保持します。
                  </p>
                  <button
                    onClick={() =>
                      work(async () => {
                        await call("milestone.unpin", {
                          milestone_id: unpin.id,
                          revision: unpin.revision,
                        });
                        setUnpin(undefined);
                        setPreview(undefined);
                        setContextMilestone(undefined);
                      })
                    }
                  >
                    この版の固定を解除
                  </button>
                  <button onClick={() => setUnpin(undefined)}>戻る</button>
                </section>
              )}
              {preview && (
                <section className="writing-comparison">
                  <h3>{preview.m.name}と現在版</h3>
                  <DiffEditor
                    original={preview.old.content}
                    modified={preview.now.content}
                    language="markdown"
                    height="260px"
                    options={{ readOnly: true, renderSideBySide: false }}
                  />
                  <p>
                    復元の対象：
                    {preview.old.manifest.documents
                      .map(
                        (d: any) =>
                          p.nodes.find((n) => n.id === d.node_id)?.title ||
                          d.node_id,
                      )
                      .join("、")}
                  </p>
                  {current && preview.nodeId === current.id && (
                    <RevisionReportPanel
                      key={
                        p.projectId +
                        current.id +
                        preview.m.id +
                        preview.now.revision
                      }
                      projectId={p.projectId}
                      comparison={preview}
                      currentId={current.id}
                      nodes={p.nodes}
                      save={p.save}
                      open={p.open}
                      saved={() => setReportRefresh((n) => n + 1)}
                    />
                  )}
                </section>
              )}
              <RevisionReportArchive
                projectId={p.projectId}
                refreshKey={reportRefresh}
                open={p.open}
              />
              {contextMilestone && (
                <MilestoneContextPanel
                  key={contextMilestone.id}
                  projectId={p.projectId}
                  milestoneId={contextMilestone.id}
                  nodes={p.nodes}
                  prepare={capture}
                  restore={p.restore}
                  restoreLabel={
                    variantMode ? "影響を確認して現在の本文へ反映" : undefined
                  }
                  open={p.open}
                  restored={() => {
                    setPreview(undefined);
                    setContextMilestone(undefined);
                    void refresh().catch((e) => setError(e.message));
                  }}
                />
              )}
            </>
          )}
          {tab === "memory" && (
            <>
              <GuideButton section="17" label="執筆記憶の使い方" />
              <p className="muted">
                候補を確定すると、対象文書のAI文脈に使えます。出典が変わった記憶は再確認になります。
              </p>
              <label>
                種類
                <select value={kind} onChange={(e) => setKind(e.target.value)}>
                  <option value="style">文体</option>
                  <option value="decision">創作上の決定</option>
                  <option value="constraint">守る方針</option>
                </select>
              </label>
              <label>
                執筆記憶
                <textarea
                  value={note}
                  maxLength={8192}
                  onChange={(e) => setNote(e.target.value)}
                />
              </label>
              <button
                disabled={!current || !note.trim()}
                onClick={() =>
                  work(async () => {
                    await saved();
                    const d = await call("document.read", {
                      node_id: current.id,
                    });
                    if (
                      replaceMemory &&
                      !replaceMemory.scope.includes(current.id)
                    )
                      throw new Error("置換する方針の対象文書を開いてください");
                    await call("writing.memory.propose", {
                      revision,
                      entry: {
                        id: crypto.randomUUID(),
                        kind,
                        value: note,
                        scope: replaceMemory?.scope || [current.id],
                        ...(replaceMemory
                          ? { supersedes: replaceMemory.id }
                          : {}),
                        source_refs: [
                          { node_id: current.id, revision: d.revision },
                        ],
                      },
                    });
                    setNote("");
                    setReplaceMemory(undefined);
                  })
                }
              >
                この文書の方針を候補にする
              </button>
              {replaceMemory && (
                <p>
                  置換する確定方針：{replaceMemory.value}
                  。新しい候補を確定するまで現在の方針を保持します。
                  <button onClick={() => setReplaceMemory(undefined)}>
                    置換を取り消す
                  </button>
                </p>
              )}
              {snapshot?.data.items.map((m: any) => (
                <section className="writing-card" key={m.id}>
                  <p>{m.value}</p>
                  <small>
                    対象：
                    {m.scope.slice(0, 4).map((id: string) => (
                      <button key={id} onClick={() => p.open(id)}>
                        {p.nodes.find((n) => n.id === id)?.title ||
                          "削除された文書"}
                      </button>
                    ))}
                    {m.scope.length > 4 ? `ほか${m.scope.length - 4}文書` : ""}
                  </small>
                  <small>
                    {
                      {
                        candidate: "候補",
                        accepted: "確定",
                        rejected: "却下",
                        revoked: "取消",
                        superseded: "置換済み",
                      }[m.status as string]
                    }
                  </small>
                  <div>
                    {m.status === "accepted" && (
                      <button
                        onClick={() => {
                          setReplaceMemory(m);
                          setKind(m.kind);
                          setNote(m.value);
                        }}
                      >
                        この方針の置換候補を作る
                      </button>
                    )}
                    {(m.status === "candidate"
                      ? ["accepted", "rejected"]
                      : m.status === "accepted"
                        ? ["revoked"]
                        : []
                    ).map((decision) => (
                      <button
                        key={decision}
                        onClick={() =>
                          work(async () => {
                            await call("writing.memory.decide", {
                              revision,
                              memory_id: m.id,
                              decision,
                            });
                          })
                        }
                      >
                        {
                          {
                            accepted: "確定する",
                            rejected: "却下",
                            revoked: "確定を取り消す",
                          }[decision]
                        }
                      </button>
                    ))}
                  </div>
                </section>
              ))}
            </>
          )}
          {tab === "metadata" && (
            <>
              <label>
                項目名
                <input
                  value={name}
                  maxLength={256}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
              <label>
                種類
                <select value={type} onChange={(e) => setType(e.target.value)}>
                  <option value="text">文字</option>
                  <option value="checkbox">チェック</option>
                  <option value="number">数値</option>
                  <option value="date">日付</option>
                  <option value="list">選択肢</option>
                </select>
              </label>
              {type === "list" && (
                <label>
                  選択肢（1行に1つ）
                  <textarea
                    value={options}
                    onChange={(e) => setOptions(e.target.value)}
                  />
                </label>
              )}
              <button
                disabled={!name.trim()}
                onClick={() =>
                  work(async () => {
                    await call("metadata.schema.set", {
                      revision,
                      fields: [
                        ...snapshot.data.fields,
                        {
                          id: crypto.randomUUID(),
                          name,
                          type,
                          ...(type === "list"
                            ? {
                                options: options.split(/\r?\n/).filter(Boolean),
                              }
                            : {}),
                        },
                      ],
                    });
                    setName("");
                  })
                }
              >
                項目を追加
              </button>
              <label>
                項目
                <select
                  value={field}
                  onChange={(e) => {
                    setField(e.target.value);
                    setValue("");
                  }}
                >
                  <option value="">選んでください</option>
                  {snapshot?.data.fields.map((f: any) => (
                    <option value={f.id} key={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
              </label>
              <FieldValue
                field={snapshot?.data.fields.find((f: any) => f.id === field)}
                value={value}
                change={setValue}
              />
              <button
                disabled={!current || !field}
                onClick={() =>
                  work(async () => {
                    const f = snapshot.data.fields.find(
                      (f: any) => f.id === field,
                    );
                    const converted =
                      f.type === "checkbox" ? value === true : value;
                    await call("metadata.update", {
                      revision,
                      node_id: current.id,
                      values: {
                        ...snapshot.data.values[current.id],
                        [field]: converted,
                      },
                    });
                  })
                }
              >
                この文書に保存
              </button>
              <label>
                絞り込みの名前
                <input value={note} onChange={(e) => setNote(e.target.value)} />
              </label>
              <button
                disabled={!note.trim()}
                onClick={() =>
                  work(async () => {
                    await call("collections.save", {
                      revision,
                      collection: {
                        id: crypto.randomUUID(),
                        name: note,
                        predicate: condition,
                      },
                    });
                  })
                }
              >
                条件を名前付きで保存
              </button>
              {snapshot && (
                <PredicateEditor
                  fields={snapshot.data.fields}
                  value={condition}
                  change={setCondition}
                />
              )}
              {snapshot?.data.collections.map((c: any) => (
                <section className="writing-card" key={c.id}>
                  <button
                    onClick={() =>
                      work(async () => {
                        setMatches(
                          (
                            await call("collections.query", {
                              collection_id: c.id,
                            })
                          ).node_ids,
                        );
                      })
                    }
                  >
                    {c.name}
                  </button>
                  <button
                    onClick={() => {
                      setCondition(c.predicate);
                      setNote(c.name + "の別条件");
                    }}
                  >
                    条件を複製して編集
                  </button>
                  <button
                    onClick={() =>
                      work(async () => {
                        await call("collections.delete", {
                          revision,
                          collection_id: c.id,
                        });
                        setMatches([]);
                      })
                    }
                  >
                    削除
                  </button>
                </section>
              ))}
              <button
                disabled={!matches.length}
                onClick={() =>
                  work(async () => {
                    await p.collection(matches);
                  })
                }
              >
                この一覧を通読する
              </button>
              {matches.map((id) => (
                <button
                  className="writing-result"
                  key={id}
                  onClick={() => p.open(id)}
                >
                  {p.nodes.find((n) => n.id === id)?.title || id}
                </button>
              ))}
            </>
          )}
          {tab === "progress" && snapshot && (
            <>
              <GuideButton section="18" label="目標と進捗の使い方" />
              <RevisionProgressPanel projectId={p.projectId} nodes={p.nodes} />
              <p className="writing-count">
                {progress?.current_characters?.toLocaleString("ja-JP") || 0}
                <small> 現在の原稿文字数</small>
              </p>
              <label>
                1日の目標
                <input
                  type="number"
                  min="0"
                  max="100000000"
                  value={snapshot.data.daily_target}
                  onChange={(e) =>
                    setSnapshot({
                      ...snapshot,
                      data: {
                        ...snapshot.data,
                        daily_target: Number(e.target.value),
                      },
                    })
                  }
                />
              </label>
              <label>
                作品の目標
                <input
                  type="number"
                  min="0"
                  max="100000000"
                  value={snapshot.data.project_target}
                  onChange={(e) =>
                    setSnapshot({
                      ...snapshot,
                      data: {
                        ...snapshot.data,
                        project_target: Number(e.target.value),
                      },
                    })
                  }
                />
              </label>
              <label>
                締切
                <input
                  type="date"
                  value={snapshot.data.deadline || ""}
                  onChange={(e) =>
                    setSnapshot({
                      ...snapshot,
                      data: {
                        ...snapshot.data,
                        deadline: e.target.value || null,
                      },
                    })
                  }
                />
              </label>
              <label>
                タイムゾーン
                <input
                  value={snapshot.data.timezone}
                  onChange={(e) =>
                    setSnapshot({
                      ...snapshot,
                      data: { ...snapshot.data, timezone: e.target.value },
                    })
                  }
                />
              </label>
              <button
                onClick={() =>
                  work(async () => {
                    await call("writing.goals.set", {
                      revision,
                      data: snapshot.data,
                    });
                  })
                }
              >
                目標を保存
              </button>
              <p className="muted">
                {progress?.metric}
                。削った日も活動日に含めます。タイムゾーン変更後も過去の日付を移動しません。
              </p>
              <ol className="writing-calendar">
                {progress?.days
                  .slice(-60)
                  .reverse()
                  .map((d: any) => (
                    <li key={d.local_date}>
                      <time>{d.local_date}</time>
                      <strong>
                        {d.net_delta > 0 ? "+" : ""}
                        {d.net_delta}文字
                      </strong>
                      <small>{d.saved_operations}回保存</small>
                    </li>
                  ))}
              </ol>
            </>
          )}
          {tab === "tasks" && (
            <>
              <GuideButton section="21" label="AI作業と工程の使い方" />
              <ResearchResumePanel
                projectId={p.projectId}
                taskId={task?.data?.id}
              />
              <p className="muted">
                作業の目的・根拠・結果と累積予算を保存します。再開時は送信範囲と現在版を確認します。
              </p>
              <label>
                作業の目的
                <textarea
                  value={note}
                  maxLength={4096}
                  onChange={(e) => setNote(e.target.value)}
                />
              </label>
              <button
                disabled={!current || !note.trim()}
                onClick={() =>
                  work(async () => {
                    const s = await call("writing_task.plan", {
                      task_id: crypto.randomUUID(),
                      goal: note,
                      scope: [current.id],
                      steps: [
                        "対象を取得",
                        "根拠を点検",
                        "変更を提案",
                        "著者が比較",
                      ],
                    });
                    setTask(s);
                    setNote("");
                  })
                }
              >
                この文書の作業を保存
              </button>
              {Array.isArray(snapshot) &&
                snapshot.map((t: any) => (
                  <button
                    className="writing-result"
                    key={t.id}
                    onClick={() =>
                      work(async () => {
                        setTask(
                          await call("writing_task.get", { task_id: t.id }),
                        );
                      })
                    }
                  >
                    {t.goal} · {taskLabels[t.state] || "要確認"}
                  </button>
                ))}
              {task && (
                <section className="writing-card">
                  <strong>{task.data.goal}</strong>
                  <TaskSourcesPanel
                    key={`${p.projectId}:${task.data.id}`}
                    projectId={p.projectId}
                    task={task.data}
                    taskRevision={task.revision}
                  />
                  <ol>
                    {task.data.steps.map((s: any) => (
                      <li key={s.id}>
                        {s.title} · {taskLabels[s.state] || "要確認"}
                      </li>
                    ))}
                  </ol>
                  <p>
                    作業全体：{task.data.budget.turns}/10応答、
                    {task.data.budget.tools}/32取得
                  </p>
                  {task.data.leases?.some((l: any) => !l.settled) && (
                    <small>
                      確保した実行枠を含む数値です。中止の応答を確認すると実測値で精算します。応答を確認できない停止では枠を保持します。
                    </small>
                  )}
                  {task.data.question && (
                    <>
                      <p>{task.data.question.question}</p>
                      <p>{task.data.question.reason}</p>
                      <label>
                        回答
                        <input
                          value={answer}
                          onChange={(e) => setAnswer(e.target.value)}
                        />
                      </label>
                      <button
                        disabled={!answer.trim()}
                        onClick={() =>
                          work(async () => {
                            setTask(
                              await call("writing_task.answer", {
                                task_id: task.data.id,
                                revision: task.revision,
                                question_id: task.data.question.id,
                                answer_id: crypto.randomUUID(),
                                answer,
                              }),
                            );
                            setAnswer("");
                          })
                        }
                      >
                        回答を保存
                      </button>
                    </>
                  )}
                  <TaskArtifactPanel
                    projectId={p.projectId}
                    task={task.data}
                    inspect={p.inspect}
                  />
                  <button
                    disabled={["waiting", "done", "cancelled"].includes(
                      task.data.state,
                    )}
                    onClick={() =>
                      work(async () => {
                        await p.resume(task.data);
                      })
                    }
                  >
                    この作業の再開を準備
                  </button>
                  <button
                    disabled={["waiting", "done", "cancelled"].includes(
                      task.data.state,
                    )}
                    onClick={() =>
                      work(async () => {
                        setTask(
                          await call("writing_task.finish", {
                            task_id: task.data.id,
                            revision: task.revision,
                          }),
                        );
                      })
                    }
                  >
                    結果を確認し作業を終了
                  </button>
                  <button
                    onClick={() =>
                      work(async () => {
                        setTask(
                          await call("writing_task.cancel", {
                            task_id: task.data.id,
                            revision: task.revision,
                          }),
                        );
                      })
                    }
                  >
                    作業を取り消す
                  </button>
                </section>
              )}
            </>
          )}
        </fieldset>
      </div>
    </aside>
  );
}
