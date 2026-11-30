import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CalendarClock,
  Clock,
  Flame,
  Gauge,
  PenLine,
  Power,
  Target,
  TrendingUp,
  X,
} from "lucide-react";
import { describeError } from "./errors";
import {
  computeDashboardMetrics,
  formatCountdownHms,
  type LaunchStats,
  type WritingProgressDay,
} from "./writing-dashboard";

type GoalsSnapshot = {
  revision: string;
  data: {
    daily_target: number;
    project_target: number;
    deadline: string | null;
    timezone: string;
  };
};

export function WritingDashboard(p: {
  projectId: string;
  projectName: string;
  projects: Array<{ id: string; name: string }>;
  hasActiveDoc: boolean;
  activeDocTitle?: string;
  sessionStartedAtMs: number;
  lastActivityAtMs: number;
  sessionChars: number;
  totalOpenDocChars: number;
  sprintActive: boolean;
  sprintRemainingText?: string;
  launchStats: LaunchStats;
  onResumeWriting(): void;
  onSelectProject(projectId: string): void;
  onStartSprint(): void;
  onOpenCrunch(): void;
  onOpenWritingProgress(): void;
  onClose(): void;
}) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [epoch, setEpoch] = useState(0);
  const [goals, setGoals] = useState<GoalsSnapshot | null>(null);
  const [days, setDays] = useState<WritingProgressDay[]>([]);
  const [coreChars, setCoreChars] = useState(0);
  const [loading, setLoading] = useState(false);
  const [savingGoals, setSavingGoals] = useState(false);
  const [error, setError] = useState("");
  const [saveNote, setSaveNote] = useState("");

  const [draftDaily, setDraftDaily] = useState("2000");
  const [draftProject, setDraftProject] = useState("100000");
  const [draftDeadline, setDraftDeadline] = useState("");
  const aliveRef = useRef(true);

  useEffect(() => {
    aliveRef.current = true;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => {
      aliveRef.current = false;
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    if (!p.projectId) {
      setGoals(null);
      setDays([]);
      setCoreChars(0);
      setError("");
      return;
    }
    let refreshTimer: number | undefined;
    const unsub = window.novel.onEvent(({ event, data }: any) => {
      if (
        data?.project_id === p.projectId &&
        [
          "document.saved",
          "project.changed",
          "writing.progress.changed",
        ].includes(event)
      ) {
        window.clearTimeout(refreshTimer);
        refreshTimer = window.setTimeout(() => setEpoch((v) => v + 1), 400);
      }
    });
    return () => {
      window.clearTimeout(refreshTimer);
      unsub();
    };
  }, [p.projectId]);

  useEffect(() => {
    if (!p.projectId) return;
    let active = true;
    setLoading(true);
    setError("");
    void (async () => {
      const [gRes, pRes] = await Promise.all([
        window.novel.call("writing.goals.get", { project_id: p.projectId }),
        window.novel.call("writing.progress.query", { project_id: p.projectId }),
      ]);
      if (!active || !aliveRef.current) return;
      const gData = gRes?.data || {
        daily_target: 2000,
        project_target: 100000,
        deadline: null,
        timezone: "Asia/Tokyo",
      };
      setGoals({ revision: gRes?.revision || "", data: gData });
      setDraftDaily(String(gData.daily_target ?? 2000));
      setDraftProject(String(gData.project_target ?? 100000));
      setDraftDeadline(gData.deadline || "");
      setDays(Array.isArray(pRes?.days) ? pRes.days : []);
      setCoreChars(
        typeof pRes?.current_characters === "number"
          ? pRes.current_characters
          : 0,
      );
      setLoading(false);
    })().catch((e) => {
      if (active && aliveRef.current) {
        setLoading(false);
        setError(describeError(e).message);
      }
    });
    return () => {
      active = false;
    };
  }, [p.projectId, epoch]);

  const metrics = useMemo(() => {
    const todayKeyTemp = new Date(nowMs);
    const y = todayKeyTemp.getFullYear();
    const m = String(todayKeyTemp.getMonth() + 1).padStart(2, "0");
    const d = String(todayKeyTemp.getDate()).padStart(2, "0");
    const todayKey = `${y}-${m}-${d}`;
    const todayEntry = days.find((item) => item.local_date === todayKey);

    return computeDashboardMetrics({
      nowMs,
      sessionStartedAtMs: p.sessionStartedAtMs,
      lastActivityAtMs: p.lastActivityAtMs,
      dailyTarget: goals?.data.daily_target ?? 2000,
      todayNetChars: todayEntry?.net_delta ?? 0,
      sessionChars: p.sessionChars,
      projectTarget: goals?.data.project_target ?? 100000,
      projectCurrentChars: p.projectId
        ? Math.max(coreChars, p.totalOpenDocChars)
        : 0,
      deadlineDate: goals?.data.deadline ?? null,
      days,
      launchStats: p.launchStats,
      projectId: p.projectId || undefined,
    });
  }, [
    nowMs,
    p.sessionStartedAtMs,
    p.lastActivityAtMs,
    p.sessionChars,
    p.totalOpenDocChars,
    p.launchStats,
    p.projectId,
    goals,
    days,
    coreChars,
  ]);

  async function saveGoals(e: React.FormEvent) {
    e.preventDefault();
    if (!p.projectId || !goals || savingGoals) return;
    setSavingGoals(true);
    setError("");
    setSaveNote("");
    try {
      const nextDaily = Math.max(
        0,
        Math.min(100_000_000, Math.round(Number(draftDaily) || 0)),
      );
      const nextProject = Math.max(
        0,
        Math.min(100_000_000, Math.round(Number(draftProject) || 0)),
      );
      const nextData = {
        ...goals.data,
        daily_target: nextDaily,
        project_target: nextProject,
        deadline: draftDeadline.trim() || null,
      };
      await window.novel.call("writing.goals.set", {
        project_id: p.projectId,
        revision: goals.revision,
        data: nextData,
      });
      setSaveNote("目標・締切を更新しました");
      setEpoch((v) => v + 1);
    } catch (err) {
      setError(describeError(err).message);
    } finally {
      if (aliveRef.current) setSavingGoals(false);
    }
  }

  const maxChartChars = Math.max(
    metrics.dailyTarget,
    ...metrics.last14Days.map((d) => Math.max(0, d.netDelta)),
    100,
  );

  return (
    <section
      className="writing-dashboard"
      aria-label="執筆ダッシュボード"
    >
      <header className="dashboard-header">
        <div className="dashboard-title-group">
          <Gauge size={20} aria-hidden="true" />
          <div>
            <h2>執筆ダッシュボード</h2>
            <p className="muted">
              {p.projectId
                ? `${p.projectName || "無題の作品"}${p.hasActiveDoc && p.activeDocTitle ? ` · 編集中: ${p.activeDocTitle}` : ""}`
                : "作品を開くと目標・進捗率・締切ペースをライブ追跡します"}
            </p>
          </div>
          <span
            className={`dashboard-level-badge level-${metrics.pressureLevel}`}
            aria-label={`プレッシャー度 ${metrics.pressureLabel}`}
          >
            Lv.{metrics.pressureLevel} · {metrics.pressureLabel}
          </span>
        </div>

        <div className="dashboard-header-actions">
          {!p.projectId && p.projects.length > 0 && (
            <select
              aria-label="作品を選択して開く"
              defaultValue=""
              onChange={(e) => {
                if (e.target.value) p.onSelectProject(e.target.value);
              }}
            >
              <option value="" disabled>
                作品を選んで開く…
              </option>
              {p.projects.map((proj) => (
                <option key={proj.id} value={proj.id}>
                  {proj.name}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            className="primary"
            onClick={p.onResumeWriting}
          >
            <PenLine size={14} />
            <span>{p.hasActiveDoc ? "今すぐ原稿を書く" : "エディタへ戻る"}</span>
          </button>
          <button
            type="button"
            disabled={!p.projectId || p.sprintActive}
            onClick={p.onStartSprint}
          >
            <Flame size={14} />
            <span>
              {p.sprintActive && p.sprintRemainingText
                ? `スプリント ${p.sprintRemainingText}`
                : "25分スプリント"}
            </span>
          </button>
          <button
            type="button"
            disabled={!p.projectId}
            onClick={p.onOpenCrunch}
          >
            <AlertTriangle size={14} />
            <span>追い込み設定</span>
          </button>
          <button
            type="button"
            aria-label="ダッシュボードを閉じる"
            onClick={p.onClose}
          >
            <X size={15} />
          </button>
        </div>
      </header>

      {error && (
        <div className="dashboard-alert" role="alert">
          {error}
        </div>
      )}

      <div className="dashboard-hero">
        <article className="dashboard-clock-card">
          <div className="dashboard-card-label">
            <Clock size={14} aria-hidden="true" />
            <span>現在時刻・残り時間</span>
          </div>
          <div className="dashboard-clock-time" aria-live="off">
            {metrics.clockText}
          </div>
          <div className="dashboard-clock-date">{metrics.dateLabel}</div>
          <div className="dashboard-clock-countdown">
            <span>今日が終わるまで</span>
            <strong>あと {metrics.remainingTodayText}</strong>
          </div>
          <div
            className="dashboard-progress-track"
            role="progressbar"
            aria-label="本日の経過割合"
            aria-valuenow={Math.round(metrics.dayElapsedRatio * 100)}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div
              className="dashboard-progress-fill is-time"
              style={{ width: `${Math.round(metrics.dayElapsedRatio * 100)}%` }}
            />
          </div>
          <div className="dashboard-clock-meta">
            <span>今回起動: {metrics.sessionElapsedText}</span>
            <span>静止: {metrics.idleText}</span>
          </div>
        </article>

        <article
          className="dashboard-pressure-card"
          data-level={metrics.pressureLevel}
        >
          <div className="dashboard-card-label">
            <Flame size={14} aria-hidden="true" />
            <span>現在のプレッシャー判定</span>
          </div>
          <h3>{metrics.headline}</h3>
          <p>{metrics.subtext}</p>
          {metrics.badges.length > 0 && (
            <div className="dashboard-badges">
              {metrics.badges.map((b) => (
                <span key={b} className="dashboard-badge">
                  {b}
                </span>
              ))}
            </div>
          )}
        </article>
      </div>

      <div className="dashboard-kpi-grid">
        <article className="dashboard-kpi-card">
          <div className="dashboard-card-label">
            <Target size={14} aria-hidden="true" />
            <span>本日の執筆目標・進捗率</span>
          </div>
          <div className="dashboard-kpi-big">
            {p.projectId ? `${metrics.dailyPercent.toFixed(1)}%` : "—"}
          </div>
          <div className="dashboard-kpi-sub">
            今日 {metrics.effectiveTodayChars > 0 ? "+" : ""}
            {metrics.effectiveTodayChars.toLocaleString()} /{" "}
            {metrics.dailyTarget.toLocaleString()} 字
          </div>
          <div
            className="dashboard-progress-track"
            role="progressbar"
            aria-label="今日の目標進捗率"
            aria-valuenow={Math.min(100, Math.round(metrics.dailyPercent))}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div
              className={`dashboard-progress-fill${metrics.dailyPercent >= 100 ? " is-done" : ""}`}
              style={{
                width: `${Math.min(100, Math.max(0, metrics.dailyPercent))}%`,
              }}
            />
          </div>
          <div className="dashboard-kpi-foot">
            <span>
              {metrics.dailyRemainingChars > 0
                ? `残り ${metrics.dailyRemainingChars.toLocaleString()} 字（要 ${metrics.requiredCharsPerHourToday.toLocaleString()}字/時）`
                : "本日目標達成"}
            </span>
            <span>今回 +{metrics.sessionChars.toLocaleString()}字</span>
          </div>
        </article>

        <article className="dashboard-kpi-card">
          <div className="dashboard-card-label">
            <TrendingUp size={14} aria-hidden="true" />
            <span>作品の総進捗率</span>
          </div>
          <div className="dashboard-kpi-big">
            {p.projectId ? `${metrics.projectPercent.toFixed(1)}%` : "—"}
          </div>
          <div className="dashboard-kpi-sub">
            {metrics.projectCurrentChars.toLocaleString()} /{" "}
            {metrics.projectTarget.toLocaleString()} 字（400字換算 約
            {metrics.manuscriptPages400.toLocaleString()}枚）
          </div>
          <div
            className="dashboard-progress-track"
            role="progressbar"
            aria-label="作品目標の進捗率"
            aria-valuenow={Math.min(100, Math.round(metrics.projectPercent))}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div
              className={`dashboard-progress-fill${metrics.projectPercent >= 100 ? " is-done" : ""}`}
              style={{
                width: `${Math.min(100, Math.max(0, metrics.projectPercent))}%`,
              }}
            />
          </div>
          <div className="dashboard-kpi-foot">
            <span>
              残り {metrics.projectRemainingChars.toLocaleString()} 字
            </span>
            <span>直近7日平均 {metrics.recent7DayAvgChars.toLocaleString()}字/日</span>
          </div>
        </article>

        <article className="dashboard-kpi-card">
          <div className="dashboard-card-label">
            <CalendarClock size={14} aria-hidden="true" />
            <span>締切カウントダウン</span>
          </div>
          <div className="dashboard-kpi-big">
            {metrics.deadlineDaysRemaining === null
              ? "未設定"
              : metrics.isOverdue
                ? `${Math.abs(metrics.deadlineDaysRemaining)}日超過`
                : `あと ${metrics.deadlineDaysRemaining}日`}
          </div>
          <div className="dashboard-kpi-sub">
            {metrics.deadlineMsRemaining !== null && !metrics.isOverdue
              ? `締切まで ${formatCountdownHms(metrics.deadlineMsRemaining)}（${metrics.deadlineDate}）`
              : metrics.deadlineDate
                ? `締切日: ${metrics.deadlineDate}`
                : "右下のフォームから締切を設定できます"}
          </div>
          <div className="dashboard-kpi-foot">
            <span>
              {metrics.requiredDailyCharsForDeadline !== null
                ? `必要ペース: ${metrics.requiredDailyCharsForDeadline.toLocaleString()} 字/日`
                : "必要ペース: —"}
            </span>
            <span>
              {metrics.paceGapPerDay !== null
                ? metrics.paceGapPerDay >= 0
                  ? `+${metrics.paceGapPerDay.toLocaleString()}字/日 余裕`
                  : `${metrics.paceGapPerDay.toLocaleString()}字/日 不足`
                : ""}
            </span>
          </div>
        </article>

        <article className="dashboard-kpi-card">
          <div className="dashboard-card-label">
            <Power size={14} aria-hidden="true" />
            <span>起動回数・執筆習慣</span>
          </div>
          <div className="dashboard-kpi-big">
            起動 {metrics.appTotalLaunches.toLocaleString()} 回
          </div>
          <div className="dashboard-kpi-sub">
            今日 {metrics.appTodayLaunches}回起動 · 未執筆起動 累計{" "}
            {metrics.appZeroWriteLaunches}回
          </div>
          <div className="dashboard-kpi-foot">
            <span>
              {p.projectId
                ? `この作品: ${metrics.projectTotalLaunches}回開く（未執筆 ${metrics.projectZeroWriteLaunches}回）`
                : "作品を開くと作品別の起動数を記録"}
            </span>
            <span className={metrics.streakAtRisk ? "is-warning-text" : ""}>
              連続 {metrics.streakDays}日 · 最終執筆 {metrics.sinceLastWriteText}
            </span>
          </div>
        </article>
      </div>

      <div className="dashboard-bottom-grid">
        <article className="dashboard-panel-card">
          <div className="dashboard-panel-head">
            <h3>直近14日間の執筆実績</h3>
            <small className="muted">
              目標線: {metrics.dailyTarget.toLocaleString()}字 / 日
            </small>
          </div>
          <div
            className="dashboard-chart-14d"
            role="img"
            aria-label="直近14日間の日別純増文字数"
          >
            {metrics.last14Days.map((day) => {
              const pct = Math.min(
                100,
                Math.round((Math.max(0, day.netDelta) / maxChartChars) * 100),
              );
              const stateClass =
                day.netDelta <= 0
                  ? "is-zero"
                  : day.metTarget
                    ? "is-met"
                    : "is-partial";
              return (
                <div
                  key={day.date}
                  className={`dashboard-bar-col${day.isToday ? " is-today" : ""}`}
                  title={`${day.date}: ${day.netDelta > 0 ? "+" : ""}${day.netDelta.toLocaleString()}字`}
                >
                  <div className="dashboard-bar-track">
                    <div
                      className={`dashboard-bar-fill ${stateClass}`}
                      style={{ height: `${Math.max(day.netDelta > 0 ? 6 : 2, pct)}%` }}
                    />
                  </div>
                  <span className="dashboard-bar-label">{day.shortLabel}</span>
                </div>
              );
            })}
          </div>
        </article>

        <article className="dashboard-panel-card">
          <div className="dashboard-panel-head">
            <h3>目標・締切のクイック設定</h3>
            <button
              type="button"
              disabled={!p.projectId}
              onClick={p.onOpenWritingProgress}
            >
              詳細な進捗記録
            </button>
          </div>
          {p.projectId ? (
            <form
              className="dashboard-goal-form"
              onSubmit={(e) => void saveGoals(e)}
            >
              <label>
                1日の目標文字数
                <input
                  type="number"
                  min={0}
                  max={100000000}
                  step={100}
                  value={draftDaily}
                  onChange={(e) => setDraftDaily(e.target.value)}
                />
              </label>
              <label>
                作品の目標文字数
                <input
                  type="number"
                  min={0}
                  max={100000000}
                  step={1000}
                  value={draftProject}
                  onChange={(e) => setDraftProject(e.target.value)}
                />
              </label>
              <label>
                締切日
                <input
                  type="date"
                  value={draftDeadline}
                  onChange={(e) => setDraftDeadline(e.target.value)}
                />
              </label>
              <div className="dashboard-goal-actions">
                <button
                  type="submit"
                  className="primary"
                  disabled={loading || savingGoals || !goals}
                >
                  {savingGoals ? "保存中…" : "目標・締切を保存"}
                </button>
                {saveNote && <span className="dashboard-save-ok">{saveNote}</span>}
              </div>
            </form>
          ) : (
            <p className="muted">
              作品を開くと、この作品の目標文字数と締切日をここから変更できます。
            </p>
          )}
        </article>
      </div>
    </section>
  );
}
