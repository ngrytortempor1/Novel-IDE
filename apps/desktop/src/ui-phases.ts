import type { WorkbenchPanel } from "./workbench-types";
import type { StoryTool } from "./story-tool-contributions";
import { navigationDefaults } from "./ui-customization";

export type UIPhase = 1 | 2 | 3 | 4;

export type WritingTab =
  | "annotations"
  | "progress"
  | "milestones"
  | "timeline"
  | "references"
  | "speech"
  | "library"
  | "series"
  | "knowledge"
  | "impact"
  | "memory"
  | "metadata"
  | "tasks";

export const UI_PHASE_META: Record<
  UIPhase,
  { badge: string; shortBadge: string; name: string; summary: string }
> = {
  1: {
    badge: "Phase 1",
    shortBadge: "P1",
    name: "執筆コア",
    summary: "原稿の執筆・移動・検索・保存にすぐ使う基本機能",
  },
  2: {
    badge: "Phase 2",
    shortBadge: "P2",
    name: "構成・推敲・書き出し",
    summary: "執筆の合間に開く構成整理・推敲・原稿出力",
  },
  3: {
    badge: "Phase 3",
    shortBadge: "P3",
    name: "高度な支援・AI・調査",
    summary: "AI相談・調査資料・資料庫・知識点検などの補助機能",
  },
  4: {
    badge: "Phase 4",
    shortBadge: "背景",
    name: "バックグラウンド・システム",
    summary: "診断ログ・拡張機能・更新・端末保守・上級UI設定",
  },
};

export const PANEL_PHASE: Record<WorkbenchPanel, UIPhase> = {
  explorer: 1,
  search: 1,
  research: 2,
  export: 2,
  snippets: 3,
  plugins: 4,
  settings: 4,
};

export const WRITING_TAB_PHASE: Record<WritingTab, UIPhase> = {
  annotations: 1,
  progress: 1,
  milestones: 1,
  timeline: 2,
  references: 2,
  speech: 2,
  library: 3,
  series: 3,
  knowledge: 3,
  impact: 3,
  memory: 3,
  metadata: 3,
  tasks: 3,
};

export const STORY_TOOL_PHASE: Record<StoryTool, UIPhase> = {
  scene: 2,
  templates: 2,
  transform: 2,
  variants: 2,
  views: 3,
  matrix: 3,
  origins: 3,
};

export const KEYBINDING_LABELS: Record<string, string> = {
  save: "原稿を保存",
  palette: "コマンドパレット",
  quick: "文書をすぐ開く",
  search: "全文検索",
  sidebar: "サイドバーを表示／非表示",
  bottom: "出力ジョブ・診断ログ",
  split: "エディタを分割",
  export: "原稿を書き出す",
  ai: "AIアシスタント",
  snippet: "定型文を挿入",
  focus: "集中モード",
  help: "使い方・ヘルプ",
};

const PHASE_1_COMMANDS = new Set([
  "save",
  "search",
  "focus",
  "preview",
  "split",
  "sidebar",
  "newChapter",
  "newScene",
  "headings",
  "ruby",
  "bouten",
  "annotation",
  "formatBold",
  "formatDialogue",
  "navigateBack",
  "navigateForward",
  "lastEdit",
  "history",
  "theme",
  "help",
  "newProject",
  "dashboard",
  "forkStudio",
  "shortStoryMode",
  "openPlotHub",
  "crunchStudio",
]);

const PHASE_2_COMMANDS = new Set([
  "dockedPlanning",
  "revisionWorkspace",
  "quickReference",
  "forkLineage",
  "makingStats",
  "makingReplay",
  "crunchQuickSprint",
  "xAutoPost",
  "gdriveSync",
  "aiOrganizeHierarchy",
  "chimeraStudio",
  "aiHarnessApi",
  "export",
  "reference",
  "story:scene",
  "story:templates",
  "story:transform",
  "story:variants",
  "import",
  "continuous",
]);

const PHASE_3_COMMANDS = new Set([
  "ai",
  "consult",
  "today-desk",
  "snippet",
  "selectionSnippet",
  "story:views",
  "story:matrix",
  "story:origins",
  "importDocx",
]);

export function commandPhase(id: string): UIPhase {
  if (PHASE_1_COMMANDS.has(id)) return 1;
  if (PHASE_2_COMMANDS.has(id)) return 2;
  if (PHASE_3_COMMANDS.has(id) || id.startsWith("aiAction:")) return 3;
  return 4;
}

function matchRank(name: string, query: string): number {
  if (!query) return 0;
  const lower = name.toLocaleLowerCase();
  if (lower === query) return 0;
  if (lower.startsWith(query)) return 1;
  if (lower.includes(query)) return 2;
  return 3;
}

export function sortCommandsByPhase<T extends { id: string; name: string }>(
  items: readonly T[],
  query: string,
): (T & { phase: UIPhase })[] {
  const normalizedQuery = query.trim().toLocaleLowerCase();
  return items
    .map((item, index) => ({
      item: { ...item, phase: commandPhase(item.id) },
      rank: matchRank(item.name, normalizedQuery),
      index,
    }))
    .sort((a, b) => {
      if (normalizedQuery && a.rank !== b.rank) return a.rank - b.rank;
      if (a.item.phase !== b.item.phase) return a.item.phase - b.item.phase;
      return a.index - b.index;
    })
    .map((entry) => entry.item);
}

export function isNavigationCustomized(
  navigation: readonly { id: string; label: string; visible: boolean }[],
): boolean {
  if (navigation.length !== navigationDefaults.length) return true;
  return navigationDefaults.some(
    (def, index) =>
      navigation[index].id !== def.id ||
      navigation[index].label !== def.label ||
      navigation[index].visible !== def.visible,
  );
}
