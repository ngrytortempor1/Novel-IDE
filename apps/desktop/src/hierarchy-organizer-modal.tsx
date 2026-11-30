import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Sparkles,
  Wand2,
  Trash2,
  Check,
  X,
  AlertTriangle,
  FolderTree,
  FileText,
} from "lucide-react";
import {
  GRANULARITY_LABELS,
  PLANNED_KIND_LABELS,
  type HierarchyGranularity,
  type HierarchyPlan,
  type PlannedNode,
  type PlannedNodeKind,
} from "./auto-hierarchy";
import type { AIProvider } from "./ai-connection-settings";

type NodeItem = {
  id: string;
  parent: string;
  kind: string;
  title: string;
};

type Props = {
  open: boolean;
  projectId: string;
  nodes: NodeItem[];
  docs: Record<string, { content: string }>;
  activeNodeId?: string;
  provider: AIProvider;
  model: string;
  endpoint: string;
  activeApiProfileId?: string;
  onApplied: (firstCreatedId?: string) => void | Promise<void>;
  onClose: () => void;
};

const api = window.novel;

const ALL_KINDS: PlannedNodeKind[] = [
  "part",
  "chapter",
  "scene",
  "character",
  "world",
  "note",
  "reference",
  "term",
];

function computeDepths(nodes: PlannedNode[]): Record<string, number> {
  const byId = new Map(nodes.map((n) => [n.tempId, n]));
  const depths: Record<string, number> = {};
  const calc = (n: PlannedNode, seen = new Set<string>()): number => {
    if (depths[n.tempId] !== undefined) return depths[n.tempId];
    if (!n.parentTempId || seen.has(n.tempId)) {
      depths[n.tempId] = 0;
      return 0;
    }
    const parent = byId.get(n.parentTempId);
    if (!parent) {
      depths[n.tempId] = 0;
      return 0;
    }
    seen.add(n.tempId);
    const d = Math.min(3, calc(parent, seen) + 1);
    depths[n.tempId] = d;
    return d;
  };
  for (const n of nodes) calc(n);
  return depths;
}

export function HierarchyOrganizerModal(p: Props) {
  const candidateNodes = useMemo(
    () => p.nodes.filter((n) => !["part", "chapter"].includes(n.kind)),
    [p.nodes],
  );
  const [sourceId, setSourceId] = useState("");
  const [granularity, setGranularity] = useState<HierarchyGranularity>("flat");
  const [instruction, setInstruction] = useState("");
  const [plan, setPlan] = useState<HierarchyPlan | null>(null);
  const [planSourceId, setPlanSourceId] = useState("");
  const [keepOriginal, setKeepOriginal] = useState(true);
  const [busy, setBusy] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (!p.open) {
      wasOpenRef.current = false;
      return;
    }
    if (wasOpenRef.current) return;
    wasOpenRef.current = true;
    setError("");
    setNotice("");
    setPlan(null);
    setPlanSourceId("");
    const preferred =
      (p.activeNodeId && candidateNodes.find((n) => n.id === p.activeNodeId)?.id) ||
      candidateNodes.find((n) => n.kind === "note" && n.title.includes("プロット"))?.id ||
      candidateNodes.find((n) => n.kind === "note")?.id ||
      candidateNodes[0]?.id ||
      "";
    setSourceId(preferred);
  }, [p.open, p.activeNodeId, candidateNodes]);

  useEffect(() => {
    if (!p.open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === "Escape" && !busy && !applying) {
        e.preventDefault();
        e.stopPropagation();
        p.onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [p.open, busy, applying, p.onClose]);

  if (!p.open) return null;

  const depths = plan ? computeDepths(plan.nodes) : {};

  const loadSourceText = async (nodeId: string) => {
    const live = p.docs[nodeId];
    const nodeMeta = p.nodes.find((n) => n.id === nodeId);
    if (live && typeof live.content === "string") {
      return { title: nodeMeta?.title || "プロット", content: live.content };
    }
    const read = await api.call("document.read", {
      project_id: p.projectId,
      node_id: nodeId,
    });
    return {
      title: String(read?.title || nodeMeta?.title || "プロット"),
      content: String(read?.content || ""),
    };
  };

  const generatePlan = async (useAi: boolean) => {
    if (!sourceId) {
      setError("整理元の文書を選択してください。");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const src = await loadSourceText(sourceId);
      if (!src.content.trim()) {
        setError("選択した文書の本文が空です。先にプロットや下書きを書いてください。");
        setBusy(false);
        return;
      }
      const res: HierarchyPlan = await api.system("ai.organizeHierarchy", {
        project_id: p.projectId,
        source_node_id: sourceId,
        title: src.title,
        content: src.content,
        granularity,
        instruction: instruction.trim() || undefined,
        use_ai: useAi,
        provider: p.provider,
        model: p.model,
        endpoint: p.endpoint,
        ...(p.provider === "custom_api" && p.activeApiProfileId
          ? { api_profile_id: p.activeApiProfileId }
          : {}),
      });
      setPlan(res);
      setPlanSourceId(sourceId);
      setNotice(res.summary);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const updatePlannedNode = (tempId: string, patch: Partial<PlannedNode>) => {
    setPlan((prev) => {
      if (!prev) return prev;
      const demotedFromContainer =
        patch.kind !== undefined &&
        patch.kind !== "part" &&
        patch.kind !== "chapter";
      return {
        ...prev,
        nodes: prev.nodes.map((n) => {
          if (n.tempId === tempId) return { ...n, ...patch };
          if (demotedFromContainer && n.parentTempId === tempId) {
            return { ...n, parentTempId: "" };
          }
          return n;
        }),
      };
    });
  };

  const removePlannedNode = (tempId: string) => {
    setPlan((prev) => {
      if (!prev) return prev;
      const nextNodes = prev.nodes
        .filter((n) => n.tempId !== tempId)
        .map((n) => (n.parentTempId === tempId ? { ...n, parentTempId: "" } : n));
      return { ...prev, nodes: nextNodes };
    });
  };

  const applyPlan = async () => {
    if (!plan || !plan.nodes.length) return;
    setApplying(true);
    setError("");
    try {
      const idMap = new Map<string, string>();
      let firstCreatedId = "";
      let firstSceneId = "";
      for (const item of plan.nodes) {
        const parentRealId = item.parentTempId
          ? idMap.get(item.parentTempId) || ""
          : "";
        const created = await api.call("node.create", {
          project_id: p.projectId,
          kind: item.kind,
          title: item.title.trim() || "無題",
          content: item.content || "",
          parent: parentRealId,
        });
        if (created?.id) {
          idMap.set(item.tempId, created.id);
          if (!firstCreatedId) firstCreatedId = created.id;
          if (!firstSceneId && item.kind === "scene") firstSceneId = created.id;
        }
      }
      const deleteTargetId = planSourceId || sourceId;
      if (!keepOriginal && deleteTargetId && !idMap.has(deleteTargetId)) {
        await api.call("node.delete", {
          project_id: p.projectId,
          node_id: deleteTargetId,
        }).catch(() => {});
      }
      await p.onApplied(firstSceneId || firstCreatedId || undefined);
      p.onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setApplying(false);
    }
  };

  return (
    <div
      className="fork-studio-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy && !applying) p.onClose();
      }}
    >
      <section
        className="fork-studio-modal hierarchy-organizer-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="hierarchy-organizer-title"
        tabIndex={-1}
      >
        <header className="fork-studio-header">
          <div className="fork-studio-title">
            <FolderTree size={18} aria-hidden="true" />
            <div>
              <h2 id="hierarchy-organizer-title">プロット・下書きを自動階層分け</h2>
              <p className="muted">
                1枚のプロットやメモを章・場面・設定ノードへ分解し、適用前に編集できます。
              </p>
            </div>
          </div>
          <button
            type="button"
            className="fork-studio-close"
            title="閉じる"
            aria-label="閉じる"
            disabled={busy || applying}
            onClick={p.onClose}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </header>

        {error && (
          <div className="fork-studio-error" role="alert">
            <AlertTriangle size={15} /> <span>{error}</span>
          </div>
        )}
        {notice && (
          <div className="harness-studio-notice" role="status">
            <Check size={15} /> <span>{notice}</span>
          </div>
        )}

        <div className="fork-studio-body">
          <div className="fork-form-grid">
            <label>
              <span>整理元の文書（プロット・メモ・長文本文）</span>
              <select
                value={sourceId}
                disabled={busy || applying}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setSourceId(nextId);
                  if (plan && nextId !== planSourceId) {
                    setPlan(null);
                    setPlanSourceId("");
                    setNotice("");
                  }
                }}
              >
                {!candidateNodes.length && <option value="">文書がありません</option>}
                {candidateNodes.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.title} ({PLANNED_KIND_LABELS[n.kind as PlannedNodeKind] || n.kind})
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>追加の整理指示（任意）</span>
              <input
                value={instruction}
                disabled={busy || applying}
                placeholder="例：会話中心の3場面に分け、登場人物を別ファイルへ分離"
                onChange={(e) => setInstruction(e.target.value)}
              />
            </label>
          </div>

          <div className="hierarchy-granularity-row">
            <span className="hierarchy-section-label">階層の粒度:</span>
            <div className="hierarchy-granularity-pills">
              {(["flat", "standard", "detailed"] as HierarchyGranularity[]).map((g) => (
                <button
                  key={g}
                  type="button"
                  aria-pressed={granularity === g}
                  disabled={busy || applying}
                  className={granularity === g ? "is-active" : ""}
                  onClick={() => setGranularity(g)}
                  title={GRANULARITY_LABELS[g].description}
                >
                  {GRANULARITY_LABELS[g].label}
                </button>
              ))}
            </div>
          </div>
          <p className="muted hierarchy-granularity-desc">
            {GRANULARITY_LABELS[granularity].description}
          </p>

          <div className="hierarchy-action-bar">
            <button
              type="button"
              className="primary"
              disabled={busy || applying || !sourceId}
              title={
                p.provider === "mock"
                  ? "現在デモ接続のため、ローカルの自動判定で階層案を作成します"
                  : "選択中のAI接続を使って階層案を作成します"
              }
              onClick={() => void generatePlan(true)}
            >
              <Sparkles size={14} aria-hidden="true" />{" "}
              {busy
                ? "階層案を作成中…"
                : p.provider === "mock"
                  ? "AIで階層案を作成（デモ接続）"
                  : "AIで階層案を作成"}
            </button>
            <button
              type="button"
              disabled={busy || applying || !sourceId}
              onClick={() => void generatePlan(false)}
            >
              <Wand2 size={14} /> ローカル自動判定（オフライン）
            </button>
          </div>

          {plan && (
            <div className="hierarchy-preview-section">
              {plan.warnings.length > 0 && (
                <div className="hierarchy-warnings">
                  {plan.warnings.map((w, i) => (
                    <div key={i}>
                      <AlertTriangle size={13} /> <span>{w}</span>
                    </div>
                  ))}
                </div>
              )}

              <div className="hierarchy-preview-head">
                <strong>
                  作成プレビュー（{plan.nodes.length}件 ·{" "}
                  {plan.source === "ai" ? "AI提案" : "ローカル自動判定"}）
                </strong>
                <label className="checkbox">
                  <input
                    type="checkbox"
                    checked={keepOriginal}
                    disabled={applying}
                    onChange={(e) => setKeepOriginal(e.target.checked)}
                  />
                  <span>
                    元の文書はそのまま残す（推奨）
                    {!keepOriginal && " ※適用後に元の文書は削除されます"}
                  </span>
                </label>
              </div>

              <div className="hierarchy-tree-list">
                {plan.nodes.map((node) => {
                  const depth = depths[node.tempId] || 0;
                  return (
                    <div
                      key={node.tempId}
                      className="hierarchy-tree-row"
                      style={{ marginLeft: `${depth * 22}px` }}
                    >
                      <div className="hierarchy-tree-row-top">
                        <select
                          aria-label="ノード種別"
                          value={node.kind}
                          disabled={applying}
                          onChange={(e) =>
                            updatePlannedNode(node.tempId, {
                              kind: e.target.value as PlannedNodeKind,
                            })
                          }
                        >
                          {ALL_KINDS.map((k) => (
                            <option key={k} value={k}>
                              {PLANNED_KIND_LABELS[k]}
                            </option>
                          ))}
                        </select>
                        <input
                          aria-label="ノードタイトル"
                          value={node.title}
                          disabled={applying}
                          onChange={(e) =>
                            updatePlannedNode(node.tempId, { title: e.target.value })
                          }
                        />
                        <span className="hierarchy-char-badge">
                          <FileText size={12} /> {node.content.length}字
                        </span>
                        <button
                          type="button"
                          title="この項目を除外"
                          aria-label={`「${node.title || "無題"}」を除外`}
                          disabled={applying}
                          onClick={() => removePlannedNode(node.tempId)}
                        >
                          <Trash2 size={13} aria-hidden="true" />
                        </button>
                      </div>
                      {(node.content || node.memo) && (
                        <details className="hierarchy-content-preview">
                          <summary>
                            {node.memo ? `${node.memo} · ` : ""}本文プレビュー
                          </summary>
                          <pre>{node.content || "（本文なし）"}</pre>
                        </details>
                      )}
                    </div>
                  );
                })}
                {!plan.nodes.length && (
                  <p className="muted">作成する項目がありません。再度生成してください。</p>
                )}
              </div>

              <div className="harness-form-actions">
                <button
                  type="button"
                  disabled={applying}
                  onClick={p.onClose}
                >
                  キャンセル
                </button>
                <button
                  type="button"
                  className="primary"
                  disabled={applying || !plan.nodes.length}
                  onClick={() => void applyPlan()}
                >
                  <Check size={14} aria-hidden="true" />{" "}
                  {applying
                    ? "作成中…"
                    : `この階層で ${plan.nodes.length} 件の文書を作成`}
                </button>
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
