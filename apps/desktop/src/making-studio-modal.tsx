import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  BarChart3,
  Clock,
  Download,
  Film,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  SkipBack,
  SkipForward,
  StepBack,
  StepForward,
  Upload,
  X,
} from "lucide-react";
import {
  MAKING_AREA_LABELS,
  buildReplayIndex,
  computeMakingStats,
  computeReplayDelayMs,
  formatDurationJa,
  reconstructStateAt,
  type MakingEvent,
  type MakingEventKind,
  type MakingViewArea,
} from "./making-log";

type Props = {
  open: boolean;
  initialTab?: "stats" | "replay";
  projectId: string;
  projectName: string;
  onBeforeLoad?: () => Promise<void>;
  onClose: () => void;
};

type FeedFilter = "all" | "typing" | "views" | "plot" | "save";

const api = window.novel;

const AREA_COLORS: Record<MakingViewArea, string> = {
  manuscript: "#6c8cff",
  short_story: "#46b99a",
  planning: "#e5a93c",
  outline: "#d49a4c",
  character: "#c07be8",
  worldbuilding: "#52b6d9",
  reference: "#7bc96f",
  note: "#94a3b8",
  preview: "#38bdf8",
  writing_panel: "#f472b6",
  ai: "#a78bfa",
  research: "#34d399",
  export: "#fb923c",
  other: "#64748b",
};

const KIND_LABELS: Record<MakingEventKind, string> = {
  session_start: "執筆開始",
  session_end: "執筆終了",
  snapshot: "本文読込",
  text_edit: "タイピング",
  document_save: "保存",
  view_switch: "画面・タブ切替",
  document_open: "文書を開く",
  plot_action: "プロット操作",
  mode_change: "モード切替",
};

const REPLAY_SPEEDS = [1, 2, 5, 10, 30, 60] as const;

function formatDateTime(ts: number | null): string {
  if (!ts) return "—";
  return new Date(ts).toLocaleString("ja-JP", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function formatTimeOnly(ts: number): string {
  return new Date(ts).toLocaleTimeString("ja-JP", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function matchesFeedFilter(ev: MakingEvent, filter: FeedFilter): boolean {
  if (filter === "all") return true;
  if (filter === "typing") return ev.kind === "text_edit";
  if (filter === "views")
    return (
      ev.kind === "view_switch" ||
      ev.kind === "document_open" ||
      ev.kind === "mode_change"
    );
  if (filter === "plot") return ev.kind === "plot_action";
  if (filter === "save") return ev.kind === "document_save";
  return true;
}

export function MakingStudioModal(p: Props) {
  const [tab, setTab] = useState<"stats" | "replay">(p.initialTab || "stats");
  const [events, setEvents] = useState<MakingEvent[]>([]);
  const [fileBytes, setFileBytes] = useState(0);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);

  // Replay state
  const [cursor, setCursor] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<number>(5);
  const [compressIdle, setCompressIdle] = useState(true);
  const [feedFilter, setFeedFilter] = useState<FeedFilter>("all");

  const highlightRef = useRef<HTMLElement | null>(null);
  const feedActiveRef = useRef<HTMLButtonElement | null>(null);

  async function loadEvents(preserveCursor = false) {
    if (!p.projectId) return;
    setLoading(true);
    setError("");
    try {
      if (p.onBeforeLoad) await p.onBeforeLoad();
      const res = await api.system("making.read", { project_id: p.projectId });
      const loaded: MakingEvent[] = Array.isArray(res?.events) ? res.events : [];
      setEvents(loaded);
      setFileBytes(Number(res?.fileBytes) || 0);
      if (!preserveCursor) {
        setCursor(loaded.length > 0 ? 0 : 0);
        setPlaying(false);
      } else {
        setCursor((prev) =>
          loaded.length ? Math.min(prev, loaded.length - 1) : 0,
        );
      }
    } catch (e: any) {
      setError(e?.message || String(e));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!p.open) {
      setPlaying(false);
      setConfirmClear(false);
      return;
    }
    setTab(p.initialTab || "stats");
    setStatus("");
    setError("");
    setConfirmClear(false);
    void loadEvents(false);
  }, [p.open, p.projectId, p.initialTab]);

  useEffect(() => {
    if (!p.open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === "Escape" && !busy) {
        e.preventDefault();
        e.stopPropagation();
        setPlaying(false);
        p.onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [p.open, busy, p.onClose]);

  const stats = useMemo(() => computeMakingStats(events), [events]);
  const replayIndex = useMemo(() => buildReplayIndex(events, 40), [events]);
  const frame = useMemo(
    () => reconstructStateAt(replayIndex, cursor),
    [replayIndex, cursor],
  );

  // Playback loop
  useEffect(() => {
    if (!p.open || tab !== "replay" || !playing) return;
    const total = replayIndex.events.length;
    if (total === 0 || cursor >= total - 1) {
      setPlaying(false);
      return;
    }
    const currentEv = replayIndex.events[cursor];
    const nextEv = replayIndex.events[cursor + 1];
    const delay = computeReplayDelayMs(
      currentEv.ts,
      nextEv.ts,
      speed,
      compressIdle,
    );
    const timer = window.setTimeout(() => {
      setCursor((prev) => {
        if (prev + 1 >= total) {
          setPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, delay);
    return () => window.clearTimeout(timer);
  }, [p.open, tab, playing, cursor, speed, compressIdle, replayIndex]);

  useEffect(() => {
    if (tab !== "replay") setPlaying(false);
  }, [tab]);

  // Keep highlighted typing span and active feed item visible in replay
  useEffect(() => {
    if (tab !== "replay") return;
    highlightRef.current?.scrollIntoView({
      block: "nearest",
      inline: "nearest",
    });
    feedActiveRef.current?.scrollIntoView({
      block: "nearest",
    });
  }, [tab, cursor]);

  const filteredFeed = useMemo(() => {
    const items: Array<{ index: number; event: MakingEvent }> = [];
    for (let i = 0; i < replayIndex.events.length; i++) {
      const ev = replayIndex.events[i];
      if (matchesFeedFilter(ev, feedFilter)) {
        items.push({ index: i, event: ev });
      }
    }
    return items;
  }, [replayIndex, feedFilter]);

  const windowedFeed = useMemo(() => {
    if (filteredFeed.length <= 220) return filteredFeed;
    let pos = filteredFeed.findIndex((item) => item.index >= cursor);
    if (pos < 0) pos = filteredFeed.length - 1;
    const start = Math.max(0, pos - 90);
    const end = Math.min(filteredFeed.length, start + 220);
    return filteredFeed.slice(start, end);
  }, [filteredFeed, cursor]);

  const timelineMarkers = useMemo(() => {
    const total = replayIndex.events.length;
    if (total <= 1) return [];
    const buckets = 80;
    const result: Array<{ pos: number; kind: MakingEventKind; area: MakingViewArea }> = [];
    for (let b = 0; b < buckets; b++) {
      const start = Math.floor((b * total) / buckets);
      const end = Math.max(start + 1, Math.floor(((b + 1) * total) / buckets));
      let chosen = replayIndex.events[start];
      for (let i = start; i < end && i < total; i++) {
        const ev = replayIndex.events[i];
        if (ev.kind === "plot_action" || ev.kind === "document_save") {
          chosen = ev;
          break;
        }
        if (ev.kind === "view_switch" || ev.kind === "mode_change") {
          chosen = ev;
        }
      }
      result.push({
        pos: (b / (buckets - 1)) * 100,
        kind: chosen.kind,
        area: chosen.area,
      });
    }
    return result;
  }, [replayIndex]);

  async function handleExport() {
    if (busy || !p.projectId) return;
    setBusy(true);
    setError("");
    setStatus("");
    try {
      if (p.onBeforeLoad) await p.onBeforeLoad();
      const res = await api.system("making.export", {
        project_id: p.projectId,
        project_name: p.projectName,
      });
      if (res) {
        setStatus(
          `書き出し完了: ${res.count.toLocaleString()}件 (${(res.bytes / 1024).toFixed(1)} KB) → ${res.path}`,
        );
      }
    } catch (e: any) {
      setError(e?.message || String(e));
    } finally {
      setBusy(false);
    }
  }

  async function handleImport(mode: "merge" | "replace") {
    if (busy || !p.projectId) return;
    setBusy(true);
    setError("");
    setStatus("");
    try {
      if (p.onBeforeLoad) await p.onBeforeLoad();
      const res = await api.system("making.import", {
        project_id: p.projectId,
        mode,
      });
      if (res) {
        const loaded: MakingEvent[] = Array.isArray(res.events) ? res.events : [];
        setEvents(loaded);
        setCursor(0);
        setPlaying(false);
        const fmtLabel =
          res.format === "external_stats"
            ? "外部統計JSON"
            : res.format === "jsonl"
              ? "JSONLログ"
              : "メイキングアーカイブ";
        setStatus(
          `インポート完了 (${fmtLabel} / ${mode === "merge" ? "結合" : "上書き"}): ${res.imported.toLocaleString()}件を取り込み、合計 ${res.total.toLocaleString()}件になりました。`,
        );
      }
    } catch (e: any) {
      setError(e?.message || String(e));
    } finally {
      setBusy(false);
    }
  }

  async function handleClear() {
    if (busy || !p.projectId) return;
    setBusy(true);
    setError("");
    setStatus("");
    try {
      await api.system("making.clear", { project_id: p.projectId });
      setEvents([]);
      setFileBytes(0);
      setCursor(0);
      setPlaying(false);
      setConfirmClear(false);
      setStatus("この作品のメイキング記録をリセットしました。");
    } catch (e: any) {
      setError(e?.message || String(e));
    } finally {
      setBusy(false);
    }
  }

  if (!p.open) return null;

  const maxDailyActive = Math.max(
    1,
    ...stats.dailyBreakdown.map((d) => d.activeMs),
  );
  const maxHourly = Math.max(1, ...stats.hourlyMinutes);

  function renderPaperContent() {
    if (!frame) return null;
    const text = frame.activeContent;
    if (!text) {
      return (
        <span className="making-replay-empty-doc">
          （この時点では本文はまだ空です）
        </span>
      );
    }
    const hl = frame.highlight;
    if (!hl) {
      return <>{text}</>;
    }
    const before = text.slice(0, hl.start);
    const middle = text.slice(hl.start, hl.end);
    const after = text.slice(hl.end);
    return (
      <>
        {before}
        {middle ? (
          <mark ref={highlightRef} className="making-replay-hl">
            {middle}
          </mark>
        ) : null}
        <span
          ref={middle ? undefined : highlightRef}
          className={`making-replay-caret${hl.deleted ? " is-deleted" : ""}`}
          aria-hidden="true"
        />
        {after}
      </>
    );
  }

  return (
    <div
      className="overlay"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) {
          setPlaying(false);
          p.onClose();
        }
      }}
    >
      <section
        className="modal making-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="making-studio-title"
        tabIndex={-1}
      >
        <header className="making-modal-head">
          <div className="making-modal-title">
            <Activity size={18} aria-hidden="true" />
            <div>
              <h2 id="making-studio-title" style={{ margin: 0, fontSize: "inherit" }}>
                {p.projectName ? `${p.projectName} — ` : ""}制作統計・メイキング
              </h2>
              <small>
                記録 {events.length.toLocaleString()} 件
                {fileBytes > 0
                  ? ` · ${(fileBytes / 1024).toFixed(1)} KB`
                  : ""}
              </small>
            </div>
          </div>
          <div className="making-modal-tabs" role="tablist" aria-label="制作統計・メイキングの切替">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "stats"}
              className={tab === "stats" ? "is-active" : ""}
              onClick={() => setTab("stats")}
            >
              <BarChart3 size={14} aria-hidden="true" />
              <span>制作統計・インポート</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "replay"}
              className={tab === "replay" ? "is-active" : ""}
              onClick={() => setTab("replay")}
            >
              <Film size={14} aria-hidden="true" />
              <span>メイキング・リプレイ</span>
            </button>
          </div>
          <button
            type="button"
            className="making-close-btn"
            title="閉じる"
            aria-label="閉じる"
            disabled={busy}
            onClick={() => {
              setPlaying(false);
              p.onClose();
            }}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </header>

        {(status || error) && (
          <div
            className={`making-banner${error ? " is-error" : ""}`}
            role={error ? "alert" : "status"}
          >
            <span>{error || status}</span>
            <button
              type="button"
              onClick={() => {
                setStatus("");
                setError("");
              }}
            >
              閉じる
            </button>
          </div>
        )}

        {tab === "stats" ? (
          <div className="making-stats-body" role="tabpanel" aria-label="制作統計・インポート">
            <div className="making-toolbar">
              <button
                type="button"
                disabled={loading || busy || !p.projectId}
                onClick={() => void loadEvents(true)}
              >
                <RefreshCw size={14} aria-hidden="true" />
                <span>{loading ? "読込中…" : "最新に更新"}</span>
              </button>
              <button
                type="button"
                disabled={busy || !p.projectId || events.length === 0}
                onClick={() => void handleExport()}
              >
                <Download size={14} aria-hidden="true" />
                <span>統計・ログを書き出し</span>
              </button>
              <button
                type="button"
                disabled={busy || !p.projectId}
                onClick={() => void handleImport("merge")}
              >
                <Upload size={14} aria-hidden="true" />
                <span>インポート（結合）</span>
              </button>
              <button
                type="button"
                disabled={busy || !p.projectId}
                onClick={() => void handleImport("replace")}
              >
                <Upload size={14} aria-hidden="true" />
                <span>インポート（上書き）</span>
              </button>
              <span className="spacer" />
              {!confirmClear ? (
                <button
                  type="button"
                  className="making-danger-btn"
                  disabled={busy || !p.projectId || events.length === 0}
                  onClick={() => setConfirmClear(true)}
                >
                  <RotateCcw size={14} aria-hidden="true" />
                  <span>記録リセット</span>
                </button>
              ) : (
                <div className="making-confirm-reset">
                  <span>本当に消去しますか？</span>
                  <button
                    type="button"
                    className="making-danger-btn"
                    disabled={busy}
                    onClick={() => void handleClear()}
                  >
                    消去を実行
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setConfirmClear(false)}
                  >
                    キャンセル
                  </button>
                </div>
              )}
            </div>

            <div className="making-kpi-grid">
              <div className="making-kpi-card">
                <div className="making-kpi-label">
                  <Clock size={14} />
                  <span>総制作時間（実稼働）</span>
                </div>
                <strong className="making-kpi-value">
                  {formatDurationJa(stats.totalActiveMs)}
                </strong>
                <small>
                  {stats.sessionCount.toLocaleString()} セッション ·{" "}
                  {stats.activeDays.toLocaleString()} 活動日
                </small>
                <small className="making-kpi-sub">
                  開始: {formatDateTime(stats.firstAt)}
                </small>
              </div>
              <div className="making-kpi-card">
                <div className="making-kpi-label">
                  <span>文字数ボリューム</span>
                </div>
                <strong className="making-kpi-value">
                  {stats.latestChars.toLocaleString()} 字
                </strong>
                <small>
                  最大 {stats.peakChars.toLocaleString()} 字 · 原稿用紙 約{" "}
                  {Math.ceil(stats.latestChars / 400).toLocaleString()} 枚
                </small>
                <small className="making-kpi-sub">
                  累計 +{stats.charsInserted.toLocaleString()} / -
                  {stats.charsDeleted.toLocaleString()} 字
                </small>
              </div>
              <div className="making-kpi-card">
                <div className="making-kpi-label">
                  <span>執筆ペース</span>
                </div>
                <strong className="making-kpi-value">
                  {stats.charsPerHour.toLocaleString()} 字/時
                </strong>
                <small>{stats.charsPerMinute.toLocaleString()} 字/分</small>
                <small className="making-kpi-sub">
                  編集 {stats.editCount.toLocaleString()} 回 · 保存{" "}
                  {stats.saveCount.toLocaleString()} 回
                </small>
              </div>
              <div className="making-kpi-card">
                <div className="making-kpi-label">
                  <span>構成・画面移動</span>
                </div>
                <strong className="making-kpi-value">
                  {stats.plotActionCount.toLocaleString()} 回
                </strong>
                <small>
                  プロット操作 {stats.plotActionCount.toLocaleString()} 回 ·
                  画面切替 {stats.viewSwitchCount.toLocaleString()} 回
                </small>
                <small className="making-kpi-sub">
                  最終記録: {formatDateTime(stats.lastAt)}
                </small>
              </div>
            </div>

            {events.length === 0 ? (
              <div className="making-empty">
                <p>
                  まだ制作ログがありません。原稿の入力、タブの切り替え、構成ボードの操作を行うと自動で記録されます。
                </p>
                <p>
                  外部で記録した統計JSONや、別環境からエクスポートしたメイキングファイルを「インポート（結合）」または「インポート（上書き）」から取り込むこともできます。
                </p>
              </div>
            ) : (
              <>
                <section className="making-section">
                  <h3>作業の内訳（どの画面・タブを見ていたか）</h3>
                  <div className="making-area-stack" aria-label="作業時間割合">
                    {stats.timeByArea.map((item) => (
                      <div
                        key={item.area}
                        className="making-area-segment"
                        style={{
                          width: `${Math.max(item.percent, 1.5)}%`,
                          backgroundColor: AREA_COLORS[item.area] || "#64748b",
                        }}
                        title={`${item.label}: ${formatDurationJa(item.ms)} (${item.percent}%)`}
                      />
                    ))}
                  </div>
                  <div className="making-area-legend">
                    {stats.timeByArea.map((item) => (
                      <div key={item.area} className="making-area-row">
                        <span
                          className="making-dot"
                          style={{
                            backgroundColor:
                              AREA_COLORS[item.area] || "#64748b",
                          }}
                        />
                        <span className="making-area-name">{item.label}</span>
                        <span className="making-area-time">
                          {formatDurationJa(item.ms)}
                        </span>
                        <span className="making-area-pct">{item.percent}%</span>
                        <span className="making-area-visits">
                          {item.visits}回
                        </span>
                      </div>
                    ))}
                  </div>
                </section>

                <div className="making-two-col">
                  <section className="making-section">
                    <h3>
                      日別の執筆推移
                      {stats.dailyBreakdown.length > 20 ? "（直近20日）" : ""}
                    </h3>
                    <div className="making-daily-list">
                      {stats.dailyBreakdown.slice(-20).map((day) => {
                        const pct = Math.max(
                          3,
                          Math.round((day.activeMs / maxDailyActive) * 100),
                        );
                        return (
                          <div key={day.date} className="making-daily-row">
                            <span className="making-daily-date">{day.date}</span>
                            <div className="making-daily-bar-wrap">
                              <div
                                className="making-daily-bar"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                            <span className="making-daily-meta">
                              {formatDurationJa(day.activeMs)} · +
                              {day.charsInserted.toLocaleString()} / -
                              {day.charsDeleted.toLocaleString()}字
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </section>

                  <section className="making-section">
                    <h3>時間帯別の執筆傾向（0時〜23時）</h3>
                    <div className="making-hour-grid">
                      {stats.hourlyMinutes.map((mins, hour) => {
                        const intensity =
                          mins <= 0 ? 0 : Math.max(0.18, mins / maxHourly);
                        return (
                          <div
                            key={hour}
                            className="making-hour-cell"
                            title={`${hour}時台: ${mins}分`}
                            style={{
                              backgroundColor:
                                intensity === 0
                                  ? "var(--bg)"
                                  : `color-mix(in srgb, var(--accent) ${Math.round(intensity * 38)}%, var(--bg))`,
                            }}
                          >
                            <span>{hour}</span>
                            <small>
                              {mins > 0
                                ? mins >= 1
                                  ? `${Math.round(mins)}分`
                                  : "<1分"
                                : ""}
                            </small>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                </div>

                <div className="making-two-col">
                  <section className="making-section">
                    <h3>
                      文書・シーン別の作業時間
                      {stats.timeByDocument.length > 10 ? "（上位10件）" : ""}
                    </h3>
                    {stats.timeByDocument.length === 0 ? (
                      <p className="making-muted">文書別の記録はまだありません。</p>
                    ) : (
                      <table className="making-table">
                        <thead>
                          <tr>
                            <th>文書</th>
                            <th>時間</th>
                            <th>編集</th>
                            <th>純増減</th>
                          </tr>
                        </thead>
                        <tbody>
                          {stats.timeByDocument.slice(0, 10).map((doc) => (
                            <tr key={doc.nodeId}>
                              <td>{doc.title}</td>
                              <td>{formatDurationJa(doc.ms)}</td>
                              <td>{doc.edits.toLocaleString()}</td>
                              <td>
                                {doc.netChars >= 0 ? "+" : ""}
                                {doc.netChars.toLocaleString()}字
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </section>

                  <section className="making-section">
                    <h3>
                      よく開いたタブ・画面
                      {stats.timeByTab.length > 10 ? "（上位10件）" : ""}
                    </h3>
                    {stats.timeByTab.length === 0 ? (
                      <p className="making-muted">タブ別の記録はまだありません。</p>
                    ) : (
                      <table className="making-table">
                        <thead>
                          <tr>
                            <th>タブ / 画面</th>
                            <th>滞在時間</th>
                            <th>表示回数</th>
                          </tr>
                        </thead>
                        <tbody>
                          {stats.timeByTab.slice(0, 10).map((t) => (
                            <tr key={t.tabName}>
                              <td>{t.tabName}</td>
                              <td>{formatDurationJa(t.ms)}</td>
                              <td>{t.visits.toLocaleString()}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </section>
                </div>
              </>
            )}
          </div>
        ) : (
          <div className="making-replay-body" role="tabpanel" aria-label="メイキング・リプレイ">
            {!frame ? (
              <div className="making-empty">
                <p>
                  リプレイできる記録がまだありません。本文を編集したり、プロットや設定タブを行き来したりすると、タイムラプス再生できるようになります。
                </p>
              </div>
            ) : (
              <>
                <div className="making-replay-stage">
                  <div className="making-replay-viewer">
                    <div className="making-replay-hud">
                      <span className="making-hud-time">
                        {formatDateTime(frame.ts)}
                      </span>
                      <span
                        className="making-hud-area"
                        style={{
                          borderColor: AREA_COLORS[frame.activeArea] || "#64748b",
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "6px",
                        }}
                      >
                        <span
                          className="making-dot"
                          aria-hidden="true"
                          style={{
                            backgroundColor:
                              AREA_COLORS[frame.activeArea] || "#64748b",
                          }}
                        />
                        {MAKING_AREA_LABELS[frame.activeArea]}:{" "}
                        {frame.activeTabLabel}
                      </span>
                      <span className="making-hud-mode">{frame.activeMode}</span>
                      <span className="spacer" />
                      <span className="making-hud-doc">
                        {frame.activeDocTitle} ·{" "}
                        {frame.activeContent.length.toLocaleString()}字
                      </span>
                      <span className="making-hud-elapsed">
                        累計 {formatDurationJa(frame.activeMsSoFar)}
                      </span>
                    </div>

                    {frame.event.kind !== "text_edit" && (
                      <div className="making-replay-action-banner">
                        <strong>{KIND_LABELS[frame.event.kind]}</strong>
                        <span>{frame.event.label}</span>
                        {frame.event.detail && (
                          <small>{frame.event.detail}</small>
                        )}
                      </div>
                    )}

                    <pre
                      className="making-replay-paper"
                      aria-label="リプレイ中の原稿プレビュー"
                    >
                      {renderPaperContent()}
                    </pre>
                  </div>

                  <aside className="making-replay-feed">
                    <div className="making-feed-filters">
                      {(
                        [
                          ["all", "すべて"],
                          ["typing", "タイピング"],
                          ["views", "タブ・閲覧"],
                          ["plot", "プロット"],
                          ["save", "保存"],
                        ] as [FeedFilter, string][]
                      ).map(([id, label]) => (
                        <button
                          key={id}
                          type="button"
                          aria-pressed={feedFilter === id}
                          className={feedFilter === id ? "is-active" : ""}
                          onClick={() => setFeedFilter(id)}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    <div className="making-feed-list">
                      {windowedFeed.map(({ index, event: ev }) => {
                        const isCurrent = index === cursor;
                        return (
                          <button
                            key={`${ev.id}-${index}`}
                            type="button"
                            ref={isCurrent ? feedActiveRef : undefined}
                            className={`making-feed-item${isCurrent ? " is-current" : ""}`}
                            onClick={() => {
                              setPlaying(false);
                              setCursor(index);
                            }}
                          >
                            <span
                              className="making-dot"
                              style={{
                                backgroundColor:
                                  AREA_COLORS[ev.area] || "#64748b",
                              }}
                            />
                            <div className="making-feed-item-body">
                              <div className="making-feed-item-head">
                                <span>{KIND_LABELS[ev.kind]}</span>
                                <small>{formatTimeOnly(ev.ts)}</small>
                              </div>
                              <p>{ev.label}</p>
                            </div>
                          </button>
                        );
                      })}
                      {!windowedFeed.length && (
                        <p className="making-muted">
                          このフィルターに一致する記録はありません。
                        </p>
                      )}
                    </div>
                  </aside>
                </div>

                <div className="making-replay-controls">
                  <div className="making-scrubber-wrap">
                    <div className="making-scrubber-markers" aria-hidden="true">
                      {timelineMarkers.map((m, idx) => (
                        <span
                          key={idx}
                          className={`making-marker is-${m.kind}`}
                          style={{
                            left: `${m.pos}%`,
                            backgroundColor: AREA_COLORS[m.area] || "#64748b",
                          }}
                        />
                      ))}
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={Math.max(0, replayIndex.events.length - 1)}
                      value={cursor}
                      disabled={replayIndex.events.length <= 1}
                      aria-label="タイムラプス再生位置"
                      onChange={(e) => {
                        setPlaying(false);
                        setCursor(Number(e.target.value));
                      }}
                    />
                  </div>
                  <div className="making-transport-row">
                    <div className="making-transport-buttons">
                      <button
                        type="button"
                        title="最初へ"
                        aria-label="最初へ"
                        disabled={cursor <= 0}
                        onClick={() => {
                          setPlaying(false);
                          setCursor(0);
                        }}
                      >
                        <SkipBack size={14} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        title="1ステップ戻る"
                        aria-label="1ステップ戻る"
                        disabled={cursor <= 0}
                        onClick={() => {
                          setPlaying(false);
                          setCursor((c) => Math.max(0, c - 1));
                        }}
                      >
                        <StepBack size={14} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="making-play-btn"
                        disabled={replayIndex.events.length <= 1}
                        aria-label={playing ? "一時停止" : "再生"}
                        onClick={() => {
                          if (cursor >= replayIndex.events.length - 1) {
                            setCursor(0);
                          }
                          setPlaying((v) => !v);
                        }}
                      >
                        {playing ? (
                          <Pause size={15} aria-hidden="true" />
                        ) : (
                          <Play size={15} aria-hidden="true" />
                        )}
                        <span>{playing ? "一時停止" : "再生"}</span>
                      </button>
                      <button
                        type="button"
                        title="1ステップ進む"
                        aria-label="1ステップ進む"
                        disabled={cursor >= replayIndex.events.length - 1}
                        onClick={() => {
                          setPlaying(false);
                          setCursor((c) =>
                            Math.min(replayIndex.events.length - 1, c + 1),
                          );
                        }}
                      >
                        <StepForward size={14} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        title="最後へ"
                        aria-label="最後へ"
                        disabled={cursor >= replayIndex.events.length - 1}
                        onClick={() => {
                          setPlaying(false);
                          setCursor(
                            Math.max(0, replayIndex.events.length - 1),
                          );
                        }}
                      >
                        <SkipForward size={14} aria-hidden="true" />
                      </button>
                    </div>
                    <span className="making-step-counter">
                      {(cursor + 1).toLocaleString()} /{" "}
                      {replayIndex.events.length.toLocaleString()}
                    </span>
                    <div className="making-speed-group">
                      {REPLAY_SPEEDS.map((s) => (
                        <button
                          key={s}
                          type="button"
                          aria-pressed={speed === s}
                          className={speed === s ? "is-active" : ""}
                          onClick={() => setSpeed(s)}
                        >
                          {s}x
                        </button>
                      ))}
                    </div>
                    <label
                      className="making-compress-toggle"
                      title="入力の待ち時間（空白時間）を短縮してテンポよく再生します"
                    >
                      <input
                        type="checkbox"
                        checked={compressIdle}
                        onChange={(e) => setCompressIdle(e.target.checked)}
                      />
                      <span>タイムラプス圧縮</span>
                    </label>
                  </div>
                </div>
              </>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
