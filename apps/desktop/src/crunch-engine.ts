export type PressurePersona =
  | "strict_editor"
  | "printing_press"
  | "eager_reader"
  | "gentle_coach";

export type DeadlineMode = "daily" | "weekly" | "datetime";
export type DeadlineCountMode = "session_delta" | "document_total";

export type XDeliveryMode = "intent" | "oauth1" | "oauth2" | "webhook";
export type XPostEventKind =
  | "milestone"
  | "interval"
  | "sprint_start"
  | "sprint_success"
  | "sprint_fail"
  | "deadline_clear"
  | "deadline_overdue"
  | "manual";

export type GDriveSyncMode = "local_folder" | "google_api";
export type GDriveSyncDirection = "push" | "bidirectional";

export type DeadlineHistoryEntry = {
  date: string;
  written: number;
  target: number;
  cleared: boolean;
};

export type DeadlineConfig = {
  enabled: boolean;
  label: string;
  mode: DeadlineMode;
  dailyTime: string;
  weekday: number;
  targetDateTime: string;
  targetChars: number;
  countMode: DeadlineCountMode;
  streakDays: number;
  lastClearedDate: string | null;
  history: DeadlineHistoryEntry[];
};

export type PressureConfig = {
  enabled: boolean;
  persona: PressurePersona;
  idleWarningSec: number;
  idleEscalationSec: number;
  vignetteEffect: boolean;
  soundEffect: boolean;
  shameAutoPostOnFail: boolean;
  strictSprintDim: boolean;
};

export type XPostConfig = {
  enabled: boolean;
  mode: XDeliveryMode;
  autoOnMilestone: boolean;
  milestoneStepChars: number;
  autoOnInterval: boolean;
  intervalMinutes: number;
  postZeroProgressOnInterval: boolean;
  autoOnSprint: boolean;
  autoOnDeadline: boolean;
  cooldownSec: number;
  maxPerDay: number;
  hashtags: string;
  customTemplate: string;
  confirmBeforeAuto: boolean;
};

export type GDriveConfig = {
  enabled: boolean;
  mode: GDriveSyncMode;
  localTargetRoot: string;
  remoteFolderName: string;
  direction: GDriveSyncDirection;
  deleteRemote: boolean;
  autoSyncOnSave: boolean;
  autoSyncIntervalMin: number;
  includeMakingLog: boolean;
};

export type CrunchAutomationSettings = {
  version: 1;
  deadline: DeadlineConfig;
  pressure: PressureConfig;
  xPost: XPostConfig;
  gdrive: GDriveConfig;
};

export type SprintState = {
  active: boolean;
  startedAt: number;
  durationSec: number;
  targetDeltaChars: number;
  startChars: number;
  peakWrittenChars: number;
  idleAlertsCount: number;
  label: string;
  trackSessionChars?: boolean;
};

export type CharSample = {
  ts: number;
  chars: number;
};

export type PaceStatus =
  | "ahead"
  | "on_track"
  | "behind"
  | "critical"
  | "overdue"
  | "cleared";

export type PressureLevel = 0 | 1 | 2 | 3 | 4;

export type CrunchSnapshot = {
  nowMs: number;
  deadlineMs: number | null;
  remainingMs: number | null;
  isOverdue: boolean;
  writtenChars: number;
  targetChars: number;
  remainingChars: number;
  progressRatio: number;
  requiredCharsPerMin: number | null;
  currentCharsPerMin: number;
  paceStatus: PaceStatus;
  pressureLevel: PressureLevel;
  idleSeconds: number;
  sprint: {
    active: boolean;
    remainingSec: number;
    elapsedSec: number;
    writtenChars: number;
    targetChars: number;
    progressRatio: number;
    status: "idle" | "running" | "succeeded" | "failed";
  };
};

export type PressureTrigger =
  | "idle_warning"
  | "idle_escalation"
  | "sprint_start"
  | "sprint_halfway"
  | "sprint_final_minute"
  | "sprint_success"
  | "sprint_fail"
  | "deadline_soon"
  | "deadline_overdue"
  | "deadline_clear";

export const PRESSURE_PERSONA_LABELS: Record<PressurePersona, string> = {
  strict_editor: "鬼編集担当",
  printing_press: "印刷所・入稿担当",
  eager_reader: "更新待ち読者",
  gentle_coach: "見守り執筆コーチ",
};

const VALID_PERSONAS: ReadonlySet<string> = new Set([
  "strict_editor",
  "printing_press",
  "eager_reader",
  "gentle_coach",
]);
const VALID_DEADLINE_MODES: ReadonlySet<string> = new Set([
  "daily",
  "weekly",
  "datetime",
]);
const VALID_COUNT_MODES: ReadonlySet<string> = new Set([
  "session_delta",
  "document_total",
]);
const VALID_X_MODES: ReadonlySet<string> = new Set([
  "intent",
  "oauth1",
  "oauth2",
  "webhook",
]);
const VALID_GDRIVE_MODES: ReadonlySet<string> = new Set([
  "local_folder",
  "google_api",
]);
const VALID_GDRIVE_DIRS: ReadonlySet<string> = new Set([
  "push",
  "bidirectional",
]);

function isRecord(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

function clampInt(
  value: unknown,
  fallback: number,
  min: number,
  max: number,
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.round(value)));
}

function asBool(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function asStr(value: unknown, fallback: string, maxLen = 400): string {
  if (typeof value !== "string") return fallback;
  return value.slice(0, maxLen);
}

function normalizeTimeHHMM(raw: unknown, fallback: string): string {
  if (typeof raw !== "string") return fallback;
  const m = /^(\d{1,2}):(\d{2})$/.exec(raw.trim());
  if (!m) return fallback;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return fallback;
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

export function localDateKey(ms: number): string {
  const d = new Date(ms);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

export function defaultCrunchSettings(): CrunchAutomationSettings {
  return {
    version: 1,
    deadline: {
      enabled: false,
      label: "本日の連載ノルマ",
      mode: "daily",
      dailyTime: "22:00",
      weekday: 5,
      targetDateTime: "",
      targetChars: 3000,
      countMode: "session_delta",
      streakDays: 0,
      lastClearedDate: null,
      history: [],
    },
    pressure: {
      enabled: true,
      persona: "strict_editor",
      idleWarningSec: 45,
      idleEscalationSec: 90,
      vignetteEffect: true,
      soundEffect: false,
      shameAutoPostOnFail: false,
      strictSprintDim: true,
    },
    xPost: {
      enabled: false,
      mode: "intent",
      autoOnMilestone: true,
      milestoneStepChars: 500,
      autoOnInterval: false,
      intervalMinutes: 30,
      postZeroProgressOnInterval: true,
      autoOnSprint: true,
      autoOnDeadline: true,
      cooldownSec: 600,
      maxPerDay: 12,
      hashtags: "#小説執筆 #進捗",
      customTemplate: "",
      confirmBeforeAuto: false,
    },
    gdrive: {
      enabled: false,
      mode: "local_folder",
      localTargetRoot: "",
      remoteFolderName: "Novel-IDE",
      direction: "push",
      deleteRemote: false,
      autoSyncOnSave: true,
      autoSyncIntervalMin: 10,
      includeMakingLog: false,
    },
  };
}

export function defaultSprintState(): SprintState {
  return {
    active: false,
    startedAt: 0,
    durationSec: 25 * 60,
    targetDeltaChars: 1000,
    startChars: 0,
    peakWrittenChars: 0,
    idleAlertsCount: 0,
    label: "25分集中スプリント",
  };
}

export function normalizeCrunchSettings(raw: unknown): CrunchAutomationSettings {
  const def = defaultCrunchSettings();
  const root = isRecord(raw) ? raw : {};
  const d = isRecord(root.deadline) ? root.deadline : {};
  const p = isRecord(root.pressure) ? root.pressure : {};
  const x = isRecord(root.xPost) ? root.xPost : {};
  const g = isRecord(root.gdrive) ? root.gdrive : {};

  const historyRaw = Array.isArray(d.history) ? d.history : [];
  const history: DeadlineHistoryEntry[] = [];
  for (const item of historyRaw.slice(-60)) {
    if (!isRecord(item)) continue;
    if (typeof item.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(item.date)) {
      continue;
    }
    history.push({
      date: item.date,
      written: clampInt(item.written, 0, 0, 1_000_000),
      target: clampInt(item.target, 3000, 1, 1_000_000),
      cleared: Boolean(item.cleared),
    });
  }

  const idleWarn = clampInt(
    p.idleWarningSec,
    def.pressure.idleWarningSec,
    10,
    600,
  );
  const idleEsc = Math.max(
    idleWarn + 10,
    clampInt(p.idleEscalationSec, def.pressure.idleEscalationSec, 20, 1200),
  );

  return {
    version: 1,
    deadline: {
      enabled: asBool(d.enabled, def.deadline.enabled),
      label: asStr(d.label, def.deadline.label, 80).trim() || def.deadline.label,
      mode: VALID_DEADLINE_MODES.has(String(d.mode))
        ? (d.mode as DeadlineMode)
        : def.deadline.mode,
      dailyTime: normalizeTimeHHMM(d.dailyTime, def.deadline.dailyTime),
      weekday: clampInt(d.weekday, def.deadline.weekday, 0, 6),
      targetDateTime: asStr(d.targetDateTime, def.deadline.targetDateTime, 40),
      targetChars: clampInt(d.targetChars, def.deadline.targetChars, 100, 500_000),
      countMode: VALID_COUNT_MODES.has(String(d.countMode))
        ? (d.countMode as DeadlineCountMode)
        : def.deadline.countMode,
      streakDays: clampInt(d.streakDays, 0, 0, 100_000),
      lastClearedDate:
        typeof d.lastClearedDate === "string" &&
        /^\d{4}-\d{2}-\d{2}$/.test(d.lastClearedDate)
          ? d.lastClearedDate
          : null,
      history,
    },
    pressure: {
      enabled: asBool(p.enabled, def.pressure.enabled),
      persona: VALID_PERSONAS.has(String(p.persona))
        ? (p.persona as PressurePersona)
        : def.pressure.persona,
      idleWarningSec: idleWarn,
      idleEscalationSec: idleEsc,
      vignetteEffect: asBool(p.vignetteEffect, def.pressure.vignetteEffect),
      soundEffect: asBool(p.soundEffect, def.pressure.soundEffect),
      shameAutoPostOnFail: asBool(
        p.shameAutoPostOnFail,
        def.pressure.shameAutoPostOnFail,
      ),
      strictSprintDim: asBool(p.strictSprintDim, def.pressure.strictSprintDim),
    },
    xPost: {
      enabled: asBool(x.enabled, def.xPost.enabled),
      mode: VALID_X_MODES.has(String(x.mode))
        ? (x.mode as XDeliveryMode)
        : def.xPost.mode,
      autoOnMilestone: asBool(x.autoOnMilestone, def.xPost.autoOnMilestone),
      milestoneStepChars: clampInt(
        x.milestoneStepChars,
        def.xPost.milestoneStepChars,
        100,
        50_000,
      ),
      autoOnInterval: asBool(x.autoOnInterval, def.xPost.autoOnInterval),
      intervalMinutes: clampInt(
        x.intervalMinutes,
        def.xPost.intervalMinutes,
        5,
        360,
      ),
      postZeroProgressOnInterval: asBool(
        x.postZeroProgressOnInterval,
        def.xPost.postZeroProgressOnInterval,
      ),
      autoOnSprint: asBool(x.autoOnSprint, def.xPost.autoOnSprint),
      autoOnDeadline: asBool(x.autoOnDeadline, def.xPost.autoOnDeadline),
      cooldownSec: clampInt(x.cooldownSec, def.xPost.cooldownSec, 60, 86_400),
      maxPerDay: clampInt(x.maxPerDay, def.xPost.maxPerDay, 1, 100),
      hashtags: asStr(x.hashtags, def.xPost.hashtags, 120).trim(),
      customTemplate: asStr(x.customTemplate, "", 280),
      confirmBeforeAuto: asBool(
        x.confirmBeforeAuto,
        def.xPost.confirmBeforeAuto,
      ),
    },
    gdrive: {
      enabled: asBool(g.enabled, def.gdrive.enabled),
      mode: VALID_GDRIVE_MODES.has(String(g.mode))
        ? (g.mode as GDriveSyncMode)
        : def.gdrive.mode,
      localTargetRoot: asStr(g.localTargetRoot, "", 500).trim(),
      remoteFolderName:
        asStr(g.remoteFolderName, def.gdrive.remoteFolderName, 100)
          .replace(/[\\/:*?"<>|]/g, "_")
          .trim() || def.gdrive.remoteFolderName,
      direction: VALID_GDRIVE_DIRS.has(String(g.direction))
        ? (g.direction as GDriveSyncDirection)
        : def.gdrive.direction,
      deleteRemote: asBool(g.deleteRemote, def.gdrive.deleteRemote),
      autoSyncOnSave: asBool(g.autoSyncOnSave, def.gdrive.autoSyncOnSave),
      autoSyncIntervalMin: clampInt(
        g.autoSyncIntervalMin,
        def.gdrive.autoSyncIntervalMin,
        1,
        180,
      ),
      includeMakingLog: asBool(g.includeMakingLog, def.gdrive.includeMakingLog),
    },
  };
}

export function computeNextDeadlineMs(
  config: DeadlineConfig,
  nowMs: number,
): number | null {
  if (!config.enabled) return null;

  if (config.mode === "datetime") {
    if (!config.targetDateTime.trim()) return null;
    const parsed = Date.parse(config.targetDateTime);
    return Number.isFinite(parsed) ? parsed : null;
  }

  const [hhStr, mmStr] = normalizeTimeHHMM(config.dailyTime, "22:00").split(":");
  const hh = Number(hhStr);
  const mm = Number(mmStr);
  const d = new Date(nowMs);
  const todayKey = localDateKey(nowMs);
  const clearedToday = config.lastClearedDate === todayKey;

  if (config.mode === "daily") {
    const target = new Date(
      d.getFullYear(),
      d.getMonth(),
      d.getDate(),
      hh,
      mm,
      0,
      0,
    );
    if (clearedToday && target.getTime() <= nowMs) {
      target.setDate(target.getDate() + 1);
    }
    return target.getTime();
  }

  // weekly
  const currentWeekday = d.getDay();
  let diffDays = config.weekday - currentWeekday;
  if (diffDays < -1) diffDays += 7;
  if (diffDays > 5) diffDays -= 7;
  const candidate = new Date(
    d.getFullYear(),
    d.getMonth(),
    d.getDate() + diffDays,
    hh,
    mm,
    0,
    0,
  );
  if (clearedToday && candidate.getTime() <= nowMs) {
    candidate.setDate(candidate.getDate() + 7);
  }
  return candidate.getTime();
}

export function computeCurrentCharsPerMin(
  samples: readonly CharSample[],
  nowMs: number,
  windowMs = 5 * 60_000,
): number {
  const cutoff = nowMs - windowMs;
  const inWindow = samples.filter((s) => s.ts >= cutoff && s.ts <= nowMs);
  if (inWindow.length < 2) return 0;
  const first = inWindow[0];
  const last = inWindow[inWindow.length - 1];
  const elapsedMin = Math.max(0.25, (last.ts - first.ts) / 60_000);
  const gained = Math.max(0, last.chars - first.chars);
  return Math.round((gained / elapsedMin) * 10) / 10;
}

export function computeCrunchSnapshot(input: {
  settings: CrunchAutomationSettings;
  sprint: SprintState;
  nowMs: number;
  sessionChars: number;
  totalDocChars: number;
  lastActivityAtMs: number;
  recentSamples: readonly CharSample[];
}): CrunchSnapshot {
  const {
    settings,
    sprint,
    nowMs,
    sessionChars,
    totalDocChars,
    lastActivityAtMs,
    recentSamples,
  } = input;
  const dConf = settings.deadline;
  const pConf = settings.pressure;

  const writtenChars = Math.max(
    0,
    dConf.countMode === "document_total" ? totalDocChars : sessionChars,
  );
  const targetChars = Math.max(1, dConf.targetChars);
  const remainingChars = Math.max(0, targetChars - writtenChars);
  const progressRatio = Math.min(1, writtenChars / targetChars);

  const deadlineMs = computeNextDeadlineMs(dConf, nowMs);
  const remainingMs = deadlineMs !== null ? deadlineMs - nowMs : null;
  const clearedNow = dConf.enabled && remainingChars <= 0;
  const isOverdue =
    dConf.enabled && remainingMs !== null && remainingMs <= 0 && !clearedNow;

  const requiredCharsPerMin =
    dConf.enabled && remainingMs !== null && remainingMs > 0 && remainingChars > 0
      ? Math.round((remainingChars / Math.max(1 / 60, remainingMs / 60_000)) * 10) /
        10
      : null;

  const currentCharsPerMin = computeCurrentCharsPerMin(recentSamples, nowMs);
  const idleSeconds = Math.max(0, Math.floor((nowMs - lastActivityAtMs) / 1000));

  let sprintStatus: CrunchSnapshot["sprint"]["status"] = "idle";
  let sprintRemainingSec = 0;
  let sprintElapsedSec = 0;
  let sprintWritten = 0;
  const sprintTarget = Math.max(1, sprint.targetDeltaChars);
  if (sprint.active && sprint.startedAt > 0) {
    sprintElapsedSec = Math.max(0, Math.floor((nowMs - sprint.startedAt) / 1000));
    sprintRemainingSec = Math.max(0, sprint.durationSec - sprintElapsedSec);
    const sprintMeasure = sprint.trackSessionChars ? sessionChars : totalDocChars;
    sprintWritten = Math.max(
      0,
      sprintMeasure - sprint.startChars,
      sprint.peakWrittenChars,
    );
    if (sprintWritten >= sprintTarget) {
      sprintStatus = "succeeded";
    } else if (sprintRemainingSec <= 0) {
      sprintStatus = "failed";
    } else {
      sprintStatus = "running";
    }
  }

  let paceStatus: PaceStatus = "on_track";
  if (clearedNow) {
    paceStatus = "cleared";
  } else if (isOverdue) {
    paceStatus = "overdue";
  } else if (requiredCharsPerMin !== null) {
    if (currentCharsPerMin >= requiredCharsPerMin * 1.15) {
      paceStatus = "ahead";
    } else if (requiredCharsPerMin > 80) {
      paceStatus = "critical";
    } else if (currentCharsPerMin < requiredCharsPerMin * 0.7) {
      paceStatus = "behind";
    }
  } else if (sprintStatus === "running") {
    const sprintReqCpm =
      (sprintTarget - sprintWritten) / Math.max(1 / 60, sprintRemainingSec / 60);
    if (sprintReqCpm > 80) paceStatus = "critical";
    else if (currentCharsPerMin >= sprintReqCpm) paceStatus = "ahead";
    else if (sprintElapsedSec > 30 && currentCharsPerMin < sprintReqCpm * 0.6) {
      paceStatus = "behind";
    }
  }

  let pressureLevel: PressureLevel = 0;
  if (dConf.enabled && !clearedNow) {
    if (isOverdue) {
      pressureLevel = 4;
    } else if (remainingMs !== null) {
      if (remainingMs <= 15 * 60_000 || (requiredCharsPerMin ?? 0) > 85) {
        pressureLevel = 3;
      } else if (remainingMs <= 60 * 60_000 || (requiredCharsPerMin ?? 0) > 45) {
        pressureLevel = 2;
      } else {
        pressureLevel = 1;
      }
    }
  }
  if (sprintStatus === "running") {
    pressureLevel = Math.max(pressureLevel, 1) as PressureLevel;
    if (sprintRemainingSec <= 120 && sprintWritten < sprintTarget) {
      pressureLevel = Math.max(pressureLevel, 3) as PressureLevel;
    } else if (sprintRemainingSec <= 300 && sprintWritten < sprintTarget * 0.6) {
      pressureLevel = Math.max(pressureLevel, 2) as PressureLevel;
    }
  }
  if (
    pConf.enabled &&
    !clearedNow &&
    (dConf.enabled || sprintStatus === "running")
  ) {
    if (idleSeconds >= pConf.idleEscalationSec) {
      pressureLevel = Math.min(4, Math.max(pressureLevel + 1, 3)) as PressureLevel;
    } else if (idleSeconds >= pConf.idleWarningSec) {
      pressureLevel = Math.min(4, Math.max(pressureLevel, 2)) as PressureLevel;
    }
  }

  return {
    nowMs,
    deadlineMs,
    remainingMs,
    isOverdue,
    writtenChars,
    targetChars,
    remainingChars,
    progressRatio,
    requiredCharsPerMin,
    currentCharsPerMin,
    paceStatus,
    pressureLevel,
    idleSeconds,
    sprint: {
      active: sprint.active,
      remainingSec: sprintRemainingSec,
      elapsedSec: sprintElapsedSec,
      writtenChars: sprintWritten,
      targetChars: sprintTarget,
      progressRatio: Math.min(1, sprintWritten / sprintTarget),
      status: sprintStatus,
    },
  };
}

export function recordDailyClear(
  deadline: DeadlineConfig,
  dateKey: string,
  written: number,
): DeadlineConfig {
  const prevCleared = deadline.lastClearedDate;
  let nextStreak = deadline.streakDays;
  if (prevCleared !== dateKey) {
    if (prevCleared) {
      const prevMs = Date.parse(`${prevCleared}T12:00:00`);
      const currMs = Date.parse(`${dateKey}T12:00:00`);
      const diffDays = Math.round((currMs - prevMs) / 86_400_000);
      nextStreak = diffDays === 1 ? nextStreak + 1 : 1;
    } else {
      nextStreak = 1;
    }
  }

  const nextHistory = deadline.history.filter((h) => h.date !== dateKey);
  nextHistory.push({
    date: dateKey,
    written: Math.max(0, Math.round(written)),
    target: deadline.targetChars,
    cleared: true,
  });

  return {
    ...deadline,
    streakDays: nextStreak,
    lastClearedDate: dateKey,
    history: nextHistory.slice(-60),
  };
}

export function formatRemainingJa(ms: number): string {
  const abs = Math.abs(ms);
  const totalSec = Math.floor(abs / 1000);
  const days = Math.floor(totalSec / 86_400);
  const hours = Math.floor((totalSec % 86_400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const prefix = ms < 0 ? "超過 +" : "あと ";
  if (days > 0) return `${prefix}${days}日 ${hours}時間`;
  if (hours > 0) return `${prefix}${hours}時間 ${String(mins).padStart(2, "0")}分`;
  return `${prefix}${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function formatClockMmSs(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
}

export function pickPressureMessage(
  persona: PressurePersona,
  trigger: PressureTrigger,
  snapshot: CrunchSnapshot,
  variantIndex = 0,
): {
  title: string;
  body: string;
  severity: "info" | "warn" | "danger";
  personaLabel: string;
} {
  const personaLabel = PRESSURE_PERSONA_LABELS[persona];
  const remChars = snapshot.remainingChars.toLocaleString();
  const written = snapshot.writtenChars.toLocaleString();
  const sprintRemChars = Math.max(
    0,
    snapshot.sprint.targetChars - snapshot.sprint.writtenChars,
  ).toLocaleString();
  const idle = snapshot.idleSeconds;
  const reqCpm = snapshot.requiredCharsPerMin ?? 0;

  const bank: Record<
    PressurePersona,
    Record<
      PressureTrigger,
      { title: string; bodies: string[]; severity: "info" | "warn" | "danger" }
    >
  > = {
    strict_editor: {
      idle_warning: {
        title: "手が止まっていますよ？",
        bodies: [
          `${idle}秒手が止まっています。推敲は後回しで構いません、まずは${remChars}字ぶん先へ進めてください。`,
          `今ここで詰まるくらいならセリフを1行だけ置いて次へ飛ばしましょう。締切は待ってくれません。`,
        ],
        severity: "warn",
      },
      idle_escalation: {
        title: "【緊急催促】このままでは落とします",
        bodies: [
          reqCpm > 0
            ? `${idle}秒間ゼロ文字です。必要ペースは毎分${reqCpm}字。今すぐ1文だけ打ち始めてください！`
            : `${idle}秒間ゼロ文字です。ここで手が止まったままでは間に合いません。今すぐ1文だけ打ち始めてください！`,
          `編集部の印刷枠は動かせません。完璧主義を捨てて粗稿を書き殴ってください！`,
        ],
        severity: "danger",
      },
      sprint_start: {
        title: "スプリント開始 — 言い訳無用",
        bodies: [
          `${formatClockMmSs(snapshot.sprint.remainingSec)}で${snapshot.sprint.targetChars.toLocaleString()}字。タイマーが回る間はBackSpace禁止のつもりで！`,
        ],
        severity: "info",
      },
      sprint_halfway: {
        title: "スプリント折り返し",
        bodies: [
          `残り時間半分。目標まであと${sprintRemChars}字。ギアを一段上げてください。`,
        ],
        severity: "warn",
      },
      sprint_final_minute: {
        title: "ラスト1分！最後まで打ち切れ！",
        bodies: [
          `残り${snapshot.sprint.remainingSec}秒、あと${sprintRemChars}字！今この1分でキマります！`,
        ],
        severity: "danger",
      },
      sprint_success: {
        title: "ノルマ達成。よくやりました",
        bodies: [
          `${snapshot.sprint.writtenChars.toLocaleString()}字を時間内に着地。この勢いのまま次の山も越えましょう。`,
        ],
        severity: "info",
      },
      sprint_fail: {
        title: "スプリント未達……",
        bodies: [
          `${snapshot.sprint.writtenChars.toLocaleString()} / ${snapshot.sprint.targetChars.toLocaleString()}字で終了。ただし0字より前進です。間を空けず次を回しましょう。`,
        ],
        severity: "danger",
      },
      deadline_soon: {
        title: "締切直前アラート",
        bodies: [
          `${formatRemainingJa(snapshot.remainingMs ?? 0)}、残り${remChars}字（毎分${reqCpm}字ペースが必要）です。`,
        ],
        severity: "danger",
      },
      deadline_overdue: {
        title: "締切を超過しています！",
        bodies: [
          `締切を過ぎましたが残り${remChars}字です。今は見栄えより完成・投下あるのみ！`,
        ],
        severity: "danger",
      },
      deadline_clear: {
        title: "本日の締切を無事突破！",
        bodies: [
          `${written}字で本日のノルマを完遂しました。お見事です、しっかり休んで明日に備えましょう。`,
        ],
        severity: "info",
      },
    },
    printing_press: {
      idle_warning: {
        title: "輪転機待機中：原稿未着",
        bodies: [
          `入力停止${idle}秒。入稿まであと${remChars}字の版下が必要です。`,
          `校正待ちスロットの時計が進んでいます。次の段落を送稿してください。`,
        ],
        severity: "warn",
      },
      idle_escalation: {
        title: "【入稿遅延警報】印刷ライン停止寸前",
        bodies: [
          reqCpm > 0
            ? `停止${idle}秒経過。現時点の必要出力速度は ${reqCpm}字/分。緊急入稿モードへ移行してください。`
            : `停止${idle}秒経過。印刷ラインが待機しています。緊急入稿モードへ移行してください。`,
        ],
        severity: "danger",
      },
      sprint_start: {
        title: "集中入稿ライン稼働",
        bodies: [
          `制限時間 ${formatClockMmSs(snapshot.sprint.remainingSec)}・目標 ${snapshot.sprint.targetChars.toLocaleString()}字で出力計測を開始しました。`,
        ],
        severity: "info",
      },
      sprint_halfway: {
        title: "工程50%経過",
        bodies: [
          `工程時間が半分経過。残出力 ${sprintRemChars}字。出力速度を維持してください。`,
        ],
        severity: "warn",
      },
      sprint_final_minute: {
        title: "最終カウントダウン（残り60秒以下）",
        bodies: [
          `入稿ゲート閉鎖まで ${snapshot.sprint.remainingSec}秒。残${sprintRemChars}字を流し込んでください！`,
        ],
        severity: "danger",
      },
      sprint_success: {
        title: "定時出力完了",
        bodies: [
          `スプリント目標（${snapshot.sprint.writtenChars.toLocaleString()}字）を定時内で納品しました。`,
        ],
        severity: "info",
      },
      sprint_fail: {
        title: "定時未達（部分出力記録）",
        bodies: [
          `${snapshot.sprint.writtenChars.toLocaleString()}字でタイムアップ。次回スロットで不足分をリカバリしてください。`,
        ],
        severity: "danger",
      },
      deadline_soon: {
        title: "最終入稿締切まで残りわずか",
        bodies: [
          `${formatRemainingJa(snapshot.remainingMs ?? 0)}・残${remChars}字。必要速度 ${reqCpm}字/分。`,
        ],
        severity: "danger",
      },
      deadline_overdue: {
        title: "入稿予定時刻を超過",
        bodies: [
          `現在遅延状態（${formatRemainingJa(snapshot.remainingMs ?? 0)}）。残${remChars}字を直ちに出力してください。`,
        ],
        severity: "danger",
      },
      deadline_clear: {
        title: "完全入稿・校了達成",
        bodies: [
          `目標文字数へ到達し、本日の入稿ノルマをクリアしました（累計 ${written}字）。`,
        ],
        severity: "info",
      },
    },
    eager_reader: {
      idle_warning: {
        title: "読者が更新ページをF5しています…",
        bodies: [
          `「えっ、今日は更新あるよね……？」（${idle}秒停止中 / あと${remChars}字）`,
          `前回の引きで止まって以来、更新待ちの読者がソワソワしています！`,
        ],
        severity: "warn",
      },
      idle_escalation: {
        title: "待望の最新話をみんな待っています！",
        bodies: [
          `${idle}秒止まっています！「ここからの展開が気になりすぎる」という声が届いています。あと${remChars}字、書き切りましょう！`,
        ],
        severity: "danger",
      },
      sprint_start: {
        title: "新作投稿チャレンジ開始！",
        bodies: [
          `今日は更新できる日！${formatClockMmSs(snapshot.sprint.remainingSec)}で${snapshot.sprint.targetChars.toLocaleString()}字、期待しています！`,
        ],
        severity: "info",
      },
      sprint_halfway: {
        title: "半分まできました！",
        bodies: [
          `あと${sprintRemChars}字で一区切り！読者はこの先のシーンを楽しみに待っています！`,
        ],
        severity: "warn",
      },
      sprint_final_minute: {
        title: "ラスト1分！ここで山場を越えよう！",
        bodies: [
          `残り${snapshot.sprint.remainingSec}秒・あと${sprintRemChars}字！応援しています！`,
        ],
        severity: "danger",
      },
      sprint_success: {
        title: "最新話の骨格ができた！！",
        bodies: [
          `${snapshot.sprint.writtenChars.toLocaleString()}字書き切りました！この調子なら投稿ボタンを押せます！`,
        ],
        severity: "info",
      },
      sprint_fail: {
        title: "あと少しだったのに…！",
        bodies: [
          `${snapshot.sprint.writtenChars.toLocaleString()}字まで書けました！ここで諦めず、次のタイマーで続きを届けましょう！`,
        ],
        severity: "danger",
      },
      deadline_soon: {
        title: "投稿予定時刻が迫っています！",
        bodies: [
          `${formatRemainingJa(snapshot.remainingMs ?? 0)}・あと${remChars}字！予約投稿まであとひと踏ん張りです！`,
        ],
        severity: "danger",
      },
      deadline_overdue: {
        title: "更新予定時刻を過ぎてしまいました…",
        bodies: [
          `「待ってました！」と言ってもらうためにも、残りの${remChars}字を一気に書き上げましょう！`,
        ],
        severity: "danger",
      },
      deadline_clear: {
        title: "目標達成おめでとうございます！",
        bodies: [
          `${written}字書き切りました！読者が待ち望んだ最新話を届ける準備が整いました！`,
        ],
        severity: "info",
      },
    },
    gentle_coach: {
      idle_warning: {
        title: "少しペンが止まっています",
        bodies: [
          `${idle}秒止まっています。まずは一文、箇条書きでも大丈夫なので置いてみましょう。`,
          `詰まったら登場人物の感覚や周囲の音を1行書いてみると動き出しますよ。`,
        ],
        severity: "info",
      },
      idle_escalation: {
        title: "もう一度リズムを作りましょう",
        bodies: [
          `${idle}秒経過しました。目標まではあと${remChars}字。深呼吸して100字だけ目指してみましょう。`,
        ],
        severity: "warn",
      },
      sprint_start: {
        title: "スプリント開始です",
        bodies: [
          `${formatClockMmSs(snapshot.sprint.remainingSec)}・目標${snapshot.sprint.targetChars.toLocaleString()}字。肩の力を抜いて進めていきましょう。`,
        ],
        severity: "info",
      },
      sprint_halfway: {
        title: "折り返し地点です",
        bodies: [
          `半分過ぎました。ここまで${snapshot.sprint.writtenChars.toLocaleString()}字。良いペースを保ちましょう。`,
        ],
        severity: "info",
      },
      sprint_final_minute: {
        title: "最後の1分です",
        bodies: [
          `あと${snapshot.sprint.remainingSec}秒、残り${sprintRemChars}字。キリの良いところまでまとめましょう。`,
        ],
        severity: "warn",
      },
      sprint_success: {
        title: "スプリントお疲れさまでした！",
        bodies: [
          `${snapshot.sprint.writtenChars.toLocaleString()}字書けました。素晴らしい集中力です。`,
        ],
        severity: "info",
      },
      sprint_fail: {
        title: "今回のスプリントはここまで",
        bodies: [
          `進んだ ${snapshot.sprint.writtenChars.toLocaleString()}字は確かな前進です。少し休んでから続けましょう。`,
        ],
        severity: "warn",
      },
      deadline_soon: {
        title: "設定した締切が近づいています",
        bodies: [
          `${formatRemainingJa(snapshot.remainingMs ?? 0)}、目標まであと${remChars}字です。`,
        ],
        severity: "warn",
      },
      deadline_overdue: {
        title: "予定時刻を過ぎました",
        bodies: [
          `まだ残り${remChars}字です。目標を調整するか、あと少しだけ進めてみましょう。`,
        ],
        severity: "warn",
      },
      deadline_clear: {
        title: "目標を達成しました！",
        bodies: [
          `合計 ${written}字で目標クリアです。今日の頑張りをしっかり褒めてあげてくださいね。`,
        ],
        severity: "info",
      },
    },
  };

  const entry = bank[persona][trigger];
  const body = entry.bodies[Math.abs(variantIndex) % entry.bodies.length];
  return {
    title: entry.title,
    body,
    severity: entry.severity,
    personaLabel,
  };
}

export type XPostMetricsVars = {
  project: string;
  written: number;
  total: number;
  target: number;
  remaining: number;
  percent: number;
  elapsed: string;
  cpm: number;
  streak: number;
  deadline: string;
  hashtags: string;
};

export const DEFAULT_X_TEMPLATES: Record<XPostEventKind, string> = {
  milestone:
    "【執筆進捗】『{project}』本日 +{written}字突破！（目標 {percent}% / 累計 {total}字） {hashtags}",
  interval:
    "【執筆定期報告】『{project}』現在 +{written}字（速度 {cpm}字/分 / 締切: {deadline}）逃げずに書いています。 {hashtags}",
  sprint_start:
    "【執筆スプリント宣言】『{project}』これから集中して +{target}字書きます！終わったら結果報告します。 {hashtags}",
  sprint_success:
    "【スプリント達成】『{project}』宣言どおり +{written}字書き切りました！（{elapsed} / {cpm}字/分） {hashtags}",
  sprint_fail:
    "【スプリント懺悔】『{project}』目標 {target}字に対して {written}字でタイムアップ……このまま次に繋げます。 {hashtags}",
  deadline_clear:
    "【ノルマ達成】『{project}』本日の目標 {target}字をクリア！（連続達成 {streak}日 / 本日 {written}字） {hashtags}",
  deadline_overdue:
    "【修羅場速報】『{project}』締切を超過中……あと {remaining}字、今すぐ書き切ります！ {hashtags}",
  manual:
    "【執筆中】『{project}』現在 +{written}字（合計 {total}字 / 目標進捗 {percent}%） {hashtags}",
};

export function countXWeightedLength(text: string): number {
  if (!text) return 0;
  const normalized = text.replace(/https?:\/\/\S+/g, "X".repeat(23));
  let weight = 0;
  for (const ch of normalized) {
    const cp = ch.codePointAt(0) ?? 0;
    if (cp <= 0x10ff || (cp >= 0x2000 && cp <= 0x200d)) {
      weight += 1;
    } else {
      weight += 2;
    }
  }
  return weight;
}

export function truncateForX(text: string, maxWeight = 280): string {
  const cleaned = text.replace(/\r\n/g, "\n").trim();
  if (countXWeightedLength(cleaned) <= maxWeight) return cleaned;
  const suffix = "…";
  const targetWeight = Math.max(1, maxWeight - countXWeightedLength(suffix));
  let out = "";
  let weight = 0;
  for (const ch of cleaned) {
    const cp = ch.codePointAt(0) ?? 0;
    const chWeight = cp <= 0x10ff || (cp >= 0x2000 && cp <= 0x200d) ? 1 : 2;
    if (weight + chWeight > targetWeight) break;
    out += ch;
    weight += chWeight;
  }
  return out.trimEnd() + suffix;
}

export function renderXProgressPost(
  event: XPostEventKind,
  vars: Partial<XPostMetricsVars>,
  customTemplate?: string,
): string {
  const template =
    customTemplate && customTemplate.trim()
      ? customTemplate.trim()
      : DEFAULT_X_TEMPLATES[event] || DEFAULT_X_TEMPLATES.manual;

  const map: Record<string, string> = {
    project: (vars.project || "執筆作品").trim(),
    written: Math.max(0, Math.round(vars.written ?? 0)).toLocaleString(),
    total: Math.max(0, Math.round(vars.total ?? 0)).toLocaleString(),
    target: Math.max(0, Math.round(vars.target ?? 0)).toLocaleString(),
    remaining: Math.max(0, Math.round(vars.remaining ?? 0)).toLocaleString(),
    percent: String(Math.max(0, Math.min(999, Math.round(vars.percent ?? 0)))),
    elapsed: vars.elapsed || "00:00",
    cpm: String(Math.max(0, Math.round((vars.cpm ?? 0) * 10) / 10)),
    streak: String(Math.max(0, Math.round(vars.streak ?? 0))),
    deadline: vars.deadline || "未設定",
    hashtags: (vars.hashtags || "").trim(),
  };

  const rendered = template
    .replace(/\{([a-z]+)\}/gi, (match, key: string) => {
      const lower = key.toLowerCase();
      return Object.hasOwn(map, lower) ? map[lower] : match;
    })
    .replace(/[ \t]{2,}/g, " ")
    .trim();

  return truncateForX(rendered, 280);
}

export function buildXIntentUrl(text: string): string {
  const safe = truncateForX(text, 280);
  return `https://x.com/intent/tweet?text=${encodeURIComponent(safe)}`;
}
