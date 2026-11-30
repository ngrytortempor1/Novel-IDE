import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Cpu,
  Play,
  Square,
  RotateCcw,
  Shield,
  BarChart3,
  Check,
  AlertTriangle,
  X,
  RefreshCw,
  GitMerge,
  Settings,
} from "lucide-react";
import {
  defaultChimeraConfig,
  type ChimeraConfig,
  type ChimeraMetricsSummary,
  type ChimeraRoleEndpoint,
  type ChimeraRunState,
} from "./chimera-enclosure";

type NodeItem = {
  id: string;
  parent: string;
  kind: string;
  title: string;
};

type Props = {
  open: boolean;
  projectId: string;
  projectName: string;
  nodes: NodeItem[];
  harnesses: Array<{ id: string; name: string; kind: string }>;
  apiProfiles: Array<{ id: string; name: string; api: string; model: string }>;
  onOpenHarnessSettings: (tab?: "harnesses" | "providers") => void;
  onRefreshNodes: () => void | Promise<void>;
  onClose: () => void;
};

const api = window.novel;

const STATUS_LABELS: Record<string, string> = {
  PLANNING: "計画分割中",
  REVIEWING_PLAN: "計画レビュー中",
  PLANNED: "計画待機中",
  RUNNING: "並列実行中",
  SUPERVISING: "着地監督検品中",
  REWORKING: "構造化リワーク中",
  LANDING: "差分提案へ着地中",
  APPROVED: "監督承認・完了",
  FAILED: "失敗・停止",
  CANCELLED: "中断済み",
};

const TASK_STATUS_LABELS: Record<string, string> = {
  PENDING: "待機",
  RUNNING: "実行中",
  COMPLETED: "完了",
  FAILED: "失敗",
  LANDED: "着地済み",
};

const PHASE_LABELS: Record<string, string> = {
  init: "初期化",
  plan: "計画分割",
  review: "計画監督",
  execute: "並列実行",
  supervise: "着地監督",
  rework: "リワーク",
  landing: "差分着地",
  resume: "再開",
  end: "完了",
};

const FAILURE_CLASS_LABELS: Record<string, string> = {
  RATE_LIMIT_429: "レート制限 (429)",
  QUOTA_EXHAUSTED: "利用枠上限",
  TIMEOUT: "タイムアウト",
  CLI_NOT_FOUND: "CLI未検出",
  AUTH_ERROR: "認証エラー",
  PARSE_ERROR: "応答解析エラー",
  SUPERVISOR_REJECT: "監督差し戻し",
  CANCELLED: "中断",
  HARNESS_ERROR: "ハーネスエラー",
};

const RUNNING_STATUSES = new Set([
  "PLANNING",
  "REVIEWING_PLAN",
  "RUNNING",
  "SUPERVISING",
  "REWORKING",
  "LANDING",
]);

export function ChimeraStudioModal(p: Props) {
  const [tab, setTab] = useState<"run" | "config" | "metrics">("run");
  const [config, setConfig] = useState<ChimeraConfig>(defaultChimeraConfig());
  const [runs, setRuns] = useState<ChimeraRunState[]>([]);
  const [metrics, setMetrics] = useState<ChimeraMetricsSummary | null>(null);
  const [selectedRunId, setSelectedRunId] = useState("");
  const [goal, setGoal] = useState("");
  const [scopeNodeIds, setScopeNodeIds] = useState<string[]>([]);
  const [planOnly, setPlanOnly] = useState(false);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const docNodes = useMemo(
    () => p.nodes.filter((n) => !["part", "chapter"].includes(n.kind)),
    [p.nodes],
  );
  const nodeTitleMap = useMemo(
    () => new Map(p.nodes.map((n) => [n.id, n.title])),
    [p.nodes],
  );

  const selectedRunIdRef = useRef("");
  selectedRunIdRef.current = selectedRunId;

  const activeRun = useMemo(() => {
    if (selectedRunId) {
      return runs.find((r) => r.run_id === selectedRunId) || runs[0] || null;
    }
    return runs[0] || null;
  }, [runs, selectedRunId]);

  const isRunning = useMemo(
    () => runs.some((r) => RUNNING_STATUSES.has(r.status)),
    [runs],
  );

  const loadAll = async () => {
    const [cfg, listRes] = await Promise.all([
      api.system("chimera.config.get"),
      api.system("chimera.runs.list", { project_id: p.projectId }),
    ]);
    if (cfg) setConfig(cfg);
    if (listRes) {
      setRuns(listRes.runs || []);
      setMetrics(listRes.metrics || null);
      if (listRes.active_run_id) {
        setSelectedRunId(listRes.active_run_id);
      } else if (!selectedRunId && listRes.runs?.[0]?.run_id) {
        setSelectedRunId(listRes.runs[0].run_id);
      }
    }
  };

  useEffect(() => {
    if (!p.open || !p.projectId) return;
    setError("");
    setNotice("");
    void loadAll().catch((err) =>
      setError(err instanceof Error ? err.message : String(err)),
    );
  }, [p.open, p.projectId]);

  useEffect(() => {
    if (!p.open) return;
    return api.onEvent(({ event, data }: any) => {
      if (event === "chimera.state" && data?.project_id === p.projectId) {
        setRuns((prev) => {
          const idx = prev.findIndex((r) => r.run_id === data.run_id);
          if (idx >= 0) {
            const copy = [...prev];
            copy[idx] = data;
            return copy;
          }
          return [data, ...prev];
        });
        const currentSelected = selectedRunIdRef.current;
        if (!currentSelected || currentSelected === data.run_id) {
          setSelectedRunId(data.run_id);
        }
        if (data.status === "APPROVED" || data.status === "FAILED" || data.status === "CANCELLED") {
          void p.onRefreshNodes();
          void api
            .system("chimera.runs.list", { project_id: p.projectId })
            .then((res) => {
              if (res?.metrics) setMetrics(res.metrics);
            })
            .catch(() => {});
        }
      }
    });
  }, [p.open, p.projectId]);

  useEffect(() => {
    if (!p.open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === "Escape" && !busy) {
        e.preventDefault();
        e.stopPropagation();
        p.onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [p.open, busy, p.onClose]);

  if (!p.open) return null;

  const handleStart = async () => {
    if (!goal.trim()) {
      setError("依頼文（ゴール）を入力してください。");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await api.system("chimera.run.start", {
        project_id: p.projectId,
        goal: goal.trim(),
        ...(scopeNodeIds.length ? { node_ids: scopeNodeIds } : {}),
        plan_only: planOnly,
      });
      if (res?.state) {
        setRuns((prev) => [res.state, ...prev.filter((r) => r.run_id !== res.state.run_id)]);
        setSelectedRunId(res.state.run_id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleResume = async (runId: string) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await api.system("chimera.run.resume", {
        project_id: p.projectId,
        run_id: runId,
      });
      if (res?.state) {
        setRuns((prev) => [res.state, ...prev.filter((r) => r.run_id !== res.state.run_id)]);
        setSelectedRunId(res.state.run_id);
      }
      setTab("run");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleCancel = async () => {
    setBusy(true);
    setError("");
    try {
      await api.system("chimera.run.cancel");
      setNotice("実行中タスクへ停止要求を送りました。");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleManualLand = async (runId: string) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api.system("chimera.run.land", {
        project_id: p.projectId,
        run_id: runId,
      });
      await p.onRefreshNodes();
      setNotice("完了タスクを差分提案・下書きへ着地しました。AIサイドバーから差分を承認できます。");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveConfig = async () => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const saved = await api.system("chimera.config.save", config);
      setConfig(saved);
      setNotice("Chimera 編成とガードレール設定を保存しました。");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const renderEndpointEditor = (
    roleKey: "planner" | "supervisor" | "worker",
    title: string,
    hint: string,
  ) => {
    const ep = config[roleKey];
    const update = (next: ChimeraRoleEndpoint) =>
      setConfig((prev) => ({ ...prev, [roleKey]: next }));

    return (
      <div className="chimera-role-card">
        <div>
          <strong>{title}</strong>
          <p className="muted">{hint}</p>
        </div>
        <div className="chimera-role-controls">
          <select
            aria-label={`${title} の接続種別`}
            value={ep.kind}
            onChange={(e) => {
              const k = e.target.value as ChimeraRoleEndpoint["kind"];
              if (k === "dsh_profile") {
                update({ kind: "dsh_profile", profileId: p.apiProfiles[0]?.id || "" });
              } else if (k === "harness") {
                update({ kind: "harness", harnessId: p.harnesses[0]?.id || "" });
              } else if (k === "openai") {
                update({ kind: "openai", model: "gpt-4.1-mini" });
              } else if (k === "local") {
                update({
                  kind: "local",
                  endpoint: "http://127.0.0.1:11434/v1",
                  model: "qwen2.5:14b",
                });
              } else {
                update({ kind: "heuristic" });
              }
            }}
          >
            <option value="harness">カスタムハーネス（公式 Vibe CLI 等）</option>
            <option value="dsh_profile">DSH互換 APIプロファイル（Gemini / DeepSeek / Claude）</option>
            <option value="openai">OpenAI API</option>
            <option value="local">ローカルモデル（Ollama等）</option>
            <option value="heuristic">ローカル自動判定（APIなし・テスト向け）</option>
          </select>

          {ep.kind === "harness" && (
            <select
              aria-label={`${title} のカスタムハーネス`}
              value={ep.harnessId}
              onChange={(e) => update({ kind: "harness", harnessId: e.target.value })}
            >
              {!p.harnesses.length && (
                <option value="">未登録（上の「Vibe・DSH API を追加・管理…」から追加）</option>
              )}
              {p.harnesses.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.name} ({h.kind})
                </option>
              ))}
            </select>
          )}

          {ep.kind === "dsh_profile" && (
            <select
              aria-label={`${title} のDSH APIプロファイル`}
              value={ep.profileId}
              onChange={(e) => update({ kind: "dsh_profile", profileId: e.target.value })}
            >
              {!p.apiProfiles.length && (
                <option value="">未登録（上の「Vibe・DSH API を追加・管理…」から追加）</option>
              )}
              {p.apiProfiles.map((pr) => (
                <option key={pr.id} value={pr.id}>
                  {pr.name} ({pr.api} · {pr.model})
                </option>
              ))}
            </select>
          )}

          {ep.kind === "openai" && (
            <input
              aria-label={`${title} のOpenAIモデル`}
              value={ep.model}
              placeholder="gpt-4.1-mini"
              onChange={(e) => update({ kind: "openai", model: e.target.value })}
            />
          )}

          {ep.kind === "local" && (
            <div className="chimera-local-inputs">
              <input
                aria-label={`${title} のローカルエンドポイント`}
                value={ep.endpoint}
                placeholder="http://127.0.0.1:11434/v1"
                onChange={(e) =>
                  update({ kind: "local", endpoint: e.target.value, model: ep.model })
                }
              />
              <input
                aria-label={`${title} のローカルモデル`}
                value={ep.model}
                placeholder="qwen2.5:14b"
                onChange={(e) =>
                  update({ kind: "local", endpoint: ep.endpoint, model: e.target.value })
                }
              />
            </div>
          )}
        </div>
      </div>
    );
  };

  const stageStep = (() => {
    if (!activeRun) return 0;
    switch (activeRun.status) {
      case "PLANNING":
        return 1;
      case "REVIEWING_PLAN":
      case "PLANNED":
        return 2;
      case "RUNNING":
        return 3;
      case "SUPERVISING":
      case "REWORKING":
        return 4;
      case "LANDING":
        return 5;
      case "APPROVED":
        return 6;
      default:
        return 0;
    }
  })();

  return (
    <div
      className="fork-studio-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) p.onClose();
      }}
    >
      <section
        className="fork-studio-modal chimera-studio-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="chimera-studio-title"
        tabIndex={-1}
      >
        <header className="fork-studio-header">
          <div className="fork-studio-title">
            <Cpu size={18} aria-hidden="true" />
            <div>
              <h2 id="chimera-studio-title">Chimera 並列執筆オーケストレーター</h2>
              <p className="muted">
                計画分割 → 並列執筆 → 監督検品 → 差分承認着地までを一貫制御。
              </p>
            </div>
          </div>
          <div className="fork-studio-tabs" role="tablist" aria-label="Chimera スタジオの切替">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "run"}
              className={tab === "run" ? "active" : ""}
              onClick={() => setTab("run")}
            >
              <Play size={14} aria-hidden="true" /> オーケストレーション実行
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "config"}
              className={tab === "config" ? "active" : ""}
              onClick={() => setTab("config")}
            >
              <Shield size={14} aria-hidden="true" /> 役割編成・ガードレール
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "metrics"}
              className={tab === "metrics" ? "active" : ""}
              onClick={() => setTab("metrics")}
            >
              <BarChart3 size={14} aria-hidden="true" /> 実行履歴・メトリクス
            </button>
            <button
              type="button"
              className="fork-studio-close"
              title="閉じる"
              aria-label="閉じる"
              disabled={busy}
              onClick={p.onClose}
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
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

        {tab === "run" ? (
          <div className="fork-studio-body" role="tabpanel" aria-label="オーケストレーション実行">
            <div className="chimera-composer">
              <label className="fork-full-span">
                <span>全体の執筆・改稿ゴール（作品：{p.projectName}）</span>
                <textarea
                  rows={3}
                  disabled={busy || isRunning}
                  value={goal}
                  placeholder="例：第1話〜第3話の会話テンポを改善し、主人公と幼馴染の関係性に伏線を自然に織り込む"
                  onChange={(e) => setGoal(e.target.value)}
                />
              </label>

              <details className="chimera-scope-picker">
                <summary>
                  対象文書を絞り込む（未選択なら全場面を自動対象：{scopeNodeIds.length}件選択）
                </summary>
                <div className="chimera-scope-grid">
                  {docNodes.map((n) => (
                    <label className="checkbox" key={n.id}>
                      <input
                        type="checkbox"
                        disabled={busy || isRunning}
                        checked={scopeNodeIds.includes(n.id)}
                        onChange={(e) =>
                          setScopeNodeIds((prev) =>
                            e.target.checked
                              ? [...prev, n.id]
                              : prev.filter((id) => id !== n.id),
                          )
                        }
                      />
                      <span>{n.title}</span>
                    </label>
                  ))}
                  {!docNodes.length && (
                    <span className="muted">対象のシーン・設定文書がまだありません。</span>
                  )}
                </div>
              </details>

              <div className="chimera-run-toolbar">
                <label className="checkbox">
                  <input
                    type="checkbox"
                    checked={planOnly}
                    disabled={busy || isRunning}
                    onChange={(e) => setPlanOnly(e.target.checked)}
                  />
                  <span>まず計画分割＋監督レビューだけ行う</span>
                </label>
                <div className="chimera-run-buttons">
                  <button
                    type="button"
                    className="primary"
                    disabled={busy || isRunning || !goal.trim()}
                    onClick={() => void handleStart()}
                  >
                    <Play size={14} /> Chimera 実行開始
                  </button>
                  {isRunning && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleCancel()}
                    >
                      <Square size={14} /> 停止
                    </button>
                  )}
                  {activeRun &&
                    !isRunning &&
                    ["PLANNED", "FAILED", "CANCELLED"].includes(activeRun.status) && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleResume(activeRun.run_id)}
                      >
                        <RotateCcw size={14} aria-hidden="true" /> 途中から再開
                      </button>
                    )}
                  {activeRun &&
                    !isRunning &&
                    Object.values(activeRun.tasks).some((t) => t.status === "COMPLETED") && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleManualLand(activeRun.run_id)}
                      >
                        <GitMerge size={14} /> 差分提案へ着地
                      </button>
                    )}
                </div>
              </div>
            </div>

            {!activeRun && (
              <p className="muted">
                上の欄に執筆・改稿の目的を入力して「Chimera 実行開始」を押すと、計画分割から並列執筆・監督検品まで自動で進みます。
              </p>
            )}

            {activeRun && (
              <div className="chimera-run-view">
                <div className="chimera-stage-bar">
                  {[
                    "① 計画分割",
                    "② 計画監督",
                    "③ 並列ワーカー",
                    "④ 着地監督・リワーク",
                    "⑤ 差分提案着地",
                  ].map((label, idx) => (
                    <div
                      key={label}
                      className={`chimera-stage-step${
                        stageStep > idx + 1
                          ? " is-done"
                          : stageStep === idx + 1
                            ? " is-active"
                            : ""
                      }`}
                    >
                      {label}
                    </div>
                  ))}
                  <span className="chimera-run-status-pill">
                    {STATUS_LABELS[activeRun.status] || activeRun.status}
                  </span>
                </div>

                {activeRun.manifest && (
                  <div className="chimera-task-list">
                    {activeRun.manifest.tasks.map((task) => {
                      const rt = activeRun.tasks[task.id];
                      const st = rt?.status || "PENDING";
                      const targetLabel = task.target_node_id.startsWith("new:")
                        ? `新規: ${task.target_node_id.slice(4)}`
                        : nodeTitleMap.get(task.target_node_id) || task.target_node_id;
                      return (
                        <div key={task.id} className={`chimera-task-card is-${st.toLowerCase()}`}>
                          <div className="chimera-task-head">
                            <div>
                              <strong>
                                [{task.id}] {task.title}
                              </strong>
                              <span className="fork-badge">{targetLabel}</span>
                              {rt && rt.rework_count > 0 && (
                                <span className="fork-badge">リワーク {rt.rework_count}回</span>
                              )}
                            </div>
                            <span className="chimera-task-status">
                              {TASK_STATUS_LABELS[st] || st}
                            </span>
                          </div>
                          <p className="muted">{task.objective}</p>
                          {rt?.last_error && (
                            <div className="chimera-task-err">
                              {(rt.failure_class && FAILURE_CLASS_LABELS[rt.failure_class]) ||
                                rt.failure_class ||
                                "エラー"}
                              : {rt.last_error}
                            </div>
                          )}
                          {rt?.output && (
                            <details className="hierarchy-content-preview">
                              <summary>
                                生成結果プレビュー（{rt.output.length}字
                                {rt.proposal_id ? " · 差分提案登録済み" : ""}
                                {rt.created_node_id ? " · 新規シーン作成済み" : ""}）
                              </summary>
                              <pre>{rt.output}</pre>
                            </details>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="chimera-board">
                  <div className="chimera-board-head">
                    <strong>
                      進行ログ（{PHASE_LABELS[activeRun.phase] || STATUS_LABELS[activeRun.status] || activeRun.phase}）
                    </strong>
                    <span className="muted">
                      再計画 {activeRun.counters.replan_count} · リワーク{" "}
                      {activeRun.counters.landing_reworks} · 429待機{" "}
                      {activeRun.counters.rate_limit_retries}
                    </span>
                  </div>
                  <div className="chimera-board-entries">
                    {[...activeRun.board].reverse().map((b, idx) => (
                      <div key={idx} className={`chimera-board-row is-${b.level}`}>
                        <small>{new Date(b.ts).toLocaleTimeString("ja-JP")}</small>
                        <span>[{PHASE_LABELS[b.phase] || b.phase}]</span>
                        <span>{b.message}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        ) : tab === "config" ? (
          <div className="fork-studio-body" role="tabpanel" aria-label="役割編成・ガードレール">
            <div className="chimera-config-top">
              <p className="muted">
                推奨の役割構成：<strong>計画役（Planner）／監督役（Supervisor）</strong>に DSH互換API（Gemini / DeepSeek / Claude）を割り当て、<strong>執筆ワーカー（Worker）</strong>に公式 Mistral Vibe CLI 等を割り当てます。
              </p>
              <button
                type="button"
                onClick={() => p.onOpenHarnessSettings("harnesses")}
              >
                <Settings size={14} aria-hidden="true" /> Vibe・DSH API を追加・管理…
              </button>
            </div>

            <div className="chimera-role-grid">
              {renderEndpointEditor(
                "planner",
                "計画役（Planner）",
                "依頼文と作品構造から、並列実行できるタスク分割案を作成します。",
              )}
              {renderEndpointEditor(
                "supervisor",
                "監督役（Supervisor）",
                "分割案の検証と、ワーカー成果物の検品・必要に応じた部分差し戻しを行います。",
              )}
              {renderEndpointEditor(
                "worker",
                "執筆ワーカー（Worker・Vibe推奨）",
                "各場面の本文執筆・推敲を並列実行します。公式 Vibe CLI 等を選択できます。",
              )}
            </div>

            <div className="harness-form">
              <h3>運用ガードレール（安全制限）</h3>
              <div className="fork-form-grid">
                <label>
                  <span>同時並列数 (推奨 2〜3 / 上限 4)</span>
                  <input
                    type="number"
                    min={1}
                    max={4}
                    value={config.guardrails.maxConcurrency}
                    onChange={(e) => {
                      const raw = e.target.value;
                      if (raw === "") return;
                      const val = Number(raw);
                      if (Number.isFinite(val)) {
                        setConfig((prev) => ({
                          ...prev,
                          guardrails: { ...prev.guardrails, maxConcurrency: val },
                        }));
                      }
                    }}
                    onBlur={() =>
                      setConfig((prev) => ({
                        ...prev,
                        guardrails: {
                          ...prev.guardrails,
                          maxConcurrency: Math.max(1, Math.min(4, Math.round(prev.guardrails.maxConcurrency || 2))),
                        },
                      }))
                    }
                  />
                </label>
                <label>
                  <span>構造化リワーク上限回数 (既定 2)</span>
                  <input
                    type="number"
                    min={0}
                    max={5}
                    value={config.guardrails.maxReworkRounds}
                    onChange={(e) => {
                      const raw = e.target.value;
                      if (raw === "") return;
                      const val = Number(raw);
                      if (Number.isFinite(val)) {
                        setConfig((prev) => ({
                          ...prev,
                          guardrails: { ...prev.guardrails, maxReworkRounds: val },
                        }));
                      }
                    }}
                    onBlur={() =>
                      setConfig((prev) => ({
                        ...prev,
                        guardrails: {
                          ...prev.guardrails,
                          maxReworkRounds: Math.max(0, Math.min(5, Math.round(prev.guardrails.maxReworkRounds ?? 0))),
                        },
                      }))
                    }
                  />
                </label>
                <label>
                  <span>同一エラー連続停止回数 (既定 3)</span>
                  <input
                    type="number"
                    min={1}
                    max={5}
                    value={config.guardrails.maxSameErrorStreak}
                    onChange={(e) => {
                      const raw = e.target.value;
                      if (raw === "") return;
                      const val = Number(raw);
                      if (Number.isFinite(val)) {
                        setConfig((prev) => ({
                          ...prev,
                          guardrails: { ...prev.guardrails, maxSameErrorStreak: val },
                        }));
                      }
                    }}
                    onBlur={() =>
                      setConfig((prev) => ({
                        ...prev,
                        guardrails: {
                          ...prev.guardrails,
                          maxSameErrorStreak: Math.max(1, Math.min(5, Math.round(prev.guardrails.maxSameErrorStreak || 3))),
                        },
                      }))
                    }
                  />
                </label>
                <label>
                  <span>429 指数バックオフ再試行上限 (既定 3)</span>
                  <input
                    type="number"
                    min={0}
                    max={5}
                    value={config.guardrails.maxRateLimitRetries}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        guardrails: {
                          ...prev.guardrails,
                          maxRateLimitRetries: Number(e.target.value) || 0,
                        },
                      }))
                    }
                  />
                </label>
                <label>
                  <span>並列起動ジッター (ms · 既定 800)</span>
                  <input
                    type="number"
                    min={0}
                    max={5000}
                    value={config.guardrails.launchJitterMs}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        guardrails: {
                          ...prev.guardrails,
                          launchJitterMs: Number(e.target.value) || 0,
                        },
                      }))
                    }
                  />
                </label>
                <label>
                  <span>監督承認後の着地方法</span>
                  <select
                    value={config.guardrails.autoLandMode}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        guardrails: {
                          ...prev.guardrails,
                          autoLandMode: e.target.value as "proposal" | "manual",
                        },
                      }))
                    }
                  >
                    <option value="proposal">自動で差分提案へ着地（本文直接書換なし・安全）</option>
                    <option value="manual">待機し、手動ボタンで着地する</option>
                  </select>
                </label>
              </div>
              <div className="harness-form-actions">
                <button
                  type="button"
                  className="primary"
                  disabled={busy}
                  onClick={() => void handleSaveConfig()}
                >
                  <Check size={14} /> 編成とガードレールを保存
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="fork-studio-body" role="tabpanel" aria-label="実行履歴・メトリクス">
            <div className="chimera-metrics-head">
              <strong>実行メトリクス集計</strong>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setBusy(true);
                  setError("");
                  void loadAll()
                    .catch((err) =>
                      setError(err instanceof Error ? err.message : String(err)),
                    )
                    .finally(() => setBusy(false));
                }}
              >
                <RefreshCw size={13} aria-hidden="true" /> 再集計
              </button>
            </div>
            {metrics && (
              <div className="chimera-metrics-grid">
                <div className="chimera-metric-card">
                  <small>総ラン数</small>
                  <strong>{metrics.total_runs}</strong>
                </div>
                <div className="chimera-metric-card">
                  <small>監督承認率</small>
                  <strong>
                    {metrics.approval_rate === null
                      ? "—"
                      : `${Math.round(metrics.approval_rate * 100)}%`}
                  </strong>
                </div>
                <div className="chimera-metric-card">
                  <small>タスク着地率</small>
                  <strong>
                    {metrics.task_landing_rate === null
                      ? "—"
                      : `${Math.round(metrics.task_landing_rate * 100)}%`}
                  </strong>
                </div>
                <div className="chimera-metric-card">
                  <small>平均リワーク回数</small>
                  <strong>
                    {metrics.avg_reworks_per_run === null
                      ? "—"
                      : `${metrics.avg_reworks_per_run} 回`}
                  </strong>
                </div>
              </div>
            )}
            {metrics && Object.keys(metrics.failure_breakdown).length > 0 && (
              <div className="chimera-failure-tags">
                <span>失敗分類:</span>
                {Object.entries(metrics.failure_breakdown).map(([cls, count]) => (
                  <span key={cls} className="fork-badge">
                    {FAILURE_CLASS_LABELS[cls] || cls}: {count}件
                  </span>
                ))}
              </div>
            )}

            <div className="harness-list">
              {runs.map((r) => (
                <div key={r.run_id} className="harness-card">
                  <div className="harness-card-head">
                    <div>
                      <strong>
                        {r.goal.length > 60 ? `${r.goal.slice(0, 60)}…` : r.goal}
                      </strong>
                      <span className="fork-badge">
                        {STATUS_LABELS[r.status] || r.status}
                      </span>
                      {r.failure_class && (
                        <span className="fork-badge">
                          {FAILURE_CLASS_LABELS[r.failure_class] || r.failure_class}
                        </span>
                      )}
                    </div>
                    <div className="harness-card-actions">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedRunId(r.run_id);
                          setTab("run");
                        }}
                      >
                        詳細を見る
                      </button>
                      {["PLANNED", "FAILED", "CANCELLED"].includes(r.status) &&
                        !isRunning && (
                          <button
                            type="button"
                            className="primary"
                            onClick={() => void handleResume(r.run_id)}
                          >
                            <RotateCcw size={13} aria-hidden="true" /> 再開
                          </button>
                        )}
                    </div>
                  </div>
                  <small className="muted">
                    {r.run_id} · {new Date(r.updated_at).toLocaleString("ja-JP")} · タスク{" "}
                    {Object.keys(r.tasks).length}件 · リワーク {r.counters.landing_reworks}回
                  </small>
                </div>
              ))}
              {!runs.length && (
                <p className="muted">この作品にはまだ Chimera 実行履歴がありません。</p>
              )}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
