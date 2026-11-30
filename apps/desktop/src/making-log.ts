export type MakingEventKind =
  | "session_start"
  | "session_end"
  | "snapshot"
  | "text_edit"
  | "document_save"
  | "view_switch"
  | "document_open"
  | "plot_action"
  | "mode_change";

export type MakingViewArea =
  | "manuscript"
  | "character"
  | "worldbuilding"
  | "reference"
  | "note"
  | "planning"
  | "outline"
  | "preview"
  | "writing_panel"
  | "ai"
  | "research"
  | "export"
  | "short_story"
  | "other";

export type MakingTextPatch = {
  start: number;
  deleteCount: number;
  insert: string;
};

export type MakingEvent = {
  id: string;
  ts: number;
  projectId: string;
  kind: MakingEventKind;
  area: MakingViewArea;
  label: string;
  nodeId?: string;
  nodeTitle?: string;
  nodeKind?: string;
  tabName?: string;
  content?: string;
  patch?: MakingTextPatch;
  charsAfter?: number;
  charsDelta?: number;
  cursorLine?: number;
  cursorCol?: number;
  detail?: string;
};

export type MakingAreaStat = {
  area: MakingViewArea;
  label: string;
  ms: number;
  percent: number;
  visits: number;
};

export type MakingDocumentStat = {
  nodeId: string;
  title: string;
  kind: string;
  ms: number;
  edits: number;
  netChars: number;
};

export type MakingTabStat = {
  tabName: string;
  ms: number;
  visits: number;
};

export type MakingDailyStat = {
  date: string;
  activeMs: number;
  charsInserted: number;
  charsDeleted: number;
  netChars: number;
  edits: number;
  saves: number;
  plotActions: number;
};

export type MakingStats = {
  totalActiveMs: number;
  totalElapsedMs: number;
  sessionCount: number;
  activeDays: number;
  firstAt: number | null;
  lastAt: number | null;
  eventCount: number;
  editCount: number;
  saveCount: number;
  plotActionCount: number;
  viewSwitchCount: number;
  charsInserted: number;
  charsDeleted: number;
  netChars: number;
  peakChars: number;
  latestChars: number;
  charsPerHour: number;
  charsPerMinute: number;
  timeByArea: MakingAreaStat[];
  timeByDocument: MakingDocumentStat[];
  timeByTab: MakingTabStat[];
  dailyBreakdown: MakingDailyStat[];
  hourlyMinutes: number[];
};

export type MakingArchiveBundle = {
  schema_version: 1;
  app: "novel-ide";
  exported_at: string;
  project_id?: string;
  project_name?: string;
  summary?: MakingStats;
  events: MakingEvent[];
};

export type ReplayDocState = {
  title: string;
  kind: string;
  content: string;
};

export type ReplayFrame = {
  eventIndex: number;
  totalEvents: number;
  event: MakingEvent;
  ts: number;
  activeMsSoFar: number;
  charsInsertedSoFar: number;
  activeNodeId: string;
  activeDocTitle: string;
  activeDocKind: string;
  activeContent: string;
  activeArea: MakingViewArea;
  activeTabLabel: string;
  activeMode: string;
  highlight?: {
    start: number;
    end: number;
    deleted: boolean;
  };
  docs: Record<string, ReplayDocState>;
  recentPlotActions: Array<{ ts: number; label: string; detail?: string }>;
};

type ReplayCheckpoint = {
  eventIndex: number;
  activeMsSoFar: number;
  charsInsertedSoFar: number;
  activeNodeId: string;
  activeDocTitle: string;
  activeDocKind: string;
  activeArea: MakingViewArea;
  activeTabLabel: string;
  activeMode: string;
  docs: Record<string, ReplayDocState>;
  recentPlotActions: Array<{ ts: number; label: string; detail?: string }>;
};

export type ReplayIndex = {
  events: MakingEvent[];
  checkpointInterval: number;
  checkpoints: ReplayCheckpoint[];
};

export const IDLE_GAP_MS = 5 * 60 * 1000;
export const TAIL_BURST_CREDIT_MS = 15_000;
export const SESSION_GAP_MS = 15 * 60 * 1000;
export const MAX_EVENT_CONTENT_CHARS = 200_000;
export const MAX_MAKING_EVENTS = 50_000;
export const MAX_IMPORT_BYTES = 25 * 1024 * 1024;

export const MAKING_AREA_LABELS: Record<MakingViewArea, string> = {
  manuscript: "本文執筆",
  character: "人物設定",
  worldbuilding: "世界観・用語",
  reference: "資料閲覧",
  note: "メモ・プロット",
  planning: "構成ボード",
  outline: "通し原稿・構成",
  preview: "プレビュー",
  writing_panel: "執筆管理・推敲",
  ai: "AIアシスタント",
  research: "調査ブラウザ",
  export: "書き出し",
  short_story: "短編モード",
  other: "その他",
};

const VALID_KINDS = new Set<MakingEventKind>([
  "session_start",
  "session_end",
  "snapshot",
  "text_edit",
  "document_save",
  "view_switch",
  "document_open",
  "plot_action",
  "mode_change",
]);

const VALID_AREAS = new Set<MakingViewArea>([
  "manuscript",
  "character",
  "worldbuilding",
  "reference",
  "note",
  "planning",
  "outline",
  "preview",
  "writing_panel",
  "ai",
  "research",
  "export",
  "short_story",
  "other",
]);

export function areaForNodeKind(kind?: string): MakingViewArea {
  switch (kind) {
    case "character":
      return "character";
    case "world":
    case "term":
    case "worldbuilding":
      return "worldbuilding";
    case "reference":
      return "reference";
    case "note":
      return "note";
    case "part":
    case "chapter":
    case "scene":
    default:
      return "manuscript";
  }
}

export function formatDurationJa(ms: number): string {
  const safe = Math.max(0, Math.round(ms));
  const totalSeconds = Math.floor(safe / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) return `${hours}時間${minutes}分`;
  if (minutes > 0) return `${minutes}分${seconds}秒`;
  return `${seconds}秒`;
}

export function computeTextPatch(
  before: string,
  after: string,
): MakingTextPatch | null {
  if (before === after) return null;
  let start = 0;
  const minLen = Math.min(before.length, after.length);
  while (start < minLen && before.charCodeAt(start) === after.charCodeAt(start)) {
    start++;
  }
  let beforeEnd = before.length;
  let afterEnd = after.length;
  while (
    beforeEnd > start &&
    afterEnd > start &&
    before.charCodeAt(beforeEnd - 1) === after.charCodeAt(afterEnd - 1)
  ) {
    beforeEnd--;
    afterEnd--;
  }
  return {
    start,
    deleteCount: beforeEnd - start,
    insert: after.slice(start, afterEnd),
  };
}

export function applyTextPatch(text: string, patch: MakingTextPatch): string {
  const start = Math.max(0, Math.min(text.length, Math.trunc(patch.start)));
  const deleteCount = Math.max(
    0,
    Math.min(text.length - start, Math.trunc(patch.deleteCount)),
  );
  return text.slice(0, start) + patch.insert + text.slice(start + deleteCount);
}

function stableSortEvents(events: readonly MakingEvent[]): MakingEvent[] {
  return events
    .map((event, index) => ({ event, index }))
    .sort((a, b) =>
      a.event.ts !== b.event.ts ? a.event.ts - b.event.ts : a.index - b.index,
    )
    .map((item) => item.event);
}

function localDateKey(ts: number): string {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function computeMakingStats(
  rawEvents: readonly MakingEvent[],
): MakingStats {
  const events = stableSortEvents(rawEvents);
  if (events.length === 0) {
    return {
      totalActiveMs: 0,
      totalElapsedMs: 0,
      sessionCount: 0,
      activeDays: 0,
      firstAt: null,
      lastAt: null,
      eventCount: 0,
      editCount: 0,
      saveCount: 0,
      plotActionCount: 0,
      viewSwitchCount: 0,
      charsInserted: 0,
      charsDeleted: 0,
      netChars: 0,
      peakChars: 0,
      latestChars: 0,
      charsPerHour: 0,
      charsPerMinute: 0,
      timeByArea: [],
      timeByDocument: [],
      timeByTab: [],
      dailyBreakdown: [],
      hourlyMinutes: Array.from({ length: 24 }, () => 0),
    };
  }

  let totalActiveMs = 0;
  let sessionCount = 1;
  let editCount = 0;
  let saveCount = 0;
  let plotActionCount = 0;
  let viewSwitchCount = 0;
  let charsInserted = 0;
  let charsDeleted = 0;
  let peakChars = 0;
  let latestChars = 0;

  const docChars = new Map<string, number>();
  const areaMap = new Map<MakingViewArea, { ms: number; visits: number }>();
  const docMap = new Map<
    string,
    { title: string; kind: string; ms: number; edits: number; netChars: number }
  >();
  const tabMap = new Map<string, { ms: number; visits: number }>();
  const dayMap = new Map<string, MakingDailyStat>();
  const hourlyMs = Array.from({ length: 24 }, () => 0);

  const ensureDay = (date: string): MakingDailyStat => {
    let entry = dayMap.get(date);
    if (!entry) {
      entry = {
        date,
        activeMs: 0,
        charsInserted: 0,
        charsDeleted: 0,
        netChars: 0,
        edits: 0,
        saves: 0,
        plotActions: 0,
      };
      dayMap.set(date, entry);
    }
    return entry;
  };

  const addActiveDuration = (
    ts: number,
    durationMs: number,
    area: MakingViewArea,
    nodeId?: string,
    nodeTitle?: string,
    nodeKind?: string,
    tabName?: string,
  ) => {
    if (durationMs <= 0) return;
    totalActiveMs += durationMs;
    const day = ensureDay(localDateKey(ts));
    day.activeMs += durationMs;
    hourlyMs[new Date(ts).getHours()] += durationMs;

    const a = areaMap.get(area) || { ms: 0, visits: 0 };
    a.ms += durationMs;
    areaMap.set(area, a);

    if (nodeId) {
      const d = docMap.get(nodeId) || {
        title: nodeTitle || nodeId,
        kind: nodeKind || "scene",
        ms: 0,
        edits: 0,
        netChars: 0,
      };
      if (nodeTitle) d.title = nodeTitle;
      if (nodeKind) d.kind = nodeKind;
      d.ms += durationMs;
      docMap.set(nodeId, d);
    }

    const effectiveTab = tabName || MAKING_AREA_LABELS[area];
    if (effectiveTab) {
      const t = tabMap.get(effectiveTab) || { ms: 0, visits: 0 };
      t.ms += durationMs;
      tabMap.set(effectiveTab, t);
    }
  };

  let prevEvent = events[0];
  let sessionEvents = 1;
  let sessionHadCredit = false;

  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    const date = localDateKey(ev.ts);
    const day = ensureDay(date);

    // Track visits
    const areaEntry = areaMap.get(ev.area) || { ms: 0, visits: 0 };
    if (
      i === 0 ||
      events[i - 1].area !== ev.area ||
      ev.kind === "view_switch" ||
      ev.kind === "document_open"
    ) {
      areaEntry.visits += 1;
      areaMap.set(ev.area, areaEntry);
    }
    const effectiveTab = ev.tabName || MAKING_AREA_LABELS[ev.area];
    if (
      effectiveTab &&
      (i === 0 ||
        (events[i - 1].tabName || MAKING_AREA_LABELS[events[i - 1].area]) !==
          effectiveTab ||
        ev.kind === "view_switch")
    ) {
      const t = tabMap.get(effectiveTab) || { ms: 0, visits: 0 };
      t.visits += 1;
      tabMap.set(effectiveTab, t);
    }

    const isImportedSynthetic =
      ev.id.startsWith("imported-day-") || prevEvent.id.startsWith("imported-day-");

    if (i > 0) {
      const gap = Math.max(0, ev.ts - prevEvent.ts);
      const explicitSplit = ev.kind === "session_start" && gap > 1000;
      if (gap > SESSION_GAP_MS || explicitSplit) {
        if (!sessionHadCredit && sessionEvents >= 1 && !prevEvent.id.startsWith("imported-day-")) {
          addActiveDuration(
            prevEvent.ts,
            TAIL_BURST_CREDIT_MS,
            prevEvent.area,
            prevEvent.nodeId,
            prevEvent.nodeTitle,
            prevEvent.nodeKind,
            prevEvent.tabName,
          );
        }
        sessionCount += 1;
        sessionEvents = 0;
        sessionHadCredit = false;
      } else if (!isImportedSynthetic && gap <= IDLE_GAP_MS) {
        addActiveDuration(
          prevEvent.ts,
          gap,
          prevEvent.area,
          prevEvent.nodeId,
          prevEvent.nodeTitle,
          prevEvent.nodeKind,
          prevEvent.tabName,
        );
        sessionHadCredit = true;
      } else if (!isImportedSynthetic) {
        // Between 5m and 15m idle pause: credit a brief tail burst on the prior activity
        addActiveDuration(
          prevEvent.ts,
          TAIL_BURST_CREDIT_MS,
          prevEvent.area,
          prevEvent.nodeId,
          prevEvent.nodeTitle,
          prevEvent.nodeKind,
          prevEvent.tabName,
        );
        sessionHadCredit = true;
      }
    }
    sessionEvents += 1;
    prevEvent = ev;

    if (ev.kind === "text_edit") {
      editCount += 1;
      day.edits += 1;
      const inserted = ev.patch ? ev.patch.insert.length : Math.max(0, ev.charsDelta || 0);
      const deleted = ev.patch
        ? ev.patch.deleteCount
        : Math.max(0, -(ev.charsDelta || 0));
      charsInserted += inserted;
      charsDeleted += deleted;
      day.charsInserted += inserted;
      day.charsDeleted += deleted;
      day.netChars += inserted - deleted;

      if (ev.nodeId) {
        const d = docMap.get(ev.nodeId) || {
          title: ev.nodeTitle || ev.nodeId,
          kind: ev.nodeKind || "scene",
          ms: 0,
          edits: 0,
          netChars: 0,
        };
        if (ev.nodeTitle) d.title = ev.nodeTitle;
        if (ev.nodeKind) d.kind = ev.nodeKind;
        d.edits += 1;
        d.netChars += inserted - deleted;
        docMap.set(ev.nodeId, d);
      }
    } else if (ev.kind === "document_save") {
      saveCount += 1;
      day.saves += 1;
    } else if (ev.kind === "plot_action") {
      plotActionCount += 1;
      day.plotActions += 1;
    } else if (ev.kind === "view_switch" || ev.kind === "mode_change") {
      viewSwitchCount += 1;
    }

    if (ev.kind === "session_end" && typeof ev.charsDelta === "number" && ev.charsDelta > 0) {
      // Optional imported summary event carrying pre-aggregated active time in charsAfter or detail
    }

    if (ev.nodeId && typeof ev.charsAfter === "number") {
      docChars.set(ev.nodeId, ev.charsAfter);
    } else if (ev.nodeId && typeof ev.content === "string") {
      docChars.set(ev.nodeId, ev.content.length);
    }
    const totalNow = [...docChars.values()].reduce((acc, n) => acc + n, 0);
    if (totalNow > peakChars) peakChars = totalNow;
    latestChars = totalNow;
  }

  // Tail burst credit for the last session if it had no intra-session gaps
  if (!sessionHadCredit && !prevEvent.id.startsWith("imported-day-")) {
    addActiveDuration(
      prevEvent.ts,
      TAIL_BURST_CREDIT_MS,
      prevEvent.area,
      prevEvent.nodeId,
      prevEvent.nodeTitle,
      prevEvent.nodeKind,
      prevEvent.tabName,
    );
  }

  // Imported external stats synthetic session support:
  // Events carrying `detail` starting with "imported_active_ms:" contribute exact imported duration.
  for (const ev of events) {
    if (ev.detail && ev.detail.startsWith("imported_active_ms:")) {
      const extraMs = Number(ev.detail.slice("imported_active_ms:".length));
      if (Number.isFinite(extraMs) && extraMs > 0) {
        addActiveDuration(
          ev.ts,
          extraMs,
          ev.area,
          ev.nodeId,
          ev.nodeTitle,
          ev.nodeKind,
          ev.tabName,
        );
      }
    }
  }

  const netChars = charsInserted - charsDeleted;
  const hours = totalActiveMs / 3_600_000;
  const minutes = totalActiveMs / 60_000;
  const areaDenominator = Math.max(
    1,
    [...areaMap.values()].reduce((acc, item) => acc + item.ms, 0),
  );

  const timeByArea: MakingAreaStat[] = [...areaMap.entries()]
    .map(([area, item]) => ({
      area,
      label: MAKING_AREA_LABELS[area] || area,
      ms: item.ms,
      percent: Math.round((item.ms / areaDenominator) * 1000) / 10,
      visits: item.visits,
    }))
    .sort((a, b) => b.ms - a.ms || b.visits - a.visits);

  const timeByDocument: MakingDocumentStat[] = [...docMap.entries()]
    .map(([nodeId, item]) => ({
      nodeId,
      title: item.title,
      kind: item.kind,
      ms: item.ms,
      edits: item.edits,
      netChars: item.netChars,
    }))
    .sort((a, b) => b.ms - a.ms || b.edits - a.edits)
    .slice(0, 20);

  const timeByTab: MakingTabStat[] = [...tabMap.entries()]
    .map(([tabName, item]) => ({
      tabName,
      ms: item.ms,
      visits: item.visits,
    }))
    .sort((a, b) => b.ms - a.ms || b.visits - a.visits)
    .slice(0, 20);

  const dailyBreakdown = [...dayMap.values()].sort((a, b) =>
    a.date.localeCompare(b.date),
  );

  const firstAt = events[0].ts;
  const lastAt = events[events.length - 1].ts;

  return {
    totalActiveMs,
    totalElapsedMs: Math.max(0, lastAt - firstAt),
    sessionCount,
    activeDays: dailyBreakdown.length,
    firstAt,
    lastAt,
    eventCount: events.length,
    editCount,
    saveCount,
    plotActionCount,
    viewSwitchCount,
    charsInserted,
    charsDeleted,
    netChars,
    peakChars: Math.max(peakChars, latestChars),
    latestChars,
    charsPerHour: hours > 0 ? Math.round(charsInserted / hours) : 0,
    charsPerMinute: minutes > 0 ? Math.round((charsInserted / minutes) * 10) / 10 : 0,
    timeByArea,
    timeByDocument,
    timeByTab,
    dailyBreakdown,
    hourlyMinutes: hourlyMs.map((ms) => Math.round((ms / 60_000) * 10) / 10),
  };
}

function cloneDocs(
  docs: Record<string, ReplayDocState>,
): Record<string, ReplayDocState> {
  const out: Record<string, ReplayDocState> = {};
  for (const [k, v] of Object.entries(docs)) {
    out[k] = { title: v.title, kind: v.kind, content: v.content };
  }
  return out;
}

function applyReplayEvent(
  state: ReplayCheckpoint,
  ev: MakingEvent,
  prevTs: number | null,
): { highlight?: { start: number; end: number; deleted: boolean } } {
  if (prevTs !== null) {
    const gap = Math.max(0, ev.ts - prevTs);
    if (gap <= IDLE_GAP_MS) {
      state.activeMsSoFar += gap;
    } else {
      state.activeMsSoFar += TAIL_BURST_CREDIT_MS;
    }
  }
  state.activeArea = ev.area;
  if (ev.tabName) {
    state.activeTabLabel = ev.tabName;
  } else {
    state.activeTabLabel = MAKING_AREA_LABELS[ev.area] || ev.area;
  }
  if (ev.kind === "mode_change") {
    state.activeMode = ev.area === "short_story" ? "短編モード" : ev.label;
  }

  if (ev.nodeId) {
    state.activeNodeId = ev.nodeId;
    const existing = state.docs[ev.nodeId] || {
      title: ev.nodeTitle || ev.nodeId,
      kind: ev.nodeKind || "scene",
      content: "",
    };
    if (ev.nodeTitle) existing.title = ev.nodeTitle;
    if (ev.nodeKind) existing.kind = ev.nodeKind;
    state.docs[ev.nodeId] = existing;
    state.activeDocTitle = existing.title;
    state.activeDocKind = existing.kind;
  }

  let highlight: { start: number; end: number; deleted: boolean } | undefined;

  if (ev.kind === "snapshot" && ev.nodeId && typeof ev.content === "string") {
    const doc = state.docs[ev.nodeId];
    doc.content = ev.content;
  } else if (ev.kind === "text_edit" && ev.nodeId && ev.patch) {
    const doc = state.docs[ev.nodeId];
    doc.content = applyTextPatch(doc.content, ev.patch);
    state.charsInsertedSoFar += ev.patch.insert.length;
    const start = Math.max(0, Math.min(doc.content.length, ev.patch.start));
    const end = Math.max(
      start,
      Math.min(doc.content.length, start + ev.patch.insert.length),
    );
    highlight = {
      start,
      end,
      deleted: ev.patch.insert.length === 0 && ev.patch.deleteCount > 0,
    };
  } else if (ev.kind === "plot_action") {
    state.recentPlotActions = [
      { ts: ev.ts, label: ev.label, detail: ev.detail },
      ...state.recentPlotActions,
    ].slice(0, 12);
  }

  return { highlight };
}

export function buildReplayIndex(
  rawEvents: readonly MakingEvent[],
  checkpointInterval = 40,
): ReplayIndex {
  const events = stableSortEvents(rawEvents);
  const interval = Math.max(10, Math.min(200, Math.trunc(checkpointInterval)));
  const checkpoints: ReplayCheckpoint[] = [];
  if (events.length === 0) {
    return { events, checkpointInterval: interval, checkpoints };
  }

  const running: ReplayCheckpoint = {
    eventIndex: 0,
    activeMsSoFar: 0,
    charsInsertedSoFar: 0,
    activeNodeId: "",
    activeDocTitle: "",
    activeDocKind: "scene",
    activeArea: "manuscript",
    activeTabLabel: MAKING_AREA_LABELS.manuscript,
    activeMode: "通常モード",
    docs: {},
    recentPlotActions: [],
  };

  for (let i = 0; i < events.length; i++) {
    if (i % interval === 0) {
      checkpoints.push({
        ...running,
        eventIndex: i,
        docs: cloneDocs(running.docs),
        recentPlotActions: [...running.recentPlotActions],
      });
    }
    applyReplayEvent(running, events[i], i > 0 ? events[i - 1].ts : null);
  }

  return { events, checkpointInterval: interval, checkpoints };
}

export function reconstructStateAt(
  index: ReplayIndex,
  targetIndex: number,
): ReplayFrame | null {
  if (index.events.length === 0) return null;
  const clamped = Math.max(
    0,
    Math.min(index.events.length - 1, Math.trunc(targetIndex)),
  );
  const cpIdx = Math.min(
    index.checkpoints.length - 1,
    Math.floor(clamped / index.checkpointInterval),
  );
  const cp = index.checkpoints[cpIdx];
  const state: ReplayCheckpoint = {
    ...cp,
    docs: cloneDocs(cp.docs),
    recentPlotActions: [...cp.recentPlotActions],
  };

  let highlight: { start: number; end: number; deleted: boolean } | undefined;
  for (let i = cp.eventIndex; i <= clamped; i++) {
    const res = applyReplayEvent(
      state,
      index.events[i],
      i > 0 ? index.events[i - 1].ts : null,
    );
    if (i === clamped) highlight = res.highlight;
  }

  const currentEvent = index.events[clamped];
  const activeDoc = state.activeNodeId
    ? state.docs[state.activeNodeId]
    : undefined;

  return {
    eventIndex: clamped,
    totalEvents: index.events.length,
    event: currentEvent,
    ts: currentEvent.ts,
    activeMsSoFar: state.activeMsSoFar,
    charsInsertedSoFar: state.charsInsertedSoFar,
    activeNodeId: state.activeNodeId,
    activeDocTitle: activeDoc?.title || state.activeDocTitle || "未選択",
    activeDocKind: activeDoc?.kind || state.activeDocKind || "scene",
    activeContent: activeDoc?.content || "",
    activeArea: state.activeArea,
    activeTabLabel: state.activeTabLabel,
    activeMode: state.activeMode,
    highlight,
    docs: state.docs,
    recentPlotActions: state.recentPlotActions,
  };
}

export function computeReplayDelayMs(
  prevTs: number,
  nextTs: number,
  speed: number,
  compressIdle: boolean,
): number {
  const safeSpeed = Math.max(0.25, Math.min(120, Number(speed) || 1));
  const delta = Math.max(0, nextTs - prevTs);
  if (compressIdle) {
    const compressed = Math.max(16, Math.min(260, delta * 0.15));
    return Math.max(16, Math.round(compressed / safeSpeed));
  }
  const bounded = Math.max(20, Math.min(1800, delta));
  return Math.max(16, Math.round(bounded / safeSpeed));
}

function clampString(value: unknown, maxLen: number): string | undefined {
  if (typeof value !== "string") return undefined;
  return value.length > maxLen ? value.slice(0, maxLen) : value;
}

export function sanitizeMakingEvent(
  raw: unknown,
  fallbackProjectId?: string,
): MakingEvent | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const id = clampString(obj.id, 128)?.trim();
  const projectId =
    clampString(obj.projectId, 128)?.trim() || fallbackProjectId;
  const ts = typeof obj.ts === "number" && Number.isFinite(obj.ts) ? Math.trunc(obj.ts) : NaN;
  const kind = VALID_KINDS.has(obj.kind as MakingEventKind)
    ? (obj.kind as MakingEventKind)
    : null;
  const area = VALID_AREAS.has(obj.area as MakingViewArea)
    ? (obj.area as MakingViewArea)
    : "other";
  const label = clampString(obj.label, 300)?.trim();
  if (!id || !projectId || !Number.isFinite(ts) || ts < 0 || !kind || !label) {
    return null;
  }

  const out: MakingEvent = {
    id,
    ts,
    projectId,
    kind,
    area,
    label,
  };
  const nodeId = clampString(obj.nodeId, 128);
  if (nodeId) out.nodeId = nodeId;
  const nodeTitle = clampString(obj.nodeTitle, 300);
  if (nodeTitle) out.nodeTitle = nodeTitle;
  const nodeKind = clampString(obj.nodeKind, 40);
  if (nodeKind) out.nodeKind = nodeKind;
  const tabName = clampString(obj.tabName, 120);
  if (tabName) out.tabName = tabName;
  const detail = clampString(obj.detail, 500);
  if (detail) out.detail = detail;

  if (typeof obj.content === "string") {
    out.content = obj.content.slice(0, MAX_EVENT_CONTENT_CHARS);
  }
  if (obj.patch && typeof obj.patch === "object" && !Array.isArray(obj.patch)) {
    const p = obj.patch as Record<string, unknown>;
    if (
      typeof p.start === "number" &&
      Number.isFinite(p.start) &&
      p.start >= 0 &&
      typeof p.deleteCount === "number" &&
      Number.isFinite(p.deleteCount) &&
      p.deleteCount >= 0 &&
      typeof p.insert === "string"
    ) {
      out.patch = {
        start: Math.trunc(p.start),
        deleteCount: Math.trunc(p.deleteCount),
        insert: p.insert.slice(0, MAX_EVENT_CONTENT_CHARS),
      };
    }
  }
  if (typeof obj.charsAfter === "number" && Number.isFinite(obj.charsAfter)) {
    out.charsAfter = Math.max(0, Math.trunc(obj.charsAfter));
  }
  if (typeof obj.charsDelta === "number" && Number.isFinite(obj.charsDelta)) {
    out.charsDelta = Math.trunc(obj.charsDelta);
  }
  if (typeof obj.cursorLine === "number" && Number.isFinite(obj.cursorLine)) {
    out.cursorLine = Math.max(1, Math.trunc(obj.cursorLine));
  }
  if (typeof obj.cursorCol === "number" && Number.isFinite(obj.cursorCol)) {
    out.cursorCol = Math.max(1, Math.trunc(obj.cursorCol));
  }
  return out;
}

export function mergeMakingEvents(
  existing: readonly MakingEvent[],
  incoming: readonly MakingEvent[],
): MakingEvent[] {
  const byId = new Map<string, MakingEvent>();
  for (const ev of existing) byId.set(ev.id, ev);
  for (const ev of incoming) byId.set(ev.id, ev);
  const sorted = stableSortEvents([...byId.values()]);
  if (sorted.length > MAX_MAKING_EVENTS) {
    return sorted.slice(sorted.length - MAX_MAKING_EVENTS);
  }
  return sorted;
}

export function serializeMakingArchive(
  events: readonly MakingEvent[],
  meta: { projectId?: string; projectName?: string } = {},
): string {
  const sorted = stableSortEvents(events);
  const bundle: MakingArchiveBundle = {
    schema_version: 1,
    app: "novel-ide",
    exported_at: new Date().toISOString(),
    ...(meta.projectId ? { project_id: meta.projectId } : {}),
    ...(meta.projectName ? { project_name: meta.projectName } : {}),
    summary: computeMakingStats(sorted),
    events: sorted,
  };
  return JSON.stringify(bundle, null, 2);
}

function makeSyntheticDayEvents(
  targetProjectId: string,
  dateStr: string,
  activeMs: number,
  charsInserted: number,
  charsDeleted: number,
  edits: number,
  saves: number,
  plotActions: number,
  idx: number,
): MakingEvent[] {
  const parsedDate = Date.parse(`${dateStr}T10:00:00`);
  const baseTs = Number.isFinite(parsedDate) ? parsedDate : Date.now();
  const events: MakingEvent[] = [];
  events.push({
    id: `imported-day-${dateStr}-${idx}-start`,
    ts: baseTs,
    projectId: targetProjectId,
    kind: "session_start",
    area: "manuscript",
    label: `統計インポート (${dateStr})`,
    tabName: "インポート統計",
    detail: `imported_active_ms:${Math.max(0, Math.round(activeMs))}`,
  });
  if (charsInserted > 0 || charsDeleted > 0) {
    events.push({
      id: `imported-day-${dateStr}-${idx}-edit`,
      ts: baseTs + 1000,
      projectId: targetProjectId,
      kind: "text_edit",
      area: "manuscript",
      label: `インポート執筆 (+${charsInserted}/-${charsDeleted}字)`,
      nodeId: "imported-manuscript",
      nodeTitle: "インポート原稿",
      nodeKind: "scene",
      patch: {
        start: 0,
        deleteCount: Math.max(0, Math.trunc(charsDeleted)),
        insert: "あ".repeat(Math.min(50_000, Math.max(0, Math.trunc(charsInserted)))),
      },
      charsDelta: charsInserted - charsDeleted,
      charsAfter: Math.max(0, charsInserted - charsDeleted),
    });
  }
  for (let s = 0; s < Math.min(200, Math.max(0, Math.trunc(saves))); s++) {
    events.push({
      id: `imported-day-${dateStr}-${idx}-save-${s}`,
      ts: baseTs + 2000 + s,
      projectId: targetProjectId,
      kind: "document_save",
      area: "manuscript",
      label: "統計インポート: 保存",
    });
  }
  for (let p = 0; p < Math.min(200, Math.max(0, Math.trunc(plotActions))); p++) {
    events.push({
      id: `imported-day-${dateStr}-${idx}-plot-${p}`,
      ts: baseTs + 3000 + p,
      projectId: targetProjectId,
      kind: "plot_action",
      area: "planning",
      label: "統計インポート: プロット操作",
    });
  }
  void edits;
  return events;
}

export function parseMakingImport(
  rawText: string,
  targetProjectId: string,
): { events: MakingEvent[]; format: "archive" | "jsonl" | "external_stats" } {
  if (typeof rawText !== "string" || Buffer.byteLength(rawText, "utf8") > MAX_IMPORT_BYTES) {
    throw new Error("LIMIT: インポートファイルは25MiB以内にしてください");
  }
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new Error("SCHEMA: 空のファイルはインポートできません");
  }

  // Try JSON object/array first
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (Array.isArray(parsed)) {
      const events = parsed
        .map((item) => {
          const ev = sanitizeMakingEvent(item, targetProjectId);
          return ev ? { ...ev, projectId: targetProjectId } : null;
        })
        .filter((ev): ev is MakingEvent => ev !== null);
      if (!events.length) {
        throw new Error("SCHEMA: 有効なメイキングイベントが見つかりません");
      }
      return { events: stableSortEvents(events), format: "archive" };
    }
    if (parsed && typeof parsed === "object") {
      const obj = parsed as Record<string, unknown>;
      if (Array.isArray(obj.events)) {
        const events = obj.events
          .map((item) => {
            const ev = sanitizeMakingEvent(item, targetProjectId);
            return ev ? { ...ev, projectId: targetProjectId } : null;
          })
          .filter((ev): ev is MakingEvent => ev !== null);
        if (!events.length && obj.events.length > 0) {
          throw new Error("SCHEMA: インポートされたイベント形式が不正です");
        }
        return { events: stableSortEvents(events), format: "archive" };
      }

      // External / manual summary stats JSON
      const dailyRaw = Array.isArray(obj.daily)
        ? obj.daily
        : Array.isArray(obj.dailyBreakdown)
          ? obj.dailyBreakdown
          : null;
      if (dailyRaw && dailyRaw.length > 0) {
        const synthesized: MakingEvent[] = [];
        for (let i = 0; i < dailyRaw.length; i++) {
          const d = dailyRaw[i];
          if (!d || typeof d !== "object") continue;
          const row = d as Record<string, unknown>;
          const date = typeof row.date === "string" ? row.date.slice(0, 10) : localDateKey(Date.now());
          const activeMs =
            typeof row.activeMs === "number"
              ? row.activeMs
              : typeof row.activeMinutes === "number"
                ? row.activeMinutes * 60_000
                : 0;
          const charsInserted =
            typeof row.charsInserted === "number"
              ? row.charsInserted
              : typeof row.chars === "number"
                ? row.chars
                : typeof row.netChars === "number"
                  ? Math.max(0, row.netChars)
                  : 0;
          const charsDeleted =
            typeof row.charsDeleted === "number" ? row.charsDeleted : 0;
          synthesized.push(
            ...makeSyntheticDayEvents(
              targetProjectId,
              date,
              activeMs,
              charsInserted,
              charsDeleted,
              typeof row.edits === "number" ? row.edits : 0,
              typeof row.saves === "number" ? row.saves : 0,
              typeof row.plotActions === "number" ? row.plotActions : 0,
              i,
            ),
          );
        }
        if (synthesized.length > 0) {
          return { events: stableSortEvents(synthesized), format: "external_stats" };
        }
      }

      const totalActiveMs =
        typeof obj.totalActiveMs === "number"
          ? obj.totalActiveMs
          : typeof obj.totalActiveMinutes === "number"
            ? obj.totalActiveMinutes * 60_000
            : NaN;
      const charsWritten =
        typeof obj.charsInserted === "number"
          ? obj.charsInserted
          : typeof obj.charsWritten === "number"
            ? obj.charsWritten
            : typeof obj.netChars === "number"
              ? obj.netChars
              : 0;
      if (Number.isFinite(totalActiveMs) && totalActiveMs >= 0) {
        const date =
          typeof obj.date === "string"
            ? obj.date.slice(0, 10)
            : localDateKey(Date.now());
        const synthesized = makeSyntheticDayEvents(
          targetProjectId,
          date,
          totalActiveMs,
          Math.max(0, charsWritten),
          0,
          0,
          1,
          0,
          0,
        );
        return { events: synthesized, format: "external_stats" };
      }
    }
  } catch (err: any) {
    if (String(err?.message || "").startsWith("SCHEMA:") || String(err?.message || "").startsWith("LIMIT:")) {
      throw err;
    }
    // Fall through to JSONL parsing
  }

  // Try JSONL
  const lines = trimmed.split(/\r?\n/);
  const jsonlEvents: MakingEvent[] = [];
  for (const line of lines) {
    const s = line.trim();
    if (!s) continue;
    let parsedLine: unknown;
    try {
      parsedLine = JSON.parse(s);
    } catch {
      throw new Error("SCHEMA: JSON または JSONL 形式として読み込めませんでした");
    }
    const ev = sanitizeMakingEvent(parsedLine, targetProjectId);
    if (ev) jsonlEvents.push({ ...ev, projectId: targetProjectId });
  }
  if (!jsonlEvents.length) {
    throw new Error("SCHEMA: インポート可能なイベントまたは統計データが見つかりません");
  }
  return { events: stableSortEvents(jsonlEvents), format: "jsonl" };
}
