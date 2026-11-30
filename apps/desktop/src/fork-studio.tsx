import React, { useEffect, useMemo, useRef, useState } from "react";
import { GitBranch, GitCompare, Sparkles, Check, AlertTriangle, X, FolderOpen } from "lucide-react";
import {
  FORK_PRESETS,
  computeLineDiff,
  resolvePresetNodes,
  suggestForkName,
  type ForkPresetId,
  type ForkWorldMode,
} from "./fork-presets";

type NodeItem = {
  id: string;
  title: string;
  kind: string;
  parent?: string;
};

type PlanDep = {
  id: string;
  title: string;
  kind: string;
  reason: string;
};

type PlanResult = {
  selected_ids: string[];
  resolved_ids: string[];
  auto_added: PlanDep[];
  missing_dependencies: PlanDep[];
  summary: {
    scene_count: number;
    reference_count: number;
    total_nodes: number;
    total_chars: number;
    total_bytes: number;
    asset_count: number;
    within_limits: boolean;
  };
};

type LineageEntry = {
  project_id: string;
  name: string;
  mode: string;
  boundary: string;
  parent_project_id: string | null;
  preset?: string | null;
  missing?: boolean;
  scene_count: number;
  mapped_count: number;
};

type LineageResult = {
  current: LineageEntry;
  ancestors: LineageEntry[];
  children: LineageEntry[];
  siblings: LineageEntry[];
  root_project_id: string;
};

type DiffItem = {
  child_node_id: string | null;
  parent_node_id: string | null;
  title: string;
  kind: string;
  status: "unchanged" | "modified" | "parent_deleted" | "child_only" | "child_deleted";
  parent_chars: number;
  child_chars: number;
  char_delta: number;
};

type DiffDetail = {
  child_node_id: string | null;
  parent_node_id: string | null;
  title: string;
  kind: string;
  status: string;
  parent_content: string;
  child_content: string;
};

type DiffResult = {
  parent_project_id: string | null;
  parent_name: string | null;
  parent_available: boolean;
  items: DiffItem[];
  detail: DiffDetail | null;
};

type Props = {
  open: boolean;
  initialTab?: "create" | "lineage";
  projectId: string;
  projectName: string;
  nodes: NodeItem[];
  activeNodeId?: string;
  save: () => Promise<boolean>;
  onOpenProject: (projectId: string) => Promise<void>;
  onOpenNode: (nodeId: string) => void;
  onClose: () => void;
};

const api = window.novel;

const modeLabels: Record<ForkWorldMode, string> = {
  if: "特定時点からのIF",
  original: "原作準拠・番外編",
  au: "別世界・パロディ",
};

const shortModeLabels: Record<string, string> = {
  original: "原作準拠",
  if: "IF分岐",
  au: "別世界",
};

const kindLabels: Record<string, string> = {
  scene: "場面",
  character: "人物",
  world: "世界観",
  glossary: "用語",
  memo: "メモ",
  chapter: "章",
  part: "部",
};

const diffStatusLabels: Record<DiffItem["status"], string> = {
  modified: "変更あり",
  unchanged: "同じ",
  child_only: "分岐先で追加",
  parent_deleted: "元で削除",
  child_deleted: "先で削除",
};

export function ForkStudioModal(p: Props) {
  const [tab, setTab] = useState<"create" | "lineage">(p.initialTab || "create");
  const [preset, setPreset] = useState<ForkPresetId>("full-if");
  const [anchorNodeId, setAnchorNodeId] = useState<string>("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [autoInclude, setAutoInclude] = useState(true);
  const [mode, setMode] = useState<ForkWorldMode>("if");
  const [boundary, setBoundary] = useState("");
  const [forkName, setForkName] = useState("");
  const [nameEdited, setNameEdited] = useState(false);
  const [boundaryEdited, setBoundaryEdited] = useState(false);

  const [plan, setPlan] = useState<PlanResult | null>(null);
  const [planning, setPlanning] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const [lineage, setLineage] = useState<LineageResult | null>(null);
  const [diff, setDiff] = useState<DiffResult | null>(null);
  const [selectedDiffNode, setSelectedDiffNode] = useState<string>("");
  const [loadingLineage, setLoadingLineage] = useState(false);

  const operationIdRef = useRef(crypto.randomUUID());

  const leafScenes = useMemo(
    () => p.nodes.filter((n) => n.kind === "scene"),
    [p.nodes],
  );
  const leafRefs = useMemo(
    () => p.nodes.filter((n) => !["part", "chapter", "scene"].includes(n.kind)),
    [p.nodes],
  );

  // Initialize state cleanly whenever modal opens or project changes
  useEffect(() => {
    if (!p.open) return;
    setTab(p.initialTab || "create");
    const defaultAnchor =
      leafScenes.find((s) => s.id === p.activeNodeId)?.id ||
      leafScenes[leafScenes.length - 1]?.id ||
      "";
    setAnchorNodeId(defaultAnchor);
    setPreset("full-if");
    setMode("if");
    setAutoInclude(true);
    setSelectedIds(resolvePresetNodes("full-if", p.nodes, defaultAnchor));
    setForkName(suggestForkName(p.projectName, "full-if"));
    setBoundary("");
    setNameEdited(false);
    setBoundaryEdited(false);
    setError("");
    setSelectedDiffNode("");
    operationIdRef.current = crypto.randomUUID();
  }, [p.open, p.projectId, p.initialTab]);

  useEffect(() => {
    if (!p.open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === "Escape" && !submitting) {
        e.preventDefault();
        e.stopPropagation();
        p.onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [p.open, submitting, p.onClose]);

  const applyPreset = (
    nextPreset: ForkPresetId,
    nextAnchor: string = anchorNodeId,
  ) => {
    setPreset(nextPreset);
    operationIdRef.current = crypto.randomUUID();
    const spec = FORK_PRESETS.find((item) => item.id === nextPreset);
    if (spec) setMode(spec.defaultMode);

    if (nextPreset !== "custom") {
      setSelectedIds(resolvePresetNodes(nextPreset, p.nodes, nextAnchor));
    }

    const anchorTitle = p.nodes.find((n) => n.id === nextAnchor)?.title;
    if (!nameEdited) {
      setForkName(suggestForkName(p.projectName, nextPreset, anchorTitle));
    }
    if (!boundaryEdited) {
      setBoundary(
        nextPreset === "from-here" && anchorTitle
          ? `「${anchorTitle}」の展開から分岐`
          : "",
      );
    }
  };

  // Run live dependency/size preflight whenever selection changes
  useEffect(() => {
    if (!p.open || tab !== "create" || !p.projectId) return;
    let cancelled = false;
    setPlanning(true);
    const timer = window.setTimeout(() => {
      void api
        .call("world_branch.plan", {
          project_id: p.projectId,
          node_ids: selectedIds,
          auto_include_dependencies: autoInclude,
        })
        .then((res: PlanResult) => {
          if (!cancelled) {
            setPlan(res);
            setError("");
          }
        })
        .catch((err: unknown) => {
          if (!cancelled) {
            setPlan(null);
            setError(err instanceof Error ? err.message : String(err));
          }
        })
        .finally(() => {
          if (!cancelled) setPlanning(false);
        });
    }, 60);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [p.open, p.projectId, tab, selectedIds, autoInclude]);

  // Load lineage and parent diff when viewing lineage tab
  useEffect(() => {
    if (!p.open || tab !== "lineage" || !p.projectId) return;
    let cancelled = false;
    setLoadingLineage(true);
    void Promise.all([
      api.call("world_branch.lineage", { project_id: p.projectId }),
      api.call("world_branch.diff", {
        project_id: p.projectId,
        ...(selectedDiffNode ? { node_id: selectedDiffNode } : {}),
      }),
    ])
      .then(([lin, df]: [LineageResult, DiffResult]) => {
        if (cancelled) return;
        setLineage(lin);
        setDiff(df);
        if (!selectedDiffNode && df.items.length > 0) {
          const firstChanged =
            df.items.find((i) => i.child_node_id && i.status === "modified") ||
            df.items.find((i) => i.child_node_id);
          if (firstChanged?.child_node_id) {
            setSelectedDiffNode(firstChanged.child_node_id);
          }
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : String(err));
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingLineage(false);
      });
    return () => {
      cancelled = true;
    };
  }, [p.open, p.projectId, tab, selectedDiffNode]);

  const diffLines = useMemo(() => {
    if (!diff?.detail) return [];
    return computeLineDiff(diff.detail.parent_content, diff.detail.child_content);
  }, [diff?.detail]);

  if (!p.open) return null;

  const handleToggleNode = (id: string, checked: boolean) => {
    operationIdRef.current = crypto.randomUUID();
    setSelectedIds((prev) =>
      checked ? [...new Set([...prev, id])] : prev.filter((item) => item !== id),
    );
  };

  const handleCreateFork = async () => {
    if (submitting || !forkName.trim()) return;
    setSubmitting(true);
    setError("");
    try {
      const saved = await p.save();
      if (!saved) {
        throw new Error("未保存の原稿を保存してから分岐してください。");
      }
      const latestBranch = await api.call("world_branch.get", {
        project_id: p.projectId,
      });
      const created = await api.call("world_branch.fork", {
        project_id: p.projectId,
        operation_id: operationIdRef.current,
        revision: latestBranch.revision || "",
        name: forkName.trim(),
        node_ids: selectedIds,
        mode,
        boundary: boundary.trim(),
        preset,
        auto_include_dependencies: autoInclude,
      });
      await p.onOpenProject(created.project_id);
      p.onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const canFork =
    !!forkName.trim() &&
    !submitting &&
    (autoInclude || !plan?.missing_dependencies.length) &&
    (plan ? plan.summary.within_limits : true);

  return (
    <div
      className="fork-studio-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !submitting) p.onClose();
      }}
    >
      <section
        className="fork-studio-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="fork-studio-title"
        tabIndex={-1}
      >
        <header className="fork-studio-header">
          <div className="fork-studio-title">
            <GitBranch size={18} aria-hidden="true" />
            <div>
              <h2 id="fork-studio-title">分岐スタジオ</h2>
              <p className="muted">
                「{p.projectName || "現在の作品"}」を残して別案・スピンオフを作成・比較。
              </p>
            </div>
          </div>
          <div className="fork-studio-tabs" role="tablist" aria-label="分岐スタジオの切替">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "create"}
              className={tab === "create" ? "active" : ""}
              onClick={() => {
                setError("");
                setTab("create");
              }}
            >
              <Sparkles size={14} aria-hidden="true" /> 新しく分岐する
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "lineage"}
              className={tab === "lineage" ? "active" : ""}
              onClick={() => {
                setError("");
                setTab("lineage");
              }}
            >
              <GitCompare size={14} aria-hidden="true" /> 分岐ツリー・元作品と比較
            </button>
            <button
              type="button"
              className="fork-studio-close"
              title="閉じる"
              aria-label="分岐スタジオを閉じる"
              disabled={submitting}
              onClick={p.onClose}
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        </header>

        {error && (
          <div className="fork-studio-error" role="alert">
            <AlertTriangle size={15} aria-hidden="true" /> <span>{error}</span>
          </div>
        )}

        {tab === "create" ? (
          <div className="fork-studio-body" role="tabpanel" aria-label="新しく分岐する">
            <div className="fork-section">
              <div className="fork-section-label">1. どう分岐しますか？（選ぶだけで範囲を自動設定）</div>
              <div className="fork-preset-grid">
                {FORK_PRESETS.map((item) => {
                  const active = preset === item.id;
                  return (
                    <button
                      type="button"
                      key={item.id}
                      aria-pressed={active}
                      className={`fork-preset-card${active ? " is-active" : ""}`}
                      onClick={() => applyPreset(item.id)}
                    >
                      <div className="fork-preset-head">
                        <strong>{item.title}</strong>
                        {item.badge && <span className="fork-badge">{item.badge}</span>}
                      </div>
                      <span>{item.summary}</span>
                    </button>
                  );
                })}
              </div>

              {preset === "from-here" && leafScenes.length > 0 && (
                <label className="fork-inline-field">
                  <span>どこまでの場面を引き継ぐか</span>
                  <select
                    value={anchorNodeId}
                    onChange={(e) => {
                      const next = e.target.value;
                      setAnchorNodeId(next);
                      applyPreset("from-here", next);
                    }}
                  >
                    {leafScenes.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.title}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>

            <div className="fork-section fork-form-grid">
              <label>
                <span>新しい作品名</span>
                <input
                  value={forkName}
                  maxLength={500}
                  onChange={(e) => {
                    setForkName(e.target.value);
                    setNameEdited(true);
                    operationIdRef.current = crypto.randomUUID();
                  }}
                />
              </label>

              <div className="fork-mode-group">
                <span>分岐先の扱い（元作品は変わりません）</span>
                <div className="fork-mode-pills">
                  {(["if", "original", "au"] as ForkWorldMode[]).map((m) => (
                    <button
                      type="button"
                      key={m}
                      aria-pressed={mode === m}
                      className={mode === m ? "active" : ""}
                      onClick={() => {
                        setMode(m);
                        operationIdRef.current = crypto.randomUUID();
                      }}
                    >
                      {modeLabels[m]}
                    </button>
                  ))}
                </div>
              </div>

              <label className="fork-full-span">
                <span>分岐点・ねらいのメモ（任意）</span>
                <input
                  value={boundary}
                  maxLength={4096}
                  placeholder="例：第3章で港へ向かわず、山に残るルート"
                  onChange={(e) => {
                    setBoundary(e.target.value);
                    setBoundaryEdited(true);
                    operationIdRef.current = crypto.randomUUID();
                  }}
                />
              </label>
            </div>

            <div className="fork-plan-bar">
              <div className="fork-plan-summary">
                {planning ? (
                  <span className="muted">引き継ぐ内容を確認中…</span>
                ) : plan ? (
                  <>
                    <Check size={15} />
                    <span>
                      複製内容：<strong>本文 {plan.summary.scene_count}件</strong> ・{" "}
                      <strong>設定/資料 {plan.summary.reference_count}件</strong>（約{" "}
                      {plan.summary.total_chars.toLocaleString()}文字
                      {plan.summary.asset_count > 0
                        ? `・画像等 ${plan.summary.asset_count}件`
                        : ""}
                      ）
                    </span>
                  </>
                ) : null}
              </div>

              <label className="fork-auto-dep-toggle">
                <input
                  type="checkbox"
                  checked={autoInclude}
                  onChange={(e) => {
                    setAutoInclude(e.target.checked);
                    operationIdRef.current = crypto.randomUUID();
                  }}
                />
                <span>リンク・場面カードで参照している人物や資料を自動で含める（推奨）</span>
              </label>

              {plan && autoInclude && plan.auto_added.length > 0 && (
                <details className="fork-dep-details">
                  <summary>
                    依存関係を自動補完（+{plan.auto_added.length}件を一緒に複製）
                  </summary>
                  <ul>
                    {plan.auto_added.map((dep) => (
                      <li key={dep.id}>
                        <strong>{dep.title}</strong>
                        <small>{kindLabels[dep.kind] || dep.kind}</small>
                        <span>{dep.reason}</span>
                      </li>
                    ))}
                  </ul>
                </details>
              )}

              {plan && !autoInclude && plan.missing_dependencies.length > 0 && (
                <div className="fork-dep-warning">
                  <div>
                    <strong>参照先の選択が不足しています（{plan.missing_dependencies.length}件）</strong>
                    <ul>
                      {plan.missing_dependencies.map((dep) => (
                        <li key={dep.id}>
                          {dep.title}（{dep.reason}）
                        </li>
                      ))}
                    </ul>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedIds((prev) => [
                        ...new Set([...prev, ...plan.missing_dependencies.map((d) => d.id)]),
                      ]);
                      operationIdRef.current = crypto.randomUUID();
                    }}
                  >
                    不足分をまとめて選択する
                  </button>
                </div>
              )}
            </div>

            <details className="fork-advanced-select" open={preset === "custom"}>
              <summary>
                詳細選択（対象を手動で調整：直接選択 {selectedIds.length}件）
              </summary>
              <div className="fork-select-toolbar">
                <button
                  type="button"
                  onClick={() =>
                    setSelectedIds(resolvePresetNodes("full-if", p.nodes, anchorNodeId))
                  }
                >
                  すべて選択
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setSelectedIds(resolvePresetNodes("world-spinoff", p.nodes, anchorNodeId))
                  }
                >
                  設定・人物のみ
                </button>
                <button type="button" onClick={() => setSelectedIds([])}>
                  すべて解除
                </button>
              </div>
              <div className="fork-node-columns">
                <div>
                  <h4>本文・場面 ({leafScenes.length})</h4>
                  <div className="fork-node-list">
                    {leafScenes.map((n) => (
                      <label key={n.id}>
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(n.id)}
                          onChange={(e) => handleToggleNode(n.id, e.target.checked)}
                        />
                        <span>{n.title}</span>
                      </label>
                    ))}
                  </div>
                </div>
                <div>
                  <h4>人物・世界観・資料 ({leafRefs.length})</h4>
                  <div className="fork-node-list">
                    {leafRefs.map((n) => (
                      <label key={n.id}>
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(n.id)}
                          onChange={(e) => handleToggleNode(n.id, e.target.checked)}
                        />
                        <span>
                          {n.title} <small>({kindLabels[n.kind] || n.kind})</small>
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
              </div>
            </details>

            <footer className="fork-studio-footer">
              <button
                type="button"
                disabled={submitting}
                onClick={p.onClose}
              >
                キャンセル
              </button>
              <button
                type="button"
                className="primary"
                disabled={!canFork}
                onClick={() => void handleCreateFork()}
              >
                {submitting ? "分岐を作成中…" : "この内容で分岐して開く"}
              </button>
            </footer>
          </div>
        ) : (
          <div className="fork-studio-body" role="tabpanel" aria-label="分岐ツリー・元作品と比較">
            {loadingLineage ? (
              <p className="muted">分岐ツリーと差分を読み込んでいます…</p>
            ) : (
              <>
                {lineage && (
                  <div className="fork-lineage-section">
                    <h3>作品の分岐ツリー</h3>
                    <div className="fork-lineage-chain">
                      {lineage.ancestors.map((anc, idx) => (
                        <div className="fork-lineage-card" key={`${anc.project_id}-${idx}`}>
                          <div className="fork-lineage-meta">
                            <span className="fork-lineage-role">
                              {idx === 0 ? "ルーツ作品" : "親作品"}
                            </span>
                            <span className="fork-badge">
                              {shortModeLabels[anc.mode] || anc.mode}
                            </span>
                          </div>
                          <strong>{anc.name}</strong>
                          {anc.boundary && <p className="muted">{anc.boundary}</p>}
                          <div className="fork-lineage-actions">
                            <span>場面 {anc.scene_count}件</span>
                            {!anc.missing && (
                              <button
                                type="button"
                                onClick={() =>
                                  void p.onOpenProject(anc.project_id).then(p.onClose)
                                }
                              >
                                <FolderOpen size={13} /> 開く
                              </button>
                            )}
                          </div>
                        </div>
                      ))}

                      <div className="fork-lineage-card is-current">
                        <div className="fork-lineage-meta">
                          <span className="fork-lineage-role">現在の作品</span>
                          <span className="fork-badge">
                            {shortModeLabels[lineage.current.mode] || lineage.current.mode}
                          </span>
                        </div>
                        <strong>{lineage.current.name}</strong>
                        {lineage.current.boundary && (
                          <p className="muted">{lineage.current.boundary}</p>
                        )}
                        <div className="fork-lineage-actions">
                          <span>場面 {lineage.current.scene_count}件</span>
                        </div>
                      </div>
                    </div>

                    {(lineage.children.length > 0 || lineage.siblings.length > 0) && (
                      <div className="fork-related-grid">
                        {lineage.children.length > 0 && (
                          <div>
                            <h4>この作品からの分岐 ({lineage.children.length})</h4>
                            <div className="fork-related-list">
                              {lineage.children.map((child) => (
                                <div className="fork-lineage-card" key={child.project_id}>
                                  <div className="fork-lineage-meta">
                                    <strong>{child.name}</strong>
                                    <span className="fork-badge">
                                      {shortModeLabels[child.mode] || child.mode}
                                    </span>
                                  </div>
                                  {child.boundary && <p className="muted">{child.boundary}</p>}
                                  <div className="fork-lineage-actions">
                                    <span>場面 {child.scene_count}件</span>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void p.onOpenProject(child.project_id).then(p.onClose)
                                      }
                                    >
                                      <FolderOpen size={13} /> 開く
                                    </button>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                        {lineage.siblings.length > 0 && (
                          <div>
                            <h4>同じ親を持つ姉妹分岐 ({lineage.siblings.length})</h4>
                            <div className="fork-related-list">
                              {lineage.siblings.map((sib) => (
                                <div className="fork-lineage-card" key={sib.project_id}>
                                  <div className="fork-lineage-meta">
                                    <strong>{sib.name}</strong>
                                    <span className="fork-badge">
                                      {shortModeLabels[sib.mode] || sib.mode}
                                    </span>
                                  </div>
                                  {sib.boundary && <p className="muted">{sib.boundary}</p>}
                                  <div className="fork-lineage-actions">
                                    <span>場面 {sib.scene_count}件</span>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void p.onOpenProject(sib.project_id).then(p.onClose)
                                      }
                                    >
                                      <FolderOpen size={13} /> 開く
                                    </button>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                <div className="fork-diff-section">
                  <h3>元作品との比較</h3>
                  {!diff?.parent_available ? (
                    <p className="muted">
                      この作品には参照可能な元作品がありません（または最上位の原本です）。「新しく分岐する」から別案を作ると、ここで元作品との差分を確認できます。
                    </p>
                  ) : (
                    <div className="fork-diff-layout">
                      <div className="fork-diff-files">
                        <p className="muted">比較元：{diff.parent_name}</p>
                        {diff.items.map((item, idx) => {
                          const key = item.child_node_id || item.parent_node_id || String(idx);
                          const active =
                            !!item.child_node_id && item.child_node_id === selectedDiffNode;
                          return (
                            <button
                              type="button"
                              key={key}
                              disabled={!item.child_node_id}
                              className={`fork-diff-file${active ? " is-active" : ""}`}
                              onClick={() => {
                                if (item.child_node_id) setSelectedDiffNode(item.child_node_id);
                              }}
                            >
                              <span className="fork-diff-title">{item.title}</span>
                              <span className={`fork-diff-status status-${item.status}`}>
                                {diffStatusLabels[item.status]}
                                {item.char_delta !== 0
                                  ? ` (${item.char_delta > 0 ? "+" : ""}${item.char_delta}字)`
                                  : ""}
                              </span>
                            </button>
                          );
                        })}
                      </div>

                      <div className="fork-diff-viewer">
                        {diff.detail ? (
                          <>
                            <div className="fork-diff-viewer-head">
                              <strong>{diff.detail.title}</strong>
                              {diff.detail.child_node_id && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    p.onOpenNode(diff.detail!.child_node_id!);
                                    p.onClose();
                                  }}
                                >
                                  この原稿をエディタで開く
                                </button>
                              )}
                            </div>
                            <div className="fork-diff-lines">
                              {diffLines.map((line, i) => (
                                <div key={i} className={`fork-diff-line line-${line.type}`}>
                                  <span className="fork-diff-marker">
                                    {line.type === "added"
                                      ? "+"
                                      : line.type === "removed"
                                        ? "-"
                                        : " "}
                                  </span>
                                  <span className="fork-diff-text">{line.text || "\u00A0"}</span>
                                </div>
                              ))}
                            </div>
                          </>
                        ) : (
                          <p className="muted">左の一覧から文書を選ぶと、元作品との差分を表示します。</p>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
