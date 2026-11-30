export const LAUNCH_STATS_STORAGE_KEY = "novel-ide:launch-stats:v1";

export type ProjectLaunchRecord = {
  total: number;
  today: number;
  todayDate: string;
  lastOpenedAt: number;
  zeroWriteLaunches: number;
  currentSessionWritten: boolean;
};

export type LaunchStats = {
  version: 1;
  totalLaunches: number;
  todayDate: string;
  todayLaunches: number;
  lastLaunchAt: number | null;
  lastWrittenAt: number | null;
  currentSessionWritten: boolean;
  zeroWriteAppLaunches: number;
  projectLaunches: Record<string, ProjectLaunchRecord>;
  history: Array<{ date: string; launches: number }>;
};

export type WritingProgressDay = {
  local_date: string;
  net_delta: number;
  saved_operations?: number;
};

export type DashboardMetricsInput = {
  nowMs: number;
  sessionStartedAtMs: number;
  lastActivityAtMs: number;
  dailyTarget: number;
  todayNetChars: number;
  sessionChars: number;
  projectTarget: number;
  projectCurrentChars: number;
  deadlineDate: string | null;
  days: WritingProgressDay[];
  launchStats: LaunchStats;
  projectId?: string;
};

export type DashboardChartDay = {
  date: string;
  shortLabel: string;
  netDelta: number;
  metTarget: boolean;
  isToday: boolean;
};

export type DashboardPressureLevel = 0 | 1 | 2 | 3 | 4;

export type DashboardMetrics = {
  todayKey: string;
  clockText: string;
  dateLabel: string;
  msUntilMidnight: number;
  dayElapsedRatio: number;
  remainingTodayText: string;
  sessionElapsedMs: number;
  sessionElapsedText: string;
  idleMs: number;
  idleText: string;
  sinceLastWriteMs: number | null;
  sinceLastWriteText: string;
  dailyTarget: number;
  todaySavedChars: number;
  sessionChars: number;
  effectiveTodayChars: number;
  dailyPercent: number;
  dailyRemainingChars: number;
  requiredCharsPerHourToday: number;
  projectTarget: number;
  projectCurrentChars: number;
  manuscriptPages400: number;
  projectPercent: number;
  projectRemainingChars: number;
  deadlineDate: string | null;
  deadlineMsRemaining: number | null;
  deadlineDaysRemaining: number | null;
  isOverdue: boolean;
  requiredDailyCharsForDeadline: number | null;
  recent7DayAvgChars: number;
  paceGapPerDay: number | null;
  streakDays: number;
  streakAtRisk: boolean;
  last14Days: DashboardChartDay[];
  appTotalLaunches: number;
  appTodayLaunches: number;
  appZeroWriteLaunches: number;
  projectTotalLaunches: number;
  projectTodayLaunches: number;
  projectZeroWriteLaunches: number;
  pressureLevel: DashboardPressureLevel;
  pressureLabel: "達成" | "順調" | "注意" | "警告" | "限界";
  headline: string;
  subtext: string;
  badges: string[];
};

const WEEKDAYS_JA = ["日", "月", "火", "水", "木", "金", "土"];

function pad2(n: number): string {
  return String(Math.floor(n)).padStart(2, "0");
}

function nonNegInt(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) && v >= 0
    ? Math.floor(v)
    : 0;
}

export function localDateKey(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function addDaysToDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  const dt = new Date(y, (m || 1) - 1, (d || 1) + deltaDays);
  return localDateKey(dt.getTime());
}

export function formatClockHms(ms: number): string {
  const d = new Date(ms);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

export function formatDateJa(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日（${WEEKDAYS_JA[d.getDay()]}）`;
}

export function formatCountdownHms(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return `${pad2(h)}:${pad2(m)}:${pad2(s)}`;
}

export function formatElapsedJa(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  if (totalSec < 60) return `${totalSec}秒`;
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `${h}時間${m}分`;
  return `${m}分${s}秒`;
}

export function defaultLaunchStats(nowMs = Date.now()): LaunchStats {
  return {
    version: 1,
    totalLaunches: 0,
    todayDate: localDateKey(nowMs),
    todayLaunches: 0,
    lastLaunchAt: null,
    lastWrittenAt: null,
    currentSessionWritten: false,
    zeroWriteAppLaunches: 0,
    projectLaunches: {},
    history: [],
  };
}

export function normalizeLaunchStats(
  raw: unknown,
  nowMs = Date.now(),
): LaunchStats {
  const base = defaultLaunchStats(nowMs);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return base;
  const obj = raw as Record<string, unknown>;
  const todayDate =
    typeof obj.todayDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(obj.todayDate)
      ? obj.todayDate
      : base.todayDate;

  const projectLaunches: Record<string, ProjectLaunchRecord> = {};
  if (
    obj.projectLaunches &&
    typeof obj.projectLaunches === "object" &&
    !Array.isArray(obj.projectLaunches)
  ) {
    for (const [id, rec] of Object.entries(
      obj.projectLaunches as Record<string, unknown>,
    )) {
      if (!rec || typeof rec !== "object" || Array.isArray(rec)) continue;
      const r = rec as Record<string, unknown>;
      projectLaunches[id] = {
        total: nonNegInt(r.total),
        today: nonNegInt(r.today),
        todayDate:
          typeof r.todayDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r.todayDate)
            ? r.todayDate
            : todayDate,
        lastOpenedAt: nonNegInt(r.lastOpenedAt),
        zeroWriteLaunches: nonNegInt(r.zeroWriteLaunches),
        currentSessionWritten: Boolean(r.currentSessionWritten),
      };
    }
  }

  const historyMap = new Map<string, number>();
  if (Array.isArray(obj.history)) {
    for (const item of obj.history) {
      if (!item || typeof item !== "object") continue;
      const h = item as Record<string, unknown>;
      if (typeof h.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(h.date)) {
        historyMap.set(h.date, nonNegInt(h.launches));
      }
    }
  }
  const history = [...historyMap.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .slice(-14)
    .map(([date, launches]) => ({ date, launches }));

  return {
    version: 1,
    totalLaunches: nonNegInt(obj.totalLaunches),
    todayDate,
    todayLaunches: nonNegInt(obj.todayLaunches),
    lastLaunchAt:
      typeof obj.lastLaunchAt === "number" && Number.isFinite(obj.lastLaunchAt)
        ? obj.lastLaunchAt
        : null,
    lastWrittenAt:
      typeof obj.lastWrittenAt === "number" && Number.isFinite(obj.lastWrittenAt)
        ? obj.lastWrittenAt
        : null,
    currentSessionWritten: Boolean(obj.currentSessionWritten),
    zeroWriteAppLaunches: nonNegInt(obj.zeroWriteAppLaunches),
    projectLaunches,
    history,
  };
}

export function recordAppLaunch(
  prev: LaunchStats,
  nowMs = Date.now(),
): LaunchStats {
  const today = localDateKey(nowMs);
  const zeroWriteAppLaunches =
    prev.totalLaunches > 0 && !prev.currentSessionWritten
      ? prev.zeroWriteAppLaunches + 1
      : prev.zeroWriteAppLaunches;
  const todayLaunches = prev.todayDate === today ? prev.todayLaunches + 1 : 1;

  const histMap = new Map(prev.history.map((h) => [h.date, h.launches]));
  histMap.set(today, (histMap.get(today) ?? 0) + 1);
  const history = [...histMap.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .slice(-14)
    .map(([date, launches]) => ({ date, launches }));

  return {
    ...prev,
    totalLaunches: prev.totalLaunches + 1,
    todayDate: today,
    todayLaunches,
    lastLaunchAt: nowMs,
    currentSessionWritten: false,
    zeroWriteAppLaunches,
    history,
  };
}

export function recordProjectOpen(
  prev: LaunchStats,
  projectId: string,
  nowMs = Date.now(),
): LaunchStats {
  if (!projectId) return prev;
  const today = localDateKey(nowMs);
  const existing = prev.projectLaunches[projectId];
  const zeroWriteLaunches = existing
    ? existing.zeroWriteLaunches + (existing.currentSessionWritten ? 0 : 1)
    : 0;
  const todayCount = existing
    ? existing.todayDate === today
      ? existing.today + 1
      : 1
    : 1;

  return {
    ...prev,
    projectLaunches: {
      ...prev.projectLaunches,
      [projectId]: {
        total: (existing?.total ?? 0) + 1,
        today: todayCount,
        todayDate: today,
        lastOpenedAt: nowMs,
        zeroWriteLaunches,
        currentSessionWritten: false,
      },
    },
  };
}

export function recordWritingActivity(
  prev: LaunchStats,
  projectId: string | undefined,
  nowMs = Date.now(),
): LaunchStats {
  const nextProjectLaunches = { ...prev.projectLaunches };
  if (projectId && nextProjectLaunches[projectId]) {
    nextProjectLaunches[projectId] = {
      ...nextProjectLaunches[projectId],
      currentSessionWritten: true,
    };
  }
  return {
    ...prev,
    lastWrittenAt: nowMs,
    currentSessionWritten: true,
    projectLaunches: nextProjectLaunches,
  };
}

export function loadLaunchStats(
  storage?: Pick<Storage, "getItem">,
  nowMs = Date.now(),
): LaunchStats {
  const target =
    storage ??
    (typeof window !== "undefined" && window.localStorage
      ? window.localStorage
      : undefined);
  if (!target) return defaultLaunchStats(nowMs);
  try {
    const raw = target.getItem(LAUNCH_STATS_STORAGE_KEY);
    if (!raw) return defaultLaunchStats(nowMs);
    return normalizeLaunchStats(JSON.parse(raw), nowMs);
  } catch {
    return defaultLaunchStats(nowMs);
  }
}

export function saveLaunchStats(
  stats: LaunchStats,
  storage?: Pick<Storage, "setItem">,
): void {
  const target =
    storage ??
    (typeof window !== "undefined" && window.localStorage
      ? window.localStorage
      : undefined);
  if (!target) return;
  try {
    target.setItem(LAUNCH_STATS_STORAGE_KEY, JSON.stringify(stats));
  } catch {
    // Ignore storage quota / restricted context failures
  }
}

function parseDeadlineEndMs(deadlineDate: string | null): number | null {
  if (!deadlineDate || !/^\d{4}-\d{2}-\d{2}$/.test(deadlineDate)) return null;
  const [y, m, d] = deadlineDate.split("-").map(Number);
  return new Date(y, m - 1, d, 23, 59, 59, 999).getTime();
}

function calendarDayDiff(fromKey: string, toKey: string): number {
  const [fy, fm, fd] = fromKey.split("-").map(Number);
  const [ty, tm, td] = toKey.split("-").map(Number);
  const fromUtc = Date.UTC(fy, fm - 1, fd);
  const toUtc = Date.UTC(ty, tm - 1, td);
  return Math.round((toUtc - fromUtc) / 86_400_000);
}

export function computeDashboardMetrics(
  input: DashboardMetricsInput,
): DashboardMetrics {
  const { nowMs } = input;
  const todayKey = localDateKey(nowMs);
  const startOfDay = new Date(nowMs);
  startOfDay.setHours(0, 0, 0, 0);
  const nextMidnight = new Date(startOfDay.getTime());
  nextMidnight.setDate(nextMidnight.getDate() + 1);
  const msUntilMidnight = Math.max(0, nextMidnight.getTime() - nowMs);
  const dayTotalMs = Math.max(1, nextMidnight.getTime() - startOfDay.getTime());
  const dayElapsedRatio = Math.min(1, Math.max(0, 1 - msUntilMidnight / dayTotalMs));

  const sessionElapsedMs = Math.max(0, nowMs - input.sessionStartedAtMs);
  const idleMs = Math.max(0, nowMs - input.lastActivityAtMs);
  const sinceLastWriteMs =
    input.launchStats.lastWrittenAt !== null
      ? Math.max(0, nowMs - input.launchStats.lastWrittenAt)
      : null;

  const dailyTarget = Math.max(0, Math.floor(input.dailyTarget));
  const todaySavedChars = Math.floor(input.todayNetChars);
  const sessionChars = Math.max(0, Math.floor(input.sessionChars));
  const effectiveTodayChars = Math.max(todaySavedChars, sessionChars);
  const dailyPercent =
    dailyTarget > 0
      ? Math.round((Math.max(0, effectiveTodayChars) / dailyTarget) * 1000) / 10
      : 0;
  const dailyRemainingChars = Math.max(0, dailyTarget - effectiveTodayChars);
  const requiredCharsPerHourToday =
    dailyRemainingChars > 0
      ? Math.ceil(dailyRemainingChars / Math.max(msUntilMidnight / 3_600_000, 1 / 60))
      : 0;

  const projectTarget = Math.max(0, Math.floor(input.projectTarget));
  const projectCurrentChars = Math.max(0, Math.floor(input.projectCurrentChars));
  const manuscriptPages400 = Math.ceil(projectCurrentChars / 400);
  const projectPercent =
    projectTarget > 0
      ? Math.round((projectCurrentChars / projectTarget) * 1000) / 10
      : 0;
  const projectRemainingChars = Math.max(0, projectTarget - projectCurrentChars);

  const deadlineMs = parseDeadlineEndMs(input.deadlineDate);
  const deadlineMsRemaining = deadlineMs !== null ? deadlineMs - nowMs : null;
  const deadlineDaysRemaining =
    input.deadlineDate && deadlineMs !== null
      ? calendarDayDiff(todayKey, input.deadlineDate)
      : null;
  const isOverdue = deadlineMsRemaining !== null && deadlineMsRemaining < 0;
  const requiredDailyCharsForDeadline =
    deadlineDaysRemaining !== null &&
    deadlineDaysRemaining >= 0 &&
    projectRemainingChars > 0
      ? Math.ceil(projectRemainingChars / Math.max(1, deadlineDaysRemaining + 1))
      : null;

  const dayMap = new Map<string, WritingProgressDay>();
  for (const d of input.days) {
    dayMap.set(d.local_date, d);
  }

  let recent7Sum = 0;
  for (let i = 0; i < 7; i++) {
    const key = addDaysToDateKey(todayKey, -i);
    if (key === todayKey) {
      recent7Sum += Math.max(0, effectiveTodayChars);
    } else {
      recent7Sum += Math.max(0, dayMap.get(key)?.net_delta ?? 0);
    }
  }
  const recent7DayAvgChars = Math.round(recent7Sum / 7);
  const paceGapPerDay =
    requiredDailyCharsForDeadline !== null
      ? recent7DayAvgChars - requiredDailyCharsForDeadline
      : null;

  const isDayActive = (key: string): boolean => {
    if (key === todayKey && effectiveTodayChars > 0) return true;
    const entry = dayMap.get(key);
    return Boolean(
      entry && (entry.net_delta !== 0 || (entry.saved_operations ?? 0) > 0),
    );
  };

  const todayActive = isDayActive(todayKey);
  let streakDays = 0;
  let cursor = todayActive ? todayKey : addDaysToDateKey(todayKey, -1);
  for (let i = 0; i < 365; i++) {
    if (!isDayActive(cursor)) break;
    streakDays++;
    cursor = addDaysToDateKey(cursor, -1);
  }
  const streakAtRisk = !todayActive && streakDays > 0;

  const last14Days: DashboardChartDay[] = [];
  for (let i = 13; i >= 0; i--) {
    const key = addDaysToDateKey(todayKey, -i);
    const [, m, d] = key.split("-").map(Number);
    const isToday = key === todayKey;
    const rawDelta = isToday
      ? effectiveTodayChars
      : (dayMap.get(key)?.net_delta ?? 0);
    last14Days.push({
      date: key,
      shortLabel: `${m}/${d}`,
      netDelta: rawDelta,
      metTarget: dailyTarget > 0 && rawDelta >= dailyTarget,
      isToday,
    });
  }

  const appTodayLaunches =
    input.launchStats.todayDate === todayKey
      ? input.launchStats.todayLaunches
      : 0;
  const projRec = input.projectId
    ? input.launchStats.projectLaunches[input.projectId]
    : undefined;
  const projectTotalLaunches = projRec?.total ?? 0;
  const projectTodayLaunches =
    projRec && projRec.todayDate === todayKey ? projRec.today : 0;
  const projectZeroWriteLaunches = projRec?.zeroWriteLaunches ?? 0;

  const badges: string[] = [];
  if (isOverdue) badges.push("締切超過");
  else if (deadlineDaysRemaining !== null && deadlineDaysRemaining <= 3 && projectRemainingChars > 0) {
    badges.push(`締切まであと${deadlineDaysRemaining}日`);
  }
  if (streakAtRisk) badges.push(`連続${streakDays}日・今日で途切れる危機`);
  if (appTodayLaunches >= 3 && effectiveTodayChars <= 0) {
    badges.push(`本日${appTodayLaunches}回目の起動・まだ0字`);
  }
  if (projectZeroWriteLaunches >= 2) {
    badges.push(`未執筆起動 累計${projectZeroWriteLaunches}回`);
  }
  if (paceGapPerDay !== null && paceGapPerDay < 0) {
    badges.push(`日次ペース ${Math.abs(paceGapPerDay).toLocaleString()}字不足`);
  }
  if (dailyTarget > 0 && dailyRemainingChars === 0) {
    badges.push("本日ノルマ達成");
  }

  let pressureLevel: DashboardPressureLevel = 1;
  let pressureLabel: DashboardMetrics["pressureLabel"] = "順調";
  let headline = "今日の執筆ペースを保っています。";
  let subtext = `今日が終わるまであと ${formatCountdownHms(msUntilMidnight)}。着実に文字数を積み上げましょう。`;

  const hoursLeftToday = msUntilMidnight / 3_600_000;
  if (isOverdue && projectRemainingChars > 0) {
    pressureLevel = 4;
    pressureLabel = "限界";
    headline = `締切を超過しています（残り ${projectRemainingChars.toLocaleString()}字）。`;
    subtext = "言い訳を止め、今すぐ1行でも本文を進めてください。";
  } else if (
    (dailyRemainingChars > 0 && hoursLeftToday < 2) ||
    (paceGapPerDay !== null && paceGapPerDay < -Math.max(300, dailyTarget * 0.5)) ||
    (appTodayLaunches >= 3 && effectiveTodayChars <= 0)
  ) {
    pressureLevel = 3;
    pressureLabel = "警告";
    headline =
      appTodayLaunches >= 3 && effectiveTodayChars <= 0
        ? `本日 ${appTodayLaunches}回目の起動ですが、まだ1文字も書かれていません。`
        : `今日の残り時間は ${formatCountdownHms(msUntilMidnight)}（残り ${dailyRemainingChars.toLocaleString()}字）。`;
    subtext =
      requiredCharsPerHourToday > 0
        ? `日付が変わる前に達成するには毎時 ${requiredCharsPerHourToday.toLocaleString()}字 のペースが必要です。`
        : "今すぐ執筆を開始してください。";
  } else if (
    streakAtRisk ||
    (dailyRemainingChars > 0 && hoursLeftToday < 6 && effectiveTodayChars < dailyTarget * 0.5) ||
    (idleMs >= 300_000 && dailyRemainingChars > 0)
  ) {
    pressureLevel = 2;
    pressureLabel = "注意";
    headline = streakAtRisk
      ? `${streakDays}日連続の執筆記録が今日で途切れそうです。`
      : `手が止まって ${formatElapsedJa(idleMs)} が経過しました。`;
    subtext =
      dailyRemainingChars > 0
        ? `本日の目標まであと ${dailyRemainingChars.toLocaleString()}字（時速 ${requiredCharsPerHourToday.toLocaleString()}字換算）。`
        : "今のうちに次のシーンへ進みましょう。";
  } else if (
    (dailyTarget > 0 && dailyRemainingChars === 0 && !isOverdue) ||
    (projectTarget > 0 && projectRemainingChars === 0)
  ) {
    pressureLevel = 0;
    pressureLabel = "達成";
    headline = "今日のノルマを達成しました。";
    subtext =
      projectRemainingChars > 0
        ? `作品全体の目標まであと ${projectRemainingChars.toLocaleString()}字（進捗 ${projectPercent}%）です。`
        : "作品目標も達成しています。推敲・書き出しに進めます。";
  }

  return {
    todayKey,
    clockText: formatClockHms(nowMs),
    dateLabel: formatDateJa(nowMs),
    msUntilMidnight,
    dayElapsedRatio,
    remainingTodayText: formatCountdownHms(msUntilMidnight),
    sessionElapsedMs,
    sessionElapsedText: formatCountdownHms(sessionElapsedMs),
    idleMs,
    idleText: formatElapsedJa(idleMs),
    sinceLastWriteMs,
    sinceLastWriteText:
      sinceLastWriteMs !== null ? `${formatElapsedJa(sinceLastWriteMs)}前` : "未記録",
    dailyTarget,
    todaySavedChars,
    sessionChars,
    effectiveTodayChars,
    dailyPercent,
    dailyRemainingChars,
    requiredCharsPerHourToday,
    projectTarget,
    projectCurrentChars,
    manuscriptPages400,
    projectPercent,
    projectRemainingChars,
    deadlineDate: input.deadlineDate,
    deadlineMsRemaining,
    deadlineDaysRemaining,
    isOverdue,
    requiredDailyCharsForDeadline,
    recent7DayAvgChars,
    paceGapPerDay,
    streakDays,
    streakAtRisk,
    last14Days,
    appTotalLaunches: input.launchStats.totalLaunches,
    appTodayLaunches,
    appZeroWriteLaunches: input.launchStats.zeroWriteAppLaunches,
    projectTotalLaunches,
    projectTodayLaunches,
    projectZeroWriteLaunches,
    pressureLevel,
    pressureLabel,
    headline,
    subtext,
    badges,
  };
}
