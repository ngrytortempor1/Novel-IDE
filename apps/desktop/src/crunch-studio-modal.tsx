import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Bell,
  Check,
  Cloud,
  CloudOff,
  ExternalLink,
  Flame,
  FolderOpen,
  HardDrive,
  Key,
  Link2,
  Play,
  RefreshCw,
  Send,
  Share2,
  Square,
  Timer,
  Trash2,
  Volume2,
  X,
} from "lucide-react";
import {
  PRESSURE_PERSONA_LABELS,
  countXWeightedLength,
  formatClockMmSs,
  formatRemainingJa,
  renderXProgressPost,
  type CrunchAutomationSettings,
  type CrunchSnapshot,
  type GDriveSyncDirection,
  type GDriveSyncMode,
  type PressurePersona,
  type SprintState,
  type XDeliveryMode,
  type XPostEventKind,
} from "./crunch-engine";

type CredentialDesc = {
  ref: string;
  configured: boolean;
  source?: string;
  masked?: string;
  writable: boolean;
};

type DetectedDrive = {
  path: string;
  label: string;
  kind: "drive_desktop" | "home_folder";
};

type XLogItem = {
  id: string;
  ts: number;
  event: XPostEventKind;
  mode: XDeliveryMode;
  ok: boolean;
  dryRun?: boolean;
  tweetId?: string;
  text: string;
  error?: string;
};

type SyncLogItem = {
  ok: boolean;
  mode: GDriveSyncMode;
  targetPath: string;
  syncedAt: number;
  uploaded: number;
  downloaded: number;
  conflicts: number;
  deleted: number;
  skipped: number;
  filesTotal: number;
  details: string[];
  error?: string;
};

type Props = {
  open: boolean;
  initialTab?: "crunch" | "x" | "gdrive";
  projectId: string;
  projectName: string;
  config: CrunchAutomationSettings;
  snapshot: CrunchSnapshot;
  sprint: SprintState;
  totalChars: number;
  gdriveSyncState: {
    status: "idle" | "syncing" | "ok" | "error";
    message?: string;
    lastSyncedAt?: number;
  };
  onConfigChange: (next: CrunchAutomationSettings) => Promise<void>;
  onStartSprint: (
    durationSec: number,
    targetDeltaChars: number,
    label: string,
    announceOnX?: boolean,
  ) => Promise<void>;
  onStopSprint: () => void;
  onTriggerTestNag: (personaOverride?: PressurePersona) => void;
  onPostToX: (
    event: XPostEventKind,
    text: string,
    opts?: { dryRun?: boolean; openIntentOnly?: boolean },
  ) => Promise<any>;
  onSyncGDriveNow: () => Promise<void>;
  onClose: () => void;
};

const api = window.novel;

const WEEKDAY_LABELS = ["日", "月", "火", "水", "木", "金", "土"];

const PACE_LABELS: Record<CrunchSnapshot["paceStatus"], string> = {
  ahead: "リード（順調）",
  on_track: "順調（予定通り）",
  behind: "遅れ気味（要注意）",
  critical: "危険水準（修羅場）",
  overdue: "締切超過",
  cleared: "本日達成済み",
};

const SOURCE_LABELS: Record<string, string> = {
  "novel-vault": "暗号化保管庫（Vault）",
  "dsh-credentials": "DSH自動認証",
  env: "環境変数",
  "workspace-env": "作品 .env",
  "dsh-env": "DSH .env",
};

const X_MODE_LABELS: Record<XDeliveryMode, string> = {
  intent: "Webインテント",
  oauth1: "OAuth 1.0a",
  oauth2: "OAuth 2.0",
  webhook: "Webhook",
};

const X_REF_META: Record<
  string,
  { label: string; modes: XDeliveryMode[]; placeholder: string }
> = {
  X_API_KEY: {
    label: "X API Key (Consumer Key)",
    modes: ["oauth1"],
    placeholder: "API Key（Consumer Key）を入力",
  },
  X_API_SECRET: {
    label: "X API Secret (Consumer Secret)",
    modes: ["oauth1"],
    placeholder: "API Secret（Consumer Secret）を入力",
  },
  X_ACCESS_TOKEN: {
    label: "X Access Token",
    modes: ["oauth1"],
    placeholder: "ユーザー Access Token を入力",
  },
  X_ACCESS_TOKEN_SECRET: {
    label: "X Access Token Secret",
    modes: ["oauth1"],
    placeholder: "ユーザー Access Token Secret を入力",
  },
  X_OAUTH2_ACCESS_TOKEN: {
    label: "X OAuth 2.0 Bearer Token",
    modes: ["oauth2"],
    placeholder: "OAuth 2.0 アクセストークン（tweet.write）を入力",
  },
  X_WEBHOOK_URL: {
    label: "Webhook URL (Make / IFTTT / Zapier / Discord)",
    modes: ["webhook"],
    placeholder: "https://hook.example.com/...",
  },
};

function CrunchNumberInput(p: {
  value: number;
  min: number;
  max: number;
  step?: number;
  ariaLabel?: string;
  onCommit: (next: number) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [raw, setRaw] = useState(String(p.value));

  useEffect(() => {
    if (!editing) setRaw(String(p.value));
  }, [p.value, editing]);

  const clampVal = (val: number) =>
    Math.max(p.min, Math.min(p.max, Math.round(val)));

  return (
    <input
      type="number"
      min={p.min}
      max={p.max}
      step={p.step}
      aria-label={p.ariaLabel}
      value={editing ? raw : p.value}
      onFocus={() => {
        setEditing(true);
        setRaw(String(p.value));
      }}
      onChange={(e) => {
        const nextRaw = e.target.value;
        setRaw(nextRaw);
        const parsed = Number(nextRaw);
        if (nextRaw !== "" && Number.isFinite(parsed)) {
          p.onCommit(parsed);
        }
      }}
      onBlur={() => {
        setEditing(false);
        const parsed = Number(raw);
        const finalVal = Number.isFinite(parsed) && raw.trim() !== ""
          ? clampVal(parsed)
          : p.value;
        p.onCommit(finalVal);
        setRaw(String(finalVal));
      }}
    />
  );
}

export function CrunchStudioModal(p: Props) {
  const [tab, setTab] = useState<"crunch" | "x" | "gdrive">(
    p.initialTab || "crunch",
  );
  const [draft, setDraft] = useState<CrunchAutomationSettings>(p.config);
  const [credentials, setCredentials] = useState<CredentialDesc[]>([]);
  const [detectedDrives, setDetectedDrives] = useState<DetectedDrive[]>([]);
  const [xLogs, setXLogs] = useState<XLogItem[]>([]);
  const [syncLogs, setSyncLogs] = useState<SyncLogItem[]>([]);
  const [credInputs, setCredInputs] = useState<Record<string, string>>({});

  const [customMin, setCustomMin] = useState(25);
  const [customTarget, setCustomTarget] = useState(1000);
  const [announceSprintOnX, setAnnounceSprintOnX] = useState(false);

  const [previewEvent, setPreviewEvent] = useState<XPostEventKind>("manual");
  const [manualText, setManualText] = useState("");
  const [textEdited, setTextEdited] = useState(false);

  const [oauthClientId, setOauthClientId] = useState("");
  const [oauthClientSecret, setOauthClientSecret] = useState("");

  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (p.initialTab) setTab(p.initialTab);
  }, [p.initialTab, p.open]);

  useEffect(() => {
    setDraft(p.config);
  }, [p.config]);

  const refreshServerState = async () => {
    if (!p.projectId) return;
    const res = await api
      .system("crunch.config.get", { project_id: p.projectId })
      .catch(() => null);
    if (!res) return;
    if (Array.isArray(res.credentials)) setCredentials(res.credentials);
    if (Array.isArray(res.detectedDrives)) setDetectedDrives(res.detectedDrives);
    if (Array.isArray(res.xLogs)) setXLogs(res.xLogs);
    if (Array.isArray(res.syncLogs)) setSyncLogs(res.syncLogs);
  };

  useEffect(() => {
    if (!p.open || !p.projectId) return;
    setNotice("");
    setError("");
    setTextEdited(false);
    void refreshServerState();
  }, [p.open, p.projectId]);

  useEffect(() => {
    if (!p.open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === "Escape" && !busy) {
        e.preventDefault();
        e.stopPropagation();
        p.onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [p.open, busy, p.onClose]);

  const credMap = useMemo(() => {
    const m = new Map<string, CredentialDesc>();
    for (const c of credentials) m.set(c.ref, c);
    return m;
  }, [credentials]);

  const previewText = useMemo(() => {
    const snap = p.snapshot;
    const isSprintEv =
      previewEvent === "sprint_start" ||
      previewEvent === "sprint_success" ||
      previewEvent === "sprint_fail";
    const written = isSprintEv
      ? snap.sprint.writtenChars
      : snap.writtenChars;
    const target = isSprintEv ? snap.sprint.targetChars : snap.targetChars;
    const pct = target > 0 ? Math.round((written / target) * 100) : 0;
    return renderXProgressPost(
      previewEvent,
      {
        project: p.projectName || "執筆作品",
        written,
        total: p.totalChars,
        target,
        remaining: Math.max(0, target - written),
        percent: pct,
        elapsed: formatClockMmSs(snap.sprint.elapsedSec),
        cpm: snap.currentCharsPerMin,
        streak: draft.deadline.streakDays,
        deadline:
          snap.remainingMs !== null
            ? formatRemainingJa(snap.remainingMs)
            : "未設定",
        hashtags: draft.xPost.hashtags,
      },
      draft.xPost.customTemplate,
    );
  }, [previewEvent, p.snapshot, p.projectName, p.totalChars, draft]);

  const activePostText = textEdited ? manualText : previewText;
  const activePostWeight = countXWeightedLength(activePostText);

  if (!p.open) return null;

  const saveDraft = async (
    next: CrunchAutomationSettings,
    msg?: string,
  ): Promise<boolean> => {
    setBusy(true);
    setError("");
    try {
      await p.onConfigChange(next);
      setDraft(next);
      await refreshServerState();
      if (msg) setNotice(msg);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const handleStartSprint = async (
    durationSec: number,
    targetDeltaChars: number,
    label: string,
    announceOnX: boolean,
  ) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await p.onStartSprint(durationSec, targetDeltaChars, label, announceOnX);
      setNotice(`「${label}」を開始しました。`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveCred = async (ref: string, rawVal?: string) => {
    const value = (rawVal ?? credInputs[ref] ?? "").trim();
    if (!value) {
      setError(`${ref} の値を入力してください。`);
      return;
    }
    setBusy(true);
    setError("");
    try {
      await api.system("credentials.set", { ref, value });
      setCredInputs((prev) => ({ ...prev, [ref]: "" }));
      await refreshServerState();
      setNotice(`${ref} を暗号化保管庫に保存しました。`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleUnsetCred = async (ref: string) => {
    setBusy(true);
    setError("");
    try {
      await api.system("credentials.unset", { ref });
      await refreshServerState();
      setNotice(`${ref} を保管庫から削除しました。`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleXPostAction = async (opts?: {
    dryRun?: boolean;
    openIntentOnly?: boolean;
  }) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await p.onPostToX(previewEvent, activePostText, opts);
      await refreshServerState();
      if (opts?.openIntentOnly) {
        setNotice("ブラウザで X の投稿作成画面を開きました。");
      } else if (res?.result?.ok) {
        const modeLabel =
          X_MODE_LABELS[res.result.mode as XDeliveryMode] || res.result.mode;
        setNotice(
          opts?.dryRun
            ? `送信テスト成功（実際には投稿していません・${res.result.weightedLength}/280換算）。`
            : res.result.mode === "intent"
              ? "X の投稿画面を開きました。"
              : `X（${modeLabel}）へ進捗を送信しました。`,
        );
      } else {
        setError(res?.result?.error || "X 投稿に失敗しました。");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleGoogleOAuth = async () => {
    setBusy(true);
    setError("");
    setNotice("ブラウザを開いて Google Drive 認可を待機しています…");
    try {
      await api.system("crunch.gdrive.oauthStart", {
        ...(oauthClientId.trim() ? { client_id: oauthClientId.trim() } : {}),
        ...(oauthClientSecret.trim()
          ? { client_secret: oauthClientSecret.trim() }
          : {}),
      });
      setOauthClientId("");
      setOauthClientSecret("");
      await refreshServerState();
      setNotice("Google Drive アカウントと連携しました！");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnectGoogle = async () => {
    setBusy(true);
    setError("");
    try {
      await api.system("crunch.gdrive.oauthDisconnect");
      await refreshServerState();
      setNotice("Google Drive の OAuth 連携を解除しました。");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const gdriveConnected =
    Boolean(credMap.get("GDRIVE_ACCESS_TOKEN")?.configured) ||
    Boolean(credMap.get("GDRIVE_REFRESH_TOKEN")?.configured);

  const visibleXRefs = Object.entries(X_REF_META).filter(([, meta]) =>
    meta.modes.includes(draft.xPost.mode),
  );

  return (
    <div
      className="fork-studio-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) p.onClose();
      }}
    >
      <div
        className="fork-studio-modal crunch-studio-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="crunch-studio-title"
        tabIndex={-1}
      >
        <header className="fork-studio-header">
          <div className="fork-studio-title">
            <Flame size={18} aria-hidden="true" />
            <div>
              <h2 id="crunch-studio-title">追い込み・X投稿・Drive同期</h2>
              <p className="muted">
                {p.projectName || "無題"} · スプリント／締切／外部同期を一元管理
              </p>
            </div>
          </div>
          <div className="fork-studio-tabs" role="tablist" aria-label="追い込みスタジオの切替">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "crunch"}
              className={tab === "crunch" ? "active" : ""}
              onClick={() => setTab("crunch")}
            >
              <Flame size={14} aria-hidden="true" /> 追い込み・修羅場
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "x"}
              className={tab === "x" ? "active" : ""}
              onClick={() => setTab("x")}
            >
              <Share2 size={14} aria-hidden="true" /> X 自動投稿
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "gdrive"}
              className={tab === "gdrive" ? "active" : ""}
              onClick={() => setTab("gdrive")}
            >
              <Cloud size={14} aria-hidden="true" /> Google Drive 同期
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

        {tab === "crunch" && (
          <div className="fork-studio-body" role="tabpanel" aria-label="追い込み・修羅場">
            <div className="crunch-dashboard-grid">
              <div className="crunch-stat-card">
                <span className="crunch-stat-label">締切カウントダウン</span>
                <strong className={`crunch-stat-value level-${p.snapshot.pressureLevel}`}>
                  {p.snapshot.remainingMs !== null
                    ? formatRemainingJa(p.snapshot.remainingMs)
                    : "未設定"}
                </strong>
                <small className="muted">
                  状態: {PACE_LABELS[p.snapshot.paceStatus]} / 修羅場Lv.{p.snapshot.pressureLevel}
                </small>
              </div>
              <div className="crunch-stat-card">
                <span className="crunch-stat-label">ノルマ進捗</span>
                <strong className="crunch-stat-value">
                  {p.snapshot.writtenChars.toLocaleString()} /{" "}
                  {p.snapshot.targetChars.toLocaleString()} 字
                </strong>
                <div
                  className="crunch-progress-bar"
                  role="progressbar"
                  aria-label="ノルマ進捗"
                  aria-valuenow={Math.round(p.snapshot.progressRatio * 100)}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <div
                    className="crunch-progress-fill"
                    style={{
                      width: `${Math.round(p.snapshot.progressRatio * 100)}%`,
                    }}
                  />
                </div>
                <small className="muted">
                  残り {p.snapshot.remainingChars.toLocaleString()} 字（
                  {Math.round(p.snapshot.progressRatio * 100)}%）
                </small>
              </div>
              <div className="crunch-stat-card">
                <span className="crunch-stat-label">執筆スピード / 必要速度</span>
                <strong className="crunch-stat-value">
                  {p.snapshot.currentCharsPerMin} 字/分
                </strong>
                <small className="muted">
                  必要ペース:{" "}
                  {p.snapshot.requiredCharsPerMin !== null
                    ? `${p.snapshot.requiredCharsPerMin} 字/分`
                    : "—"}
                  {" · "}無操作 {p.snapshot.idleSeconds}秒
                </small>
              </div>
              <div className="crunch-stat-card">
                <span className="crunch-stat-label">連続達成記録</span>
                <strong className="crunch-stat-value">
                  {draft.deadline.streakDays} 日連続
                </strong>
                <small className="muted">
                  最終達成:{" "}
                  {draft.deadline.lastClearedDate || "まだ記録がありません"}
                </small>
              </div>
            </div>

            <section className="crunch-panel-box">
              <div className="crunch-panel-head">
                <strong>
                  <Timer size={15} aria-hidden="true" /> 今すぐ追い込む（タイムアタック・スプリント）
                </strong>
                {p.sprint.active && (
                  <span className="crunch-sprint-live-pill">
                    進行中: 残り {formatClockMmSs(p.snapshot.sprint.remainingSec)} ·{" "}
                    {p.snapshot.sprint.writtenChars.toLocaleString()} /{" "}
                    {p.snapshot.sprint.targetChars.toLocaleString()} 字
                  </span>
                )}
              </div>
              <div className="crunch-preset-row">
                {[
                  { min: 15, chars: 500, label: "15分 / 500字（ウォームアップ）" },
                  { min: 25, chars: 1000, label: "25分 / 1,000字（鬼ポモドーロ）" },
                  { min: 50, chars: 2000, label: "50分 / 2,000字（入稿スプリント）" },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    disabled={busy || p.sprint.active}
                    onClick={() =>
                      void handleStartSprint(
                        preset.min * 60,
                        preset.chars,
                        preset.label,
                        announceSprintOnX,
                      )
                    }
                  >
                    <Play size={13} aria-hidden="true" /> {preset.label}
                  </button>
                ))}
              </div>
              <div className="crunch-custom-sprint-row">
                <label>
                  <span>時間（分）</span>
                  <CrunchNumberInput
                    min={1}
                    max={240}
                    value={customMin}
                    onCommit={setCustomMin}
                  />
                </label>
                <label>
                  <span>目標増加字数</span>
                  <CrunchNumberInput
                    min={50}
                    max={50000}
                    step={100}
                    value={customTarget}
                    onCommit={setCustomTarget}
                  />
                </label>
                <label className="crunch-checkbox-inline">
                  <input
                    type="checkbox"
                    checked={announceSprintOnX}
                    onChange={(e) => setAnnounceSprintOnX(e.target.checked)}
                  />
                  <span>開始時に X で目標を宣言する</span>
                </label>
                {!p.sprint.active ? (
                  <button
                    type="button"
                    className="primary"
                    disabled={busy}
                    onClick={() =>
                      void handleStartSprint(
                        customMin * 60,
                        customTarget,
                        `${customMin}分 / ${customTarget.toLocaleString()}字スプリント`,
                        announceSprintOnX,
                      )
                    }
                  >
                    <Flame size={14} aria-hidden="true" /> スプリント開始
                  </button>
                ) : (
                  <button
                    type="button"
                    className="making-danger-btn"
                    onClick={p.onStopSprint}
                  >
                    <Square size={14} /> スプリント中断
                  </button>
                )}
              </div>
            </section>

            <div className="crunch-two-col">
              <section className="crunch-panel-box">
                <div className="crunch-panel-head">
                  <strong>擬似締切・ノルマ設定</strong>
                  <label className="crunch-checkbox-inline">
                    <input
                      type="checkbox"
                      checked={draft.deadline.enabled}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          deadline: { ...prev.deadline, enabled: e.target.checked },
                        }))
                      }
                    />
                    <span>締切カウントダウンを有効化</span>
                  </label>
                </div>
                <div className="crunch-form-grid">
                  <label>
                    <span>締切名</span>
                    <input
                      type="text"
                      value={draft.deadline.label}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          deadline: { ...prev.deadline, label: e.target.value },
                        }))
                      }
                    />
                  </label>
                  <label>
                    <span>周期</span>
                    <select
                      value={draft.deadline.mode}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          deadline: {
                            ...prev.deadline,
                            mode: e.target.value as any,
                          },
                        }))
                      }
                    >
                      <option value="daily">毎日（日課ノルマ）</option>
                      <option value="weekly">毎週（連載更新日）</option>
                      <option value="datetime">指定日時（公募・イベント締切）</option>
                    </select>
                  </label>
                  {draft.deadline.mode === "daily" && (
                    <label>
                      <span>毎日締切時刻</span>
                      <input
                        type="time"
                        value={draft.deadline.dailyTime}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            deadline: {
                              ...prev.deadline,
                              dailyTime: e.target.value,
                            },
                          }))
                        }
                      />
                    </label>
                  )}
                  {draft.deadline.mode === "weekly" && (
                    <>
                      <label>
                        <span>曜日</span>
                        <select
                          value={draft.deadline.weekday}
                          onChange={(e) =>
                            setDraft((prev) => ({
                              ...prev,
                              deadline: {
                                ...prev.deadline,
                                weekday: Number(e.target.value),
                              },
                            }))
                          }
                        >
                          {WEEKDAY_LABELS.map((w, idx) => (
                            <option key={w} value={idx}>
                              毎週{w}曜日
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        <span>時刻</span>
                        <input
                          type="time"
                          value={draft.deadline.dailyTime}
                          onChange={(e) =>
                            setDraft((prev) => ({
                              ...prev,
                              deadline: {
                                ...prev.deadline,
                                dailyTime: e.target.value,
                              },
                            }))
                          }
                        />
                      </label>
                    </>
                  )}
                  {draft.deadline.mode === "datetime" && (
                    <label>
                      <span>締切日時</span>
                      <input
                        type="datetime-local"
                        value={draft.deadline.targetDateTime}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            deadline: {
                              ...prev.deadline,
                              targetDateTime: e.target.value,
                            },
                          }))
                        }
                      />
                    </label>
                  )}
                  <label>
                    <span>目標文字数</span>
                    <CrunchNumberInput
                      min={100}
                      max={500000}
                      step={100}
                      value={draft.deadline.targetChars}
                      onCommit={(val) =>
                        setDraft((prev) => ({
                          ...prev,
                          deadline: { ...prev.deadline, targetChars: val },
                        }))
                      }
                    />
                  </label>
                  <label>
                    <span>カウント方式</span>
                    <select
                      value={draft.deadline.countMode}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          deadline: {
                            ...prev.deadline,
                            countMode: e.target.value as any,
                          },
                        }))
                      }
                    >
                      <option value="session_delta">今回執筆した増加文字数</option>
                      <option value="document_total">現在の原稿の総文字数</option>
                    </select>
                  </label>
                </div>
              </section>

              <section className="crunch-panel-box">
                <div className="crunch-panel-head">
                  <strong>
                    <Bell size={15} aria-hidden="true" /> 催促ペルソナ・視覚プレッシャー
                  </strong>
                  <label className="crunch-checkbox-inline">
                    <input
                      type="checkbox"
                      checked={draft.pressure.enabled}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          pressure: { ...prev.pressure, enabled: e.target.checked },
                        }))
                      }
                    />
                    <span>催促演出を有効化</span>
                  </label>
                </div>
                <div className="crunch-form-grid">
                  <label>
                    <span>催促キャラクター</span>
                    <select
                      value={draft.pressure.persona}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          pressure: {
                            ...prev.pressure,
                            persona: e.target.value as PressurePersona,
                          },
                        }))
                      }
                    >
                      {Object.entries(PRESSURE_PERSONA_LABELS).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <span>無操作で警告（秒）</span>
                    <CrunchNumberInput
                      min={10}
                      max={600}
                      value={draft.pressure.idleWarningSec}
                      onCommit={(val) =>
                        setDraft((prev) => ({
                          ...prev,
                          pressure: { ...prev.pressure, idleWarningSec: val },
                        }))
                      }
                    />
                  </label>
                  <label>
                    <span>手が止まり続けると緊急催促（秒）</span>
                    <CrunchNumberInput
                      min={20}
                      max={1200}
                      value={draft.pressure.idleEscalationSec}
                      onCommit={(val) =>
                        setDraft((prev) => ({
                          ...prev,
                          pressure: { ...prev.pressure, idleEscalationSec: val },
                        }))
                      }
                    />
                  </label>
                </div>
                <div className="crunch-toggles-col">
                  <label className="crunch-checkbox-inline">
                    <input
                      type="checkbox"
                      checked={draft.pressure.vignetteEffect}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          pressure: {
                            ...prev.pressure,
                            vignetteEffect: e.target.checked,
                          },
                        }))
                      }
                    />
                    <span>締切切迫・手止まり時に画面四隅を強調（ビネット演出）</span>
                  </label>
                  <label className="crunch-checkbox-inline">
                    <input
                      type="checkbox"
                      checked={draft.pressure.strictSprintDim}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          pressure: {
                            ...prev.pressure,
                            strictSprintDim: e.target.checked,
                          },
                        }))
                      }
                    />
                    <span>スプリント中に手が止まると画面を薄暗くして催促（打てば即復帰）</span>
                  </label>
                  <label className="crunch-checkbox-inline">
                    <input
                      type="checkbox"
                      checked={draft.pressure.soundEffect}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          pressure: {
                            ...prev.pressure,
                            soundEffect: e.target.checked,
                          },
                        }))
                      }
                    />
                    <span>
                      <Volume2 size={13} /> 緊急催促・完了時に控えめな電子音を鳴らす
                    </span>
                  </label>
                  <label className="crunch-checkbox-inline">
                    <input
                      type="checkbox"
                      checked={draft.pressure.shameAutoPostOnFail}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          pressure: {
                            ...prev.pressure,
                            shameAutoPostOnFail: e.target.checked,
                          },
                        }))
                      }
                    />
                    <span>スプリント未達・締切超過時に X へ懺悔ログを投稿する（退路を断つ）</span>
                  </label>
                </div>
                <div className="crunch-inline-actions">
                  <button
                    type="button"
                    onClick={() => p.onTriggerTestNag(draft.pressure.persona)}
                  >
                    催促メッセージをテスト表示
                  </button>
                </div>
              </section>
            </div>

            <div className="crunch-footer-actions">
              <button
                type="button"
                className="primary"
                disabled={busy}
                onClick={() => void saveDraft(draft, "追い込み設定を保存しました。")}
              >
                <Check size={14} /> 設定を保存して適用
              </button>
            </div>
          </div>
        )}

        {tab === "x" && (
          <div className="fork-studio-body" role="tabpanel" aria-label="X 自動投稿">
            <section className="crunch-panel-box">
              <div className="crunch-panel-head">
                <strong>X（旧Twitter）自動進捗報告の設定</strong>
                <label className="crunch-checkbox-inline">
                  <input
                    type="checkbox"
                    checked={draft.xPost.enabled}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        xPost: { ...prev.xPost, enabled: e.target.checked },
                      }))
                    }
                  />
                  <span>自動投稿トリガーを有効化</span>
                </label>
              </div>
              <div className="crunch-form-grid">
                <label>
                  <span>投稿方式</span>
                  <select
                    value={draft.xPost.mode}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        xPost: {
                          ...prev.xPost,
                          mode: e.target.value as XDeliveryMode,
                        },
                      }))
                    }
                  >
                    <option value="intent">ブラウザ投稿画面を開く（APIキー不要・Webインテント）</option>
                    <option value="oauth1">X API v2（OAuth 1.0a 4キーで完全バックグラウンド自動投稿）</option>
                    <option value="oauth2">X API v2（OAuth 2.0 Bearer Token で自動投稿）</option>
                    <option value="webhook">Webhook連携（Make / IFTTT / Zapier / Discord等へPOST）</option>
                  </select>
                </label>
                <label>
                  <span>ハッシュタグ</span>
                  <input
                    type="text"
                    value={draft.xPost.hashtags}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        xPost: { ...prev.xPost, hashtags: e.target.value },
                      }))
                    }
                  />
                </label>
                <label>
                  <span>連投防止クールダウン（秒）</span>
                  <CrunchNumberInput
                    min={60}
                    max={86400}
                    value={draft.xPost.cooldownSec}
                    onCommit={(val) =>
                      setDraft((prev) => ({
                        ...prev,
                        xPost: { ...prev.xPost, cooldownSec: val },
                      }))
                    }
                  />
                </label>
                <label>
                  <span>1日の自動投稿上限</span>
                  <CrunchNumberInput
                    min={1}
                    max={100}
                    value={draft.xPost.maxPerDay}
                    onCommit={(val) =>
                      setDraft((prev) => ({
                        ...prev,
                        xPost: { ...prev.xPost, maxPerDay: val },
                      }))
                    }
                  />
                </label>
              </div>

              <div className="crunch-trigger-grid">
                <div className="crunch-trigger-row">
                  <label className="crunch-checkbox-inline">
                    <input
                      type="checkbox"
                      checked={draft.xPost.autoOnMilestone}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          xPost: {
                            ...prev.xPost,
                            autoOnMilestone: e.target.checked,
                          },
                        }))
                      }
                    />
                    <span>指定文字数ごとにマイルストーン投稿</span>
                  </label>
                  <CrunchNumberInput
                    ariaLabel="マイルストーン投稿の文字数間隔"
                    min={100}
                    max={50000}
                    step={100}
                    value={draft.xPost.milestoneStepChars}
                    onCommit={(val) =>
                      setDraft((prev) => ({
                        ...prev,
                        xPost: { ...prev.xPost, milestoneStepChars: val },
                      }))
                    }
                  />
                  <span>字ごと</span>
                </div>

                <div className="crunch-trigger-row">
                  <label className="crunch-checkbox-inline">
                    <input
                      type="checkbox"
                      checked={draft.xPost.autoOnInterval}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          xPost: {
                            ...prev.xPost,
                            autoOnInterval: e.target.checked,
                          },
                        }))
                      }
                    />
                    <span>定期経過報告</span>
                  </label>
                  <CrunchNumberInput
                    ariaLabel="定期経過報告の間隔（分）"
                    min={5}
                    max={360}
                    value={draft.xPost.intervalMinutes}
                    onCommit={(val) =>
                      setDraft((prev) => ({
                        ...prev,
                        xPost: { ...prev.xPost, intervalMinutes: val },
                      }))
                    }
                  />
                  <span>分ごと</span>
                  <label className="crunch-checkbox-inline">
                    <input
                      type="checkbox"
                      checked={draft.xPost.postZeroProgressOnInterval}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          xPost: {
                            ...prev.xPost,
                            postZeroProgressOnInterval: e.target.checked,
                          },
                        }))
                      }
                    />
                    <span>+0字でも公開報告</span>
                  </label>
                </div>

                <div className="crunch-toggles-row">
                  <label className="crunch-checkbox-inline">
                    <input
                      type="checkbox"
                      checked={draft.xPost.autoOnSprint}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          xPost: {
                            ...prev.xPost,
                            autoOnSprint: e.target.checked,
                          },
                        }))
                      }
                    />
                    <span>スプリント結果時</span>
                  </label>
                  <label className="crunch-checkbox-inline">
                    <input
                      type="checkbox"
                      checked={draft.xPost.autoOnDeadline}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          xPost: {
                            ...prev.xPost,
                            autoOnDeadline: e.target.checked,
                          },
                        }))
                      }
                    />
                    <span>締切クリア／超過時</span>
                  </label>
                  <label className="crunch-checkbox-inline">
                    <input
                      type="checkbox"
                      checked={draft.xPost.confirmBeforeAuto}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          xPost: {
                            ...prev.xPost,
                            confirmBeforeAuto: e.target.checked,
                          },
                        }))
                      }
                    />
                    <span>自動送信前に確認ダイアログを出す</span>
                  </label>
                </div>
              </div>

              <label className="fork-full-span">
                <span>
                  カスタム文面テンプレート（空欄ならイベント別標準テンプレート。変数:{" "}
                  <code>{"{project} {written} {total} {target} {remaining} {percent} {elapsed} {cpm} {streak} {deadline} {hashtags}"}</code>）
                </span>
                <input
                  type="text"
                  value={draft.xPost.customTemplate}
                  placeholder="空欄でイベント別標準文面を使用"
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      xPost: { ...prev.xPost, customTemplate: e.target.value },
                    }))
                  }
                />
              </label>

              <div className="crunch-footer-actions">
                <button
                  type="button"
                  className="primary"
                  disabled={busy}
                  onClick={() => void saveDraft(draft, "X 自動投稿設定を保存しました。")}
                >
                  <Check size={14} /> X 設定を保存
                </button>
              </div>
            </section>

            {visibleXRefs.length > 0 && (
              <section className="crunch-panel-box">
                <div className="crunch-panel-head">
                  <strong>
                    <Key size={15} /> X 認証情報（OS暗号化保管庫 / DSH・環境変数自動検出対応）
                  </strong>
                </div>
                <div className="dsh-cred-vault-list">
                  {visibleXRefs.map(([ref, meta]) => {
                    const desc = credMap.get(ref);
                    return (
                      <div key={ref} className="dsh-cred-vault-row">
                        <div className="dsh-cred-vault-meta">
                          <strong>{ref}</strong>
                          <small className="muted">{meta.label}</small>
                          {desc?.configured ? (
                            <span className="ai-auth-pill is-ok">
                              ✓ 設定済み ({SOURCE_LABELS[desc.source || ""] || desc.source}:{" "}
                              {desc.masked})
                            </span>
                          ) : (
                            <span className="ai-auth-pill is-warn">未設定</span>
                          )}
                        </div>
                        <div className="dsh-cred-vault-actions">
                          <input
                            type="password"
                            aria-label={`${ref} の認証情報`}
                            autoComplete="off"
                            placeholder={meta.placeholder}
                            value={credInputs[ref] || ""}
                            onChange={(e) =>
                              setCredInputs((prev) => ({
                                ...prev,
                                [ref]: e.target.value,
                              }))
                            }
                          />
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleSaveCred(ref)}
                          >
                            保存
                          </button>
                          {desc?.source === "novel-vault" && (
                            <button
                              type="button"
                              title="保管庫から削除"
                              aria-label={`${ref} を保管庫から削除`}
                              disabled={busy}
                              onClick={() => void handleUnsetCred(ref)}
                            >
                              <Trash2 size={13} aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            <section className="crunch-panel-box">
              <div className="crunch-panel-head">
                <strong>ライブ投稿プレビュー・手動テスト</strong>
                <div className="crunch-inline-actions">
                  <select
                    aria-label="プレビューイベント種別"
                    value={previewEvent}
                    onChange={(e) => {
                      setPreviewEvent(e.target.value as XPostEventKind);
                      setTextEdited(false);
                    }}
                  >
                    <option value="manual">通常進捗報告</option>
                    <option value="milestone">マイルストーン突破</option>
                    <option value="interval">定期経過報告</option>
                    <option value="sprint_start">スプリント開始宣言</option>
                    <option value="sprint_success">スプリント達成</option>
                    <option value="sprint_fail">スプリント懺悔</option>
                    <option value="deadline_clear">締切クリア</option>
                    <option value="deadline_overdue">締切超過速報</option>
                  </select>
                  <span
                    className={`ai-auth-pill ${
                      activePostWeight > 280 ? "is-warn" : "is-ok"
                    }`}
                  >
                    {activePostWeight} / 280換算
                  </span>
                </div>
              </div>
              <textarea
                rows={3}
                aria-label="X 投稿プレビュー文面"
                value={activePostText}
                onChange={(e) => {
                  setTextEdited(true);
                  setManualText(e.target.value);
                }}
              />
              {activePostWeight > 280 && (
                <small className="muted">
                  ※280換算を超過しています。送信時は上限内に収まるよう末尾が自動で省略されます。
                </small>
              )}
              <div className="crunch-inline-actions">
                <button
                  type="button"
                  className="primary"
                  disabled={busy || !activePostText.trim()}
                  onClick={() => void handleXPostAction()}
                >
                  <Send size={14} aria-hidden="true" /> 今すぐ設定方式で投稿
                </button>
                <button
                  type="button"
                  disabled={busy || !activePostText.trim()}
                  onClick={() => void handleXPostAction({ openIntentOnly: true })}
                >
                  <ExternalLink size={14} aria-hidden="true" /> X 投稿画面を開く
                </button>
                <button
                  type="button"
                  disabled={busy || !activePostText.trim()}
                  onClick={() => void handleXPostAction({ dryRun: true })}
                >
                  投稿テスト（ドライラン）
                </button>
                {textEdited && (
                  <button type="button" onClick={() => setTextEdited(false)}>
                    自動生成文面に戻す
                  </button>
                )}
              </div>

              {xLogs.length > 0 && (
                <div className="crunch-log-list">
                  <strong>直近の送信履歴（最新 {Math.min(xLogs.length, 8)}件）</strong>
                  {xLogs.slice(0, 8).map((item) => (
                    <div key={item.id} className="crunch-log-row">
                      <span
                        className={`ai-auth-pill ${item.ok ? "is-ok" : "is-error"}`}
                      >
                        {item.ok ? (item.dryRun ? "テスト成功" : "成功") : "失敗"} ·{" "}
                        {X_MODE_LABELS[item.mode] || item.mode}
                      </span>
                      <span className="muted">
                        {new Date(item.ts).toLocaleString("ja-JP")}
                      </span>
                      <span className="crunch-log-text">
                        {item.error || item.text}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

        {tab === "gdrive" && (
          <div className="fork-studio-body" role="tabpanel" aria-label="Google Drive 同期">
            {(p.gdriveSyncState.status !== "idle" || p.gdriveSyncState.lastSyncedAt) && (
              <div
                className={`making-banner${p.gdriveSyncState.status === "error" ? " is-error" : ""}`}
                role={p.gdriveSyncState.status === "error" ? "alert" : "status"}
              >
                <span>
                  {p.gdriveSyncState.status === "syncing"
                    ? "Google Drive と同期しています…"
                    : p.gdriveSyncState.status === "error"
                      ? `同期エラー: ${p.gdriveSyncState.message || "不明なエラー"}`
                      : p.gdriveSyncState.message || "Google Drive と同期済みです。"}
                </span>
                {p.gdriveSyncState.lastSyncedAt && (
                  <small className="muted">
                    最終同期: {new Date(p.gdriveSyncState.lastSyncedAt).toLocaleString("ja-JP")}
                  </small>
                )}
              </div>
            )}
            <section className="crunch-panel-box">
              <div className="crunch-panel-head">
                <strong>Google Drive 同期方式</strong>
                <label className="crunch-checkbox-inline">
                  <input
                    type="checkbox"
                    checked={draft.gdrive.enabled}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        gdrive: { ...prev.gdrive, enabled: e.target.checked },
                      }))
                    }
                  />
                  <span>自動同期を有効化</span>
                </label>
              </div>
              <div className="crunch-form-grid">
                <label>
                  <span>同期エンジン</span>
                  <select
                    value={draft.gdrive.mode}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        gdrive: {
                          ...prev.gdrive,
                          mode: e.target.value as GDriveSyncMode,
                        },
                      }))
                    }
                  >
                    <option value="local_folder">
                      Google Drive フォルダ同期（OAuth不要・G:\マイドライブ等を自動利用）
                    </option>
                    <option value="google_api">
                      Google Drive API v3 直接同期（ブラウザ OAuth2 PKCE）
                    </option>
                  </select>
                </label>
                <label>
                  <span>Drive 内の格納フォルダ名</span>
                  <input
                    type="text"
                    value={draft.gdrive.remoteFolderName}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        gdrive: {
                          ...prev.gdrive,
                          remoteFolderName: e.target.value,
                        },
                      }))
                    }
                  />
                </label>
                <label>
                  <span>同期方向</span>
                  <select
                    value={draft.gdrive.direction}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        gdrive: {
                          ...prev.gdrive,
                          direction: e.target.value as GDriveSyncDirection,
                        },
                      }))
                    }
                  >
                    <option value="push">ローカル → Drive（一方向バックアップ・安全推奨）</option>
                    <option value="bidirectional">
                      双方向マージ（Drive側の更新も取込・競合時は .conflict 退避）
                    </option>
                  </select>
                </label>
                <label>
                  <span>定期バックグラウンド同期間隔（分）</span>
                  <CrunchNumberInput
                    min={1}
                    max={180}
                    value={draft.gdrive.autoSyncIntervalMin}
                    onCommit={(val) =>
                      setDraft((prev) => ({
                        ...prev,
                        gdrive: { ...prev.gdrive, autoSyncIntervalMin: val },
                      }))
                    }
                  />
                </label>
              </div>

              {draft.gdrive.mode === "local_folder" ? (
                <div className="crunch-gdrive-local">
                  <div className="crunch-panel-head">
                    <strong>
                      <HardDrive size={14} aria-hidden="true" /> 検出された Google Drive フォルダ
                    </strong>
                    <button
                      type="button"
                      onClick={() => void refreshServerState()}
                    >
                      <RefreshCw size={13} aria-hidden="true" /> 再検出
                    </button>
                  </div>
                  <div className="crunch-preset-row">
                    {detectedDrives.length > 0 ? (
                      detectedDrives.map((d) => (
                        <button
                          key={d.path}
                          type="button"
                          className={
                            draft.gdrive.localTargetRoot === d.path
                              ? "primary"
                              : ""
                          }
                          onClick={() =>
                            setDraft((prev) => ({
                              ...prev,
                              gdrive: {
                                ...prev.gdrive,
                                localTargetRoot: d.path,
                              },
                            }))
                          }
                        >
                          <FolderOpen size={13} aria-hidden="true" /> {d.label}
                        </button>
                      ))
                    ) : (
                      <span className="muted">
                        Google Drive for Desktop フォルダが見つかりませんでした。手動でフォルダを選択できます。
                      </span>
                    )}
                  </div>
                  <div className="crunch-folder-picker-row">
                    <input
                      type="text"
                      aria-label="Google Drive ローカルフォルダパス"
                      value={draft.gdrive.localTargetRoot}
                      placeholder="例: G:\マイドライブ（空欄なら先頭の検出フォルダを使用）"
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          gdrive: {
                            ...prev.gdrive,
                            localTargetRoot: e.target.value,
                          },
                        }))
                      }
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await api
                          .system("crunch.gdrive.pickFolder")
                          .catch(() => null);
                        if (res?.path) {
                          setDraft((prev) => ({
                            ...prev,
                            gdrive: { ...prev.gdrive, localTargetRoot: res.path },
                          }));
                        }
                      }}
                    >
                      参照…
                    </button>
                    <button
                      type="button"
                      disabled={
                        !(
                          draft.gdrive.localTargetRoot.trim() ||
                          detectedDrives[0]?.path
                        )
                      }
                      onClick={async () => {
                        const target =
                          draft.gdrive.localTargetRoot.trim() ||
                          detectedDrives[0]?.path;
                        if (!target) return;
                        await api
                          .system("crunch.gdrive.openFolder", {
                            folder_path: target,
                          })
                          .catch((err) =>
                            setError(
                              err instanceof Error ? err.message : String(err),
                            ),
                          );
                      }}
                    >
                      フォルダを開く
                    </button>
                  </div>
                </div>
              ) : (
                <div className="crunch-gdrive-api-box">
                  <div className="crunch-panel-head">
                    <strong>
                      <Link2 size={14} /> Google Drive API v3 (OAuth 2.0 PKCE)
                    </strong>
                    {gdriveConnected ? (
                      <span className="ai-auth-pill is-ok">✓ Google 連携中</span>
                    ) : (
                      <span className="ai-auth-pill is-warn">未連携</span>
                    )}
                  </div>
                  <p className="muted">
                    Google Cloud Console で作成したデスクトップアプリ用クライアントIDを入力して「Google アカウントで連携（ブラウザを開く）」を押すと、ブラウザで許可するだけでトークンが暗号化保存されます（<code>drive.file</code> スコープのみ使用）。
                  </p>
                  <div className="crunch-form-grid">
                    <label>
                      <span>
                        Google クライアントID（GDRIVE_CLIENT_ID）{" "}
                        {credMap.get("GDRIVE_CLIENT_ID")?.configured
                          ? `(保存済み: ${credMap.get("GDRIVE_CLIENT_ID")?.masked})`
                          : ""}
                      </span>
                      <input
                        type="text"
                        placeholder="xxxx.apps.googleusercontent.com"
                        value={oauthClientId}
                        onChange={(e) => setOauthClientId(e.target.value)}
                      />
                    </label>
                    <label>
                      <span>
                        クライアントシークレット（任意・GDRIVE_CLIENT_SECRET）{" "}
                        {credMap.get("GDRIVE_CLIENT_SECRET")?.configured
                          ? `(保存済み: ${credMap.get("GDRIVE_CLIENT_SECRET")?.masked})`
                          : ""}
                      </span>
                      <input
                        type="password"
                        autoComplete="off"
                        placeholder="デスクトップアプリ用クライアントシークレット（必要な場合）"
                        value={oauthClientSecret}
                        onChange={(e) => setOauthClientSecret(e.target.value)}
                      />
                    </label>
                  </div>
                  <div className="crunch-inline-actions">
                    <button
                      type="button"
                      className="primary"
                      disabled={busy}
                      onClick={() => void handleGoogleOAuth()}
                    >
                      <Link2 size={14} /> Google アカウントで連携（ブラウザを開く）
                    </button>
                    {gdriveConnected && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleDisconnectGoogle()}
                      >
                        <CloudOff size={14} /> 連携解除
                      </button>
                    )}
                  </div>
                </div>
              )}

              <div className="crunch-toggles-row">
                <label className="crunch-checkbox-inline">
                  <input
                    type="checkbox"
                    checked={draft.gdrive.autoSyncOnSave}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        gdrive: {
                          ...prev.gdrive,
                          autoSyncOnSave: e.target.checked,
                        },
                      }))
                    }
                  />
                  <span>原稿を保存した 5 秒後に自動同期</span>
                </label>
                <label className="crunch-checkbox-inline">
                  <input
                    type="checkbox"
                    checked={draft.gdrive.includeMakingLog}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        gdrive: {
                          ...prev.gdrive,
                          includeMakingLog: e.target.checked,
                        },
                      }))
                    }
                  />
                  <span>メイキング履歴（making-log.jsonl）も同期する</span>
                </label>
                {draft.gdrive.direction === "push" && (
                  <label className="crunch-checkbox-inline">
                    <input
                      type="checkbox"
                      checked={draft.gdrive.deleteRemote}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          gdrive: {
                            ...prev.gdrive,
                            deleteRemote: e.target.checked,
                          },
                        }))
                      }
                    />
                    <span>ローカルで消したファイルを Drive 側からも削除する（ミラー）</span>
                  </label>
                )}
              </div>

              <div className="crunch-footer-actions">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void saveDraft(draft, "Google Drive 同期設定を保存しました。")
                  }
                >
                  <Check size={14} /> 同期設定を保存
                </button>
                <button
                  type="button"
                  className="primary"
                  disabled={busy || p.gdriveSyncState.status === "syncing"}
                  onClick={async () => {
                    const ok = await saveDraft(draft);
                    if (!ok) return;
                    await p.onSyncGDriveNow();
                    await refreshServerState();
                  }}
                >
                  <RefreshCw size={14} aria-hidden="true" />{" "}
                  {p.gdriveSyncState.status === "syncing"
                    ? "同期中…"
                    : "設定を保存して今すぐ同期"}
                </button>
              </div>
            </section>

            {syncLogs.length > 0 && (
              <section className="crunch-panel-box">
                <strong>最近の Google Drive 同期ログ（最新 {Math.min(syncLogs.length, 8)}件）</strong>
                <div className="crunch-log-list">
                  {syncLogs.slice(0, 8).map((s, idx) => (
                    <div key={`${s.syncedAt}-${idx}`} className="crunch-log-row">
                      <span className={`ai-auth-pill ${s.ok ? "is-ok" : "is-error"}`}>
                        {s.ok ? "成功" : "エラー"} ·{" "}
                        {s.mode === "local_folder" ? "ローカルDrive" : "Drive API"}
                      </span>
                      <span className="muted">
                        {new Date(s.syncedAt).toLocaleString("ja-JP")}
                      </span>
                      <span className="crunch-log-text">
                        {s.error
                          ? s.error
                          : `↑${s.uploaded} ↓${s.downloaded}${s.deleted > 0 ? ` 削除${s.deleted}` : ""} ⚠競合${s.conflicts} 維持${s.skipped} (${s.targetPath})`}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
