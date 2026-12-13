import { OpenAIKeyPanel } from "./openai-key-panel";
import { WebNovelExportPanel } from "./web-novel-export-panel";
import { SettingsAutosave } from "./settings-autosave";
import { ReasoningEffortControl } from "./reasoning-effort-control";
import { OpenAIModelSelect } from "./openai-model-select";
import { ExportToolsPanel } from "./export-tools-panel";
import { defaultAIConnection, normalizeAIConnection, type AIProvider } from "./ai-connection-settings";
import { createUICustomizationDraft } from "./ui-customization-draft";
import { normalizeReasoningEffort, type ReasoningEffort } from "./reasoning-effort";
import { SnippetDialog } from "./snippet-dialog";
import {
  ResearchPanel,
  ResearchBrowserPanel,
  WritingPanel,
  TodayDeskPanel,
  ContinuousManuscript,
  QuickReference,
  ReadingPreview,
  CompactProgress,
  SceneOutlinePanel,
  ExportReading,
  GeneratedExportInfo,
  RevisionWorkspace,
  SnippetPanel,
  JapanesePanel,
  ChatGPTPanel,
  StoryTools,
  SavedViews,
  AIContext,
} from "./builtin-extension-components";
import { BuiltinExtensionsPanel } from "./builtin-extensions-panel";
import { panelEnabled, commandOwner } from "./builtin-extensions";
import {
  MarkdownProse,
  useNavigablePreview,
  renderExtensionMarkdown,
} from "./manuscript-preview";
import React, { useEffect, useRef, useState, useMemo } from "react";
import { firstBy } from "./collection-index";
import { ExplorerTree } from "./explorer-tree";
import { CommandPalette } from "./command-palette";
import { useCommittedCallback } from "./use-committed-callback";
import type {
  WorkbenchNode as Node,
  WorkbenchDoc as Doc,
  WorkbenchPanel as Panel,
} from "./workbench-types";
import { createRoot } from "react-dom/client";
import { createPortal } from "react-dom";
import {
  MarkdownEditor,
  DiffEditor,
  registerSnippets,
  registerDocumentLinks,
  releaseClosedDocumentModels,
  documentResourceStats,
  captureDocumentAnnotations,
  adoptDocumentAnnotationBaseline,
  type EditorEngine,
} from "./editor-adapter";
import { PiProgressMeter } from "./pi-progress";
import { UpdatePanel } from "./update-panel";
import type { PiProgress } from "./pi-harness";
import { DocumentOutline } from "./document-outline";
import { documentHeadings } from "./document-headings";
import {
  BookOpen,
  Search,
  Blocks,
  FileOutput,
  Sparkles,
  Settings,
  PanelLeft,
  PanelBottom,
  Columns2,
  Plus,
  ChevronRight,
  FileText,
  Users,
  Globe,
  FolderOpen,
  Save,
  Clock,
  Check,
  X,
  Play,
  Square,
  Download,
  RefreshCw,
  Paperclip,
  Maximize2,
  Minimize2,
  CircleHelp,
  Sun,
  Moon,
  MoreHorizontal,
  ChevronDown,
  SlidersHorizontal,
  Wrench,
  ExternalLink,
  Rows2,
  PictureInPicture2,
  GitBranch,
  Feather,
  BarChart3,
  Film,
  FolderTree,
  NotebookPen,
  Flame,
  Cloud,
  Share2,
  Timer,
  Gauge,
} from "lucide-react";
import { WritingDashboard } from "./writing-dashboard-panel";
import "./style.css";
import {
  KEYBINDING_LABELS,
  PANEL_PHASE,
  STORY_TOOL_PHASE,
  isNavigationCustomized,
  sortCommandsByPhase,
} from "./ui-phases";
import { ReviewDisagreementPanel } from "./review-disagreement-panel";
import { ReviewListeningPanel } from "./review-listening-panel";
import { NodeDeletionPanel } from "./node-deletion-panel";
import { PluginGrantPanel } from "./plugin-grant-panel";
import { PluginBridgeView } from "./plugin-bridge-view";
import { ExtensionProposalsPanel } from "./extension-proposals-panel";
import type { DeskProfile } from "./today-desk-panel";
import type { ReadingAnchor } from "./continuous-manuscript";
import { savedCacheMaintenance } from "./boundary-maintenance";
import { AnnotationController } from "./annotation-controller";
import { DocumentLoader } from "./document-loader";
import { PlanningPanel, type PlanningHandle } from "./planning-panel";
import { countNonWhitespace, countCodePoints } from "./text-metrics";
import { describeError } from "./errors";
import { SelfCarePanel } from "./self-care-panel";
import { HardwarePanel } from "./hardware-panel";
import type { HardwareSettings } from "./hardware-profile";
import { type CareState, type RendererHealth } from "./self-care";
import { type MemoryState } from "./memory-guard";
import type { MemoryDraft } from "./memory-resume-protocol";
import { MemoryResumePanel } from "./memory-resume-panel";
import { rendererReclamationMetrics } from "./reclamation-metrics";
import type { CareAIState } from "./pi-harness";
import { PanelResizer, AxisResizer, clampPanelWidth } from "./panel-resizer";
import { FloatingWindowsLayer, ScratchpadView } from "./floating-windows";
import { DetachedWindowApp } from "./detached-window";
import { AppearancePopover } from "./appearance-popover";
import { FloatingSelectionBar } from "./selection-bar";
import { ForkStudioModal } from "./fork-studio";
import { CrunchStudioModal } from "./crunch-studio-modal";
import {
  computeCrunchSnapshot,
  defaultCrunchSettings,
  defaultSprintState,
  formatClockMmSs,
  formatRemainingJa,
  localDateKey,
  pickPressureMessage,
  recordDailyClear,
  renderXProgressPost,
  type CharSample,
  type CrunchAutomationSettings,
  type PressureTrigger,
  type SprintState,
  type XPostEventKind,
} from "./crunch-engine";
import {
  formatClockHms,
  formatCountdownHms,
  loadLaunchStats,
  recordAppLaunch,
  recordProjectOpen,
  recordWritingActivity,
  saveLaunchStats,
  type LaunchStats,
} from "./writing-dashboard";
import {
  AIHarnessModal,
  type ApiProfileState,
  type HarnessRegistryState,
} from "./ai-harness-panel";
import { MakingStudioModal } from "./making-studio-modal";
import { HierarchyOrganizerModal } from "./hierarchy-organizer-modal";
import { ChimeraStudioModal } from "./chimera-studio-modal";
import {
  areaForNodeKind,
  computeTextPatch,
  formatDurationJa,
  type MakingEvent,
  type MakingViewArea,
} from "./making-log";
import {
  BUILT_IN_LAYOUT_PRESETS,
  UI_THEME_STYLES,
  clampUIScale,
  createFloatingWindow,
  effectiveThemeColors,
  normalizeWorkspaceUI,
  workspaceUIDefaults,
  type BuiltInLayoutPreset,
  type FloatingWindowKind,
  type ScratchpadNote,
  type SecondaryPaneKind,
  type WorkspaceUISettings,
} from "./ui-themes";
import { useDialogFocus } from "./dialog-focus";
import { GuideButton } from "./guide-button";
import { GUIDE_EVENT, type GuideRequest } from "./guide-types";
import {
  normalizeWorkbenchSettings,
  normalizeUI,
  normalizeFeatures,
  uiDefaults,
  featureDefaults,
  featureLabels,
  commandEnabled,
  workflowLabels,
  normalizeLayout,
  type WorkbenchLayout,
  type Feature,
  type UIPreferences,
  type FeatureSettings,
} from "./workbench-settings";
import { CustomizationPanel } from "./customization-panel";
import {
  customUIDefaults,
  customUIStyles,
  workbenchOrders,
} from "./ui-customization";
import { WritingToolbar } from "./writing-toolbar";
import { NavigationHistory, type DocumentLocation } from "./writing-experience";
import {
  storyToolLabels,
  aiActions,
  projectTemplates,
  projectTemplateLabels,
  type StoryTool,
} from "./story-tool-contributions";
import type { ExportReadingRequest } from "./export-reading";
import type { SnippetDraft } from "./snippet-panel";
import {
  validateSnippets,
  snippetBody,
  snippetPrefix,
  findSnippets,
  escapeSnippetText,
  writingTemplates,
  type Snippets,
  type Snippet,
} from "./snippets";
declare global {
  interface Window {
    novel: {
      clearUnusedCache(): void;
      resourceCacheBytes(): number;
      call: (method: string, p?: object) => Promise<any>;
      system: (action: string, p?: object) => Promise<any>;
      detachedAction?: (action: string, p?: object) => Promise<any>;
      setZoomFactor?: (factor: number) => void;
      getZoomFactor?: () => number;
      onEvent: (cb: (m: any) => void) => () => void;
    };
  }
}
const api = window.novel;
const HelpPanel = React.lazy(() => import("./help-panel"));
const defaultPreset = {
  id: "default",
  name: "標準原稿",
  paper: "a4",
  margin_mm: 25,
  font_size: 11,
  font: "Noto Serif CJK JP",
  chapter_break: true,
  cover: false,
  page_numbers: true,
  reference_doc: "",
  pdf_template: "",
  pdf_engine: "typst",
};
const modeNames: Record<string, string> = {
  proofread: "校正",
  critique: "批評",
  consistency: "整合性",
  structure: "構成",
  generate: "生成",
};
const keyDefaults = {
  save: "Ctrl+s",
  palette: "Ctrl+Shift+p",
  quick: "Ctrl+p",
  search: "Ctrl+Shift+f",
  sidebar: "Ctrl+b",
  bottom: "Ctrl+j",
  split: "Ctrl+\\",
  export: "Ctrl+Alt+e",
  ai: "Ctrl+Alt+a",
  snippet: "Ctrl+Alt+s",
  focus: "Ctrl+Alt+Enter",
  help: "F1",
};
// Short, action-oriented help for the command palette. Keep these plain:
// say what opens or changes, not how the feature is implemented.
const commandDescriptions: Record<string, string> = {
  search: "作品内・全作品から本文を検索します。",
  focus: "エディタ以外を隠して執筆に集中します。",
  help: "操作説明とショートカットを開きます。",
  snippet: "登録済みの定型文を検索して挿入します。",
  selectionSnippet: "選択した文章を定型文として登録します。",
  revisionWorkspace: "固定版と現在版を並べ、改稿の比較票を作ります。",
  dockedPlanning: "構成ボードを本文の横に固定して編集します。",
  quickReference: "人物・世界観・用語を編集中に参照します。",
  navigateBack: "原稿の移動履歴を1つ前へ戻ります。",
  navigateForward: "原稿の移動履歴を1つ先へ進みます。",
  lastEdit: "最後に編集した位置へ戻ります。",
  "today-desk": "今日書く場面と作業の続きをまとめて開きます。",
  drafts: "未保存の復旧用原稿を確認します。",
  "self-care": "メモリ・Core・保存状態の点検画面を開きます。",
  "self-care-run": "定期的な自己点検を今すぐ実行します。",
  recover: "構造ファイルが欠けたとき、原稿から作品構造を作り直します。",
  importDocx: "DOCXの変更を差分で確認し、承認後に反映します。",
  newChapter: "現在の作品に章を追加します。",
  newScene: "現在の章にシーンを追加します。",
  export: "DOCX・PDF・HTML・EPUB・Markdownを書き出します。",
  ai: "Piとの会話と提案のパネルを開きます。",
  backup: "作品・資料・履歴をZIPに保存します。",
  restore: "ZIPバックアップからワークスペースを復元します。",
  openWorkspace: "別の執筆フォルダーを開きます。",
  forkStudio: "プリセットと自動依存解決で、現在の作品から別案やIFを分岐します。",
  forkLineage: "分岐ツリーの確認と、元作品との原稿差分を比較します。",
  aiHarnessApi: "自作AIハーネス（CLI / STDIO / HTTP）・DSH互換5形式API・ローカルHTTP APIを設定します。",
  shortStoryMode: "最小限のUIだけで短編小説の執筆に集中します。",
  makingStats: "制作時間・執筆速度・作業内訳などの統計表示とインポート／エクスポートを行います。",
  makingReplay: "タイピングやタブ移動・プロット編集の過程をタイムラプス再生します。",
  crunchStudio: "擬似締切・修羅場演出・スプリント・X自動報告・Google Drive同期を設定します。",
  crunchQuickSprint: "25分/1,000字の集中執筆スプリントを今すぐ開始します。",
  xAutoPost: "現在の執筆進捗を X に投稿（または投稿画面を開く）します。",
  gdriveSync: "現在の作品フォルダを Google Drive へ今すぐ同期します。",
};
let appLaunchRecorded = false;
function App() {
  const [ui, setUI] = useState<UIPreferences>({ ...uiDefaults });
  const customUI = ui.custom.enabled ? ui.custom : customUIDefaults;
  const [workflow, setWorkflow] = useState("manual");
  const [workflowProfiles, setWorkflowProfiles] = useState<
    Record<string, WorkbenchLayout>
  >({});
  const [features, setFeatures] = useState<FeatureSettings>({
    ...featureDefaults,
  });
  const featureRef = useRef(features);
  featureRef.current = features;
  const [projects, setProjects] = useState<any[]>([]),
    [pid, setPid] = useState(""),
    [nodes, setNodes] = useState<Node[]>([]),
    [workspace, setWorkspace] = useState("");
  const nodeIndex = useMemo(() => firstBy(nodes, (node) => node.id), [nodes]);
  const [navigation] = useState(() => new NavigationHistory());
  const [navigationEpoch, setNavigationEpoch] = useState(0);
  const [editorFocusEpoch, setEditorFocusEpoch] = useState(0);
  const pendingLocation = useRef<DocumentLocation | undefined>(undefined);
  const navigationBusy = useRef(false);
  const [quickReference, setQuickReference] = useState<{
    projectId: string;
    targetId?: string;
    query: string;
    keyboard: boolean;
    pane: string;
    origin: DocumentLocation;
  }>();
  const projectIndex = useMemo(
    () => firstBy(projects, (project) => project.id),
    [projects],
  );
  const [docs, setDocs] = useState<Record<string, Doc>>({}),
    docsRef = useRef(docs),
    inspectionSourceVersion = useRef(0),
    [tabs, setTabs] = useState<string[]>([]),
    [active, setActive] = useState(""),
    [secondary, setSecondary] = useState(""),
    [split, setSplit] = useState(false),
    [reference, setReference] = useState(""),
    [referenceVisible, setReferenceVisible] = useState(true),
    [focusPane, setFocusPane] = useState("main");
  const [panel, setPanel] = useState<Panel>("explorer"),
    [sidebar, setSidebar] = useState(true),
    [bottom, setBottom] = useState(false),
    [aiVisible, setAiVisible] = useState(false),
    [preview, setPreview] = useState(false),
    [theme, setTheme] = useState("dark"),
    [fontSize, setFontSize] = useState(16),
    [wrap, setWrap] = useState(true),
    [lineNumbers, setLineNumbers] = useState(false),
    [markdownTools, setMarkdownTools] = useState(true),
    [keybindings, setKeybindings] = useState(keyDefaults);
  const customStyles = useMemo(
    () => customUIStyles(ui.custom, theme),
    [ui.custom, theme],
  );
  const [focusMode, setFocusMode] = useState(false),
    [deskFocus, setDeskFocus] = useState(false),
    [sidebarWidth, setSidebarWidth] = useState(275),
    [assistantWidth, setAssistantWidth] = useState(310);
  const [workspaceUI, setWorkspaceUI] = useState<WorkspaceUISettings>(() => {
    try {
      const saved = localStorage.getItem("novel-ide:workspace-ui");
      return saved
        ? normalizeWorkspaceUI(JSON.parse(saved))
        : { ...workspaceUIDefaults };
    } catch {
      return { ...workspaceUIDefaults };
    }
  });
  const updateWorkspaceUI = (patch: Partial<WorkspaceUISettings>) =>
    setWorkspaceUI((prev) => normalizeWorkspaceUI({ ...prev, ...patch }));
  const [detachedCount, setDetachedCount] = useState(0);
  const [editorSelection, setEditorSelection] = useState<{
    text: string;
    start: number;
    end: number;
  } | null>(null);
  const [selectionDismissed, setSelectionDismissed] = useState(false);
  const editorsContainerRef = useRef<HTMLDivElement | null>(null);
  const workbenchCenterRef = useRef<HTMLElement | null>(null);
  const effectiveColors = useMemo(
    () => effectiveThemeColors(workspaceUI.uiStyle, theme, customUI),
    [workspaceUI.uiStyle, theme, customUI],
  );
  const [ready, setReady] = useState(false),
    [compositionEpoch, setCompositionEpoch] = useState(0),
    [coreDown, setCoreDown] = useState(false),
    [message, setMessageText] = useState(""),
    [logs, setLogs] = useState<string[]>([]),
    [query, setQuery] = useState(""),
    [hits, setHits] = useState<any[]>([]),
    [searching, setSearching] = useState(false),
    [searchAll, setSearchAll] = useState(false);
  const [hardwareSettings, setHardwareSettings] = useState<HardwareSettings>({
    softTargetMiB: 256,
    cacheMiB: 0,
    reclaimIdleMs: 30000,
    exportJobs: 1,
    searchDebounceMs: 250,
    previewDebounceMs: 200,
    continuousOverscan: 1,
    continuousCacheChunks: 0,
    piIdleMs: 15000,
  });
  const automaticCacheMaintenance = useRef(false);
  const [startupError, setStartupError] = useState<{
    code: string;
    message: string;
  } | null>(null);
  const [starting, setStarting] = useState(false);
  const [recoveryItems, setRecoveryItems] = useState<any[]>([]);
  const [recoveryIssues, setRecoveryIssues] = useState(0);
  const [recoveryBusy, setRecoveryBusy] = useState(false);
  const recoveryPending = useRef(new Set<string>());
  const recoveryOwned = useRef(
    new Map<string, { revision: string; content: string }>(),
  );
  const recoveryWork = useRef<Promise<void> | null>(null);
  const recoveryFailures = useRef(new Map<string, string>());
  const recoveryAvailable = useRef(false);
  const journalContext = useRef({ ready, coreDown });
  journalContext.current = { ready, coreDown };
  const startingRef = useRef(false);
  const [messageIsError, setMessageIsError] = useState(false);
  const [careState, setCareState] = useState<CareState | null>(null);
  const [memoryState, setMemoryState] = useState<MemoryState | null>(null);
  const [planningOpen, setPlanningOpen] = useState(false);
  const [planningDocked, setPlanningDocked] = useState(false);
  const [storyTool, setStoryTool] = useState<StoryTool>();
  const [viewFilter, setViewFilter] = useState<{
    ids: string[];
    name: string;
    collectionId?: string;
  }>();
  const [matrixBeside, setMatrixBeside] = useState(false);
  const storyReturn = useRef<{ id: string; location: any } | undefined>(
    undefined,
  );
  const aiActionSource = useRef<
    { pid: string; id: string; content: string } | undefined
  >(undefined);
  const [contextReads, setContextReads] = useState<any[]>([]);
  const [exportReading, setExportReading] = useState<ExportReadingRequest>();
  const [writingOpen, setWritingOpen] = useState(false);
  const [writingMounted, setWritingMounted] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const pendingReviewRange = useRef<
    | { projectId: string; nodeId: string; start: number; end: number }
    | undefined
  >(undefined);
  useEffect(() => {
    if (writingOpen) setWritingMounted(true);
  }, [writingOpen]);
  const [deskView, setDeskView] = useState<{
    key: number;
    tab: "tasks" | "progress" | "annotations" | "metadata" | "milestones";
  }>();
  const [memoryTaskTarget, setMemoryTaskTarget] = useState<{
    id: string;
    key: number;
  }>();
  const [browserOpen, setBrowserOpen] = useState(false);
  const [browserMounted, setBrowserMounted] = useState(false);
  const [browserAddress, setBrowserAddress] = useState<string>();
  const [browserNavigation, setBrowserNavigation] = useState(0);
  const [continuousOpen, setContinuousOpen] = useState(false);
  const [readingAnchor, setReadingAnchor] = useState<
    ReadingAnchor & { projectId: string }
  >();
  const pendingReadPoint = useRef<
    { projectId: string; nodeId: string; point: number } | undefined
  >(undefined);
  const [continuousIds, setContinuousIds] = useState<string[] | undefined>();
  const [restoringSnapshot, setRestoringSnapshot] = useState(false);
  const projectChangeInFlight = useRef(false);
  const planningRef = useRef<PlanningHandle>(null);
  const memoryLocked = useRef(false);
  const [helpRequest, setHelpRequest] = useState<GuideRequest | null>(null);
  const [helpReady, setHelpReady] = useState(false);
  const helpVisible = useRef(false);
  helpVisible.current = !!helpRequest;
  const helpReturnTo = useRef<HTMLElement | null>(null);
  const showHelp = useCommittedCallback((request: GuideRequest = {}) => {
    if (memoryLocked.current || projectChangeInFlight.current) return;
    if (!helpVisible.current) {
      helpReturnTo.current = document.activeElement as HTMLElement;
      setHelpReady(false);
    }
    setHelpRequest(request);
  });
  useEffect(() => {
    const open = (event: Event) =>
      showHelp((event as CustomEvent<GuideRequest>).detail || {});
    window.addEventListener(GUIDE_EVENT, open);
    return () => window.removeEventListener(GUIDE_EVENT, open);
  }, [showHelp]);
  useEffect(() => {
    if (!helpRequest && helpReturnTo.current) {
      const target = helpReturnTo.current;
      helpReturnTo.current = null;
      if (target.isConnected && !target.closest("[inert]")) target.focus();
    }
  }, [helpRequest]);
  function applyMemoryState(state: MemoryState) {
    memoryLocked.current = state.locked;
    for (const engine of Object.values(editorRefs.current))
      engine.setReadOnly(
        !journalContext.current.ready ||
          projectChangeInFlight.current ||
          (state.locked && !composing.current),
      );
    const root = document.querySelector<HTMLElement>(".app");
    if (root)
      root.inert =
        helpVisible.current ||
        projectChangeInFlight.current ||
        (state.locked && !composing.current);
    setMemoryState(state);
  }
  const [palette, setPalette] = useState(""),
    [paletteQuery, setPaletteQuery] = useState(""),
    [modal, setModal] = useState<any>(null),
    [forkStudio, setForkStudio] = useState<{
      open: boolean;
      tab: "create" | "lineage";
    }>({ open: false, tab: "create" }),
    [harnessState, setHarnessState] = useState<HarnessRegistryState>({
      schema_version: 1,
      activeId: "builtin:pi",
      harnesses: [],
    }),
    [harnessModal, setHarnessModal] = useState<{
      open: boolean;
      tab: "harnesses" | "providers" | "api";
    }>({ open: false, tab: "harnesses" }),
    [apiProfilesState, setApiProfilesState] = useState<ApiProfileState>({
      schema_version: 1,
      activeId: "",
      profiles: [],
    }),
    [hierarchyModalOpen, setHierarchyModalOpen] = useState(false),
    [chimeraModalOpen, setChimeraModalOpen] = useState(false),
    [makingStudio, setMakingStudio] = useState<{
      open: boolean;
      tab: "stats" | "replay";
    }>({ open: false, tab: "stats" }),
    [shortStoryMode, setShortStoryMode] = useState(false),
    [shortStoryTargetChars, setShortStoryTargetChars] = useState(8000),
    [shortTargetEditing, setShortTargetEditing] = useState(false),
    [makingSessionTick, setMakingSessionTick] = useState(0),
    [dashboardOpen, setDashboardOpen] = useState(false),
    [launchStats, setLaunchStats] = useState<LaunchStats>(() => loadLaunchStats()),
    [welcomeNowMs, setWelcomeNowMs] = useState(() => Date.now());
  const shortTargetButton = useRef<HTMLButtonElement>(null);
  const launchStatsRef = useRef(launchStats);
  launchStatsRef.current = launchStats;
  const lastLaunchWriteSyncRef = useRef(0);
  const makingQueueRef = useRef<MakingEvent[]>([]),
    makingLastTextRef = useRef<Record<string, string>>({}),
    makingSnapshottedRef = useRef(new Set<string>()),
    makingEditCountRef = useRef<Record<string, number>>({}),
    makingPendingEditRef = useRef<{
      nodeId: string;
      nodeTitle: string;
      nodeKind: string;
      timer?: number;
    } | null>(null),
    makingLastViewSigRef = useRef(""),
    makingSessionStartRef = useRef(Date.now());
  const [crunchModal, setCrunchModal] = useState<{
      open: boolean;
      tab: "crunch" | "x" | "gdrive";
    }>({ open: false, tab: "crunch" }),
    [crunchConfig, setCrunchConfig] = useState<CrunchAutomationSettings>(
      defaultCrunchSettings,
    ),
    [sprintState, setSprintState] = useState<SprintState>(defaultSprintState),
    [crunchNowMs, setCrunchNowMs] = useState(() => Date.now()),
    [crunchNagToast, setCrunchNagToast] = useState<{
      title: string;
      body: string;
      severity: "info" | "warn" | "danger";
      personaLabel: string;
      trigger: PressureTrigger;
    } | null>(null),
    [gdriveSyncState, setGdriveSyncState] = useState<{
      status: "idle" | "syncing" | "ok" | "error";
      message?: string;
      lastSyncedAt?: number;
    }>({ status: "idle" });
  const crunchConfigRef = useRef(crunchConfig),
    sprintStateRef = useRef(sprintState),
    crunchLastKeystrokeRef = useRef(Date.now()),
    crunchSessionCharsRef = useRef(0),
    crunchPrevNodeCharsRef = useRef<Record<string, number>>({}),
    crunchSamplesRef = useRef<CharSample[]>([]),
    crunchLastMilestoneRef = useRef(0),
    crunchLastIntervalPostRef = useRef(Date.now()),
    crunchLastGdriveSyncRef = useRef(Date.now()),
    crunchLastNagAtRef = useRef(0),
    crunchLastNagLevelRef = useRef(""),
    crunchSprintFlagsRef = useRef({ halfway: false, finalMin: false }),
    crunchDeadlineWarnedRef = useRef<{
      soon: boolean;
      overdue: boolean;
      clearedDate: string | null;
    }>({ soon: false, overdue: false, clearedDate: null }),
    crunchAutoSyncTimerRef = useRef<number | null>(null);
  crunchConfigRef.current = crunchConfig;
  sprintStateRef.current = sprintState;
  const [form, setForm] = useState<any>({}),
    [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [snippets, setSnippets] = useState<Snippets>({}),
    [snippetJSON, setSnippetJSON] = useState("{}"),
    [presets, setPresets] = useState<any[]>([]),
    [preset, setPreset] = useState<any>(defaultPreset),
    [format, setFormat] = useState("pdf"),
    [selected, setSelected] = useState<string[]>([]),
    [selectionOrder, setSelectionOrder] = useState(false),
    [exportRange, setExportRange] = useState(false),
    [jobs, setJobs] = useState<any[]>([]),
    [pdfUrl, setPdfUrl] = useState("");
  const selectedIds = useMemo(() => new Set(selected), [selected]);
  const [snippetDraft, setSnippetDraft] = useState<SnippetDraft | null>(null);
  const [snippetEditorOpen, setSnippetEditorOpen] = useState(false),
    [snippetBusy, setSnippetBusy] = useState(false),
    [snippetError, setSnippetError] = useState("");
  const snippetDraftRef = useRef<SnippetDraft | null>(null),
    snippetJSONRef = useRef("{}");
  const snippetSnapshot = useRef({
    pid: "",
    data: {} as Snippets,
    revision: "",
    json: "{}",
  });
  const snippetSaving = useRef<Promise<boolean> | null>(null);
  const [pluginSettings, setPluginSettings] = useState<Record<string, any>>({}),
    [pluginEvents, setPluginEvents] = useState<any[]>([]);
  const [plugins, setPlugins] = useState<any[]>([]),
    [enabled, setEnabled] = useState<string[]>([]),
    [pluginResults, setPluginResults] = useState<Record<string, any>>({});
  const enabledIds = useMemo(() => new Set(enabled), [enabled]);
  const [aiPrompt, setAiPrompt] = useState(""),
    [aiMode, setAiMode] = useState("proofread"),
    [provider, setProvider] = useState<AIProvider>("mock"),
    [model, setModel] = useState("mock"),
    [reasoningEffort, setReasoningEffort] = useState<ReasoningEffort>("default"),
    [endpoint, setEndpoint] = useState("http://127.0.0.1:11434/v1"),
    [aiBusy, setAiBusy] = useState(false),
    [chat, setChat] = useState<any[]>([]),
    [aiScope, setAiScope] = useState<string[]>([]),
    [proposals, setProposals] = useState<any[]>([]),
    [sessionId, setSessionId] = useState(crypto.randomUUID()),
    [sessions, setSessions] = useState<any[]>([]),
    [sessionsMore, setSessionsMore] = useState(false),
    [chatVisible, setChatVisible] = useState(80),
    [careAnalysis, setCareAnalysis] = useState<CareAIState | null>(null);
  const [aiConfigOpen, setAiConfigOpen] = useState(false);
  useEffect(() => {
    if (provider !== "mock" && !model) setAiConfigOpen(true);
  }, [provider, model]);
  const aiModels = useRef(defaultAIConnection().models);
  aiModels.current[provider] = model;
  const [uiCustomizationDraft, setUICustomizationDraft] = useState(createUICustomizationDraft);
  const activeApiProfile =
    apiProfilesState.profiles.find((p) => p.id === apiProfilesState.activeId) ||
    apiProfilesState.profiles[0];
  function changeProvider(next: AIProvider) {
    aiModels.current[provider] = model;
    setProvider(next);
    setModel(
      next === "custom_api" && activeApiProfile
        ? activeApiProfile.model
        : aiModels.current[next],
    );
  }
  function providerSummaryLabel() {
    if (provider === "mock") return "デモ（外部送信なし）";
    if (provider === "local") return `${endpoint} · ${model}`;
    if (provider === "chatgpt") return `ChatGPTプラン · ${model}`;
    if (provider === "custom_api") {
      return activeApiProfile
        ? `DSH互換API: ${activeApiProfile.name} (${activeApiProfile.model})`
        : "DSH互換API（プロファイル未設定）";
    }
    return `OpenAI API · ${model}`;
  }
  const [applyingProposal, setApplyingProposal] = useState<string | null>(null);
  const [aiProgress, setAiProgress] = useState<PiProgress>();
  const [aiTaskId, setAiTaskId] = useState<string>(),
    [aiQuestion, setAiQuestion] = useState<any>(),
    [authorAnswer, setAuthorAnswer] = useState(""),
    [aiFindings, setAiFindings] = useState<any[]>([]),
    [aiCoverage, setAiCoverage] = useState<any[]>([]),
    [steering, setSteering] = useState("");
  const [aiMap, setAiMap] = useState<any>();
  const [review, setReview] = useState<any>();
  const reviewBusy = useRef(false),
    liveProject = useRef(pid);
  liveProject.current = pid;
  useEffect(() => {
    if (browserOpen) setBrowserMounted(true);
  }, [browserOpen]);
  useEffect(() => {
    setReview(undefined);
    reviewBusy.current = false;
    setContinuousIds(undefined);
  }, [pid]);
  const [sessionQuery, setSessionQuery] = useState(""),
    [sessionMode, setSessionMode] = useState("all");
  const aiRun = useRef<string | null>(null),
    aiSession = useRef(sessionId);
  aiSession.current = sessionId;
  useEffect(() => {
    aiRun.current = null;
    setAiTaskId(undefined);
    setAiQuestion(undefined);
    setAiFindings([]);
    setAiCoverage([]);
    setAiMap(undefined);
    setChatVisible(80);
    setAiProgress(undefined);
  }, [sessionId]);
  const editorRefs = useRef<Record<string, EditorEngine>>({}),
    composing = useRef(false),
    locks = useRef(new Set<string>()),
    saves = useRef(new Map<string, Promise<void>>()),
    saveAttempts = useRef(
      new Map<
        string,
        {
          doc: Doc;
          operationId: string;
          annotations: ReturnType<AnnotationController["capture"]>;
        }
      >(),
    ),
    checks = useRef(new Set<string>()),
    checkErrors = useRef(new Map<string, string>()),
    lastInputAt = useRef(0),
    jump = useRef<
      Record<string, { projectId: string; nodeId: string; line: number }>
    >({}),
    pendingEditorFocus = useRef("");
  function enginesFor(id: string, projectId = docsRef.current[id]?.pid) {
    return Object.values(editorRefs.current).filter(
      (engine) =>
        engine.path === `/${id}.md` &&
        (!projectId || engine.projectId === projectId),
    );
  }
  const [annotationController] = useState(
    () =>
      new AnnotationController(
        api,
        (id) => docsRef.current[id],
        () => Object.values(editorRefs.current),
        {
          capture: captureDocumentAnnotations,
          adopt: adoptDocumentAnnotationBaseline,
        },
      ),
  );
  const [documentLoader] = useState(
    () =>
      new DocumentLoader<Doc>(
        (id) => docsRef.current[id],
        async (projectId, id) => ({
          ...(await api.call("document.read", {
            project_id: projectId,
            node_id: id,
          })),
          id,
          pid: projectId,
          dirty: false,
          saving: false,
        }),
        (id, document) => updateDocs((prev) => ({ ...prev, [id]: document })),
      ),
  );
  useEffect(
    () =>
      api.onEvent(({ event, data }: any) => {
        if (event === "annotations.changed")
          void annotationController.changed(data.project_id).catch(report);
      }),
    [annotationController],
  );
  useEffect(
    () =>
      api.onEvent(({ event, data }: any) => {
        if (event === "speech.range") {
          if (data.source?.kind === "milestone") return;
          const d = docsRef.current[data.node_id];
          if (
            d &&
            !d.dirty &&
            d.pid === data.project_id &&
            d.revision === data.revision
          )
            for (const engine of enginesFor(data.node_id))
              engine.highlightRange(data.start, data.end);
        }
        if (event === "speech.state" && !data.playing)
          for (const engine of Object.values(editorRefs.current))
            engine.clearHighlight();
      }),
    [],
  );
  useDialogFocus(
    memoryState?.locked && !composing.current
      ? "memory"
      : helpRequest
        ? `feature-help:${helpReady ? "ready" : "loading"}`
        : modal
          ? `modal:${modal.type}`
          : palette
            ? `palette:${palette}`
            : snippetEditorOpen
              ? "snippet"
              : crunchModal.open
                ? "crunch-studio"
                : chimeraModalOpen
                  ? "chimera-studio"
                  : hierarchyModalOpen
                    ? "hierarchy-organizer"
                    : makingStudio.open
                      ? "making-studio"
                      : harnessModal.open
                        ? "ai-harness"
                        : forkStudio.open
                          ? "fork-studio"
                          : "",
    !!memoryState?.locked && composing.current,
  );
  const careContext = useRef({ tabs, pdfUrl, ready, aiBusy });
  careContext.current = { tabs, pdfUrl, ready, aiBusy };
  function collectCare(
    repair: boolean,
    clearCache: boolean,
    emergency = false,
  ): RendererHealth {
    const context = careContext.current;
    let planning = planningRef.current?.stats();
    const open = new Set(context.tabs);
    const documents = Object.values(docsRef.current);
    // Dirty buffers outside the tab list are protected as well.
    const protectedDocuments = documents.filter(
      (d) => open.has(d.id) || d.dirty || d.saving || locks.current.has(d.id),
    );
    const uris = new Set(
      protectedDocuments.map((d) => `novel://${d.pid}/${d.id}.md`),
    );
    const orphaned = documents.filter(
      (d) =>
        !open.has(d.id) && !d.dirty && !d.saving && !locks.current.has(d.id),
    );
    const busy =
      !!planning?.saving ||
      !!snippetSaving.current ||
      locks.current.size > 0 ||
      (!emergency &&
        (context.aiBusy || Date.now() - lastInputAt.current < 1500));
    let cleaned = 0,
      cacheCleared = false;
    if (repair && context.ready && !busy && !composing.current) {
      cleaned = releaseClosedDocumentModels(uris);
      if (orphaned.length) {
        updateDocs((prev) => {
          const next = { ...prev };
          for (const d of orphaned) {
            delete next[d.id];
            checkErrors.current.delete(d.id);
          }
          return next;
        });
        cleaned += orphaned.length;
      }
      if (clearCache) {
        cleaned +=
          planningRef.current?.releaseUnused(
            emergency && memoryLocked.current,
          ) || 0;
        if (emergency && memoryLocked.current) {
          setPdfUrl("");
          setPreview(false);
          setHits([]);
          setPluginResults({});
        }
        api.clearUnusedCache();
        cacheCleared = true;
      }
      setLogs((prev) => prev.slice(0, 100));
      setPluginEvents((prev) => prev.slice(0, 50));
      planning = planningRef.current?.stats();
    }
    let previewId = "";
    try {
      previewId = new URL(context.pdfUrl).hostname;
    } catch {}
    return {
      ready: context.ready,
      busy,
      composing: composing.current,
      openDocuments: protectedDocuments.length,
      unsavedDocuments:
        documents.filter((d) => d.dirty || d.saving).length +
        (planning?.dirty || 0) +
        Number(snippetChangesPending()),
      failedSaves: documents.filter((d) => d.saveError).length,
      conflicts: documents.filter((d) => d.conflict).length,
      ...documentResourceStats(uris),
      orphanedDocuments:
        repair && !busy && !composing.current && context.ready
          ? 0
          : orphaned.length,
      previewId,
      cleaned,
      cacheCleared,
      documentBufferBytes:
        [...recoveryOwned.current].reduce(
          (sum, [id, record]) =>
            sum +
            (record.content === docsRef.current[id]?.content
              ? 0
              : record.content.length * 2),
          0,
        ) +
        (planning?.bytes || 0) +
        (snippetChangesPending()
          ? snippetJSONRef.current.length * 2 +
            (snippetDraftRef.current?.body.length || 0) * 2
          : 0) +
        documents.reduce((sum, d) => sum + d.content.length * 2, 0),
      resourceCacheBytes: api.resourceCacheBytes(),
      rendererJSHeapBytes: (performance as any).memory?.usedJSHeapSize,
    };
  }
  useEffect(() => {
    const send = (input = false) => {
      const health = collectCare(false, false);
      void api
        .system("hardware.activity", {
          ready: health.ready,
          busy: health.busy,
          composing: health.composing,
          dirty: health.unsavedDocuments > 0,
          input_recent: input,
        })
        .catch(() => {});
    };
    const input = (e: Event) => {
      if (
        e.target instanceof Element &&
        !e.target.closest('[aria-label="端末に合わせた調整"]')
      )
        send(true);
    };
    const timer = setInterval(() => {
      send();
      void rendererReclamationMetrics.flush((packet) =>
        api.system("resources.reclamation.report", packet as object),
      );
      void savedCacheMaintenance.tick(() => {
        const health = collectCare(false, false);
        return (
          automaticCacheMaintenance.current &&
          health.ready &&
          !health.busy &&
          !health.composing &&
          health.unsavedDocuments === 0 &&
          health.failedSaves === 0 &&
          health.conflicts === 0 &&
          !memoryLocked.current
        );
      });
    }, 1000);
    document.addEventListener("input", input, true);
    document.addEventListener("compositionstart", input, true);
    document.addEventListener("keydown", input, true);
    document.addEventListener("pointerdown", input, true);
    return () => {
      clearInterval(timer);
      document.removeEventListener("input", input, true);
      document.removeEventListener("compositionstart", input, true);
      document.removeEventListener("keydown", input, true);
      document.removeEventListener("pointerdown", input, true);
    };
  }, []);
  const settings = () => ({
    aiConnection: normalizeAIConnection({ provider, models: { ...aiModels.current, [provider]: model }, endpoint }),
    reasoningEffort,
    workflow,
    workflowProfiles: { ...workflowProfiles, [workflow]: captureLayout() },
    ui,
    features,
    panel,
    sidebar,
    bottom,
    aiVisible,
    theme,
    fontSize,
    wrap,
    lineNumbers,
    markdownTools,
    focusMode,
    deskFocus,
    shortStoryMode,
    shortStoryTargetChars,
    sidebarWidth,
    assistantWidth,
    workspaceUI,
    keybindings,
    split,
    active_project: pid,
    tabs: tabs
      .filter((id) => docsRef.current[id])
      .map((id) => ({ id, project_id: docsRef.current[id].pid })),
    active,
    secondary,
    reference,
    plugin_settings: pluginSettings,
  });
  const settingsSnapshot = useRef(settings);
  settingsSnapshot.current = settings;
  const settingsAutosaveRef = useRef<SettingsAutosave<ReturnType<typeof settings>> | null>(null);
  if (!settingsAutosaveRef.current)
    settingsAutosaveRef.current = new SettingsAutosave(
      () => settingsSnapshot.current(),
      (value) => api.call("settings.set", value),
      report,
    );
  const settingsAutosave = settingsAutosaveRef.current;
  const workspaceChanging = useRef(false);
  async function closeWorkbench() {
    // Failed startup must never replace unreadable settings with defaults.
    if (journalContext.current.ready && !journalContext.current.coreDown && !workspaceChanging.current)
      await settingsAutosave.flush();
    await api.system("close");
  }
  function captureLayout(): WorkbenchLayout {
    return {
      reviewOpen,
      planningDocked,
      panel,
      referenceVisible,
      sidebar,
      bottom,
      aiVisible,
      split,
      preview,
      writingOpen,
      focusMode,
      deskFocus,
      sidebarWidth,
      assistantWidth,
      ui,
    };
  }
  function applyLayout(layout: WorkbenchLayout, enabled = featureRef.current) {
    setReviewOpen(layout.reviewOpen && enabled.writing);
    setPlanningDocked(layout.planningDocked && enabled.planning);
    setReferenceVisible(layout.referenceVisible);
    setPanel(
      ["snippets", "export", "research"].includes(layout.panel) &&
        !enabled[layout.panel as Feature]
        ? "explorer"
        : (layout.panel as Panel),
    );
    setSidebar(layout.sidebar);
    setBottom(layout.bottom);
    setAiVisible(layout.aiVisible && enabled.ai);
    setSplit(layout.split && enabled.split);
    setPreview(layout.preview && enabled.preview);
    setWritingOpen(layout.writingOpen && enabled.writing);
    setFocusMode(layout.focusMode);
    setDeskFocus(layout.deskFocus);
    setSidebarWidth(layout.sidebarWidth);
    setAssistantWidth(layout.assistantWidth);
    setUI(normalizeUI(layout.ui));
  }
  function chooseWorkflow(id: string) {
    if (
      id === workflow ||
      !Object.hasOwn(workflowLabels, id) ||
      !ready ||
      composing.current ||
      memoryLocked.current
    )
      return;
    const currentLayout = captureLayout();
    setWorkflowProfiles((old) => ({ ...old, [workflow]: currentLayout }));
    const defaults: Record<string, Partial<WorkbenchLayout>> = {
      manual: {},
      draft: {
        reviewOpen: false,
        planningDocked: false,
        panel: "explorer",
        referenceVisible: false,
        sidebar: false,
        bottom: false,
        aiVisible: false,
        split: false,
        preview: false,
        writingOpen: false,
        focusMode: false,
        deskFocus: false,
      },
      reference: {
        reviewOpen: false,
        planningDocked: false,
        panel: "research",
        referenceVisible: true,
        sidebar: true,
        bottom: false,
        aiVisible: false,
        split: false,
        preview: false,
        writingOpen: false,
        focusMode: false,
        deskFocus: false,
      },
      revision: {
        reviewOpen: true,
        planningDocked: false,
        panel: "explorer",
        referenceVisible: false,
        sidebar: false,
        bottom: false,
        aiVisible: false,
        split: false,
        preview: false,
        writingOpen: false,
        focusMode: false,
        deskFocus: false,
      },
    };
    applyLayout(workflowProfiles[id] || { ...currentLayout, ...defaults[id] });
    setWorkflow(id);
    if (id !== "manual") {
      setPlanningOpen(false);
      setContinuousOpen(false);
      setBrowserOpen(false);
    }
  }
  function updateDocs(fn: (d: Record<string, Doc>) => Record<string, Doc>) {
    const next = fn(docsRef.current);
    // Inspection follows authoritative editor buffers, before React commits.
    // Saving flags/revisions do not change the text being inspected.
    if (
      Object.keys(next).some(
        (id) =>
          next[id].content !== docsRef.current[id]?.content ||
          next[id].pid !== docsRef.current[id]?.pid,
      ) ||
      Object.keys(docsRef.current).some((id) => !next[id])
    )
      inspectionSourceVersion.current++;
    docsRef.current = next;
    setDocs(next);
  }
  function report(e: any) {
    const m = describeError(e).message;
    setMessageText(m);
    setMessageIsError(true);
    setLogs((l) =>
      [new Date().toLocaleTimeString() + " " + m, ...l].slice(0, 100),
    );
  }
  function setMessage(value: string) {
    setMessageText(value);
    setMessageIsError(false);
  }
  useEffect(() => {
    if (!message || messageIsError) return;
    const timer = setTimeout(() => setMessageText(""), 8000);
    return () => clearTimeout(timer);
  }, [message, messageIsError]);
  async function safe(fn: () => Promise<any>) {
    try {
      return await fn();
    } catch (e) {
      report(e);
    }
  }
  async function refresh(project = pid) {
    if (project) {
      const s = await api.call("project.structure", { project_id: project });
      setNodes(s.nodes);
    }
  }
  useEffect(() => {
    let live = true,
      generation = 0;
    const dispose = api.onEvent(({ event, data }: any) => {
      if (
        event !== "project.changed" ||
        data.project_id !== liveProject.current
      )
        return;
      if (projectChangeInFlight.current) return;
      const token = ++generation,
        projectId = data.project_id;
      void api
        .call("project.structure", { project_id: projectId })
        .then((s) => {
          if (live && token === generation && liveProject.current === projectId)
            setNodes(s.nodes);
        })
        .catch((e) => {
          if (live && liveProject.current === projectId) report(e.message);
        });
    });
    return () => {
      live = false;
      dispose();
    };
  }, [workspace]);
  function changeSnippetDraft(d: SnippetDraft | null) {
    snippetDraftRef.current = d;
    setSnippetDraft(d);
    setSnippetError("");
  }
  function changeSnippetJSON(value: string) {
    snippetJSONRef.current = value;
    setSnippetJSON(value);
  }
  function applySnippets(
    projectId: string,
    value: { data: Snippets; revision: string },
    preserveJSON = false,
  ) {
    const json = JSON.stringify(value.data, null, 2);
    snippetSnapshot.current = {
      pid: projectId,
      data: value.data,
      revision: value.revision,
      json,
    };
    setSnippets(value.data);
    if (!preserveJSON) changeSnippetJSON(json);
  }
  function snippetChangesPending() {
    return (
      !!snippetDraftRef.current?.changed ||
      snippetJSONRef.current !== snippetSnapshot.current.json
    );
  }
  function editSnippet(name: string | null, s?: Snippet, suggestedName = "") {
    if (composing.current || memoryLocked.current) return;
    if (snippetSnapshot.current.pid !== pid) {
      report("作品の定義を読み込み中です");
      return;
    }
    if (snippetDraftRef.current?.changed) {
      setSnippetEditorOpen(true);
      setSnippetError(
        "編集中の入力を保存するか破棄してから、別の定義を開いてください",
      );
      return;
    }
    changeSnippetDraft({
      original: name,
      name: name || suggestedName,
      prefix: s
        ? Array.isArray(s.prefix)
          ? s.prefix.join("\n")
          : s.prefix
        : "",
      body: s ? snippetBody(s) : "",
      description: s?.description || "",
      favorite: !!s?.favorite,
      changed: !name,
    });
    setSnippetEditorOpen(true);
  }
  function snippetFromSelection() {
    if (composing.current || memoryLocked.current) return;
    if (snippetSnapshot.current.pid !== pid) {
      report("作品の定義を読み込み中です");
      return;
    }
    const selected = editorRefs.current[focusPane]?.selection();
    if (!selected) {
      report("登録する文章を原稿で選択してください");
      return;
    }
    if (
      selected.text.length > 32_000 ||
      new TextEncoder().encode(selected.text).length > 32_000
    ) {
      report("選択文は32KB以内にしてください");
      return;
    }
    const body = escapeSnippetText(selected.text);
    if (new TextEncoder().encode(body).length > 32_000) {
      report("選択文は32KB以内にしてください");
      return;
    }
    if (snippetDraftRef.current?.changed) {
      setSnippetEditorOpen(true);
      setSnippetError("編集中の入力を先に保存するか破棄してください");
      return;
    }
    changeSnippetDraft({
      original: null,
      name: "",
      prefix: "",
      body,
      description: "選択した文章から作成",
      favorite: false,
      changed: true,
    });
    setSnippetEditorOpen(true);
  }
  function insertWritingSnippet(name: string, s: Snippet) {
    if (composing.current || memoryLocked.current) return;
    const engine = editorRefs.current[focusPane];
    if (!engine) {
      report("挿入先の原稿を開いてください");
      return;
    }
    engine.insertSnippet(snippetBody(s));
    engine.focus();
    setMessage(`「${name}」を挿入しました。Tabで次の入力位置へ移動できます。`);
  }
  function formatWriting(before: string, after: string) {
    if (composing.current || memoryLocked.current) return;
    const engine = editorRefs.current[focusPane];
    if (!engine) {
      report("書式を付ける原稿を開いてください");
      return;
    }
    engine.surroundSelection(before, after);
  }
  function toolbarAction(id: string) {
    if (
      composing.current ||
      memoryLocked.current ||
      !ready ||
      coreDown ||
      !commandEnabled(id, featureRef.current)
    )
      return;
    const engine = editorRefs.current[focusPane];
    switch (id) {
      case "snippet":
        setPalette("snippet");
        setPaletteQuery("");
        break;
      case "selectionSnippet":
        snippetFromSelection();
        break;
      case "bold":
        formatWriting("**", "**");
        break;
      case "italic":
        formatWriting("*", "*");
        break;
      case "dialogue":
        formatWriting("「", "」");
        break;
      case "link":
        insertWritingSnippet("内部リンク", {
          prefix: "link",
          body: "[${TM_SELECTED_TEXT:リンク名}](novel:${1:文書ID})${0}",
        });
        break;
      case "ruby": {
        const selected = engine?.selection();
        if (!selected?.text || /[\r\n｜|《》]/u.test(selected.text)) {
          report(
            "ルビを付ける本文を選択してください。改行や既存のルビ記号は含められません。",
          );
          return;
        }
        setForm({ reading: "" });
        setModal({
          type: "ruby",
          pane: focusPane,
          id: current.id,
          pid: current.pid,
          source: current.content,
          selected,
        });
        break;
      }
      case "bouten": {
        const selected = engine?.selection();
        if (selected?.text && /[\r\n《》]/u.test(selected.text)) {
          report("傍点は1行以内で、既存の傍点記号を含めずに選択してください。");
          return;
        }
        formatWriting("《《", "》》");
        break;
      }
      case "annotation":
        setDeskView({ key: Date.now(), tab: "annotations" });
        setReviewOpen(false);
        setWritingOpen(true);
        setContinuousOpen(false);
        setBrowserOpen(false);
        break;
      case "consult": {
        const selected = engine?.selection();
        if (!selected?.text) {
          report("相談する本文を選択してください");
          return;
        }
        setAiVisible(true);
        setAiPrompt(
          `次の選択範囲について相談します。送信前に読取対象を確認してください。\n\n${selected.text.slice(0, 8000)}`,
        );
        break;
      }
    }
  }
  function showQuickReference(
    targetId?: string,
    pane = focusPane,
    keyboard = true,
    initialQuery = "",
  ) {
    if (
      !featureRef.current.research ||
      composing.current ||
      memoryLocked.current
    )
      return;
    const editor = editorRefs.current[pane] || editorRefs.current.main,
      location = editor?.location();
    if (!editor || !location) return;
    const underCursor = editor.referenceAtCursor();
    const target = targetId || underCursor?.targetId;
    if (
      quickReference?.projectId === editor.projectId &&
      quickReference.targetId === target &&
      !initialQuery &&
      !keyboard
    )
      return;
    setQuickReference({
      projectId: editor.projectId,
      targetId: target,
      query: target ? "" : initialQuery || underCursor?.query || "",
      keyboard,
      pane,
      origin: {
        projectId: editor.projectId,
        nodeId: editor.path.slice(1, -3),
        location,
      },
    });
  }
  function closeQuickReference() {
    const origin = quickReference;
    setQuickReference(undefined);
    if (!origin) return;
    const editor = editorRefs.current[origin.pane];
    if (
      editor?.projectId === origin.origin.projectId &&
      editor.path === `/${origin.origin.nodeId}.md` &&
      origin.origin.location
    ) {
      editor.restoreLocation(origin.origin.location);
      editor.focus();
    }
  }
  async function reloadSnippets() {
    if (snippetSaving.current) return;
    if (snippetJSONRef.current !== snippetSnapshot.current.json)
      throw new Error(
        "JSONの未保存入力を保存か破棄してから最新版を読み込んでください。フォームの入力は保持します。",
      );
    const context = snippetSnapshot.current;
    const value = await api.call("snippets.read", { project_id: context.pid });
    if (context === snippetSnapshot.current) applySnippets(context.pid, value);
    setSnippetError("");
    setMessage(
      "最新版の定義を読み込みました。フォームの入力は保持しています。",
    );
  }
  function saveSnippetChanges(
    operation?: (data: Snippets) => Snippets,
  ): Promise<boolean> {
    if (snippetSaving.current) return snippetSaving.current;
    if (composing.current || memoryLocked.current)
      return Promise.resolve(!snippetChangesPending());
    const draft = snippetDraftRef.current,
      raw = snippetJSONRef.current,
      context = snippetSnapshot.current;
    const jsonDirty = raw !== context.json;
    if (!operation && !draft?.changed && !jsonDirty)
      return Promise.resolve(true);
    const task = (async () => {
      try {
        if (!context.revision)
          throw new Error(
            "定義を読み込めていません。最新版を読み込んでから保存してください",
          );
        if (operation && (jsonDirty || draft?.changed))
          throw new Error(
            "編集中の定義を保存か破棄してから、この操作を行ってください",
          );
        if (jsonDirty && draft?.changed)
          throw new Error(
            "フォームとJSONが両方未保存です。片方の入力を破棄してから保存してください",
          );
        let data: Snippets = { ...context.data };
        if (jsonDirty) {
          try {
            data = JSON.parse(raw);
          } catch {
            throw new Error(
              "SCHEMA: JSONの形式を確認してください。入力は保持しています。",
            );
          }
        }
        if (operation) data = operation(data);
        if (draft?.changed && !operation) {
          if (draft.name !== draft.original && Object.hasOwn(data, draft.name))
            throw new Error("同じスニペット名が使われています");
          const old = draft.original ? data[draft.original] : undefined;
          const prefixes = draft.prefix.split(/\r?\n/);
          const value: Snippet = {
            ...old,
            prefix: prefixes.length === 1 ? prefixes[0] : prefixes,
            body:
              old && snippetBody(old) === draft.body ? old.body : draft.body,
            description: draft.description,
            favorite: draft.favorite,
          };
          if (draft.original && draft.original !== draft.name)
            delete data[draft.original];
          Object.defineProperty(data, draft.name, {
            value,
            enumerable: true,
            configurable: true,
            writable: true,
          });
        }
        validateSnippets(data);
        setSnippetBusy(true);
        const result = await api.call("snippets.write", {
          project_id: context.pid,
          revision: context.revision,
          data,
        });
        applySnippets(context.pid, result, snippetJSONRef.current !== raw);
        if (draft?.changed && snippetDraftRef.current === draft) {
          changeSnippetDraft(null);
          setSnippetEditorOpen(false);
        }
        setSnippetError("");
        setMessage("スニペットを保存しました");
        return true;
      } catch (error) {
        const message = describeError(error).message;
        setSnippetError(message);
        report(error);
        return false;
      } finally {
        setSnippetBusy(false);
      }
    })();
    snippetSaving.current = task;
    void task.finally(() => {
      if (snippetSaving.current === task) snippetSaving.current = null;
    });
    return task;
  }
  async function switchProject(id: string) {
    if (pid && pid !== id) {
      await flushMakingQueue(pid);
    }
    setQuickReference(undefined);
    setMemoryTaskTarget(undefined);
    if (
      id !== snippetSnapshot.current.pid &&
      snippetChangesPending() &&
      !(await saveSnippetChanges())
    )
      throw new Error(
        "スニペットの未保存入力を解決してから作品を切り替えてください",
      );
    if (
      id !== pid &&
      planningRef.current?.dirty() &&
      !(await planningRef.current.save())
    )
      throw new Error(
        "構成ボードの未保存入力を解決してから作品を切り替えてください",
      );
    await api.system("ai.stop");
    await api.system("speech.stop");
    await api.system("research.task_sources.clear");
    await api.system("plugins.project.reset");
    setEnabled([]);
    setPluginResults({});
    setAiBusy(false);
    setChat([]);
    setProposals([]);
    setSessionId(crypto.randomUUID());
    setPid(id);
    annotationController.clear();
    setBrowserMounted(false);
    setBrowserAddress(undefined);
    setSelected([]);
    setAiScope([]);
    setPdfUrl("");
    await refresh(id);
    const [sn, pr, se] = await Promise.all([
      api.call("snippets.read", { project_id: id }).catch((error) => {
        report(error);
        return { data: {}, revision: "" };
      }),
      api.call("presets.get", { project_id: id }),
      api.call("session.list", { project_id: id }),
    ]);
    applySnippets(id, sn);
    changeSnippetDraft(null);
    setSnippetEditorOpen(false);
    setPresets(pr);
    setPreset(pr[0] || defaultPreset);
    setSessions(se);
    setSessionsMore(se.length === 50);
    setJobs(await api.call("export.list", { project_id: id }));
    makingLastTextRef.current = {};
    makingSnapshottedRef.current.clear();
    makingEditCountRef.current = {};
    makingLastViewSigRef.current = "";
    makingSessionStartRef.current = Date.now();
    setLaunchStats((prev) => {
      const next = recordProjectOpen(prev, id, Date.now());
      saveLaunchStats(next);
      return next;
    });
    enqueueMaking({
      projectId: id,
      kind: "session_start",
      area: shortStoryMode ? "short_story" : "manuscript",
      label: "執筆セッションを開始",
      tabName: shortStoryMode ? "短編モード" : "ワークスペース",
    });
  }
  async function initialize() {
    const hardware = await api.system("hardware.status");
    rendererReclamationMetrics.reset(hardware.metrics_epoch);
    setHardwareSettings(hardware.settings);
    automaticCacheMaintenance.current =
      hardware.profile.enabled && hardware.mode === "normal";
    setCareState(await api.system("self-care.status"));
    setCareAnalysis(await api.system("self-care.ai-status"));
    applyMemoryState(await api.system("memory.status"));
    void api
      .system("harness.get")
      .then((hs) => {
        if (hs) setHarnessState(hs);
      })
      .catch(() => {});
    const [ps, rawSettings, info, pls, apList] = await Promise.all([
      api.call("workspace.list"),
      api.call("settings.get"),
      api.system("workspace.info"),
      api.system("plugins.list"),
      api.system("api_profile.list").catch(() => null),
    ]);
    if (apList) setApiProfilesState(apList);
    const s = normalizeWorkbenchSettings(rawSettings);
    setWorkflow(s.workflow || "manual");
    setWorkflowProfiles(s.workflowProfiles || {});
    const savedLayout = s.workflowProfiles?.[s.workflow];
    if (savedLayout) {
      setReviewOpen(
        !!savedLayout.reviewOpen && normalizeFeatures(s.features).writing,
      );
      setPlanningDocked(
        !!savedLayout.planningDocked && normalizeFeatures(s.features).planning,
      );
      setWritingOpen(
        savedLayout.writingOpen && normalizeFeatures(s.features).writing,
      );
      setPreview(savedLayout.preview && normalizeFeatures(s.features).preview);
      setReferenceVisible(savedLayout.referenceVisible);
    }
    setUI(normalizeUI(s.ui));
    if (rawSettings?.workspaceUI !== undefined)
      setWorkspaceUI(normalizeWorkspaceUI(rawSettings.workspaceUI));
    const connection = normalizeAIConnection(s.aiConnection);
    aiModels.current = connection.models;
    const readyDshProfile =
      apList?.profiles?.find((pr: any) => pr.id === apList.activeId && pr.hasKey) ||
      apList?.profiles?.find((pr: any) => pr.hasKey);
    if (connection.provider === "mock" && readyDshProfile) {
      setProvider("custom_api");
      setModel(readyDshProfile.model);
      aiModels.current.custom_api = readyDshProfile.model;
    } else {
      setProvider(connection.provider);
      setModel(
        connection.provider === "custom_api" && readyDshProfile
          ? readyDshProfile.model
          : connection.models[connection.provider],
      );
    }
    setEndpoint(connection.endpoint);
    setReasoningEffort(normalizeReasoningEffort(s.reasoningEffort));
    setFeatures(normalizeFeatures(s.features));
    await loadRecoveries().catch(report);
    setProjects(ps);
    if (workspace !== info.root) setUICustomizationDraft(createUICustomizationDraft());
    setWorkspace(info.root);
    setPlugins(pls);
    setPluginSettings(s.plugin_settings || {});
    const diagnostics = await api.call("diagnostics.list");
    setLogs(
      diagnostics
        .map(
          (l: any) =>
            `${new Date(l.timestamp).toLocaleTimeString()} ${l.operation}: ${l.code}`,
        )
        .reverse(),
    );
    for (const [k, setter] of Object.entries({
      panel: setPanel,
      sidebar: setSidebar,
      bottom: setBottom,
      aiVisible: setAiVisible,
      theme: setTheme,
      fontSize: setFontSize,
      wrap: setWrap,
      lineNumbers: setLineNumbers,
      markdownTools: setMarkdownTools,
      focusMode: setFocusMode,
      deskFocus: setDeskFocus,
      shortStoryMode: setShortStoryMode,
      shortStoryTargetChars: (value: unknown) => {
        if (typeof value === "number" && Number.isFinite(value)) {
          setShortStoryTargetChars(value);
        }
      },
      sidebarWidth: (value: unknown) =>
        setSidebarWidth(clampPanelWidth(value, 275)),
      assistantWidth: (value: unknown) =>
        setAssistantWidth(clampPanelWidth(value, 310)),
      keybindings: setKeybindings,
      split: setSplit,
    }) as [string, any][]) {
      if (s[k] !== undefined)
        setter(k === "keybindings" ? { ...keyDefaults, ...s[k] } : s[k]);
    }
    const id = ps.some((p: any) => p.id === s.active_project)
      ? s.active_project
      : ps[0]?.id;
    if (id) {
      await switchProject(id);
      if (Array.isArray(s.tabs)) {
        const restored: string[] = [];
        for (const entry of s.tabs) {
          const tab = typeof entry === "string" ? entry : entry.id;
          const project = typeof entry === "string" ? id : entry.project_id;
          if (!ps.some((p: any) => p.id === project)) continue;
          try {
            const d = await api.call("document.read", {
              project_id: project,
              node_id: tab,
            });
            updateDocs((prev) => ({
              ...prev,
              [tab]: {
                ...d,
                id: tab,
                pid: project,
                dirty: false,
                saving: false,
              },
            }));
            restored.push(tab);
          } catch {
            report("以前のタブの一部は削除されているため開けませんでした");
          }
        }
        setTabs(restored);
        setActive(restored.includes(s.active) ? s.active : restored[0] || "");
        setSecondary(restored.includes(s.secondary) ? s.secondary : "");
        setReference(restored.includes(s.reference) ? s.reference : "");
      }
    }
    setCoreDown(false);
    setReady(true);
  }
  useEffect(() => {
    void startWorkbench();
    return () => {};
  }, []);
  async function startWorkbench(repairSettings = false) {
    if (startingRef.current) return;
    startingRef.current = true;
    setStarting(true);
    setStartupError(null);
    try {
      if (repairSettings) await api.call("settings.recover");
      await initialize();
    } catch (error) {
      setStartupError(describeError(error));
      report(error);
    } finally {
      startingRef.current = false;
      setStarting(false);
    }
  }
  async function loadRecoveries(includeOwned = false) {
    try {
      const result = await api.call("recovery.list");
      recoveryAvailable.current = true;
      const pending = result.entries.filter(
        (entry: any) => !recoveryOwned.current.has(entry.node_id),
      );
      recoveryPending.current = new Set(
        pending.map((entry: any) => entry.node_id),
      );
      setRecoveryItems(includeOwned ? result.entries : pending);
      setRecoveryIssues(result.issues);
    } catch (error) {
      // Editing is still available, but never replace uninspected crash drafts.
      setRecoveryIssues(1);
      recoveryAvailable.current = false;
      throw error;
    }
  }
  function journalDrafts(): Promise<void> {
    if (recoveryWork.current) return recoveryWork.current;
    if (
      !journalContext.current.ready ||
      !recoveryAvailable.current ||
      composing.current ||
      memoryLocked.current ||
      journalContext.current.coreDown
    )
      return Promise.resolve();
    const work = (async () => {
      for (const d of Object.values(docsRef.current)) {
        if (
          composing.current ||
          memoryLocked.current ||
          recoveryPending.current.has(d.id)
        )
          continue;
        if (recoveryFailures.current.has(d.id)) continue;
        const record = recoveryOwned.current.get(d.id);
        try {
          if (d.dirty) {
            if (record?.content === d.content) continue;
            const result = await api.call("recovery.write", {
              project_id: d.pid,
              node_id: d.id,
              base_revision: d.revision,
              revision: record?.revision || "",
              content: d.content,
            });
            recoveryOwned.current.set(d.id, {
              revision: result.revision,
              content: d.content,
            });
          } else if (record) {
            await api.call("recovery.remove", {
              project_id: d.pid,
              node_id: d.id,
              revision: record.revision,
            });
            recoveryOwned.current.delete(d.id);
          }
          recoveryFailures.current.delete(d.id);
        } catch (error) {
          const detail = describeError(error);
          if (detail.code === "CONFLICT") {
            recoveryOwned.current.delete(d.id);
            recoveryPending.current.add(d.id);
            await loadRecoveries().catch(() => {});
          }
          if (recoveryFailures.current.get(d.id) !== detail.message) {
            recoveryFailures.current.set(d.id, detail.message);
            report(
              new Error(
                `復旧用原稿を保存できません。画面の本文は保持しています。${detail.message}`,
              ),
            );
          }
        }
      }
    })().finally(() => {
      recoveryWork.current = null;
      // A large fsync can outlast the next debounce. Always capture later edits,
      // while keeping failures and unreviewed drafts out of automatic retries.
      if (
        Object.values(docsRef.current).some(
          (d) =>
            !recoveryPending.current.has(d.id) &&
            !recoveryFailures.current.has(d.id) &&
            (d.dirty
              ? recoveryOwned.current.get(d.id)?.content !== d.content
              : recoveryOwned.current.has(d.id)),
        )
      ) {
        setTimeout(() => {
          void journalDrafts();
        }, 600);
      }
    });
    recoveryWork.current = work;
    return work;
  }
  async function captureMemoryDrafts(request_id: string) {
    await recoveryWork.current?.catch(() => {});
    const all = Object.values(docsRef.current).filter(
      (d) => d.dirty || d.saving,
    );
    const drafts: MemoryDraft[] = [];
    let partial =
      !journalContext.current.ready || journalContext.current.coreDown;
    for (const d of all.slice(0, 32)) {
      const result: MemoryDraft = {
        project_id: d.pid,
        node_id: d.id,
        base_revision: d.revision,
        recovery_revision: null,
        status: "failed",
      };
      if (composing.current) result.status = "deferred";
      else if (recoveryPending.current.has(d.id) || !recoveryAvailable.current)
        result.status = "unreviewed";
      else {
        const record = recoveryOwned.current.get(d.id);
        try {
          if (record?.content === d.content)
            result.recovery_revision = record.revision;
          else {
            const saved = await api.system("memory.capture.draft", {
              request_id,
              project_id: d.pid,
              node_id: d.id,
              base_revision: d.revision,
              revision: record?.revision ?? "",
              content: d.content,
            });
            result.recovery_revision = saved.revision;
            recoveryOwned.current.set(d.id, {
              revision: saved.revision,
              content: d.content,
            });
          }
          result.status = "saved";
        } catch (e) {
          result.status =
            describeError(e).code === "CONFLICT" ? "conflict" : "failed";
        }
      }
      if (result.status !== "saved") partial = true;
      drafts.push(result);
    }
    await api.system("memory.capture.complete", {
      request_id,
      drafts,
      omitted: Math.min(10000, Math.max(0, all.length - 32)),
      composing: composing.current,
      partial,
    });
  }
  useEffect(() => {
    const end = () =>
      setTimeout(() => {
        if (memoryLocked.current)
          void api.system("memory.resume.refresh").catch(() => {});
      }, 100);
    document.addEventListener("compositionend", end, true);
    return () => document.removeEventListener("compositionend", end, true);
  }, []);
  useEffect(() => {
    if (!ready || composing.current || memoryState?.locked || coreDown) return;
    const timer = setTimeout(() => {
      void journalDrafts();
    }, 600);
    return () => clearTimeout(timer);
  }, [docs, ready, compositionEpoch, memoryState?.locked, coreDown]);
  useEffect(() => {
    if (!ready) return;
    // Continuous typing must not postpone crash protection indefinitely.
    const timer = setInterval(() => {
      void journalDrafts();
    }, 1500);
    return () => clearInterval(timer);
  }, [ready]);
  async function reviewRecovery(entry: any) {
    const record = await api.call("recovery.read", {
      project_id: entry.project_id,
      node_id: entry.node_id,
    });
    let disk: any = null;
    try {
      disk = await api.call("document.read", {
        project_id: entry.project_id,
        node_id: entry.node_id,
      });
    } catch {
      /* A deleted original can still be recovered as a new scene. */
    }
    setModal({ type: "draft-recovery", record, disk });
  }
  async function useRecovery(copy: boolean) {
    if (recoveryBusy || !modal?.record) return;
    const record = modal.record;
    setRecoveryBusy(true);
    try {
      // Re-read the exact selected revision. A concurrent replacement is never applied.
      const latest = await api.call("recovery.read", {
        project_id: record.project_id,
        node_id: record.node_id,
      });
      if (latest.revision !== record.revision)
        throw new Error(
          "CONFLICT: 復旧用原稿が更新されています。開き直してください",
        );
      if (copy) {
        if (pid !== record.project_id) await switchProject(record.project_id);
        const created = await api.call("node.create", {
          project_id: record.project_id,
          kind: "scene",
          title: `${record.title}（復旧）`.slice(0, 150),
          content: record.content,
        });
        // Keep the journal if cleanup fails, even though the recovered scene exists.
        await api.call("recovery.remove", {
          project_id: record.project_id,
          node_id: record.node_id,
          revision: record.revision,
        });
        await openNode(created.id, "main", record.project_id);
      } else {
        const open = docsRef.current[record.node_id];
        if (open?.dirty || open?.saving)
          throw new Error("CONFLICT: 開いている原稿を先に保存してください");
        const disk = await api.call("document.read", {
          project_id: record.project_id,
          node_id: record.node_id,
        });
        if (disk.revision !== record.base_revision)
          throw new Error(
            "CONFLICT: 保存済み原稿が変更されています。別の原稿として保存してください",
          );
        await openNode(record.node_id, "main", record.project_id);
        // Opening a different tab can mount Monaco asynchronously. Never edit the
        // previously active model while waiting for the recovery target.
        const until = Date.now() + 10_000;
        while (
          !editorRefs.current.main?.path.endsWith(`/${record.node_id}.md`)
        ) {
          if (Date.now() >= until)
            throw new Error(
              "TIMEOUT: 復旧先のエディタを開けません。復旧用原稿は保持しています",
            );
          await new Promise((resolve) => setTimeout(resolve, 30));
        }
        recoveryOwned.current.set(record.node_id, {
          revision: record.revision,
          content: record.content,
        });
        recoveryPending.current.delete(record.node_id);
        editorRefs.current.main?.replaceAllUndoable(record.content);
        updateDocs((prev) => ({
          ...prev,
          [record.node_id]: {
            ...prev[record.node_id],
            content: record.content,
            revision: disk.revision,
            dirty: true,
            saving: false,
            conflict: undefined,
            saveError: undefined,
          },
        }));
      }
      await loadRecoveries();
      setModal(null);
      setMessage(
        copy
          ? "復旧用原稿を別の原稿として保存しました"
          : "未保存原稿を編集に戻しました。通常の保存で確定します",
      );
    } finally {
      setRecoveryBusy(false);
    }
  }
  async function discardRecovery() {
    if (recoveryBusy || !modal?.discardConfirm) return;
    setRecoveryBusy(true);
    try {
      const record = modal.record;
      await api.call("recovery.remove", {
        project_id: record.project_id,
        node_id: record.node_id,
        revision: record.revision,
      });
      await loadRecoveries();
      setModal(null);
    } finally {
      setRecoveryBusy(false);
    }
  }
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  useEffect(() => {
    document.documentElement.dataset.accent = ui.accent;
    document.documentElement.dataset.density = ui.density;
    document.documentElement.dataset.reduceMotion = String(ui.reduceMotion);
  }, [ui.accent, ui.density, ui.reduceMotion]);
  useEffect(() => {
    if (ready) settingsAutosave.resume();
    else settingsAutosave.suspend();
    return () => settingsAutosave.suspend();
  }, [ready, workspace]);
  useEffect(() => {
    if (!ready) return;
    settingsAutosave.schedule();
  }, [
    ready,
    provider,
    model,
    endpoint,
    reasoningEffort,
    workflow,
    workflowProfiles,
    reviewOpen,
    planningDocked,
    writingOpen,
    preview,
    ui,
    features,
    panel,
    sidebar,
    bottom,
    aiVisible,
    theme,
    fontSize,
    wrap,
    lineNumbers,
    markdownTools,
    focusMode,
    deskFocus,
    shortStoryMode,
    shortStoryTargetChars,
    sidebarWidth,
    assistantWidth,
    workspaceUI,
    keybindings,
    split,
    pid,
    tabs,
    active,
    secondary,
    reference,
    referenceVisible,
    pluginSettings,
  ]);
  function saveDoc(id: string): Promise<void> {
    const inFlight = saves.current.get(id);
    if (inFlight) return inFlight;
    const d = docsRef.current[id];
    if (!d || !d.dirty || d.conflict || coreDown || locks.current.has(id))
      return Promise.resolve();
    const work = (async () => {
      locks.current.add(id);
      updateDocs((prev) => ({ ...prev, [id]: { ...prev[id], saving: true } }));
      try {
        // A lost reply is not a failed disk write. Replay that exact operation
        // before saving a newer buffer; Core can then return its saved receipt.
        for (let pass = 0; pass < 2; pass++) {
          const latest = docsRef.current[id];
          if (!latest || latest.pid !== d.pid || !latest.dirty) break;
          let attempt = saveAttempts.current.get(id);
          if (
            !attempt ||
            attempt.doc.pid !== latest.pid ||
            attempt.doc.revision !== latest.revision
          ) {
            attempt = {
              doc: latest,
              operationId: crypto.randomUUID(),
              annotations: annotationController.capture(latest),
            };
            saveAttempts.current.set(id, attempt);
          }
          const { doc: submitted } = attempt;
          updateDocs((prev) =>
            !prev[id] || prev[id].pid !== submitted.pid
              ? prev
              : {
                  ...prev,
                  [id]: { ...prev[id], saving: true },
                },
          );
          const res = await api.call("document.write", {
            project_id: submitted.pid,
            node_id: id,
            revision: submitted.revision,
            content: submitted.content,
            operation_id: attempt.operationId,
          });
          saveAttempts.current.delete(id);
          if (res.history_warning)
            report(
              "本文は保存済みです。保存履歴の記録を確認してください：" +
                res.history_warning,
            );
          updateDocs((prev) =>
            !prev[id] || prev[id].pid !== submitted.pid
              ? prev
              : {
                  ...prev,
                  [id]: {
                    ...prev[id],
                    revision: res.revision,
                    dirty: prev[id].content !== submitted.content,
                    saving: false,
                    saveError: undefined,
                  },
                },
          );
          try {
            await annotationController.saved(
              submitted,
              res.revision,
              attempt.annotations,
            );
          } catch (e) {
            report(
              "本文は保存済みです。注釈の追従を確認してください：" +
                describeError(e).message,
            );
          }
        }
      } catch (e) {
        const { code, message: m } = describeError(e);
        updateDocs((prev) =>
          !prev[id] || prev[id].pid !== d.pid
            ? prev
            : {
                ...prev,
                [id]: {
                  ...prev[id],
                  saving: false,
                  saveError: m,
                  conflict: code === "CONFLICT" ? m : prev[id].conflict,
                },
              },
        );
        report(e);
      } finally {
        locks.current.delete(id);
        saves.current.delete(id);
      }
    })();
    saves.current.set(id, work);
    return work;
  }
  async function saveAll() {
    flushMakingEdit();
    const dirtyIds = Object.values(docsRef.current)
      .filter((d) => d.dirty)
      .map((d) => d.id);
    const ids = Object.keys(docsRef.current);
    // During memory protection, do not allocate multiple serialized bodies at once.
    if (memoryLocked.current) {
      for (const id of ids) await saveDoc(id);
    } else await Promise.all(ids.map(saveDoc));
    await journalDrafts();
    // A journal write that was already running may have captured an older buffer.
    await journalDrafts();
    const planningSaved = (await planningRef.current?.save()) ?? true;
    const snippetsSaved = await saveSnippetChanges();
    const savedDoc = dirtyIds[0] ? docsRef.current[dirtyIds[0]] : docsRef.current[active];
    if (pid && dirtyIds.length > 0 && savedDoc) {
      enqueueMaking({
        projectId: savedDoc.pid || pid,
        kind: "document_save",
        area: areaForNodeKind(savedDoc.node?.kind),
        label: `原稿を保存: ${savedDoc.node?.title || savedDoc.id}`,
        nodeId: savedDoc.id,
        nodeTitle: savedDoc.node?.title,
        nodeKind: savedDoc.node?.kind,
        charsAfter: savedDoc.content.length,
      });
    }
    await flushMakingQueue();
    const ok =
      planningSaved &&
      snippetsSaved &&
      !snippetChangesPending() &&
      !Object.values(docsRef.current).some((d) => d.dirty || d.saving);
    if (
      ok &&
      pid &&
      dirtyIds.length > 0 &&
      crunchConfigRef.current.gdrive.enabled &&
      crunchConfigRef.current.gdrive.autoSyncOnSave
    ) {
      if (crunchAutoSyncTimerRef.current) {
        window.clearTimeout(crunchAutoSyncTimerRef.current);
      }
      const syncPid = pid;
      crunchAutoSyncTimerRef.current = window.setTimeout(() => {
        crunchAutoSyncTimerRef.current = null;
        if (liveProject.current === syncPid) {
          void syncGDriveProject(syncPid);
        }
      }, 5000);
    }
    return ok;
  }
  async function prepareNodeDeletion() {
    if (composing.current)
      throw new Error("入力を確定してから削除の点検をしてください");
    if (aiBusy) throw new Error("AIの処理を終了してから削除してください");
    if (memoryLocked.current)
      throw new Error("メモリ保護の点検を終えてから削除してください");
    if (!(await saveAll()))
      throw new Error("未保存の原稿と構成を保存してから削除してください");
  }
  function beginProjectChange() {
    if (projectChangeInFlight.current)
      throw new Error("別の構成変更を反映中です。完了してから続けてください");
    projectChangeInFlight.current = true;
    setRestoringSnapshot(true);
    const root = document.querySelector<HTMLElement>(".app");
    if (root) root.inert = true;
  }
  function endProjectChange() {
    projectChangeInFlight.current = false;
    setRestoringSnapshot(false);
    const root = document.querySelector<HTMLElement>(".app");
    if (root)
      root.inert =
        helpVisible.current || (memoryLocked.current && !composing.current);
  }
  async function applyNodeDeletion(params: any) {
    await prepareNodeDeletion();
    if (composing.current || memoryLocked.current)
      throw new Error(
        "入力または保護の処理が始まりました。状態を確認してください",
      );
    const protectedIds = Object.values(docsRef.current)
      .filter((d) => d.pid === params.project_id)
      .map((d) => d.id);
    if (protectedIds.some((id) => locks.current.has(id)))
      throw new Error("原稿への反映処理が終わってから削除してください");
    beginProjectChange();
    for (const id of protectedIds) {
      locks.current.add(id);
      for (const engine of enginesFor(id)) engine.setReadOnly(true);
    }
    try {
      const result = await api.call("node.delete", params);
      const structure = await api.call("project.structure", {
        project_id: params.project_id,
      });
      const surviving = new Set<string>(structure.nodes.map((n: Node) => n.id));
      setNodes(structure.nodes);
      removeTabs(protectedIds.filter((id) => !surviving.has(id)));
      setContinuousIds((ids) => ids?.filter((id) => surviving.has(id)));
      for (const id of protectedIds) {
        if (!surviving.has(id)) continue;
        const doc = await api.call("document.read", {
          project_id: params.project_id,
          node_id: id,
        });
        if (docsRef.current[id]?.content !== doc.content) {
          for (const engine of enginesFor(id))
            engine.replaceAllUndoable(doc.content);
        }
        updateDocs((prev) => ({
          ...prev,
          [id]: {
            ...prev[id],
            content: doc.content,
            revision: doc.revision,
            dirty: false,
            conflict: undefined,
            saveError: undefined,
          },
        }));
      }
      await annotationController.changed(params.project_id);
      setMessage(
        result.replayed
          ? "この削除は完了済みです。現在の構成と原稿を読み直しました。"
          : result.review_task_id
            ? "依存先を移して削除しました。注釈・知識・開示の点検を「AI作業」に追加しました。"
            : "構成から削除しました。原稿ファイルと変更前の記録を保持しています。",
      );
      setModal(null);
    } finally {
      endProjectChange();
      for (const id of protectedIds) {
        locks.current.delete(id);
        for (const engine of enginesFor(id))
          engine.setReadOnly(memoryLocked.current);
      }
    }
  }
  useEffect(() => {
    if (!ready || composing.current || memoryState?.locked) return;
    const timer = setTimeout(() => {
      if (composing.current || memoryLocked.current) return;
      for (const d of Object.values(docsRef.current)) {
        if (d.dirty && !d.saving && !d.conflict && !d.saveError)
          safe(() => saveDoc(d.id));
      }
    }, 2000);
    return () => clearTimeout(timer);
  }, [docs, ready, compositionEpoch, memoryState?.locked]);
  useEffect(() => {
    if (!ready || coreDown || memoryState?.locked) return;
    const timer = setInterval(() => {
      for (const d of Object.values(docsRef.current)) {
        if (locks.current.has(d.id) || checks.current.has(d.id) || d.saveError)
          continue;
        checks.current.add(d.id);
        void (async () => {
          try {
            const revision = await api.call("document.check", {
              project_id: d.pid,
              node_id: d.id,
            });
            const current = docsRef.current[d.id];
            if (!current || locks.current.has(d.id)) return;
            checkErrors.current.delete(d.id);
            if (revision.revision !== current.revision) {
              if (current.dirty) {
                updateDocs((prev) => ({
                  ...prev,
                  [d.id]: { ...prev[d.id], conflict: "外部で変更されています" },
                }));
              } else {
                const disk = await api.call("document.read", {
                  project_id: d.pid,
                  node_id: d.id,
                });
                const latest = docsRef.current[d.id];
                if (!latest || locks.current.has(d.id)) return;
                if (latest.dirty) {
                  updateDocs((prev) => ({
                    ...prev,
                    [d.id]: {
                      ...prev[d.id],
                      conflict: "外部で変更されています",
                    },
                  }));
                  return;
                }
                updateDocs((prev) => ({
                  ...prev,
                  [d.id]: {
                    ...prev[d.id],
                    content: disk.content,
                    revision: disk.revision,
                    eol: disk.eol,
                  },
                }));
                setMessage("外部変更を再読込しました");
              }
            }
          } catch (e) {
            const message = describeError(e).message;
            if (
              docsRef.current[d.id] &&
              checkErrors.current.get(d.id) !== message
            ) {
              checkErrors.current.set(d.id, message);
              report(e);
            }
          } finally {
            checks.current.delete(d.id);
          }
        })();
      }
    }, 2500);
    return () => clearInterval(timer);
  }, [ready, coreDown, memoryState?.locked]);
  useEffect(
    () =>
      api.onEvent((msg) => {
        if (msg.event === "memory-capture-request")
          void captureMemoryDrafts(msg.data.request_id).catch(() => {});
        if (
          msg.event === "research.resume.navigate" &&
          featureRef.current.research &&
          msg.data.project_id === liveProject.current
        ) {
          setBrowserAddress(msg.data.url);
          setBrowserNavigation((value) => value + 1);
          setBrowserOpen(true);
          setWritingOpen(false);
          setContinuousOpen(false);
        }
        if (msg.event === "chimera.proposal" && msg.data?.proposal) {
          const prop = msg.data.proposal;
          setProposals((prev) => [
            prop,
            ...prev.filter((item) => item.id !== prop.id),
          ]);
        }
        if (msg.event === "bridge.reset") {
          savedCacheMaintenance.reset();
          rendererReclamationMetrics.reset(msg.data.metrics_epoch);
        }
        if (
          msg.event === "bridge.boundary" &&
          ["saved", "step", "view-closed"].includes(msg.data.reason)
        )
          savedCacheMaintenance.boundary(msg.data.reason);
        if (msg.event === "memory-state") applyMemoryState(msg.data);
        if (msg.event === "hardware-state") {
          setHardwareSettings(msg.data.settings);
          automaticCacheMaintenance.current =
            msg.data.profile.enabled && msg.data.mode === "normal";
        }
        if (msg.event === "self-care-state") setCareState(msg.data);
        if (msg.event === "care-ai") setCareAnalysis(msg.data);
        if (msg.event === "self-care-request") {
          const health = collectCare(
            !!msg.data.repair,
            !!msg.data.clearCache,
            !!msg.data.emergency && memoryLocked.current,
          );
          // Expired inspection requests must not add another repeating UI error.
          void api
            .system("self-care.renderer-report", { id: msg.data.id, health })
            .catch(() => {});
        }
        if (msg.event === "core-restored") {
          recoveryFailures.current.clear();
          setCoreDown(false);
          setEnabled([]);
          setAiBusy(false);
          setProposals([]);
          setMessage(
            "自己改善でCoreを復旧しました。未保存の本文を保持しています。保存に失敗した文書は再試行してください。",
          );
        }
        if (
          ["document.saved", "project.changed", "plugin.crashed"].includes(
            msg.event,
          )
        )
          setPluginEvents((prev) =>
            [{ type: msg.event, ...msg.data }, ...prev].slice(0, 50),
          );
        if (msg.event === "core-stopped") {
          setCoreDown(true);
          report(
            "Coreが停止しました。編集内容を保持しています。再接続してください。",
          );
        }
        if (msg.event === "writing.recovery.warning") report(msg.data.message);
        if (msg.event === "before-close")
          safe(async () => {
            const saved = await saveAll();
            const unsaved = Object.values(docsRef.current).filter(
              (d) => d.dirty || d.saving,
            );
            if (!saved) setModal({ type: "exit", docs: unsaved });
            else await closeWorkbench();
          });
        if (
          msg.event === "review.state" &&
          msg.data.project_id === liveProject.current
        ) {
          reviewBusy.current = msg.data.busy;
          setReview(msg.data);
          setAiBusy(msg.data.busy);
          if (msg.data.error) report(msg.data.error);
        }
        if (msg.event === "ai") {
          const m = msg.data;
          if (m.profile !== "author" || m.session_id !== aiSession.current)
            return;
          if (m.type === "started") {
            aiRun.current = m.run_id;
            setAiBusy(true);
          }
          if (m.run_id !== aiRun.current) return;
          if (m.type === "task") setAiTaskId(m.task_id);
          if (m.type === "question") {
            setAiTaskId(m.task_id);
            setAiQuestion(m);
          }
          if (m.type === "findings") {
            setAiFindings(m.findings);
            setAiCoverage(m.coverage);
          }
          if (m.type === "coverage") setAiCoverage(m.coverage);
          if (m.type === "context-map") {
            setAiMap(m);
            setContextReads((prev) =>
              prev.filter((r) => r.run_id === m.run_id),
            );
          }
          if (m.type === "context-read")
            setContextReads((prev) =>
              [...prev.filter((r) => r.run_id === m.run_id), m.evidence].slice(
                -32,
              ),
            );
          if (m.type === "instruction-error") report(m.message);
          if (m.type === "context-reset") setMessage(m.message);
          if (m.type === "memory-candidate")
            setMessage(
              "執筆記憶の候補を保存しました。執筆管理で確定または却下してください。",
            );
          if (m.type === "context-compressed") {
            setMessage(
              `会話の文脈を自動圧縮しました（${Math.ceil(m.before_bytes / 1024)} → ${Math.ceil(m.after_bytes / 1024)} KiB）。機械的抜粋のため省略があります。表示用の履歴は保持しています。`,
            );
          }
          if (m.type === "progress") setAiProgress(m.progress);
          if (m.type === "text") {
            setChat((prev) => {
              const next = [...prev];
              if (next.at(-1)?.role === "assistant")
                next[next.length - 1] = {
                  ...next.at(-1),
                  text: next.at(-1).text + m.text,
                };
              else next.push({ role: "assistant", text: m.text });
              return next;
            });
          }
          if (m.type === "proposal") {
            setProposals((prev) => [
              ...prev.filter((p) => p.id !== m.proposal.id),
              m.proposal,
            ]);
          }
          if (m.type === "done" || m.type === "error" || m.type === "stopped") {
            setAiBusy(reviewBusy.current);
            if (m.type === "error") report(m.message);
            if (m.type === "done")
              safe(async () =>
                setProposals(
                  await api.call("ai.proposals", {
                    session_id: aiSession.current,
                  }),
                ),
              );
          }
          if (m.type === "tool-log")
            setLogs((prev) =>
              [`Pi: ${m.name} ${m.state}`, ...prev].slice(0, 100),
            );
        }
      }),
    [coreDown],
  );
  useEffect(() => {
    if (chat.length && pid) {
      const timer = setTimeout(
        () =>
          safe(() =>
            api.call("session.save", {
              project_id: pid,
              session_id: sessionId,
              data: { id: sessionId, mode: aiMode, provider, messages: chat },
            }),
          ),
        700,
      );
      return () => clearTimeout(timer);
    }
  }, [chat, pid, sessionId]);
  async function openNode(
    id: string,
    pane = "main",
    project = pid,
    line?: number,
    focus = false,
    recordNavigation = true,
  ) {
    if (composing.current || memoryLocked.current) return;
    if (pane !== "main" && !features.split) {
      setMessage("分割・資料ペインは設定でオフになっています");
      return;
    }
    const origin = captureLocation();
    await documentLoader.load(project, id);
    if (composing.current || memoryLocked.current) return;
    if (focus) {
      pendingEditorFocus.current = `/${id}.md`;
      // Cached reads also yield. Request focus even when palette dismissal
      // has already committed and the active document itself did not change.
      setEditorFocusEpoch((value) => value + 1);
    }
    if (pane === "main" && recordNavigation) {
      navigation.visit(origin, {
        projectId: project,
        nodeId: id,
        ...(line
          ? {
              location: {
                line,
                column: 1,
                anchorLine: line,
                anchorColumn: 1,
                scrollTop: 0,
                scrollLeft: 0,
              },
            }
          : {}),
      });
      setNavigationEpoch((v) => v + 1);
    }
    setTabs((prev) => (prev.includes(id) ? prev : [...prev, id]));
    if (pane === "secondary") {
      setSecondary(id);
      setSplit(true);
    } else if (pane === "reference") {
      setReference(id);
      setReferenceVisible(true);
    } else {
      setActive(id);
      setDashboardOpen(false);
    }
    if (line) {
      jump.current[pane] = { projectId: project, nodeId: id, line };
      applyPendingJump(editorRefs.current[pane], pane);
    }
    setFocusPane(pane);
    setPlanningOpen(false);
    flushMakingEdit();
    const loadedDoc = docsRef.current[id];
    const targetNode = loadedDoc?.node || nodeIndex.get(id);
    if (loadedDoc && targetNode && project) {
      if (makingLastTextRef.current[id] === undefined) {
        makingLastTextRef.current[id] = loadedDoc.content;
      }
      if (!makingSnapshottedRef.current.has(id)) {
        makingSnapshottedRef.current.add(id);
        enqueueMaking({
          projectId: project,
          kind: "snapshot",
          area: areaForNodeKind(targetNode.kind),
          label: `本文スナップショット: ${targetNode.title}`,
          nodeId: id,
          nodeTitle: targetNode.title,
          nodeKind: targetNode.kind,
          content: loadedDoc.content,
          charsAfter: loadedDoc.content.length,
        });
      }
      enqueueMaking({
        projectId: project,
        kind: "document_open",
        area: shortStoryMode && pane === "main" ? "short_story" : areaForNodeKind(targetNode.kind),
        label: `${pane === "reference" ? "資料ペインで開く" : "文書を開く"}: ${targetNode.title}`,
        nodeId: id,
        nodeTitle: targetNode.title,
        nodeKind: targetNode.kind,
        tabName: targetNode.title,
        charsAfter: loadedDoc.content.length,
      });
    }
  }
  function captureLocation(): DocumentLocation | undefined {
    const editor = editorRefs.current.main,
      doc = docsRef.current[active];
    const location = editor?.location();
    if (
      !editor ||
      !doc ||
      !location ||
      editor.projectId !== doc.pid ||
      editor.path !== `/${doc.id}.md`
    )
      return;
    return { projectId: doc.pid, nodeId: doc.id, location };
  }
  function applyPendingJump(editor: EditorEngine | undefined, pane: string) {
    const target = jump.current[pane];
    if (
      editor &&
      target &&
      editor.projectId === target.projectId &&
      editor.path === `/${target.nodeId}.md`
    ) {
      editor.jump(target.line);
      editor.focus();
      delete jump.current[pane];
    }
  }
  function restorePendingLocation(editor?: EditorEngine) {
    const reading = pendingReadPoint.current;
    if (
      editor &&
      reading &&
      editor.projectId === reading.projectId &&
      editor.path === `/${reading.nodeId}.md`
    ) {
      editor.jumpToCodePoint(reading.point);
      editor.focus();
      pendingReadPoint.current = undefined;
    }
    const review = pendingReviewRange.current;
    if (
      editor &&
      review &&
      editor.projectId === review.projectId &&
      editor.path === `/${review.nodeId}.md`
    ) {
      editor.highlightRange(review.start, review.end);
      pendingReviewRange.current = undefined;
    }
    const target = pendingLocation.current;
    if (
      editor &&
      target?.location &&
      editor.projectId === target.projectId &&
      editor.path === `/${target.nodeId}.md`
    ) {
      editor.restoreLocation(target.location);
      pendingLocation.current = undefined;
      editor.focus();
    }
  }
  async function openReadingTarget(
    id: string,
    point?: number,
    revision?: string,
  ) {
    if (composing.current || memoryLocked.current) return;
    const local = docsRef.current[id];
    if (point != null && revision) {
      if (
        local &&
        (local.dirty ||
          local.saving ||
          local.conflict ||
          local.revision !== revision)
      )
        throw new Error(
          "未保存・競合・別の版の原稿があります。原稿を確認して保存し、通し原稿を再読込してください。",
        );
      const checked = await api.call("document.check", {
        project_id: pid,
        node_id: id,
      });
      if (checked.revision !== revision)
        throw new Error(
          "保存済み本文が変わりました。通し原稿を再読込してください。",
        );
    }
    if (composing.current || memoryLocked.current) return;
    await openNode(id, "main", pid, undefined, true);
    if (point != null) {
      pendingReadPoint.current = { projectId: pid, nodeId: id, point };
      restorePendingLocation(editorRefs.current.main);
      setNavigationEpoch((v) => v + 1);
    }
    setContinuousOpen(false);
  }
  useEffect(() => {
    const frame = requestAnimationFrame(() =>
      restorePendingLocation(editorRefs.current.main),
    );
    return () => cancelAnimationFrame(frame);
  }, [active, navigationEpoch]);
  async function navigateDocument(delta: -1 | 1 | "edit") {
    if (
      navigationBusy.current ||
      composing.current ||
      memoryLocked.current ||
      !ready
    )
      return;
    navigationBusy.current = true;
    const mark = navigation.mark();
    let reached = false;
    const origin = captureLocation();
    navigation.updateCurrent(origin);
    let skipped = 0;
    try {
      for (let attempt = 0; attempt < 100; attempt++) {
        const target =
          delta === "edit" ? navigation.lastEdit : navigation.step(delta);
        if (!target) break;
        try {
          // Revalidate deletion even if an old document model is still cached.
          await api.call("document.check", {
            project_id: target.projectId,
            node_id: target.nodeId,
          });
          await openNode(
            target.nodeId,
            "main",
            target.projectId,
            undefined,
            true,
            false,
          );
          if (delta === "edit") navigation.visit(origin, target);
          pendingLocation.current = target;
          reached = true;
          restorePendingLocation(editorRefs.current.main);
          if (skipped) setMessage(`${skipped}件の開けない原稿を飛ばしました。`);
          return;
        } catch (error) {
          if (
            !/NOT_FOUND|見つか|存在しな|削除/i.test(
              describeError(error).message,
            )
          )
            throw error;
          skipped++;
          if (delta === "edit") break;
        }
      }
      if (skipped) setMessage(`${skipped}件の原稿が削除等で開けませんでした。`);
    } finally {
      if (!reached) navigation.rewind(mark);
      navigationBusy.current = false;
      setNavigationEpoch((v) => v + 1);
    }
  }
  function openTodayDesk() {
    if (!features.writing) return;
    if (
      !pid ||
      !ready ||
      coreDown ||
      memoryLocked.current ||
      projectChangeInFlight.current
    )
      return;
    setModal({
      type: "today-desk",
      request_id: crypto.randomUUID(),
      busy: false,
    });
  }
  async function applyTodayDesk(params: any) {
    const owner = pid;
    if (
      liveProject.current !== owner ||
      composing.current ||
      memoryLocked.current ||
      projectChangeInFlight.current
    )
      throw new Error("入力を確定し、作品と保護状態を確認してください");
    if (!(await saveAll()))
      throw new Error("原稿・構成・スニペットの未保存入力を保存してください");
    if (
      liveProject.current !== owner ||
      composing.current ||
      memoryLocked.current ||
      Object.values(docsRef.current).some((d) => d.dirty || d.saving)
    )
      throw new Error(
        "保存後に入力や作品が変わりました。もう一度確認してください",
      );
    const requested = params.profile as DeskProfile;
    const ids = [requested.node_id, ...requested.reference_ids];
    if (ids.some((id) => locks.current.has(id)))
      throw new Error("文書への反映が終わってから机を開いてください");
    beginProjectChange();
    for (const id of ids) {
      locks.current.add(id);
      for (const engine of enginesFor(id)) engine.setReadOnly(true);
    }
    let saved = false;
    try {
      const result = await api.call("desk.save", params);
      saved = true;
      const selection = result.selection,
        profile = selection.profile as DeskProfile;
      const loaded: Record<string, Doc> = {};
      for (const id of [profile.node_id, ...profile.reference_ids]) {
        const doc = await api.call("document.read", {
          project_id: owner,
          node_id: id,
        });
        if (doc.revision !== selection.source_revisions[id])
          throw new Error(
            "STALE: 開く準備中に原稿が変わりました。机の保存内容を読み直してください",
          );
        loaded[id] = { ...doc, id, pid: owner, dirty: false, saving: false };
        if (liveProject.current !== owner || memoryLocked.current)
          throw new Error("表示前に作品か保護状態が変わりました");
      }
      const check = await api.call("desk.candidates", {
        project_id: owner,
        limit: 1,
      });
      if (liveProject.current !== owner || memoryLocked.current)
        throw new Error("表示前に作品か保護状態が変わりました");
      if (check.data_revision !== params.data_revision)
        throw new Error(
          "STALE: 準備中に構成・作業・締切が変わりました。候補を読み直してください",
        );
      for (const [id, doc] of Object.entries(loaded))
        if (docsRef.current[id] && docsRef.current[id].content !== doc.content)
          for (const engine of enginesFor(id))
            engine.replaceAllUndoable(doc.content);
      updateDocs((prev) => ({ ...prev, ...loaded }));
      await annotationController.changed(owner);
      if (liveProject.current !== owner || memoryLocked.current)
        throw new Error("文書の確認中に作品か保護状態が変わりました");
      setTabs((prev) => [
        ...new Set([...prev, profile.node_id, ...profile.reference_ids]),
      ]);
      setActive(profile.node_id);
      setReference(profile.reference_ids[0] || "");
      setSplit(false);
      setFocusPane("main");
      setPlanningOpen(false);
      setContinuousOpen(false);
      setBrowserOpen(false);
      setPdfUrl("");
      setDeskView({
        key: Date.now(),
        tab: profile.task_id ? "tasks" : "progress",
      });
      setMemoryTaskTarget(
        profile.task_id ? { id: profile.task_id, key: Date.now() } : undefined,
      );
      setTheme(profile.theme);
      setFontSize(profile.font_size);
      setWrap(profile.wrap);
      setLineNumbers(profile.line_numbers);
      if (profile.workbench) {
        applyLayout(normalizeLayout(profile.workbench.layout));
        setWorkflow(profile.workbench.workflow);
      }
      // The author's explicit task choice takes precedence over a captured panel layout.
      setWritingOpen(features.writing && profile.show_task);
      if (profile.show_task && profile.task_id) setReviewOpen(false);
      setFocusMode(profile.focus);
      setDeskFocus(profile.focus);
      pendingEditorFocus.current = `/${profile.node_id}.md`;
      setModal(null);
      setMessage(
        result.replayed
          ? "保存済みの今日の机を開きました。"
          : "今日の机を保存して開きました。",
      );
    } catch (error) {
      if (saved)
        setMessage(
          "作業机の選択は保存しました。表示できなかった場合は、現在版を確認して開き直せます。",
        );
      throw error;
    } finally {
      for (const id of ids) {
        locks.current.delete(id);
        for (const engine of enginesFor(id))
          engine.setReadOnly(memoryLocked.current);
      }
      endProjectChange();
    }
  }
  function newNode(kind = "scene", parent = "") {
    setForm({ title: "", kind, parent, status: "draft", memo: "" });
    setModal({ type: "node" });
  }
  function editNode(n: Node) {
    setForm({ ...n });
    setModal({ type: "node", node: n });
  }
  async function submitNode() {
    if (modal.node)
      await api.call("node.update", {
        project_id: pid,
        node_id: modal.node.id,
        title: form.title,
        parent: form.parent,
        status: form.status,
        memo: form.memo,
      });
    else {
      const n = await api.call("node.create", {
        project_id: pid,
        title: form.title,
        kind: form.kind,
        parent: form.parent,
      });
      await openNode(n.id);
    }
    await refresh();
    if (modal.node) {
      const n = (
        await api.call("project.structure", { project_id: pid })
      ).nodes.find((n: Node) => n.id === modal.node.id);
      updateDocs((prev) =>
        prev[n.id] ? { ...prev, [n.id]: { ...prev[n.id], node: n } } : prev,
      );
    }
    setModal(null);
  }
  async function createProject() {
    const p = await api.call("project.create", { name: form.name });
    let part = "",
      chapter = "";
    for (const [kind, title, content] of projectTemplates[
      form.template || "blank"
    ] || []) {
      const n = await api.call("node.create", {
        project_id: p.id,
        kind,
        title,
        content,
        parent: kind === "chapter" ? part : kind === "scene" ? chapter : "",
      });
      if (kind === "part") {
        part = n.id;
        chapter = "";
      }
      if (kind === "chapter") chapter = n.id;
    }
    setProjects(await api.call("workspace.list"));
    await switchProject(p.id);
    const structure = await api.call("project.structure", { project_id: p.id });
    const first =
      structure?.nodes?.find((node: Node) => node.kind === "scene") ||
      structure?.nodes?.[0];
    if (first) await openNode(first.id, "main", p.id);
    setModal(null);
  }
  async function resumeProject(projectId: string) {
    if (projectId !== pid) await switchProject(projectId);
    const structure = await api.call("project.structure", {
      project_id: projectId,
    });
    const first =
      structure.nodes.find((node: Node) => node.kind === "scene") ||
      structure.nodes[0];
    if (first) await openNode(first.id, "main", projectId);
    else {
      setPanel("explorer");
      setSidebar(true);
      newNode("scene");
    }
  }
  async function reorder(n: Node, delta: number) {
    const structure = await api.call("project.structure", { project_id: pid });
    const siblings = (structure.nodes as Node[])
      .filter((x) => x.parent === n.parent)
      .sort((a, b) => a.order - b.order);
    const index = siblings.findIndex((x) => x.id === n.id);
    const other = siblings[index + delta];
    if (!other) return;
    [siblings[index], siblings[index + delta]] = [other, siblings[index]];
    await api.call("node.reorder", {
      project_id: pid,
      parent: n.parent,
      revision: structure._revision,
      node_ids: siblings.map((x) => x.id),
    });
    await refresh();
  }
  async function dropNode(source: string, target: Node) {
    if (source === target.id) return;
    const siblings = nodes
      .filter((n) => n.parent === target.parent)
      .sort((a, b) => a.order - b.order);
    const i = siblings.findIndex((n) => n.id === target.id);
    const before = siblings[i - 1]?.order ?? target.order - 1000;
    await api.call("node.update", {
      project_id: pid,
      node_id: source,
      parent: target.parent,
      order: (before + target.order) / 2,
    });
    await refresh();
  }
  const current =
    docs[
      focusPane === "secondary"
        ? secondary
        : focusPane === "reference"
          ? reference
          : active
    ];
  const characterCount = useMemo(
    () => countNonWhitespace(current?.content || ""),
    [current?.content],
  );
  const windowTitle = current
    ? `${current.dirty ? "● " : ""}${current.node.title} — ${projectIndex.get(current.pid)?.name || "作品"} — Novel IDE`
    : "Novel IDE";
  useEffect(() => {
    document.title = windowTitle;
  }, [windowTitle]);
  function focusRequestedEditor(ed?: EditorEngine) {
    if (
      !ed ||
      ed.path !== pendingEditorFocus.current ||
      !ready ||
      palette ||
      modal ||
      snippetEditorOpen ||
      memoryLocked.current
    )
      return;
    pendingEditorFocus.current = "";
    ed.focus();
  }
  useEffect(() => {
    if (palette || !pendingEditorFocus.current) return;
    // Dialog dismissal restores its invoker first; explicit file navigation
    // then focuses the chosen model, including an already-open document.
    const frame = requestAnimationFrame(() =>
      focusRequestedEditor(editorRefs.current.main),
    );
    return () => cancelAnimationFrame(frame);
  }, [active, palette, modal, snippetEditorOpen, ready, memoryState?.locked, editorFocusEpoch]);
  function toggleFocus() {
    if (!active) return;
    setFocusPane("main");
    setPlanningOpen(false);
    setDeskFocus(false);
    setFocusMode((value) => !value);
    requestAnimationFrame(() => editorRefs.current.main?.focus());
  }
  function toggleSurface(
    setter: React.Dispatch<React.SetStateAction<boolean>>,
  ) {
    setFocusMode(false);
    setter((value) => (focusMode ? true : !value));
  }
  const shortStoryScenes = useMemo(
    () =>
      nodes.filter((n) =>
        ["scene", "chapter", "note"].includes(n.kind),
      ),
    [nodes],
  );
  function enqueueMaking(
    partial: Omit<MakingEvent, "id" | "ts" | "projectId"> & {
      projectId?: string;
    },
  ) {
    const projectId = partial.projectId || liveProject.current;
    if (!projectId) return;
    makingQueueRef.current.push({
      ...partial,
      id: crypto.randomUUID(),
      ts: Date.now(),
      projectId,
    });
    if (makingQueueRef.current.length > 400) {
      makingQueueRef.current = makingQueueRef.current.slice(-400);
    }
  }
  function flushMakingEdit(targetNodeId?: string) {
    const pending = makingPendingEditRef.current;
    if (!pending) return;
    if (targetNodeId && pending.nodeId !== targetNodeId) return;
    if (pending.timer) {
      window.clearTimeout(pending.timer);
    }
    makingPendingEditRef.current = null;
    const doc = docsRef.current[pending.nodeId];
    if (!doc || !doc.pid) return;
    const prevText = makingLastTextRef.current[pending.nodeId] ?? "";
    const patch = computeTextPatch(prevText, doc.content);
    makingLastTextRef.current[pending.nodeId] = doc.content;
    if (!patch) return;
    const loc = editorRefs.current.main?.location();
    const count = (makingEditCountRef.current[pending.nodeId] || 0) + 1;
    makingEditCountRef.current[pending.nodeId] = count;
    const area: MakingViewArea = shortStoryMode
      ? "short_story"
      : areaForNodeKind(pending.nodeKind);
    const delta = patch.insert.length - patch.deleteCount;
    enqueueMaking({
      projectId: doc.pid,
      kind: "text_edit",
      area,
      label:
        patch.insert.length > 0
          ? `${pending.nodeTitle}: +${patch.insert.length}字`
          : `${pending.nodeTitle}: -${patch.deleteCount}字`,
      nodeId: pending.nodeId,
      nodeTitle: pending.nodeTitle,
      nodeKind: pending.nodeKind,
      tabName: shortStoryMode ? "短編モード" : pending.nodeTitle,
      patch,
      charsAfter: doc.content.length,
      charsDelta: delta,
      ...(loc ? { cursorLine: loc.line, cursorCol: loc.column } : {}),
    });
    if (count % 60 === 0) {
      makingSnapshottedRef.current.add(pending.nodeId);
      enqueueMaking({
        projectId: doc.pid,
        kind: "snapshot",
        area,
        label: `定期スナップショット: ${pending.nodeTitle}`,
        nodeId: pending.nodeId,
        nodeTitle: pending.nodeTitle,
        nodeKind: pending.nodeKind,
        content: doc.content,
        charsAfter: doc.content.length,
      });
    }
  }
  async function flushMakingQueue(projectIdOverride?: string) {
    flushMakingEdit();
    if (makingQueueRef.current.length === 0) return;
    const byProject = new Map<string, MakingEvent[]>();
    const remaining: MakingEvent[] = [];
    for (const ev of makingQueueRef.current) {
      if (projectIdOverride && ev.projectId !== projectIdOverride) {
        remaining.push(ev);
        continue;
      }
      const list = byProject.get(ev.projectId) || [];
      list.push(ev);
      byProject.set(ev.projectId, list);
    }
    makingQueueRef.current = remaining;
    for (const [projectId, batch] of byProject.entries()) {
      for (let i = 0; i < batch.length; i += 200) {
        await api
          .system("making.append", {
            project_id: projectId,
            events: batch.slice(i, i + 200),
          })
          .catch(() => {});
      }
    }
  }
  function scheduleMakingEdit(
    nodeId: string,
    nodeTitle: string,
    nodeKind: string,
    nextContent: string,
  ) {
    const existing = makingPendingEditRef.current;
    if (existing && existing.nodeId !== nodeId) {
      flushMakingEdit(existing.nodeId);
    }
    if (makingLastTextRef.current[nodeId] === undefined) {
      makingLastTextRef.current[nodeId] = nextContent;
      crunchPrevNodeCharsRef.current[nodeId] = countNonWhitespace(nextContent);
      return;
    }
    const now = Date.now();
    const nextCount = countNonWhitespace(nextContent);
    const prevText = makingLastTextRef.current[nodeId] ?? "";
    const prevCount =
      crunchPrevNodeCharsRef.current[nodeId] ?? countNonWhitespace(prevText);
    if (nextCount !== prevCount) {
      crunchPrevNodeCharsRef.current[nodeId] = nextCount;
      crunchSessionCharsRef.current = Math.max(
        0,
        crunchSessionCharsRef.current + (nextCount - prevCount),
      );
      crunchLastKeystrokeRef.current = now;
      crunchSamplesRef.current.push({
        ts: now,
        chars: crunchSessionCharsRef.current,
      });
      const sampleCutoff = now - 10 * 60_000;
      if (crunchSamplesRef.current.length > 300) {
        crunchSamplesRef.current = crunchSamplesRef.current.filter(
          (s) => s.ts >= sampleCutoff,
        );
      }
      setCrunchNagToast((prev) =>
        prev &&
        (prev.trigger === "idle_warning" || prev.trigger === "idle_escalation")
          ? null
          : prev,
      );
      if (
        nextCount > prevCount &&
        (!launchStatsRef.current.currentSessionWritten ||
          now - lastLaunchWriteSyncRef.current >= 15_000)
      ) {
        lastLaunchWriteSyncRef.current = now;
        setLaunchStats((prev) => {
          const next = recordWritingActivity(prev, pid || undefined, now);
          saveLaunchStats(next);
          return next;
        });
      }
    }
    if (makingPendingEditRef.current?.timer) {
      window.clearTimeout(makingPendingEditRef.current.timer);
    }
    const diffMagnitude = Math.abs(nextContent.length - prevText.length);
    const endsBreak = /[。！？\n]$/.test(nextContent.slice(-1));
    const timer = window.setTimeout(
      () => flushMakingEdit(nodeId),
      diffMagnitude >= 20 || endsBreak ? 80 : 420,
    );
    makingPendingEditRef.current = { nodeId, nodeTitle, nodeKind, timer };
  }
  function openMakingStudio(tab: "stats" | "replay" = "stats") {
    if (!pid) return;
    setMakingStudio({ open: true, tab });
  }
  async function openOrCreatePlotHub(inSidePane = false) {
    if (!pid) return;
    const structure = await api.call("project.structure", { project_id: pid });
    const list: Node[] = structure?.nodes || [];
    let plotNode =
      list.find((n) => n.kind === "note" && n.title.includes("プロット")) ||
      list.find((n) => n.kind === "note");
    if (!plotNode) {
      plotNode = await api.call("node.create", {
        project_id: pid,
        kind: "note",
        title: "プロット",
        content:
          "# プロット\n\n## あらすじ\n\n## 登場人物\n\n## 展開メモ\n",
        parent: "",
      });
      const refreshed = await api.call("project.structure", { project_id: pid });
      if (refreshed?.nodes) setNodes(refreshed.nodes);
    }
    if (!plotNode?.id) return;
    if (shortStoryMode && inSidePane) {
      if (reference === plotNode.id && referenceVisible) {
        setReference("");
        return;
      }
      setReferenceVisible(true);
      await openNode(plotNode.id, "reference", pid);
      return;
    }
    await openNode(plotNode.id, "main", pid);
  }
  function toggleShortStoryMode() {
    if (!pid || !ready) return;
    if (!shortStoryMode) {
      setPlanningOpen(false);
      setPlanningDocked(false);
      setWritingOpen(false);
      setReviewOpen(false);
      setContinuousOpen(false);
      setBrowserOpen(false);
      setFocusMode(false);
      setSplit(false);
      setAiVisible(false);
      setSidebar(false);
      setBottom(false);
      setShortStoryMode(true);
      enqueueMaking({
        kind: "mode_change",
        area: "short_story",
        label: "短編モードを開始",
        tabName: "短編モード",
      });
      if (!active) {
        const firstScene =
          nodes.find((n) => n.kind === "scene") ||
          nodes.find((n) => ["chapter", "note"].includes(n.kind)) ||
          nodes[0];
        if (firstScene) {
          void safe(() => openNode(firstScene.id, "main", pid, undefined, true));
        }
      } else {
        requestAnimationFrame(() => editorRefs.current.main?.focus());
      }
    } else {
      setShortStoryMode(false);
      setShortTargetEditing(false);
      enqueueMaking({
        kind: "mode_change",
        area: "manuscript",
        label: "通常IDEモードに復帰",
        tabName: "通常IDE",
      });
      requestAnimationFrame(() => editorRefs.current.main?.focus());
    }
  }
  useEffect(() => {
    if (!appLaunchRecorded) {
      appLaunchRecorded = true;
      setLaunchStats((prev) => {
        const next = recordAppLaunch(prev, Date.now());
        saveLaunchStats(next);
        return next;
      });
    }
  }, []);
  useEffect(() => {
    if (active || dashboardOpen) return;
    setWelcomeNowMs(Date.now());
    const timer = window.setInterval(() => setWelcomeNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [active, dashboardOpen]);
  useEffect(() => {
    const timer = window.setInterval(() => {
      void flushMakingQueue();
    }, 2500);
    const onUnload = () => {
      void flushMakingQueue();
    };
    window.addEventListener("beforeunload", onUnload);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("beforeunload", onUnload);
    };
  }, []);
  useEffect(() => {
    if (!shortStoryMode) return;
    const timer = window.setInterval(() => {
      setMakingSessionTick((t) => t + 1);
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [shortStoryMode]);
  const crunchTotalChars = useMemo(
    () =>
      Object.values(docs)
        .filter((d) => d.pid === pid)
        .reduce((sum, d) => sum + countNonWhitespace(d.content), 0),
    [docs, pid],
  );
  const crunchTotalCharsRef = useRef(crunchTotalChars);
  crunchTotalCharsRef.current = crunchTotalChars;
  const crunchSnapshot = useMemo(
    () =>
      computeCrunchSnapshot({
        settings: crunchConfig,
        sprint: sprintState,
        nowMs: crunchNowMs,
        sessionChars: crunchSessionCharsRef.current,
        totalDocChars: crunchTotalChars,
        lastActivityAtMs: crunchLastKeystrokeRef.current,
        recentSamples: crunchSamplesRef.current,
      }),
    [crunchConfig, sprintState, crunchNowMs, crunchTotalChars],
  );
  function playCrunchCue(severity: "info" | "warn" | "danger") {
    if (!crunchConfigRef.current.pressure.soundEffect) return;
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value =
        severity === "danger" ? 660 : severity === "warn" ? 520 : 440;
      gain.gain.setValueAtTime(0.04, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.16);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.17);
      setTimeout(() => void ctx.close().catch(() => {}), 300);
    } catch {
      // Audio playback may be unavailable in headless environments
    }
  }
  async function saveCrunchConfig(
    next: CrunchAutomationSettings,
    projectIdOverride?: string,
  ) {
    const targetPid = projectIdOverride || pid;
    if (!targetPid) return;
    const res = await api.system("crunch.config.save", {
      project_id: targetPid,
      config: next,
    });
    if (res?.config) setCrunchConfig(res.config);
    else setCrunchConfig(next);
  }
  function buildXPostVars(
    snap: ReturnType<typeof computeCrunchSnapshot>,
    cfg: CrunchAutomationSettings,
    event: XPostEventKind,
  ) {
    const isSprint =
      event === "sprint_start" ||
      event === "sprint_success" ||
      event === "sprint_fail";
    const written = isSprint ? snap.sprint.writtenChars : snap.writtenChars;
    const target = isSprint ? snap.sprint.targetChars : snap.targetChars;
    return {
      project: projectIndex.get(liveProject.current)?.name || "執筆作品",
      written,
      total: crunchTotalCharsRef.current,
      target,
      remaining: Math.max(0, target - written),
      percent: target > 0 ? Math.round((written / target) * 100) : 0,
      elapsed: formatClockMmSs(snap.sprint.elapsedSec),
      cpm: snap.currentCharsPerMin,
      streak: cfg.deadline.streakDays,
      deadline:
        snap.remainingMs !== null ? formatRemainingJa(snap.remainingMs) : "未設定",
      hashtags: cfg.xPost.hashtags,
    };
  }
  async function postCrunchToX(
    event: XPostEventKind,
    customText?: string,
    opts?: { dryRun?: boolean; openIntentOnly?: boolean; manual?: boolean },
  ) {
    const targetPid = liveProject.current || pid;
    if (!targetPid) return null;
    const cfg = crunchConfigRef.current;
    const snap = computeCrunchSnapshot({
      settings: cfg,
      sprint: sprintStateRef.current,
      nowMs: Date.now(),
      sessionChars: crunchSessionCharsRef.current,
      totalDocChars: crunchTotalCharsRef.current,
      lastActivityAtMs: crunchLastKeystrokeRef.current,
      recentSamples: crunchSamplesRef.current,
    });
    const text =
      customText && customText.trim()
        ? customText.trim()
        : renderXProgressPost(
            event,
            buildXPostVars(snap, cfg, event),
            cfg.xPost.customTemplate,
          );
    if (opts?.openIntentOnly) {
      return api.system("crunch.x.openIntent", { text });
    }
    if (!opts?.manual && !opts?.dryRun && cfg.xPost.confirmBeforeAuto) {
      const ok = window.confirm(`次の進捗を X に送信しますか？\n\n${text}`);
      if (!ok) return null;
    }
    const res = await api.system("crunch.x.post", {
      project_id: targetPid,
      event,
      text,
      metrics: buildXPostVars(snap, cfg, event),
      dry_run: opts?.dryRun,
      manual: opts?.manual ?? true,
    });
    if (res?.result?.ok && !opts?.dryRun) {
      setMessage(
        res.result.mode === "intent"
          ? "X 投稿画面を開きました"
          : "X へ執筆進捗を送信しました",
      );
    }
    return res;
  }
  async function syncGDriveProject(projectIdOverride?: string) {
    const targetPid = projectIdOverride || liveProject.current || pid;
    if (!targetPid) return;
    setGdriveSyncState((prev) => ({ ...prev, status: "syncing" }));
    try {
      const res = await api.system("crunch.gdrive.sync", {
        project_id: targetPid,
        project_name: projectIndex.get(targetPid)?.name || targetPid,
      });
      crunchLastGdriveSyncRef.current = Date.now();
      const s = res?.summary;
      if (s?.ok) {
        setGdriveSyncState({
          status: "ok",
          lastSyncedAt: s.syncedAt,
          message: `同期完了: ↑${s.uploaded} ↓${s.downloaded}${s.conflicts ? ` ⚠競合${s.conflicts}` : ""}`,
        });
      } else {
        setGdriveSyncState({
          status: "error",
          lastSyncedAt: Date.now(),
          message: s?.error || "Google Drive 同期に失敗しました",
        });
      }
    } catch (err) {
      setGdriveSyncState({
        status: "error",
        lastSyncedAt: Date.now(),
        message: describeError(err).message,
      });
    }
  }
  function triggerCrunchNag(
    trigger: PressureTrigger,
    snap: ReturnType<typeof computeCrunchSnapshot>,
  ) {
    const cfg = crunchConfigRef.current;
    if (!cfg.pressure.enabled && trigger !== "sprint_start" && trigger !== "sprint_success" && trigger !== "sprint_fail") {
      return;
    }
    const msg = pickPressureMessage(
      cfg.pressure.persona,
      trigger,
      snap,
      Math.floor(Date.now() / 1000),
    );
    setCrunchNagToast({ ...msg, trigger });
    playCrunchCue(msg.severity);
  }
  async function startCrunchSprint(
    durationSec: number,
    targetDeltaChars: number,
    label: string,
    announceOnX = false,
  ) {
    const now = Date.now();
    crunchLastKeystrokeRef.current = now;
    crunchSprintFlagsRef.current = { halfway: false, finalMin: false };
    const nextSprint: SprintState = {
      active: true,
      startedAt: now,
      durationSec,
      targetDeltaChars,
      startChars: crunchSessionCharsRef.current,
      peakWrittenChars: 0,
      idleAlertsCount: 0,
      label,
      trackSessionChars: true,
    };
    setSprintState(nextSprint);
    sprintStateRef.current = nextSprint;
    const snap = computeCrunchSnapshot({
      settings: crunchConfigRef.current,
      sprint: nextSprint,
      nowMs: now,
      sessionChars: crunchSessionCharsRef.current,
      totalDocChars: crunchTotalCharsRef.current,
      lastActivityAtMs: now,
      recentSamples: crunchSamplesRef.current,
    });
    triggerCrunchNag("sprint_start", snap);
    if (announceOnX) {
      void postCrunchToX("sprint_start", undefined, { manual: true }).catch(
        () => {},
      );
    }
  }
  function stopCrunchSprint() {
    setSprintState(defaultSprintState());
    setCrunchNagToast(null);
  }
  useEffect(() => {
    crunchSessionCharsRef.current = 0;
    crunchPrevNodeCharsRef.current = {};
    crunchSamplesRef.current = [];
    crunchLastMilestoneRef.current = 0;
    crunchLastKeystrokeRef.current = Date.now();
    crunchLastIntervalPostRef.current = Date.now();
    crunchLastGdriveSyncRef.current = Date.now();
    crunchDeadlineWarnedRef.current = {
      soon: false,
      overdue: false,
      clearedDate: null,
    };
    setSprintState(defaultSprintState());
    setCrunchNagToast(null);
    setGdriveSyncState({ status: "idle" });
    if (!pid) {
      setCrunchConfig(defaultCrunchSettings());
      return;
    }
    let cancelled = false;
    void api
      .system("crunch.config.get", { project_id: pid })
      .then((res) => {
        if (cancelled) return;
        if (res?.config) setCrunchConfig(res.config);
        const latestSync = Array.isArray(res?.syncLogs) ? res.syncLogs[0] : null;
        if (latestSync) {
          setGdriveSyncState({
            status: latestSync.ok ? "ok" : "error",
            lastSyncedAt: latestSync.syncedAt,
            message: latestSync.ok
              ? `前回同期: ↑${latestSync.uploaded} ↓${latestSync.downloaded}`
              : latestSync.error,
          });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      if (crunchAutoSyncTimerRef.current) {
        window.clearTimeout(crunchAutoSyncTimerRef.current);
        crunchAutoSyncTimerRef.current = null;
      }
    };
  }, [pid]);
  const crunchLoopNeeded = Boolean(
    pid &&
      (crunchConfig.deadline.enabled ||
        sprintState.active ||
        crunchConfig.xPost.enabled ||
        crunchConfig.gdrive.enabled),
  );
  useEffect(() => {
    if (!crunchLoopNeeded) return;
    const timer = window.setInterval(() => {
      const now = Date.now();
      setCrunchNowMs(now);
      const cfg = crunchConfigRef.current;
      const sp = sprintStateRef.current;
      const snap = computeCrunchSnapshot({
        settings: cfg,
        sprint: sp,
        nowMs: now,
        sessionChars: crunchSessionCharsRef.current,
        totalDocChars: crunchTotalCharsRef.current,
        lastActivityAtMs: crunchLastKeystrokeRef.current,
        recentSamples: crunchSamplesRef.current,
      });

      if (sp.active && snap.sprint.writtenChars > sp.peakWrittenChars) {
        setSprintState((prev) => ({
          ...prev,
          peakWrittenChars: snap.sprint.writtenChars,
        }));
      }

      // Sprint completion / halfway / final minute checks
      if (sp.active) {
        if (snap.sprint.status === "succeeded" || snap.sprint.status === "failed") {
          const ev: XPostEventKind =
            snap.sprint.status === "succeeded" ? "sprint_success" : "sprint_fail";
          setSprintState(defaultSprintState());
          triggerCrunchNag(ev, snap);
          const shouldPost =
            cfg.xPost.enabled &&
            cfg.xPost.autoOnSprint &&
            (ev === "sprint_success" || cfg.pressure.shameAutoPostOnFail);
          if (shouldPost) {
            void postCrunchToX(ev, undefined, { manual: false }).catch(() => {});
          }
        } else {
          if (
            !crunchSprintFlagsRef.current.halfway &&
            snap.sprint.elapsedSec >= Math.floor(sp.durationSec / 2)
          ) {
            crunchSprintFlagsRef.current.halfway = true;
            triggerCrunchNag("sprint_halfway", snap);
          }
          if (
            !crunchSprintFlagsRef.current.finalMin &&
            snap.sprint.remainingSec > 0 &&
            snap.sprint.remainingSec <= 60
          ) {
            crunchSprintFlagsRef.current.finalMin = true;
            triggerCrunchNag("sprint_final_minute", snap);
          }
        }
      }

      // Idle escalation alerts during active deadline or sprint
      if (
        cfg.pressure.enabled &&
        (sp.active || (cfg.deadline.enabled && snap.paceStatus !== "cleared"))
      ) {
        const nagGap = now - crunchLastNagAtRef.current;
        if (
          snap.idleSeconds >= cfg.pressure.idleEscalationSec &&
          (crunchLastNagLevelRef.current !== "escalation" || nagGap > 90_000)
        ) {
          crunchLastNagLevelRef.current = "escalation";
          crunchLastNagAtRef.current = now;
          triggerCrunchNag("idle_escalation", snap);
        } else if (
          snap.idleSeconds >= cfg.pressure.idleWarningSec &&
          snap.idleSeconds < cfg.pressure.idleEscalationSec &&
          crunchLastNagLevelRef.current === "" &&
          nagGap > 60_000
        ) {
          crunchLastNagLevelRef.current = "warning";
          crunchLastNagAtRef.current = now;
          triggerCrunchNag("idle_warning", snap);
        } else if (snap.idleSeconds < 5) {
          crunchLastNagLevelRef.current = "";
        }
      }

      // Deadline clear / soon / overdue checks
      if (cfg.deadline.enabled) {
        const today = localDateKey(now);
        if (
          snap.paceStatus === "cleared" &&
          cfg.deadline.lastClearedDate !== today &&
          crunchDeadlineWarnedRef.current.clearedDate !== today
        ) {
          crunchDeadlineWarnedRef.current.clearedDate = today;
          const updatedCfg: CrunchAutomationSettings = {
            ...cfg,
            deadline: recordDailyClear(cfg.deadline, today, snap.writtenChars),
          };
          void saveCrunchConfig(updatedCfg).catch(() => {});
          triggerCrunchNag("deadline_clear", snap);
          if (cfg.xPost.enabled && cfg.xPost.autoOnDeadline) {
            void postCrunchToX("deadline_clear", undefined, { manual: false }).catch(
              () => {},
            );
          }
        } else if (
          snap.isOverdue &&
          !crunchDeadlineWarnedRef.current.overdue
        ) {
          crunchDeadlineWarnedRef.current.overdue = true;
          triggerCrunchNag("deadline_overdue", snap);
          if (
            cfg.xPost.enabled &&
            cfg.xPost.autoOnDeadline &&
            cfg.pressure.shameAutoPostOnFail
          ) {
            void postCrunchToX("deadline_overdue", undefined, { manual: false }).catch(
              () => {},
            );
          }
        } else if (
          snap.remainingMs !== null &&
          snap.remainingMs > 0 &&
          snap.remainingMs <= 15 * 60_000 &&
          !crunchDeadlineWarnedRef.current.soon
        ) {
          crunchDeadlineWarnedRef.current.soon = true;
          triggerCrunchNag("deadline_soon", snap);
        }
      }

      // X automatic milestone & periodic interval posting
      if (cfg.xPost.enabled) {
        const step = Math.max(100, cfg.xPost.milestoneStepChars);
        if (cfg.xPost.autoOnMilestone) {
          const bucket = Math.floor(crunchSessionCharsRef.current / step);
          if (bucket > crunchLastMilestoneRef.current && bucket > 0) {
            crunchLastMilestoneRef.current = bucket;
            void postCrunchToX("milestone", undefined, { manual: false }).catch(
              () => {},
            );
          }
        }
        if (cfg.xPost.autoOnInterval) {
          const intervalMs = Math.max(5, cfg.xPost.intervalMinutes) * 60_000;
          if (now - crunchLastIntervalPostRef.current >= intervalMs) {
            crunchLastIntervalPostRef.current = now;
            if (
              crunchSessionCharsRef.current > 0 ||
              cfg.xPost.postZeroProgressOnInterval
            ) {
              void postCrunchToX("interval", undefined, { manual: false }).catch(
                () => {},
              );
            }
          }
        }
      }

      // Periodic Google Drive background sync
      if (cfg.gdrive.enabled) {
        const gIntervalMs =
          Math.max(1, cfg.gdrive.autoSyncIntervalMin) * 60_000;
        if (now - crunchLastGdriveSyncRef.current >= gIntervalMs) {
          crunchLastGdriveSyncRef.current = now;
          void syncGDriveProject();
        }
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [crunchLoopNeeded, pid]);
  useEffect(() => {
    if (!ready || !pid) return;
    let area: MakingViewArea = "manuscript";
    let tabName = "本文";
    let label = "";
    const activeNode = active ? docsRef.current[active]?.node || nodeIndex.get(active) : undefined;
    if (planningOpen || planningDocked) {
      area = "planning";
      tabName = "構成ボード";
      label = planningDocked ? "構成ボードを本文と並べて表示" : "構成ボードを開く";
    } else if (continuousOpen) {
      area = "outline";
      tabName = "通し原稿";
      label = "通し原稿を開く";
    } else if (reviewOpen) {
      area = "writing_panel";
      tabName = "統合推敲";
      label = "統合推敲・比較票を開く";
    } else if (writingOpen) {
      area = "writing_panel";
      tabName = "執筆管理";
      label = "執筆管理パネルを開く";
    } else if (browserOpen) {
      area = "research";
      tabName = "Web資料ブラウザ";
      label = "Web資料ブラウザを開く";
    } else if (aiVisible) {
      area = "ai";
      tabName = "AIアシスタント";
      label = "AIアシスタントを開く";
    } else if (preview) {
      area = "preview";
      tabName = "プレビュー";
      label = `${activeNode?.title || "原稿"}のプレビューを表示`;
    } else if (sidebar && panel === "research") {
      area = "research";
      tabName = "資料検索";
      label = "資料パネルを開く";
    } else if (sidebar && panel === "export") {
      area = "export";
      tabName = "書き出し";
      label = "書き出しパネルを開く";
    } else if (shortStoryMode) {
      area = "short_story";
      tabName = activeNode ? `短編: ${activeNode.title}` : "短編モード";
      label = activeNode ? `短編モードで「${activeNode.title}」を執筆` : "短編モード";
    } else if (activeNode) {
      area = areaForNodeKind(activeNode.kind);
      tabName = activeNode.title;
      label = `タブ表示: ${activeNode.title}`;
    } else {
      return;
    }
    const sig = `${pid}|${area}|${tabName}|${activeNode?.id || ""}|${reference || ""}`;
    if (makingLastViewSigRef.current === sig) return;
    makingLastViewSigRef.current = sig;
    if (active && docsRef.current[active] && makingLastTextRef.current[active] === undefined) {
      makingLastTextRef.current[active] = docsRef.current[active].content;
      if (!makingSnapshottedRef.current.has(active)) {
        makingSnapshottedRef.current.add(active);
        enqueueMaking({
          projectId: pid,
          kind: "snapshot",
          area,
          label: `本文スナップショット: ${activeNode?.title || active}`,
          nodeId: active,
          nodeTitle: activeNode?.title,
          nodeKind: activeNode?.kind,
          content: docsRef.current[active].content,
          charsAfter: docsRef.current[active].content.length,
        });
      }
    }
    enqueueMaking({
      projectId: pid,
      kind: "view_switch",
      area,
      label,
      tabName,
      ...(activeNode ? { nodeId: activeNode.id, nodeTitle: activeNode.title, nodeKind: activeNode.kind } : {}),
    });
  }, [
    ready,
    pid,
    panel,
    sidebar,
    planningOpen,
    planningDocked,
    writingOpen,
    reviewOpen,
    continuousOpen,
    preview,
    aiVisible,
    browserOpen,
    shortStoryMode,
    focusMode,
    split,
    active,
    reference,
  ]);
  function changeFeature(key: Feature, enabled: boolean) {
    if (
      !enabled &&
      ((key === "ai" && (aiBusy || careAnalysis?.busy)) ||
        (key === "planning" &&
          (planningOpen ||
            planningDocked ||
            planningRef.current?.dirty() ||
            planningRef.current?.stats().saving)) ||
        (key === "research" && (browserMounted || quickReference)) ||
        (key === "writing" && (writingOpen || reviewOpen)) ||
        (key === "continuous" && continuousOpen) ||
        (key === "snippets" &&
          (snippetEditorOpen ||
            snippetDraft?.changed ||
            snippetJSON !== snippetSnapshot.current.json ||
            snippetBusy)) ||
        (storyTool && commandOwner(`story:${storyTool}`) === key))
    ) {
      setMessage(
        `${featureLabels[key]}は使用中です。処理を終了し、入力を保存して画面を閉じてからオフにしてください。`,
      );
      return;
    }
    setFeatures((value) => ({ ...value, [key]: enabled }));
    if (!enabled) {
      if (key === "ai") setAiVisible(false);
      if (key === "split") {
        setSplit(false);
        setReference("");
        setFocusPane("main");
      }
      if (key === "preview") setPreview(false);
      if (panel === key) setPanel("settings");
    }
  }
  function resetUI() {
    setUICustomizationDraft(createUICustomizationDraft());
    setUI({ ...uiDefaults });
    setWorkspaceUI({ ...workspaceUIDefaults });
    setTheme("dark");
    setFontSize(16);
    setWrap(true);
    setLineNumbers(false);
    setSidebarWidth(275);
    setAssistantWidth(310);
    setSidebar(true);
    setBottom(false);
    setAiVisible(false);
    setFocusMode(false);
    setDeskFocus(false);
    setMessage("UI設定を初期値に戻しました");
  }
  useEffect(() => {
    document.documentElement.dataset.uiStyle = workspaceUI.uiStyle;
    document.documentElement.dataset.proseGuide = String(workspaceUI.proseGuide);
    try {
      localStorage.setItem("novel-ide:workspace-ui", JSON.stringify(workspaceUI));
    } catch {}
    api.setZoomFactor?.(workspaceUI.uiScale / 100);
  }, [workspaceUI]);
  async function loadReferenceDoc(nodeId: string) {
    if (!pid || !nodeId) return;
    if (docsRef.current[nodeId]) return;
    const d = await api.call("document.read", {
      project_id: pid,
      node_id: nodeId,
    });
    updateDocs((prev) => ({
      ...prev,
      [nodeId]: {
        ...d,
        id: nodeId,
        pid,
        dirty: false,
        saving: false,
      },
    }));
  }
  function insertTextAtMain(text: string) {
    if (!text) return;
    const ed = editorRefs.current[focusPane] || editorRefs.current.main;
    if (!ed) {
      report("挿入先の本文エディタを開いてください");
      return;
    }
    if (ed.insertText) ed.insertText(text);
    else ed.insertSnippet(escapeSnippetText(text));
    setMessage("本文へ挿入しました");
  }
  function openFloating(kind: FloatingWindowKind, nodeId?: string) {
    setWorkspaceUI((prev) => {
      const existing = prev.floatingWindows.find(
        (w) => w.kind === kind && (!nodeId || w.nodeId === nodeId),
      );
      if (existing) {
        const maxZ = prev.floatingWindows.reduce((a, w) => Math.max(a, w.z), 10);
        return normalizeWorkspaceUI({
          ...prev,
          floatingWindows: prev.floatingWindows.map((w) =>
            w.id === existing.id ? { ...w, minimized: false, z: maxZ + 1 } : w,
          ),
        });
      }
      return normalizeWorkspaceUI({
        ...prev,
        floatingWindows: [
          ...prev.floatingWindows,
          createFloatingWindow(kind, prev.floatingWindows, nodeId),
        ],
      });
    });
    if (kind === "reference" && nodeId) void safe(() => loadReferenceDoc(nodeId));
  }
  const buildDetachedSnapshot = () => {
    const activeDoc = docsRef.current[active];
    const docsById: Record<string, { title: string; content: string }> = {};
    for (const [id, d] of Object.entries(docsRef.current)) {
      if (d.pid === pid) docsById[id] = { title: d.node.title, content: d.content };
    }
    return {
      theme,
      uiStyle: workspaceUI.uiStyle,
      density: ui.density,
      reduceMotion: ui.reduceMotion,
      customStyles,
      uiScale: workspaceUI.uiScale,
      fontSize,
      projectId: pid,
      projectName: projectIndex.get(pid)?.name || "",
      activeId: activeDoc?.id || "",
      activeTitle: activeDoc?.node.title || "",
      activePath: activeDoc?.node.path || "",
      activeContent: activeDoc?.content || "",
      nodes,
      docsById,
      scratchpad: workspaceUI.scratchpad,
    };
  };
  async function openDetached(kind: FloatingWindowKind, nodeId?: string) {
    const titles: Record<FloatingWindowKind, string> = {
      reference: "別ウィンドウ資料",
      preview: "縦横プレビュー",
      scratchpad: "一時メモ",
      outline: "章・シーン一覧",
    };
    if (kind === "reference" && nodeId) await loadReferenceDoc(nodeId);
    await api.system("window.syncDetached", buildDetachedSnapshot());
    const result = await api.system("window.openDetached", {
      kind,
      title: titles[kind],
      ...(nodeId ? { node_id: nodeId } : {}),
      direction: workspaceUI.uiStyle === "bunko" ? "vertical" : "horizontal",
    });
    if (typeof result?.count === "number") setDetachedCount(result.count);
  }
  const detachedHandlerRef = useRef({
    openNode: (id: string, line?: number) =>
      void safe(() => openNode(id, "main", pid, line, true)),
    loadReference: (id: string) => void safe(() => loadReferenceDoc(id)),
    updateScratchpad: (notes: ScratchpadNote[]) =>
      updateWorkspaceUI({ scratchpad: notes }),
    insertText: insertTextAtMain,
    currentId: () => current?.id,
  });
  detachedHandlerRef.current = {
    openNode: (id: string, line?: number) =>
      void safe(() => openNode(id, "main", pid, line, true)),
    loadReference: (id: string) => void safe(() => loadReferenceDoc(id)),
    updateScratchpad: (notes: ScratchpadNote[]) =>
      updateWorkspaceUI({ scratchpad: notes }),
    insertText: insertTextAtMain,
    currentId: () => current?.id,
  };
  useEffect(
    () =>
      api.onEvent(({ event, data }: any) => {
        if (event === "detached:count" && typeof data?.count === "number") {
          setDetachedCount(data.count);
        } else if (event === "detached:action" && data) {
          if (data.type === "jumpLine" && detachedHandlerRef.current.currentId()) {
            detachedHandlerRef.current.openNode(
              detachedHandlerRef.current.currentId()!,
              data.line,
            );
          } else if (data.type === "openNode" && data.node_id) {
            detachedHandlerRef.current.openNode(data.node_id);
          } else if (data.type === "requestReference" && data.node_id) {
            detachedHandlerRef.current.loadReference(data.node_id);
          } else if (
            data.type === "updateScratchpad" &&
            Array.isArray(data.notes)
          ) {
            detachedHandlerRef.current.updateScratchpad(data.notes);
          } else if (data.type === "insertText" && typeof data.text === "string") {
            detachedHandlerRef.current.insertText(data.text);
          }
        }
      }),
    [],
  );
  useEffect(() => {
    if (!detachedCount) return;
    const timer = setTimeout(() => {
      void api.system("window.syncDetached", buildDetachedSnapshot()).catch(() => {});
    }, 180);
    return () => clearTimeout(timer);
  }, [
    detachedCount,
    theme,
    workspaceUI,
    customStyles,
    ui.density,
    ui.reduceMotion,
    fontSize,
    pid,
    active,
    nodes,
    docs,
  ]);
  function applyBuiltInPreset(preset: BuiltInLayoutPreset) {
    setSidebar(preset.sidebar);
    setAiVisible(preset.aiVisible && features.ai);
    setBottom(preset.bottom);
    setSplit(preset.split && features.split);
    setFocusMode(preset.focusMode);
    setPreview(preset.preview && features.preview);
    const patch: Partial<WorkspaceUISettings> = {
      ...(preset.splitDirection ? { splitDirection: preset.splitDirection } : {}),
      ...(preset.splitRatio ? { splitRatio: preset.splitRatio } : {}),
      ...(preset.secondaryPaneKind
        ? { secondaryPaneKind: preset.secondaryPaneKind }
        : {}),
    };
    updateWorkspaceUI(patch);
    if (preset.floatingKind) openFloating(preset.floatingKind);
    setMessage(`レイアウト「${preset.label}」を適用しました`);
  }
  function saveCustomLayout(name: string) {
    const entry = {
      id: `layout-${Date.now().toString(36)}`,
      name: name.slice(0, 40),
      uiStyle: workspaceUI.uiStyle,
      theme: (theme === "light" ? "light" : "dark") as "light" | "dark",
      sidebar,
      sidebarWidth,
      aiVisible,
      assistantWidth,
      bottom,
      bottomHeight: workspaceUI.bottomHeight,
      split,
      splitDirection: workspaceUI.splitDirection,
      splitRatio: workspaceUI.splitRatio,
      secondaryPaneKind: workspaceUI.secondaryPaneKind,
      focusMode,
      uiScale: workspaceUI.uiScale,
      uiFontSize: ui.custom.fontSize,
    };
    updateWorkspaceUI({
      savedLayouts: [entry, ...workspaceUI.savedLayouts].slice(0, 20),
    });
    setMessage(`レイアウト「${entry.name}」を保存しました`);
  }
  function applySavedLayout(id: string) {
    const found = workspaceUI.savedLayouts.find((l) => l.id === id);
    if (!found) return;
    setTheme(found.theme);
    setSidebar(found.sidebar);
    setSidebarWidth(found.sidebarWidth);
    setAiVisible(found.aiVisible && features.ai);
    setAssistantWidth(found.assistantWidth);
    setBottom(found.bottom);
    setSplit(found.split && features.split);
    setFocusMode(found.focusMode);
    setUI((prev) =>
      normalizeUI({
        ...prev,
        custom: { ...prev.custom, fontSize: found.uiFontSize },
      }),
    );
    updateWorkspaceUI({
      uiStyle: found.uiStyle,
      bottomHeight: found.bottomHeight,
      splitDirection: found.splitDirection,
      splitRatio: found.splitRatio,
      secondaryPaneKind: found.secondaryPaneKind,
      uiScale: found.uiScale,
    });
    setMessage(`レイアウト「${found.name}」を適用しました`);
  }
  function deleteSavedLayout(id: string) {
    updateWorkspaceUI({
      savedLayouts: workspaceUI.savedLayouts.filter((l) => l.id !== id),
    });
  }
  function openWorkspaceSearch(query?: string) {
    if (query !== undefined) setQuery(query);
    setFocusMode(false);
    setPanel("search");
    setSidebar(true);
    // Palette dismissal restores its invoking control during layout effects.
    // An explicit navigation must then hand focus to the destination input.
    requestAnimationFrame(() =>
      document
        .querySelector<HTMLInputElement>('input[aria-label="全文検索"]')
        ?.focus(),
    );
  }
  useEffect(() => {
    if (ready && !active) setFocusMode(false);
  }, [ready, active]);
  useEffect(() => {
    setStoryTool(undefined);
    setViewFilter(undefined);
    setContextReads([]);
    setExportReading(undefined);
    aiActionSource.current = undefined;
  }, [pid]);
  useEffect(() => {
    if (storyTool && !commandEnabled(`story:${storyTool}`, features))
      setStoryTool(undefined);
    if (!features.preview) setExportReading(undefined);
  }, [features, storyTool]);
  function closeStoryTool() {
    setStoryTool(undefined);
    const saved = storyReturn.current;
    if (saved && saved.id === active)
      requestAnimationFrame(() => {
        const engine = enginesFor(saved.id)[0];
        if (saved.location) engine?.restoreLocation(saved.location);
        engine?.focus();
      });
  }
  function openStoryTool(mode: StoryTool) {
    if (
      !pid ||
      !ready ||
      composing.current ||
      memoryLocked.current ||
      !commandEnabled(`story:${mode}`, features)
    )
      return;
    if (!storyTool && current)
      storyReturn.current = {
        id: current.id,
        location: enginesFor(current.id)[0]?.location(),
      };
    setStoryTool(mode);
    setExportReading(undefined);
    setPlanningOpen(false);
    setPlanningDocked(false);
    setWritingOpen(false);
    setReviewOpen(false);
    setAiVisible(false);
    setContinuousOpen(false);
    setBrowserOpen(false);
    setFocusMode(false);
  }
  async function readSavedView(ids: string[]) {
    if (!features.continuous) throw Error("通し原稿は設定でオフになっています");
    if (!(await saveAll())) throw Error("原稿を保存してください");
    setContinuousIds(ids);
    setContinuousOpen(true);
    setStoryTool(undefined);
    setWritingOpen(false);
  }
  function manageSavedViews() {
    openStoryTool("views");
  }
  function editWritingTab(tab: "metadata" | "milestones") {
    setStoryTool(undefined);
    setDeskView({ key: Date.now(), tab });
    setReviewOpen(false);
    setWritingOpen(true);
  }
  function prepareAIAction(purpose: string) {
    if (!features.ai || !current || composing.current || memoryLocked.current)
      return;
    const selected = enginesFor(current.id)[0]?.selection();
    if (!selected?.text || Array.from(selected.text).length > 8000) {
      report("8,000文字以内の本文を選択してください");
      return;
    }
    setForm({
      purpose,
      keep: "視点・時制・固有名・出来事の順序を維持する",
      instruction: "",
    });
    setModal({
      type: "ai-action",
      pid: current.pid,
      id: current.id,
      source: current.content,
      selected,
    });
  }
  async function transformScene(params: any) {
    if (
      !current ||
      current.pid !== pid ||
      composing.current ||
      aiBusy ||
      memoryLocked.current ||
      coreDown
    )
      throw Error("入力・AI処理を終え、同じ作品の原稿を開いてください");
    if (!(await saveAll())) throw Error("原稿と構成を保存してください");
    const target = current.id;
    if (params.action === "preview")
      return api.call("scene.transform.preview", {
        project_id: pid,
        node_id: target,
        kind: params.kind,
        title: params.title,
        point: params.point,
      });
    beginProjectChange();
    try {
      const result = await api.call(
        params.action === "undo"
          ? "scene.transform.undo"
          : "scene.transform.apply",
        {
          project_id: pid,
          ...params,
          operation_id: params.operation_id || crypto.randomUUID(),
        },
      );
      const structure = await api.call("project.structure", {
        project_id: pid,
      });
      setNodes(structure.nodes);
      const ids = new Set<string>(structure.nodes.map((n: Node) => n.id));
      removeTabs(
        Object.keys(docsRef.current).filter(
          (id) => docsRef.current[id].pid === pid && !ids.has(id),
        ),
      );
      for (const doc of Object.values(docsRef.current).filter(
        (d) => d.pid === pid && ids.has(d.id),
      )) {
        const d = await api.call("document.read", {
          project_id: pid,
          node_id: doc.id,
        });
        for (const engine of enginesFor(doc.id))
          engine.replaceAllUndoable(d.content);
        updateDocs((prev) => ({
          ...prev,
          [doc.id]: { ...prev[doc.id], ...d, dirty: false, saving: false },
        }));
      }
      await openNode(result.node_id || target);
      await annotationController.changed(pid);
      return result;
    } finally {
      endProjectChange();
    }
  }
  const savedViews = (compact = false) => (
    <SavedViews
      key={`views:${workspace}:${pid}:${compact}`}
      pid={pid}
      nodes={nodes}
      locked={!ready || !!memoryState?.locked || coreDown}
      compact={compact}
      open={(id) => openNode(id)}
      read={features.continuous ? readSavedView : undefined}
      manage={() => (compact ? manageSavedViews() : editWritingTab("metadata"))}
      matrix={
        features.planning
          ? (ids, name, collectionId) => {
              setViewFilter({ ids, name, collectionId });
              openStoryTool("matrix");
            }
          : undefined
      }
    />
  );
  const commands = [
    ...Object.entries(storyToolLabels).map(([id, name]) => ({
      id: `story:${id}`,
      name,
      key: "",
      run: () => openStoryTool(id as StoryTool),
    })),
    ...aiActions.map((name, index) => ({
      id: `aiAction:${index}`,
      name: `選択範囲を${name}`,
      key: "",
      run: () => prepareAIAction(name),
    })),
    {
      id: "revisionWorkspace",
      name: "統合推敲を開く",
      key: "",
      run: () => {
        setReviewOpen(true);
        setWritingOpen(false);
        setContinuousOpen(false);
        setBrowserOpen(false);
      },
    },
    {
      id: "dockedPlanning",
      name: "構成と本文を並べる",
      key: "",
      run: () => {
        setPlanningOpen(false);
        setPlanningDocked(true);
        setSidebar(false);
        setAiVisible(false);
      },
    },
    {
      id: "quickReference",
      name: "設定資料をクイック参照",
      key: "Ctrl+Alt+r",
      run: () => showQuickReference(),
    },
    {
      id: "navigateBack",
      name: "原稿の前の位置へ戻る",
      key: "Alt+ArrowLeft",
      run: () => safe(() => navigateDocument(-1)),
    },
    {
      id: "navigateForward",
      name: "原稿の次の位置へ進む",
      key: "Alt+ArrowRight",
      run: () => safe(() => navigateDocument(1)),
    },
    {
      id: "lastEdit",
      name: "最後の編集位置へ移動",
      key: "",
      run: () => safe(() => navigateDocument("edit")),
    },
    ...["ruby", "bouten", "annotation", "consult"].map((id) => ({
      id,
      name: {
        ruby: "選択した本文にルビを付ける",
        bouten: "選択した本文に傍点を付ける（《《文字》》）",
        annotation: "原稿の注釈を開く",
        consult: "選択範囲の相談",
      }[id]!,
      key: "",
      run: () => toolbarAction(id),
    })),
    {
      id: "today-desk",
      name: "今日の執筆机を開く",
      key: "",
      run: openTodayDesk,
    },
    {
      id: "search",
      name: "全文検索を開く",
      key: keybindings.search,
      run: () => openWorkspaceSearch(),
    },
    {
      id: "focus",
      name: focusMode ? "集中モードを終了" : "集中モードで執筆",
      key: keybindings.focus,
      run: toggleFocus,
    },
    {
      id: "help",
      name: "使い方・ショートカット",
      key: keybindings.help,
      run: () => showHelp(),
    },
    {
      id: "drafts",
      name: "復旧用原稿を確認",
      key: "",
      run: () =>
        safe(async () => {
          await loadRecoveries();
          setModal({ type: "recovery-list" });
        }),
    },
    {
      id: "theme",
      name: "明るい／暗いテーマを切り替える",
      key: "",
      run: () => setTheme((value) => (value === "dark" ? "light" : "dark")),
    },
    ...(Object.keys(UI_THEME_STYLES) as Array<keyof typeof UI_THEME_STYLES>).map(
      (id) => ({
        id: `themeStyle:${id}`,
        name: `テーマ変更: ${UI_THEME_STYLES[id].label}（${UI_THEME_STYLES[id].eng}）`,
        key: "",
        run: () => {
          const meta = UI_THEME_STYLES[id];
          updateWorkspaceUI({ uiStyle: id });
          setTheme(meta.recommendedTheme);
          setUI((prev) =>
            normalizeUI({
              ...prev,
              custom: { ...prev.custom, radius: meta.radius },
            }),
          );
        },
      }),
    ),
    {
      id: "zoomReset",
      name: "UI拡大率を 100% に戻す",
      key: "Ctrl+0",
      run: () => updateWorkspaceUI({ uiScale: 100 }),
    },
    {
      id: "floatingScratchpad",
      name: "一時メモ（画面内子ウィンドウ）を開く",
      key: "",
      run: () => openFloating("scratchpad"),
    },
    {
      id: "floatingReference",
      name: "参照資料（画面内子ウィンドウ）を開く",
      key: "",
      run: () => openFloating("reference"),
    },
    {
      id: "detachedPreview",
      name: "縦横プレビューを別ウィンドウで開く",
      key: "",
      run: () => void safe(() => openDetached("preview")),
    },
    {
      id: "detachedReference",
      name: "資料ビューを別ウィンドウで開く",
      key: "",
      run: () => void safe(() => openDetached("reference")),
    },
    {
      id: "forkStudio",
      name: "作品・物語を分岐（分岐スタジオ）",
      key: "",
      run: () => {
        if (pid) setForkStudio({ open: true, tab: "create" });
      },
    },
    {
      id: "forkLineage",
      name: "分岐ツリー・元作品と比較",
      key: "",
      run: () => {
        if (pid) setForkStudio({ open: true, tab: "lineage" });
      },
    },
    {
      id: "aiHarnessApi",
      name: "AIハーネス・外部API設定を開く",
      key: "",
      run: () => setHarnessModal({ open: true, tab: "harnesses" }),
    },
    {
      id: "shortStoryMode",
      name: shortStoryMode ? "短編モードを終了" : "短編モードに切り替え",
      key: "",
      run: toggleShortStoryMode,
    },
    {
      id: "dashboard",
      name: dashboardOpen
        ? "執筆ダッシュボードを閉じる"
        : "執筆ダッシュボードを開く（目標・進捗・起動回数・時計）",
      key: "",
      run: () => {
        setFocusMode(false);
        setDashboardOpen((v) => !v);
      },
    },
    {
      id: "makingStats",
      name: "作品の制作統計・インポートを開く",
      key: "",
      run: () => openMakingStudio("stats"),
    },
    {
      id: "makingReplay",
      name: "執筆メイキング・タイムラプスをリプレイ",
      key: "",
      run: () => openMakingStudio("replay"),
    },
    {
      id: "openPlotHub",
      name: "フラットなプロットを開く / 作成",
      key: "",
      run: () => void safe(() => openOrCreatePlotHub(shortStoryMode)),
    },
    {
      id: "aiOrganizeHierarchy",
      name: "プロット・下書きをAIで自動階層分け",
      key: "",
      run: () => {
        if (pid) setHierarchyModalOpen(true);
      },
    },
    {
      id: "chimeraStudio",
      name: "Chimera 囲いオーケストレーターを開く（並列・監督・Vibe）",
      key: "",
      run: () => {
        if (pid) setChimeraModalOpen(true);
      },
    },
    {
      id: "crunchStudio",
      name: "追い込み・X自動投稿・Google Drive同期を開く",
      key: "",
      run: () => {
        if (pid) setCrunchModal({ open: true, tab: "crunch" });
      },
    },
    {
      id: "crunchQuickSprint",
      name: "25分・1,000字の集中スプリントを今すぐ開始",
      key: "",
      run: () => {
        if (pid && !sprintState.active) {
          void startCrunchSprint(25 * 60, 1000, "25分集中スプリント");
        }
      },
    },
    {
      id: "xAutoPost",
      name: "今の進捗を X へ投稿 / 投稿画面を開く",
      key: "",
      run: () => {
        if (pid) void safe(() => postCrunchToX("manual", undefined, { manual: true }));
      },
    },
    {
      id: "gdriveSync",
      name: "現在の作品を Google Drive へ今すぐ同期",
      key: "",
      run: () => {
        if (pid) void syncGDriveProject();
      },
    },
    {
      id: "snippet",
      name: "スニペットを検索して挿入",
      key: keybindings.snippet,
      run: () => {
        setPalette("snippet");
        setPaletteQuery("");
      },
    },
    {
      id: "selectionSnippet",
      name: "選択した文章をスニペットに登録",
      key: "",
      run: snippetFromSelection,
    },
    {
      id: "formatBold",
      name: "選択範囲を太字にする",
      key: "",
      run: () => formatWriting("**", "**"),
    },
    {
      id: "formatDialogue",
      name: "選択範囲を会話括弧で囲む",
      key: "",
      run: () => formatWriting("「", "」"),
    },
    {
      id: "self-care",
      name: "自己改善ループを開く",
      key: "",
      run: () => {
        setPanel("settings");
        setSidebar(true);
      },
    },
    {
      id: "self-care-run",
      name: "今すぐ自己点検・改善",
      key: "",
      run: () =>
        safe(async () => setCareState(await api.system("self-care.run"))),
    },
    {
      id: "recover",
      name: "原稿から作品構造を復旧",
      key: "",
      run: () =>
        safe(async () => {
          const recovered = await api.call("project.recover", {
            project_id: pid,
          });
          await switchProject(pid);
          setReady(true);
          setMessage(recovered.warning);
        }),
    },
    ...plugins
      .filter((pl) => enabledIds.has(pl.plugin_id))
      .flatMap((pl) =>
        (pl.commands || []).map((c: any) => ({
          id: c.id,
          name: c.title,
          key: c.key || "",
          run: () => {
            setPanel("plugins");
            setSidebar(true);
            safe(async () => {
              const result = await api.system("plugins.run", {
                plugin_id: pl.plugin_id,
                command_id: c.id,
              });
              setPluginResults((prev) => ({ ...prev, [pl.plugin_id]: result }));
            });
          },
        })),
      ),
    {
      id: "save",
      name: "原稿を保存",
      key: keybindings.save,
      run: () => safe(saveAll),
    },
    {
      id: "importDocx",
      name: "DOCXの編集差分を取り込む",
      key: "",
      run: () => safe(importDocx),
    },
    {
      id: "newProject",
      name: "新しい作品",
      key: "",
      run: () => {
        setForm({ name: "" });
        setModal({ type: "project" });
      },
    },
    {
      id: "newChapter",
      name: "章を追加",
      key: "",
      run: () => newNode("chapter"),
    },
    {
      id: "newScene",
      name: "シーンを追加",
      key: "",
      run: () =>
        newNode("scene", current?.node.kind === "chapter" ? current.id : ""),
    },
    {
      id: "split",
      name: "エディタを分割",
      key: keybindings.split,
      run: () => toggleSurface(setSplit),
    },
    {
      id: "preview",
      name: "Markdownプレビュー",
      key: "",
      run: () => toggleSurface(setPreview),
    },
    {
      id: "sidebar",
      name: "サイドバーを表示／非表示",
      key: keybindings.sidebar,
      run: () => toggleSurface(setSidebar),
    },
    {
      id: "bottom",
      name: "ログパネルを表示／非表示",
      key: keybindings.bottom,
      run: () => toggleSurface(setBottom),
    },
    {
      id: "export",
      name: "DOCX / PDFを書き出す",
      key: keybindings.export,
      run: () => {
        setFocusMode(false);
        setPanel("export");
        setSidebar(true);
      },
    },
    {
      id: "ai",
      name: "AIパネルを表示／非表示",
      key: keybindings.ai,
      run: () => toggleSurface(setAiVisible),
    },
    {
      id: "backup",
      name: "ワークスペースをバックアップ",
      key: "",
      run: () => safe(() => api.system("backup.save")),
    },
    {
      id: "restore",
      name: "バックアップを復元",
      key: "",
      run: () =>
        safe(async () => {
          await api.system("backup.restore");
          setProjects(await api.call("workspace.list"));
        }),
    },
    {
      id: "openWorkspace",
      name: "ワークスペースを開く",
      key: "",
      run: () => safe(changeWorkspace),
    },
    {
      id: "import",
      name: "Markdown / TXTを取り込む",
      key: "",
      run: () => safe(importText),
    },
    {
      id: "reference",
      name: "現在の文書を資料ペインに開く",
      key: "",
      run: () => {
        setFocusMode(false);
        if (current) safe(() => openNode(current.id, "reference", current.pid));
      },
    },
    {
      id: "headings",
      name: "見出しへ移動",
      key: "",
      run: () => {
        setPalette("heading");
        setPaletteQuery("");
      },
    },
    {
      id: "history",
      name: "履歴を表示",
      key: "",
      run: () => current && safe(() => showHistory(current)),
    },
    {
      id: "structureHistory",
      name: "構造の履歴から復元",
      key: "",
      run: () =>
        safe(async () =>
          setModal({
            type: "history",
            node_id: "structure",
            pid,
            files: await api.call("history.list", {
              project_id: pid,
              node_id: "structure",
            }),
          }),
        ),
    },
    {
      id: "attach",
      name: "画像・資料を取り込む",
      key: "",
      run: () => safe(importAsset),
    },
  ]
    .filter((command) => commandEnabled(command.id, features))
    .filter((command) =>
      !ready
        ? ["help", "theme"].includes(command.id)
        : pid ||
          ![
            "newChapter",
            "newScene",
            "recover",
            "structureHistory",
            "export",
            "import",
            "importDocx",
            "attach",
          ].includes(command.id),
    );
  useEffect(() => {
    function handler(e: KeyboardEvent) {
      if (
        e.ctrlKey &&
        e.altKey &&
        e.shiftKey &&
        e.key === "Backspace" &&
        !e.isComposing
      ) {
        e.preventDefault();
        e.stopPropagation();
        setUI((value) => ({
          ...value,
          custom: { ...value.custom, enabled: false },
        }));
        setFocusMode(false);
        setDeskFocus(false);
        setPanel("settings");
        setSidebar(true);
        setMessage(
          "自由なUI設定を停止しました。設定内容と未保存の原稿は保持しています。",
        );
        return;
      }
      if (projectChangeInFlight.current) {
        e.preventDefault();
        return;
      }
      if (memoryLocked.current) return;
      if (e.isComposing || composing.current) return;
      if (helpRequest) {
        if (e.key === "Escape") {
          e.preventDefault();
          setHelpRequest(null);
        }
        return;
      }
      if (e.key === "Escape") {
        if (quickReference) {
          e.preventDefault();
          closeQuickReference();
          return;
        }
        if (modal) {
          e.preventDefault();
          if (modal.busy) return;
          setModal(null);
          return;
        }
        if (snippetEditorOpen) {
          e.preventDefault();
          setSnippetEditorOpen(false);
          return;
        }
        if (palette) {
          e.preventDefault();
          setPalette("");
          return;
        }
        const openPopovers = document.querySelectorAll<HTMLDetailsElement>(
          "details.phase-menu[open], details.workflow-popover[open], details.story-tools-menu[open], details.status-details[open], details.appearance-popover[open]",
        );
        if (openPopovers.length) {
          e.preventDefault();
          for (const popover of openPopovers) popover.open = false;
          return;
        }
        if (focusMode) {
          e.preventDefault();
          toggleFocus();
          return;
        }
      }
      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        if (e.key === "=" || e.key === "+") {
          e.preventDefault();
          updateWorkspaceUI({ uiScale: clampUIScale(workspaceUI.uiScale + 10) });
          return;
        }
        if (e.key === "-") {
          e.preventDefault();
          updateWorkspaceUI({ uiScale: clampUIScale(workspaceUI.uiScale - 10) });
          return;
        }
        if (e.key === "0") {
          e.preventDefault();
          updateWorkspaceUI({ uiScale: 100 });
          return;
        }
      }
      const normalized = [
        e.ctrlKey || e.metaKey ? "Ctrl" : "",
        e.altKey ? "Alt" : "",
        e.shiftKey ? "Shift" : "",
        e.key.toLowerCase(),
      ]
        .filter(Boolean)
        .join("+");
      const same = (key: string) =>
        key.toLowerCase() === normalized.toLowerCase();
      if (same(keybindings.help)) {
        e.preventDefault();
        // Monaco also binds F1; do not open its floating command menu beneath the guide.
        e.stopPropagation();
        showHelp();
        return;
      }
      if (
        (modal ||
          snippetEditorOpen ||
          forkStudio.open ||
          harnessModal.open ||
          hierarchyModalOpen ||
          chimeraModalOpen ||
          makingStudio.open ||
          crunchModal.open) &&
        !same(keybindings.save)
      )
        return;
      if (same(keybindings.palette)) {
        e.preventDefault();
        setPalette("command");
        setPaletteQuery("");
      } else if (same(keybindings.quick)) {
        e.preventDefault();
        setPalette("file");
        setPaletteQuery("");
      } else {
        const command = commands.find((c) => c.key && same(c.key));
        if (command) {
          e.preventDefault();
          command.run();
        }
      }
    }
    document.addEventListener("keydown", handler, true);
    return () => document.removeEventListener("keydown", handler, true);
  }, [keybindings, commands, workspaceUI.uiScale]);
  useEffect(() => {
    function closePopovers(event: PointerEvent) {
      const target = event.target as globalThis.Node | null;
      const openPopovers = document.querySelectorAll<HTMLDetailsElement>(
        "details.phase-menu[open], details.workflow-popover[open], details.story-tools-menu[open], details.status-details[open], details.appearance-popover[open]",
      );
      for (const popover of openPopovers) {
        if (!target || !popover.contains(target)) popover.open = false;
      }
    }
    document.addEventListener("pointerdown", closePopovers);
    return () => document.removeEventListener("pointerdown", closePopovers);
  }, []);
  useEffect(() => {
    const start = () => {
        composing.current = true;
      },
      end = () => {
        composing.current = false;
        if (memoryLocked.current) {
          for (const engine of Object.values(editorRefs.current))
            engine.setReadOnly(true);
          const root = document.querySelector<HTMLElement>(".app");
          if (root) root.inert = true;
        }
        setCompositionEpoch((v) => v + 1);
      };
    document.addEventListener("compositionstart", start);
    document.addEventListener("compositionend", end);
    return () => {
      document.removeEventListener("compositionstart", start);
      document.removeEventListener("compositionend", end);
    };
  }, []);
  useEffect(() => {
    const block = (event: Event) => {
      if (
        !memoryLocked.current ||
        (event.target as Element)?.closest?.(".memory-protection")
      )
        return;
      // Let an existing IME composition finish; prevent new edits/commands.
      if (
        composing.current &&
        ((event as InputEvent).isComposing ||
          event.type.startsWith("composition"))
      )
        return;
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    const types = ["beforeinput", "keydown", "paste", "drop", "click"];
    for (const type of types) document.addEventListener(type, block, true);
    return () => {
      for (const type of types) document.removeEventListener(type, block, true);
    };
  }, []);
  const availableSnippets = useMemo(() => {
    const result: Snippets = { ...writingTemplates, ...snippets };
    for (const plugin of plugins.filter((pl) => enabledIds.has(pl.plugin_id))) {
      try {
        const data = plugin.snippets || {};
        validateSnippets(data);
        for (const [name, s] of Object.entries(data)) {
          if (Object.keys(result).length >= 512 && !Object.hasOwn(result, name))
            break;
          Object.defineProperty(result, name, {
            value: s,
            enumerable: true,
            configurable: true,
            writable: true,
          });
        }
      } catch {
        /* Invalid optional definitions must not break manuscript editing. */
      }
    }
    return result;
  }, [snippets, plugins, enabled]);
  useEffect(() => {
    if (!features.snippets) return;
    const completion = registerSnippets(availableSnippets);
    return () => completion.dispose();
  }, [availableSnippets, features.snippets]);
  useEffect(() => {
    if (!pid || !markdownTools) return;
    const links = registerDocumentLinks(pid, nodes);
    return () => links.dispose();
  }, [pid, nodes, markdownTools]);
  useEffect(() => {
    releaseClosedDocumentModels(
      new Set(
        tabs.flatMap((id) => {
          const d = docsRef.current[id];
          return d ? [`novel://${d.pid}/${id}.md`] : [];
        }),
      ),
    );
  }, [tabs, workspace]);
  async function changeWorkspace() {
    if (workspaceChanging.current) return;
    workspaceChanging.current = true;
    const previousWorkspace = workspace;
    const initialized = journalContext.current.ready;
    let choosing = false;
    settingsAutosave.suspend();
    try {
      if (!(await saveAll())) {
        if (initialized) settingsAutosave.resume();
        report("未保存の文書を解決してから切り替えてください");
        return;
      }
      await recoveryWork.current;
      // Drain older writes and persist the latest selection before Main can
      // redirect RPCs to a different workspace. Keep the timer stopped during
      // the dialog and until initialize has committed the new settings.
      if (initialized) await settingsAutosave.flush();
      choosing = true;
      const result = await api.system("workspace.choose");
      if (!result) {
        if (initialized) settingsAutosave.resume();
        return;
      }
      setReady(false);
      documentLoader.reset();
      recoveryOwned.current.clear();
      recoveryPending.current.clear();
      recoveryFailures.current.clear();
      recoveryAvailable.current = false;
      setRecoveryItems([]);
      setRecoveryIssues(0);
      checks.current.clear();
      checkErrors.current.clear();
      updateDocs(() => ({}));
      setTabs([]);
      setActive("");
      setSecondary("");
      setReference("");
      setPid("");
      setNodes([]);
      setJobs([]);
      setEnabled([]);
      await startWorkbench();
    } catch (error) {
      const info = choosing
        ? await api.system("workspace.info").catch(() => null)
        : { root: previousWorkspace };
      if (info?.root === previousWorkspace) {
        if (initialized) settingsAutosave.resume();
      }
      else {
        // A lost reply can follow a successful Main-side switch. Do not write
        // the old snapshot until startup has loaded the current workspace.
        setReady(false);
        setStartupError(describeError(error));
      }
      throw error;
    } finally {
      workspaceChanging.current = false;
    }
  }
  async function importDocx() {
    if (!features.ai)
      throw new Error("AIアシスタントをオンにして差分を確認してください");
    if (!current) throw new Error("比較する原稿を開いてください");
    if (!(await saveAll())) throw new Error("先に保存競合を解決してください");
    const source = await api.system("import.docx", { project_id: current.pid });
    if (!source) return;
    const proposal = await api.call("document.propose", {
      project_id: current.pid,
      node_id: current.id,
      revision: docsRef.current[current.id].revision,
      after: source.content,
    });
    setProposals((prev) => [proposal, ...prev]);
    setAiVisible(true);
    setMessage("DOCX取込差分を確認してください。承認前の本文は変わりません。");
  }
  async function importText() {
    if (!pid) return;
    for (const f of await api.system("import.text")) {
      await api.call("node.create", {
        project_id: pid,
        title: f.name,
        kind: "scene",
        parent: "",
        content: f.content,
      });
    }
    await refresh();
  }
  async function importAsset() {
    if (!pid) return;
    const asset = await api.system("import.asset", { project_id: pid });
    if (asset) {
      setMessage(`取込済み: ${asset.path}`);
      if (current)
        editorRefs.current[focusPane]?.insertSnippet(
          `![\${1:説明}](${asset.markdown_path})`,
        );
    }
  }
  async function search() {
    setSearching(true);
    try {
      setHits(
        await api.call("search", {
          query,
          ...(!searchAll && pid ? { project_id: pid } : {}),
        }),
      );
    } finally {
      setSearching(false);
    }
  }
  useEffect(() => {
    if (panel === "search") {
      const timer = setTimeout(
        () => safe(search),
        hardwareSettings.searchDebounceMs,
      );
      return () => clearTimeout(timer);
    }
  }, [query, searchAll, panel, pid, hardwareSettings.searchDebounceMs]);
  async function showHistory(d: Doc) {
    const files = await api.call("history.list", {
      project_id: d.pid,
      node_id: d.id,
    });
    setModal({ type: "history", files, pid: d.pid, node_id: d.id });
  }
  function loadPreset(id: string) {
    const p = presets.find((p) => p.id === id) || defaultPreset;
    setPreset(p);
    setSelected(p.node_ids || []);
    if (p.format) setFormat(p.format);
    setSelectionOrder(p.selection_order || false);
  }
  async function previewExport() {
    if (!features.preview || !(await saveAll()))
      throw Error("原稿を保存し、プレビューを有効にしてください");
    const range = exportRange
      ? editorRefs.current[focusPane]?.selection()
      : null;
    if (exportRange && !range)
      throw Error("出力する本文範囲を選択してください");
    setExportReading({
      request: {
        project_id: pid,
        node_ids: [...selected],
        selection_order: selectionOrder,
        ...(range && current
          ? {
              range: {
                node_id: current.id,
                revision: docsRef.current[current.id].revision,
                start: range.start,
                end: range.end,
              },
            }
          : {}),
      },
      preset: { ...preset },
      created: Date.now(),
    });
    setStoryTool(undefined);
    setPreview(false);
    setContinuousOpen(false);
    setWritingOpen(false);
    setAiVisible(false);
  }
  async function exportDoc(
    batchFormats?: string[],
    reading?: ExportReadingRequest,
  ) {
    if (!featureRef.current.export) throw Error("出力は設定でオフになっています");
    if (!(await saveAll())) {
      report("未保存の原稿を解決してから出力してください");
      return;
    }
    const range = reading
      ? reading.request.range
      : exportRange
        ? editorRefs.current[focusPane]?.selection()
        : null;
    if (!reading && exportRange && !range)
      throw new Error("エディタで出力したい範囲を選択してください");
    for (const outputFormat of batchFormats || [format]) {
      const result = await api.call("export.submit", {
        project_id: reading?.request.project_id || pid,
        format: outputFormat,
        node_ids: reading?.request.node_ids || selected,
        preset: reading?.preset || preset,
        selection_order: reading?.request.selection_order ?? selectionOrder,
        ...(reading?.request.range
          ? { range: reading.request.range }
          : range && current
            ? {
                range: {
                  node_id: current.id,
                  revision: docsRef.current[current.id].revision,
                  start: range.start,
                  end: range.end,
                },
              }
            : {}),
        title: projectIndex.get(pid)?.name,
      });
      setJobs((prev) => [
        {
          id: result.job_id,
          state: "queued",
          percent: 0,
          diagnostics: [],
          artifacts: [],
        },
        ...prev,
      ]);
    }
    setBottom(true);
  }
  useEffect(() => {
    const running = jobs.filter(
      (j) => j.state === "queued" || j.state === "running",
    );
    if (!running.length) return;
    const timer = setTimeout(
      () =>
        safe(async () => {
          for (const j of running) {
            const status = await api.call("export.status", { job_id: j.id });
            setJobs((prev) => prev.map((x) => (x.id === j.id ? status : x)));
            if (
              status.state === "succeeded" &&
              status.artifacts[0]?.endsWith(".pdf")
            ) {
              setPdfUrl(status.preview_url);
              setExportReading(undefined);
              setPreview(false);
            }
          }
        }),
      350,
    );
    return () => clearTimeout(timer);
  }, [jobs]);
  async function sendAi(reviewMode = false) {
    if (!features.ai)
      throw new Error("AIアシスタントは設定でオフになっています");
    if (!current) return;
    if (current.pid !== pid)
      throw new Error("AIの対象作品を、原稿と同じ作品へ切り替えてください");
    const ids = aiScope.length ? aiScope : [current.id];
    const prepared = aiActionSource.current;
    if (
      prepared &&
      (prepared.pid !== pid ||
        prepared.id !== current.id ||
        prepared.content !== current.content ||
        !ids.includes(prepared.id))
    )
      throw Error(
        "選択範囲または許可範囲が変わりました。目的別の依頼を準備し直してください",
      );
    if (!(await saveAll())) {
      report("送信前に未保存の文書を解決してください");
      return;
    }
    setModal({ type: "consent", ids, reviewMode });
  }
  async function inspectEvidence(source: any) {
    const d = await api.call("document.read_range", {
      project_id: pid,
      node_id: source.node_id,
      revision: source.revision,
      start: source.start,
      end: source.end,
    });
    setModal({ type: "evidence", source, content: d.content });
  }
  async function confirmAi() {
    const ids = modal.ids;
    const reviewMode = modal.reviewMode;
    const prepared = aiActionSource.current;
    if (prepared) {
      const doc = docsRef.current[prepared.id];
      const saved = await api.call("document.read", {
        project_id: prepared.pid,
        node_id: prepared.id,
      });
      if (
        prepared.pid !== pid ||
        !ids.includes(prepared.id) ||
        !doc ||
        doc.dirty ||
        doc.content !== prepared.content ||
        saved.content !== prepared.content
      )
        throw Error(
          "準備後に本文または許可範囲が変わりました。目的別の依頼を準備し直してください",
        );
    }
    aiActionSource.current = undefined;
    setModal(null);
    setChat((prev) => [...prev, { role: "user", text: aiPrompt }]);
    setAiBusy(true);
    try {
      await api.system(reviewMode ? "review.run" : "ai.send", {
        project_id: pid,
        session_id: sessionId,
        ...(reviewMode
          ? { passes: ["orthography", "perspective", "causality"] }
          : { task_id: aiTaskId, mode: aiMode }),
        node_ids: ids,
        ...(current && ids.includes(current.id)
          ? { focus_node_id: current.id }
          : {}),
        prompt: aiPrompt,
        provider,
        model:
          provider === "custom_api"
            ? activeApiProfile?.model || model || "custom"
            : model,
        reasoning_effort: reasoningEffort,
        endpoint,
        ...(provider === "custom_api" && activeApiProfile
          ? { api_profile_id: activeApiProfile.id }
          : {}),
        consented: true,
      });
      setAiPrompt("");
    } catch (e) {
      setAiBusy(false);
      throw e;
    }
  }
  async function applyProposal(prop: any) {
    if (
      applyingProposal ||
      composing.current ||
      locks.current.has(prop.node_id)
    )
      return;
    if (
      !docsRef.current[prop.node_id] ||
      !enginesFor(prop.node_id, prop.project_id).length
    )
      await openNode(prop.node_id, "main", prop.project_id);
    const d = docsRef.current[prop.node_id];
    if (d?.dirty || d?.saving || d?.conflict) {
      report("適用前に未保存・競合の原稿を解決してください");
      return;
    }
    if (
      !d ||
      d.pid !== prop.project_id ||
      d.revision !== prop.revision ||
      d.content !== prop.before
    ) {
      report(
        "CONFLICT: 表示中の原稿が比較元と一致しません。最新版を読み込んで差分を確認してください",
      );
      return;
    }
    locks.current.add(prop.node_id);
    setApplyingProposal(prop.node_id);
    try {
      const until = Date.now() + 10_000;
      while (!enginesFor(prop.node_id, prop.project_id).length) {
        if (Date.now() >= until)
          throw new Error(
            "TIMEOUT: 適用先のエディタを開けません。提案を保持しています",
          );
        await new Promise((resolve) => setTimeout(resolve, 30));
      }
      const latest = docsRef.current[prop.node_id];
      if (
        !latest ||
        latest.pid !== prop.project_id ||
        latest.dirty ||
        latest.saving ||
        latest.conflict ||
        latest.revision !== prop.revision ||
        latest.content !== prop.before
      )
        throw new Error(
          "CONFLICT: 適用先の原稿が変わりました。最新版を確認してください",
        );
      const result = await api.call("ai.apply", {
        proposal_id: prop.id,
        approved: true,
        proposal_digest: prop.digest,
        base_revision: prop.revision,
      });
      const editor = enginesFor(prop.node_id, prop.project_id)[0];
      editor?.replaceAllUndoable(prop.after);
      const tracked = annotationController.capture(d);
      updateDocs((prev) => ({
        ...prev,
        [prop.node_id]: {
          ...prev[prop.node_id],
          content: prop.after,
          revision: result.revision,
          dirty: false,
          saving: false,
        },
      }));
      setProposals((prev) => prev.filter((p) => p.id !== prop.id));
      if (tracked)
        await annotationController
          .saved(d, result.revision, tracked)
          .catch((error) =>
            report(
              "本文は適用済みです。注釈の位置を確認してください：" +
                error.message,
            ),
          );
      if (result.proposal_cleanup_warning)
        report(result.proposal_cleanup_warning);
      setModal(null);
    } finally {
      locks.current.delete(prop.node_id);
      setApplyingProposal(null);
    }
  }
  function closeTab(id: string) {
    const d = docsRef.current[id];
    if (d?.dirty || d?.saving) {
      setModal({ type: "close-tab", id });
      return;
    }
    safe(async () => {
      await journalDrafts();
      await journalDrafts();
      removeTab(id);
    });
  }
  function removeTab(id: string) {
    removeTabs([id]);
  }
  function removeTabs(ids: string[]) {
    const removed = new Set(ids);
    setTabs((prev) => prev.filter((t) => !removed.has(t)));
    if (removed.has(active)) setActive(tabs.find((t) => !removed.has(t)) || "");
    if (removed.has(secondary)) setSecondary("");
    if (removed.has(reference)) setReference("");
    if (
      (focusPane === "secondary" && removed.has(secondary)) ||
      (focusPane === "reference" && removed.has(reference))
    )
      setFocusPane("main");
    updateDocs((prev) => {
      const next = { ...prev };
      for (const id of removed) delete next[id];
      return next;
    });
    for (const id of removed) {
      checkErrors.current.delete(id);
      saveAttempts.current.delete(id);
    }
  }
  function renderEditor(id: string, pane: string) {
    const d = docs[id];
    if (!d)
      return (
        <div className="empty-editor">
          <FileText size={30} />
          <p>文書を選択してください</p>
        </div>
      );
    return (
      <div
        className="editor-pane"
        data-pane={pane}
        onFocus={() => setFocusPane(pane)}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          const id = e.dataTransfer.getData("novel-tab");
          if (id) safe(() => openNode(id, pane, docs[id]?.pid || pid));
        }}
      >
        <div className="breadcrumbs">
          <span>{projectIndex.get(d.pid)?.name}</span>
          <ChevronRight size={12} />
          <span>{d.node.title}</span>
          <span className="spacer" />
          <GuideButton section="02" label="原稿編集の使い方" />
          <DocumentOutline
            key={`${pane}:${d.id}`}
            content={d.content}
            jump={(line) => {
              const editor = editorRefs.current[pane];
              if (editor?.path.endsWith(`/${d.id}.md`)) {
                void safe(() => openNode(d.id, pane, d.pid, line, true));
              }
            }}
          />
          <button title="履歴" onClick={() => safe(() => showHistory(d))}>
            <Clock size={14} />
          </button>
          <button
            hidden={!features.split}
            title="右側で開く"
            onClick={() => safe(() => openNode(d.id, "secondary", d.pid))}
          >
            <Columns2 size={14} />
          </button>
        </div>
        {d.conflict && (
          <div className="conflict">
            外部変更と競合しています。
            <button onClick={() => setModal({ type: "conflict", id: d.id })}>
              変更を確認
            </button>
          </div>
        )}
        {d.saveError && !d.conflict && (
          <div className="conflict" role="alert">
            保存できませんでした。未保存の本文を保持しています。
            <button onClick={() => safe(() => saveDoc(id))}>
              保存を再試行
            </button>
          </div>
        )}
        <div
          className="prose-editor-host"
          data-prose-width={ui.proseWidth}
          style={{
            maxWidth: ["32", "40", "48"].includes(ui.proseWidth)
              ? `${Number(ui.proseWidth) * fontSize + (lineNumbers ? 80 : 36)}px`
              : undefined,
          }}
        >
          <MarkdownEditor
            path={`novel://${d.pid}/${d.id}.md`}
            eol={d.eol}
            theme={theme}
            fontSize={fontSize}
            editorFont={ui.editorFont}
            reduceMotion={ui.reduceMotion}
            customFontFamily={customUI.editorFontFamily}
            customColors={effectiveColors}
            lineHeight={ui.lineHeight}
            textFocus={ui.textFocus}
            typewriter={ui.typewriter}
            lineNumbers={lineNumbers}
            wrap={wrap}
            proseGuide={workspaceUI.proseGuide}
            readOnly={
              !ready ||
              (!!memoryState?.locked && !composing.current) ||
              applyingProposal === d.id ||
              restoringSnapshot
            }
            value={d.content}
            onChange={(v) => {
              queueMicrotask(() => {
                const editor = editorRefs.current[pane],
                  location = editor?.location();
                if (
                  location &&
                  editor?.projectId === d.pid &&
                  editor.path === `/${d.id}.md`
                )
                  navigation.lastEdit = {
                    projectId: d.pid,
                    nodeId: d.id,
                    location,
                  };
              });
              void api.system("speech.stop").catch(() => {});
              lastInputAt.current = Date.now();
              const value = (v || "").replace(
                /\r?\n/g,
                d.eol === "CRLF" ? "\r\n" : "\n",
              );
              updateDocs((prev) => ({
                ...prev,
                [id]: {
                  ...prev[id],
                  content: value,
                  // A newly edited buffer can retry a previously failed journal write.
                  dirty: true,
                  saveError: undefined,
                },
              }));
              scheduleMakingEdit(id, d.node.title, d.node.kind, value);
              recoveryFailures.current.delete(id);
            }}
            onReady={(ed) => {
              editorRefs.current[pane] = ed;
              ed.setReadOnly(
                !journalContext.current.ready ||
                  (memoryLocked.current && !composing.current),
              );
              applyPendingJump(ed, pane);
              // A first Quick Open may still be loading the lazy editor runtime.
              if (pane === "main") focusRequestedEditor(ed);
            }}
            onFocus={() => setFocusPane(pane)}
            onViewReady={(ed) => {
              void annotationController.attach(id, ed).catch(report);
              applyPendingJump(ed, pane);
              if (pane === "main") restorePendingLocation(ed);
            }}
            onReference={(target) => showQuickReference(target, pane, false)}
            onSelectionChange={(sel) => {
              if (pane === "main") {
                setEditorSelection(sel);
                if (sel) setSelectionDismissed(false);
              }
            }}
            onQuickLookup={(lookup) =>
              showQuickReference(undefined, pane, false, lookup)
            }
            onDispose={(ed) => {
              if (editorRefs.current[pane] === ed)
                delete editorRefs.current[pane];
            }}
          />
        </div>
      </div>
    );
  }
  const treeOpen = useCommittedCallback((id: string, reference: boolean) => {
    void safe(() => openNode(id, reference ? "reference" : "main"));
  });
  const treeEdit = useCommittedCallback(editNode);
  const treeReorder = useCommittedCallback((node: Node, delta: number) => {
    void safe(() => reorder(node, delta));
  });
  const treeDrop = useCommittedCallback((source: string, target: Node) => {
    void safe(() => dropNode(source, target));
  });
  const treeToggle = useCommittedCallback((id: string) =>
    setExpanded((prev) => ({ ...prev, [id]: !(prev[id] ?? true) })),
  );
  const manuscriptPreview = useNavigablePreview({
    enabled:
      (preview ||
        (split && features.split && workspaceUI.secondaryPaneKind === "preview") ||
        workspaceUI.floatingWindows.some(
          (w) => !w.minimized && w.kind === "preview",
        )) &&
      !planningOpen,
    key: current ? `${workspace}:${current.pid}:${current.id}` : "",
    content: current?.content || "",
    projectId: current?.pid || "",
    documentPath: current?.node.path || "",
    delay: hardwareSettings.previewDebounceMs,
  });
  const headingEntries = useMemo(
    () =>
      palette === "heading"
        ? documentHeadings(current?.content || "", paletteQuery).entries
        : [],
    [palette, current?.id, current?.content, paletteQuery],
  );
  const normalizedSessionQuery = sessionQuery.toLocaleLowerCase();
  const normalizedPaletteQuery = paletteQuery.toLowerCase();
  const filteredSessions = sessions.filter(
    (s) =>
      (!sessionQuery ||
        String(s.title || s.id)
          .toLocaleLowerCase()
          .includes(normalizedSessionQuery)) &&
      (sessionMode === "all" || s.mode === sessionMode),
  );
  const paletteItems =
    palette === "heading"
      ? headingEntries.map(({ title, line }) => ({
          id: String(line),
          name: title,
          key: "行 " + line,
          run: () => {
            editorRefs.current[focusPane]?.jump(line);
            editorRefs.current[focusPane]?.focus();
          },
        }))
      : palette === "command"
        ? sortCommandsByPhase(
            commands.filter((c) =>
              c.name.toLowerCase().includes(normalizedPaletteQuery),
            ),
            paletteQuery,
          ).map((c) => ({
            ...c,
            description: commandDescriptions[c.id],
          }))
        : palette === "snippet"
          ? findSnippets(availableSnippets, paletteQuery)
              .slice(0, 50)
              .map(([name, s]) => ({
                id: name,
                name,
                key: snippetPrefix(s),
                run: () => insertWritingSnippet(name, s),
              }))
          : nodes
              .filter((n) =>
                n.title.toLowerCase().includes(normalizedPaletteQuery),
              )
              .map((n) => ({
                id: n.id,
                name: n.title,
                key: n.kind,
                run: () =>
                  safe(() => openNode(n.id, "main", pid, undefined, true)),
              }));
  const memoryProtection = memoryState?.locked
    ? createPortal(
        <section
          className="memory-protection"
          role="alertdialog"
          aria-modal="true"
          aria-label="メモリ上限による入力停止"
        >
          <h2>メモリ保護 · 入力を一時停止しています</h2>
          <p>{memoryState.message}</p>
          <p>
            アプリ全体:{" "}
            {((memoryState.sample?.totalBytes || 0) / 1024 ** 3).toFixed(2)} GiB
            / 上限 4 GiB
          </p>
          <p>未保存本文とUndoを保持しています。原稿を自動削除しません。</p>
          <ul>
            {memoryState.sample?.processes
              .slice()
              .sort((a, b) => b.residentBytes - a.residentBytes)
              .slice(0, 5)
              .map((p) => (
                <li key={p.pid}>
                  {p.role || "子プロセス"} (PID {p.pid}):{" "}
                  {(p.residentBytes / 1024 ** 2).toFixed(1)} MiB
                </li>
              ))}
          </ul>
          {memoryState.logFile && <p>原因ログ: {memoryState.logFile}</p>}
          {memoryState.actions.length > 0 && (
            <p>{memoryState.actions.join("、")}</p>
          )}
          <div className="memory-actions">
            <button
              onClick={() => safe(() => api.system("memory.resume.refresh"))}
            >
              未保存原稿の退避を再試行
            </button>
            <button
              disabled={["logging", "repairing"].includes(memoryState.phase)}
              onClick={() =>
                safe(async () =>
                  applyMemoryState(await api.system("memory.retry")),
                )
              }
            >
              整理・再点検
            </button>
            <button
              disabled={["logging", "repairing"].includes(memoryState.phase)}
              onClick={() => safe(saveAll)}
            >
              未保存本文を保存
            </button>
            <button onClick={() => safe(() => api.system("memory.open-logs"))}>
              ログフォルダーを開く
            </button>
          </div>
          <p className="muted">3.5GiB以下の連続計測後に入力を再開します。</p>
        </section>,
        document.body,
      )
    : null;
  const hasDirtyDocs = Object.values(docs).some((d) => d.dirty);
  const navIcons: Record<string, typeof BookOpen> = {
    explorer: BookOpen,
    search: Search,
    snippets: Blocks,
    export: FileOutput,
    plugins: Plus,
    research: Globe,
  };
  const renderNavButton = (id: string, label: string) => {
    const Icon = navIcons[id] || BookOpen;
    return (
      <button
        key={id}
        data-ui-panel={id}
        data-phase={PANEL_PHASE[id as Panel]}
        title={label}
        aria-label={label}
        aria-current={panel === id && sidebar ? "page" : undefined}
        disabled={
          !ready ||
          (!pid && ["snippets", "export", "research"].includes(id))
        }
        className={panel === id && sidebar ? "active" : ""}
        onClick={() => {
          if (panel === id) setSidebar((v) => !v);
          else {
            setPanel(id as Panel);
            setSidebar(true);
          }
        }}
      >
        <Icon size={21} aria-hidden="true" />
        {ui.navigationLabels && <span className="activity-label">{label}</span>}
      </button>
    );
  };
  const customizedNavigation = isNavigationCustomized(customUI.navigation);
  return (
    <div
      className={`app${focusMode ? " is-focused" : ""}${focusMode && deskFocus ? " is-desk-focused" : ""}${shortStoryMode ? " is-short-story" : ""}${shortStoryMode && reference && referenceVisible ? " has-short-plot" : ""}`}
      data-assistant-position={ui.assistantPosition}
      data-sidebar-position={customUI.sidebarPosition}
      data-ui-region="app"
      data-prose-width={ui.proseWidth}
      data-navigation-labels={ui.navigationLabels}
      style={
        {
          "--sidebar-width": `${sidebarWidth}px`,
          "--assistant-width": `${assistantWidth}px`,
          "--bottom-height": `${workspaceUI.bottomHeight}px`,
          ...workbenchOrders(customUI.sidebarPosition, ui.assistantPosition),
        } as React.CSSProperties
      }
      inert={
        !!helpRequest ||
        restoringSnapshot ||
        (!!memoryState?.locked && !composing.current)
      }
    >
      <style data-ui-customization>{customStyles}</style>
      {memoryProtection}
      {helpRequest &&
        createPortal(
          <div inert={!!memoryState?.locked}>
            <React.Suspense
              fallback={
                <div className="overlay feature-help-overlay">
                  <section
                    className="modal"
                    role="dialog"
                    aria-modal="true"
                    aria-label="使い方を読み込み中"
                  >
                    <p role="status">使い方を読み込んでいます…</p>
                    <button onClick={() => setHelpRequest(null)}>
                      説明を閉じて作業に戻る
                    </button>
                  </section>
                </div>
              }
            >
              <HelpPanel
                request={helpRequest}
                keybindings={keybindings}
                ready={setHelpReady}
                close={() => setHelpRequest(null)}
              />
            </React.Suspense>
          </div>,
          document.body,
        )}
      {quickReference && features.research && (
        <QuickReference
          projectId={quickReference.projectId}
          targetId={quickReference.targetId}
          query={quickReference.query}
          keyboard={quickReference.keyboard}
          canPin={features.split}
          aiSelected={(id) => aiScope.includes(id)}
          read={async (id) => {
            const local = docsRef.current[id];
            if (local?.pid === quickReference.projectId) {
              const total = countCodePoints(local.content);
              return {
                content: Array.from(local.content.slice(0, 8192))
                  .slice(0, 2048)
                  .join(""),
                total,
                truncated: total > 2048,
                dirty: local.dirty,
                revision: local.revision,
              };
            }
            return api.call("document.excerpt", {
              project_id: quickReference.projectId,
              node_id: id,
            });
          }}
          pin={async (id) => {
            if (!featureRef.current.split) return;
            await openNode(id, "reference", quickReference.projectId);
            setQuickReference(undefined);
          }}
          close={closeQuickReference}
        />
      )}
      <header className="titlebar" data-ui-region="titlebar">
        {shortStoryMode ? (
          <div className="short-story-titlebar">
            <div className="short-story-brand">
              <Feather size={15} />
              <strong>{projectIndex.get(pid)?.name || "短編執筆"}</strong>
              <span className="short-story-pill">短編モード</span>
            </div>
            {shortStoryScenes.length > 0 && (
              <select
                className="short-story-scene-select"
                aria-label="場面を切り替え"
                value={active || ""}
                onChange={(e) => {
                  if (e.target.value) {
                    void safe(() =>
                      openNode(e.target.value, "main", pid, undefined, true),
                    );
                  }
                }}
              >
                {shortStoryScenes.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.title}
                  </option>
                ))}
              </select>
            )}
            <span className="spacer" />
            <div className="short-story-actions">
              <button
                type="button"
                aria-label="プロットを開閉"
                aria-pressed={Boolean(reference && referenceVisible)}
                disabled={!pid}
                onClick={() => void safe(() => openOrCreatePlotHub(true))}
              >
                <NotebookPen size={14} />
                <span>プロット</span>
              </button>
              <button
                type="button"
                aria-label="プレビュー"
                aria-pressed={preview}
                disabled={!active}
                onClick={() => setPreview((v) => !v)}
              >
                <BookOpen size={14} />
                <span>プレビュー</span>
              </button>
              {(crunchConfig.deadline.enabled || sprintState.active) && (
                <button
                  type="button"
                  className={`crunch-titlebar-btn is-active level-${crunchSnapshot.pressureLevel}`}
                  aria-label="追い込み・進捗シェア・Google Drive同期"
                  disabled={!pid}
                  onClick={() => setCrunchModal({ open: true, tab: "crunch" })}
                >
                  <Flame size={14} />
                  <span>
                    {sprintState.active
                      ? formatClockMmSs(crunchSnapshot.sprint.remainingSec)
                      : crunchSnapshot.remainingMs !== null
                        ? formatRemainingJa(crunchSnapshot.remainingMs)
                        : "追い込み"}
                  </span>
                </button>
              )}
              <button
                type="button"
                className={hasDirtyDocs ? "has-dirty" : ""}
                aria-label="保存"
                onClick={() => safe(saveAll)}
              >
                <Save size={14} />
                <span>保存</span>
              </button>
              <button
                type="button"
                className="short-story-exit-btn"
                onClick={toggleShortStoryMode}
              >
                <Minimize2 size={14} />
                <span>通常モードに戻る</span>
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="title-left">
              <div className="brand">
                <BookOpen size={17} />
                <strong>
                  NOVEL<span>IDE</span>
                </strong>
              </div>
              <button
                className="title-sidebar-toggle"
                title={`サイドバー（${keybindings.sidebar}）`}
                aria-label="サイドバー"
                aria-pressed={sidebar}
                onClick={() => toggleSurface(setSidebar)}
              >
                <PanelLeft size={16} />
              </button>
              <div
                className="document-navigation"
                role="group"
                aria-label="原稿の移動履歴"
              >
                <button
                  aria-label="原稿の前の位置へ戻る"
                  title="前の位置（Alt+←）"
                  disabled={!navigation.canBack || !ready}
                  onClick={() => safe(() => navigateDocument(-1))}
                >
                  ←
                </button>
                <button
                  aria-label="原稿の次の位置へ進む"
                  title="次の位置（Alt+→）"
                  disabled={!navigation.canForward || !ready}
                  onClick={() => safe(() => navigateDocument(1))}
                >
                  →
                </button>
                <button
                  aria-label="最後の編集位置へ移動"
                  disabled={!navigation.lastEdit || !ready}
                  onClick={() => safe(() => navigateDocument("edit"))}
                >
                  編集位置
                </button>
              </div>
            </div>
            <button
              className="command-trigger"
              disabled={!ready}
              onClick={() => {
                setPalette("command");
                setPaletteQuery("");
              }}
            >
              <Search size={14} />
              <span>文書を開く・機能を探す</span>
              <kbd>Ctrl ⇧ P</kbd>
            </button>
            <div className="title-actions">
              <div
                className="title-phase1-actions"
                role="group"
                aria-label="執筆の基本操作"
              >
                <button
                  type="button"
                  title="最小限UIの短編モードに切り替え"
                  aria-label="短編モード"
                  aria-pressed={shortStoryMode}
                  disabled={!pid || !ready}
                  onClick={toggleShortStoryMode}
                >
                  <Feather size={15} />
                  <span>短編</span>
                </button>
                <button
                  type="button"
                  title="執筆目標・進捗率・起動回数・時計のダッシュボード"
                  aria-label="執筆ダッシュボード"
                  aria-pressed={dashboardOpen}
                  disabled={!ready}
                  onClick={() => {
                    setFocusMode(false);
                    setDashboardOpen((v) => !v);
                  }}
                >
                  <Gauge size={15} />
                  <span>ダッシュボード</span>
                </button>
                {(crunchConfig.deadline.enabled || sprintState.active) && (
                  <button
                    type="button"
                    className={`crunch-titlebar-btn is-active level-${crunchSnapshot.pressureLevel}`}
                    title="追い込み・修羅場スタジオを開く"
                    aria-label="追い込み・同期"
                    disabled={!pid || !ready}
                    onClick={() => setCrunchModal({ open: true, tab: "crunch" })}
                  >
                    <Flame size={15} />
                    <span>
                      {sprintState.active
                        ? `修羅場 ${formatClockMmSs(crunchSnapshot.sprint.remainingSec)}`
                        : crunchSnapshot.remainingMs !== null
                          ? formatRemainingJa(crunchSnapshot.remainingMs)
                          : "追い込み"}
                    </span>
                  </button>
                )}
                <button
                  title="プレビュー"
                  hidden={!features.preview}
                  aria-label="プレビュー"
                  aria-pressed={preview}
                  disabled={!active}
                  onClick={() => setPreview((v) => !v)}
                >
                  <BookOpen size={15} />
                  <span>プレビュー</span>
                </button>
                <button
                  title={`分割（${keybindings.split}）`}
                  hidden={!features.split}
                  disabled={!active}
                  aria-label="分割"
                  aria-pressed={split}
                  onClick={() => toggleSurface(setSplit)}
                >
                  <Columns2 size={15} />
                  <span>分割</span>
                </button>
                <button
                  title={
                    focusMode
                      ? "集中モードを終了（Esc）"
                      : `集中モード（${keybindings.focus}）`
                  }
                  aria-label={focusMode ? "集中モードを終了" : "集中モード"}
                  aria-pressed={focusMode}
                  disabled={!active}
                  onClick={toggleFocus}
                >
                  {focusMode ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
                  <span>{focusMode ? "集中解除" : "集中"}</span>
                </button>
                <button
                  className={hasDirtyDocs ? "has-dirty" : ""}
                  title={`保存（${keybindings.save}）`}
                  aria-label="保存"
                  onClick={() => safe(saveAll)}
                >
                  <Save size={15} />
                  <span>保存</span>
                </button>
              </div>
          <details
            className="phase-menu"
            onClick={(e) => {
              if ((e.target as HTMLElement).closest("button"))
                e.currentTarget.open = false;
            }}
          >
            <summary
              aria-label="ツールメニュー"
              title="構成・推敲・書き出し・背景ツール"
            >
              <span>ツール</span>
              {(aiVisible || writingOpen || bottom) && (
                <span className="phase-active-dot" aria-hidden="true" />
              )}
              <ChevronDown size={13} />
            </summary>
            <div className="phase-menu-popover">
              <div className="phase-menu-section" data-phase="2">
                <div className="phase-menu-heading">
                  <span>構成・推敲・書き出し</span>
                  <span className="phase-pill" data-phase="2">
                    Phase 2
                  </span>
                </div>
                <button
                  hidden={!features.planning}
                  disabled={!pid}
                  onClick={() => {
                    setFocusMode(false);
                    setPlanningOpen(true);
                  }}
                >
                  構成ボード
                </button>
                <button
                  hidden={!commandEnabled("story:scene", features)}
                  disabled={!pid || !ready}
                  onClick={() => openStoryTool("scene")}
                >
                  場面インスペクター
                </button>
                <button
                  hidden={!features.writing}
                  disabled={!pid || !ready}
                  onClick={() => {
                    setReviewOpen(true);
                    setWritingOpen(false);
                    setContinuousOpen(false);
                    setBrowserOpen(false);
                  }}
                >
                  統合推敲・比較票
                </button>
                <button
                  hidden={!features.continuous}
                  disabled={!pid || !ready}
                  aria-pressed={continuousOpen}
                  onClick={() => {
                    setContinuousOpen((v) => !v);
                    setContinuousIds(undefined);
                    setWritingOpen(false);
                    setBrowserOpen(false);
                  }}
                >
                  通し原稿
                </button>
                <button
                  hidden={!features.writing}
                  disabled={!pid || !ready}
                  aria-pressed={writingOpen}
                  onClick={() => {
                    setReviewOpen(false);
                    setWritingOpen((v) => !v);
                    setContinuousOpen(false);
                    setBrowserOpen(false);
                  }}
                >
                  執筆管理（注釈・目標・固定版）
                </button>
                <button
                  hidden={!features.research}
                  disabled={!pid || !ready}
                  onClick={() => showQuickReference()}
                >
                  設定資料をクイック参照
                </button>
                <button
                  hidden={!features.export}
                  disabled={!pid || !ready}
                  onClick={() => {
                    setFocusMode(false);
                    setPanel("export");
                    setSidebar(true);
                  }}
                >
                  書き出し・Web小説変換
                </button>
                <button
                  disabled={!pid || !ready}
                  onClick={() => void safe(() => openOrCreatePlotHub(false))}
                >
                  プロットを開く / 作成
                </button>
                <button
                  disabled={!pid || !ready}
                  onClick={() => openMakingStudio("stats")}
                >
                  制作統計・メイキング
                </button>
                <button
                  disabled={!ready}
                  aria-pressed={dashboardOpen}
                  onClick={() => {
                    setFocusMode(false);
                    setDashboardOpen(true);
                  }}
                >
                  執筆ダッシュボード（目標・時計・起動回数）
                </button>
              </div>
              <details className="phase-submenu" data-phase="3">
                <summary>
                  <span>高度な支援・AI・調査</span>
                  <span className="phase-pill" data-phase="3">
                    Phase 3
                  </span>
                </summary>
                <div className="phase-submenu-body">
                  <button
                    hidden={!features.ai}
                    aria-pressed={aiVisible}
                    onClick={() => toggleSurface(setAiVisible)}
                  >
                    AI執筆アシスタント
                  </button>
                  <button
                    hidden={!features.writing}
                    disabled={!pid || !ready || coreDown || !!memoryState?.locked}
                    onClick={openTodayDesk}
                  >
                    今日の執筆机を開く
                  </button>
                  <button
                    hidden={!features.research}
                    disabled={!pid || !ready}
                    aria-pressed={browserOpen}
                    onClick={() => {
                      setBrowserOpen(true);
                      setWritingOpen(false);
                      setContinuousOpen(false);
                    }}
                  >
                    Web資料ブラウザ
                  </button>
                  <button
                    hidden={!features.snippets}
                    disabled={!pid || !ready}
                    onClick={() => {
                      setPanel("snippets");
                      setSidebar(true);
                    }}
                  >
                    定型文（スニペット）
                  </button>
                  <button
                    disabled={!pid || !ready}
                    onClick={() => setHierarchyModalOpen(true)}
                  >
                    AI自動階層分け
                  </button>
                  <button
                    disabled={!pid || !ready}
                    onClick={() => setForkStudio({ open: true, tab: "create" })}
                  >
                    分岐スタジオ（IF・別案）
                  </button>
                  {(
                    [
                      "transform",
                      "variants",
                      "templates",
                      "views",
                      "matrix",
                      "origins",
                    ] as StoryTool[]
                  )
                    .filter((id) => commandEnabled(`story:${id}`, features))
                    .map((id) => (
                      <button
                        key={id}
                        disabled={!pid || !ready}
                        onClick={() => openStoryTool(id)}
                      >
                        {storyToolLabels[id]}
                      </button>
                    ))}
                </div>
              </details>
              <details className="phase-submenu" data-phase="4">
                <summary>
                  <span>バックグラウンド・システム</span>
                  <span className="phase-pill" data-phase="4">
                    背景
                  </span>
                </summary>
                <div className="phase-submenu-body">
                  <button
                    aria-pressed={bottom}
                    onClick={() => toggleSurface(setBottom)}
                  >
                    出力ジョブ・診断ログ
                  </button>
                  <button
                    disabled={!ready}
                    onClick={() => {
                      setPanel("plugins");
                      setSidebar(true);
                    }}
                  >
                    拡張機能
                  </button>
                  <button
                    disabled={!ready}
                    onClick={() => {
                      setPanel("settings");
                      setSidebar(true);
                    }}
                  >
                    ワークスペース設定
                  </button>
                  {ui.experimentalTools && (
                    <>
                      <button
                        disabled={!pid || !ready}
                        onClick={() =>
                          setCrunchModal({ open: true, tab: "crunch" })
                        }
                      >
                        追い込み・X投稿・Drive同期
                      </button>
                      <button
                        disabled={!pid || !ready}
                        onClick={() => setChimeraModalOpen(true)}
                      >
                        Chimera 囲い（並列AI）
                      </button>
                    </>
                  )}
                  <button
                    disabled={!ready}
                    onClick={() =>
                      safe(async () => {
                        await loadRecoveries();
                        setModal({ type: "recovery-list" });
                      })
                    }
                  >
                    復旧用原稿を確認
                  </button>
                  <button
                    disabled={!ready}
                    onClick={() => safe(() => api.system("backup.save"))}
                  >
                    全体バックアップ
                  </button>
                </div>
              </details>
            </div>
          </details>
          <AppearancePopover
            theme={theme}
            ui={ui}
            workspaceUI={workspaceUI}
            detachedCount={detachedCount}
            changeTheme={setTheme}
            changeUI={setUI}
            changeWorkspaceUI={updateWorkspaceUI}
            onApplyPreset={applyBuiltInPreset}
            onSaveCustomLayout={saveCustomLayout}
            onApplySavedLayout={applySavedLayout}
            onDeleteSavedLayout={deleteSavedLayout}
            onOpenFloating={(kind) => openFloating(kind)}
            onOpenDetached={(kind) => void safe(() => openDetached(kind))}
          />
          <button
            title="テーマを切替"
            aria-label="テーマを切替"
            onClick={() =>
              setTheme((value) => (value === "dark" ? "light" : "dark"))
            }
          >
            {theme === "dark" ? <Sun size={16} /> : <Moon size={16} />}
          </button>
          <button
            title={`使い方（${keybindings.help}）`}
            aria-label="使い方"
            onClick={() => showHelp()}
          >
            <CircleHelp size={16} />
          </button>
        </div>
          </>
        )}
      </header>
      <div className="workbench" data-ui-region="workbench">
        <nav
          className="activity"
          data-ui-region="navigation"
          aria-label="ワークスペースのナビゲーション"
        >
          {customizedNavigation ? (
            <>
              {customUI.navigation
                .filter(
                  ({ id, visible }) => visible && panelEnabled(id, features),
                )
                .map(({ id, label }) => renderNavButton(id, label))}
              <span className="spacer" />
            </>
          ) : (
            <>
              <div className="activity-group" data-phase="1">
                {renderNavButton("explorer", "作品")}
                {renderNavButton("search", "検索")}
              </div>
              <span className="activity-phase-divider" aria-hidden="true" />
              <div className="activity-group" data-phase="2">
                {["research", "export"]
                  .filter((id) => panelEnabled(id, features))
                  .map((id) =>
                    renderNavButton(
                      id,
                      id === "research" ? "資料・構成" : "出力",
                    ),
                  )}
              </div>
              <span className="spacer" />
              <details className="activity-overflow">
                <summary
                  title="その他（Phase 3・背景）"
                  aria-label="その他のパネル"
                  data-active={
                    (sidebar && ["snippets", "plugins"].includes(panel)) ||
                    aiVisible ||
                    writingOpen ||
                    bottom
                  }
                >
                  <MoreHorizontal size={18} aria-hidden="true" />
                  {ui.navigationLabels && (
                    <span className="activity-label">その他</span>
                  )}
                </summary>
                <div className="activity-overflow-items">
                  {panelEnabled("snippets", features) &&
                    renderNavButton("snippets", "スニペット")}
                  {renderNavButton("plugins", "拡張")}
                  <button
                    type="button"
                    data-phase="3"
                    hidden={!features.ai}
                    title="AIアシスタント"
                    aria-label="AI"
                    aria-pressed={aiVisible}
                    onClick={() => toggleSurface(setAiVisible)}
                  >
                    <Sparkles size={18} aria-hidden="true" />
                    {ui.navigationLabels && (
                      <span className="activity-label">AI</span>
                    )}
                  </button>
                  <button
                    type="button"
                    data-phase="2"
                    hidden={!features.writing}
                    disabled={!pid || !ready}
                    title="執筆管理"
                    aria-label="執筆管理"
                    aria-pressed={writingOpen}
                    onClick={() => {
                      setReviewOpen(false);
                      setWritingOpen((v) => !v);
                      setContinuousOpen(false);
                      setBrowserOpen(false);
                    }}
                  >
                    <SlidersHorizontal size={18} aria-hidden="true" />
                    {ui.navigationLabels && (
                      <span className="activity-label">執筆管理</span>
                    )}
                  </button>
                  <button
                    type="button"
                    data-phase="4"
                    title="出力ジョブ・診断ログ"
                    aria-label="ログ"
                    aria-pressed={bottom}
                    onClick={() => toggleSurface(setBottom)}
                  >
                    <PanelBottom size={18} aria-hidden="true" />
                    {ui.navigationLabels && (
                      <span className="activity-label">ログ</span>
                    )}
                  </button>
                </div>
              </details>
            </>
          )}
          <button
            title="設定"
            data-ui-panel="settings"
            data-phase="4"
            aria-label="設定"
            aria-current={panel === "settings" && sidebar ? "page" : undefined}
            disabled={!ready}
            onClick={() => {
              setPanel("settings");
              setSidebar(true);
            }}
          >
            <Settings size={21} aria-hidden="true" />
            {ui.navigationLabels && <span className="activity-label">設定</span>}
          </button>
        </nav>
        {sidebar && (
          <aside className="sidebar" data-ui-region="sidebar" inert={!ready}>
            <div className="panel-heading">
              <span>
                {
                  {
                    explorer: "エクスプローラー",
                    search: "ワークスペース検索",
                    snippets: "スニペット",
                    export: "原稿の書き出し",
                    plugins: "拡張機能",
                    settings: "ワークスペース設定",
                    research: "資料・構成",
                  }[panel]
                }
              </span>
              {panel === "explorer" && (
                <GuideButton section="01" label="作品と文書の使い方" />
              )}
              {panel === "search" && (
                <GuideButton section="03" label="検索と移動の使い方" />
              )}
              {panel === "export" && (
                <GuideButton section="25" label="出力と提出前確認の使い方" />
              )}
              {panel === "plugins" && (
                <GuideButton section="27" label="拡張機能の使い方" />
              )}
              <button title="閉じる" onClick={() => setSidebar(false)}>
                <X size={13} />
              </button>
            </div>
            {panel === "explorer" && (
              <>
                <div className="project-switch">
                  <select
                    aria-label="作品を切替"
                    value={pid}
                    onChange={(e) => safe(() => switchProject(e.target.value))}
                  >
                    {!projects.length && <option>作品がありません</option>}
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                  <button
                    title="新しい作品"
                    aria-label="新しい作品"
                    onClick={() => {
                      setForm({ name: "" });
                      setModal({ type: "project" });
                    }}
                  >
                    <Plus size={17} />
                  </button>
                </div>
                <div className="explorer-create-bar">
                  <button
                    className="explorer-create-btn"
                    title="シーンを追加"
                    aria-label="シーンを追加"
                    disabled={!pid}
                    onClick={() => newNode()}
                  >
                    <Plus size={14} />
                    <span>シーン</span>
                  </button>
                  <button
                    className="explorer-create-btn"
                    title="章を追加"
                    aria-label="章を追加"
                    disabled={!pid}
                    onClick={() => newNode("chapter")}
                  >
                    <BookOpen size={13} />
                    <span>章</span>
                  </button>
                  <button
                    className="explorer-create-btn"
                    title="フラットなプロットを開く / 作成"
                    aria-label="プロット"
                    disabled={!pid}
                    onClick={() => void safe(() => openOrCreatePlotHub(false))}
                  >
                    <NotebookPen size={13} />
                    <span>プロット</span>
                  </button>
                  <button
                    className="explorer-create-btn"
                    title="プロットや長文をAI・自動判定で階層分け"
                    aria-label="AI階層分け"
                    disabled={!pid}
                    onClick={() => setHierarchyModalOpen(true)}
                  >
                    <FolderTree size={13} />
                    <span>AI整理</span>
                  </button>
                </div>
                <div className="tree">
                  <ExplorerTree
                    nodes={nodes}
                    active={active}
                    expanded={expanded}
                    open={treeOpen}
                    edit={treeEdit}
                    reorder={treeReorder}
                    drop={treeDrop}
                    toggle={treeToggle}
                  />
                  {!nodes.length && (
                    <div className="sidebar-empty">
                      <p>物語を、ここから。</p>
                      <small>作品を作成して章とシーンを追加します。</small>
                    </div>
                  )}
                </div>
                <div className="sidebar-footer">
                  <button disabled={!pid} onClick={() => newNode("character")}>
                    <Users size={14} />
                    人物
                  </button>
                  <button disabled={!pid} onClick={() => newNode("world")}>
                    <Globe size={14} />
                    世界観
                  </button>
                  <button disabled={!pid} onClick={() => newNode("note")}>
                    <FileText size={14} />
                    メモ
                  </button>
                </div>
                <details className="explorer-more" data-phase="2">
                  <summary>執筆補助・ワークスペース</summary>
                  <div className="explorer-more-body">
                    <button
                      className="today-desk-launch"
                      hidden={!features.writing}
                      disabled={!pid || !ready || coreDown || !!memoryState?.locked}
                      onClick={openTodayDesk}
                    >
                      今日の執筆机を開く
                    </button>
                    {features.writing && pid && savedViews(true)}
                    <button
                      className="workspace-path"
                      title={workspace}
                      onClick={() => safe(changeWorkspace)}
                    >
                      <FolderOpen size={13} />
                      {workspace.split(/[\\/]/).filter(Boolean).at(-1)}
                    </button>
                  </div>
                </details>
              </>
            )}
            {panel === "search" && (
              <div className="panel-content">
                <input
                  aria-label="全文検索"
                  autoFocus
                  placeholder="本文・人物・用語を検索"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
                <label className="checkbox">
                  <input
                    type="checkbox"
                    checked={searchAll}
                    onChange={(e) => setSearchAll(e.target.checked)}
                  />
                  全作品を検索
                </label>
                <p className="muted">
                  {searching ? "検索中…" : `${hits.length}件の一致`}
                </p>
                {plugins
                  .filter((pl) => enabledIds.has(pl.plugin_id))
                  .flatMap((pl) =>
                    (pl.search_providers || []).map((provider: any) => (
                      <button
                        key={provider.id}
                        onClick={() =>
                          safe(async () => {
                            const result = await api.system("plugins.search", {
                              plugin_id: pl.plugin_id,
                              query,
                            });
                            setHits(result.data);
                          })
                        }
                      >
                        {provider.title}で検索
                      </button>
                    )),
                  )}
                {hits.map((h, i) => (
                  <button
                    className="search-hit"
                    key={i}
                    onClick={() =>
                      safe(() =>
                        openNode(h.node_id, "main", h.project_id, h.line),
                      )
                    }
                  >
                    <strong>
                      {h.title} : {h.line}
                    </strong>
                    <span>{h.preview}</span>
                  </button>
                ))}
              </div>
            )}
            {panel === "snippets" && features.snippets && pid && (
              <SnippetPanel
                data={snippets}
                json={snippetJSON}
                jsonDirty={snippetJSON !== snippetSnapshot.current.json}
                pending={!!snippetDraft}
                busy={snippetBusy || snippetSnapshot.current.pid !== pid}
                insert={insertWritingSnippet}
                edit={editSnippet}
                fromSelection={snippetFromSelection}
                resume={() => setSnippetEditorOpen(true)}
                favorite={(name) => {
                  void saveSnippetChanges((data) => ({
                    ...data,
                    [name]: { ...data[name], favorite: !data[name].favorite },
                  }));
                }}
                remove={(name) => {
                  void saveSnippetChanges((data) => {
                    const next = { ...data };
                    delete next[name];
                    return next;
                  });
                }}
                changeJSON={changeSnippetJSON}
                saveJSON={() => {
                  void saveSnippetChanges();
                }}
                discardJSON={() =>
                  changeSnippetJSON(snippetSnapshot.current.json)
                }
                reload={() => safe(reloadSnippets)}
              />
            )}
            {panel === "export" && features.export && (
              <div className="panel-content export-form">
                <p className="muted">
                  Markdownを正本として、提出用の原稿を生成します。
                </p>
                <label>
                  形式
                  <select
                    value={format}
                    onChange={(e) => setFormat(e.target.value)}
                  >
                    <option value="pdf">PDF · 日本語フォント同梱</option>
                    <option value="docx">DOCX · 編集可能なスタイル</option>
                    <option value="md">Markdown</option>
                    <option value="html">HTML</option>
                    <option value="epub">EPUB</option>
                  </select>
                </label>
                <label>
                  プリセット
                  <select
                    value={preset.id}
                    onChange={(e) => loadPreset(e.target.value)}
                  >
                    {presets.length ? (
                      presets.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))
                    ) : (
                      <option value="default">標準原稿</option>
                    )}
                  </select>
                </label>
                <label>
                  組方向
                  <select
                    aria-label="組方向"
                    value={preset.writing_mode || "horizontal"}
                    onChange={(e) =>
                      setPreset({ ...preset, writing_mode: e.target.value })
                    }
                  >
                    <option value="horizontal">横書き</option>
                    <option value="vertical">縦書き（DOCX・HTML・EPUB）</option>
                  </select>
                </label>
                {preset.writing_mode === "vertical" && format === "pdf" && (
                  <p className="muted">
                    縦書きPDFは「DOCX →
                    LibreOffice」を選択してください。TypstのPDFは横書きに対応しています。
                  </p>
                )}
                <details className="export-subsection" data-phase="2">
                  <summary>
                    出力対象を選択{" "}
                    <small>{selected.length ? `${selected.length}件` : "作品全体"}</small>
                  </summary>
                  <div className="export-scope">
                    {nodes
                      .filter((n) =>
                        ["part", "chapter", "scene"].includes(n.kind),
                      )
                      .sort((a, b) => a.order - b.order)
                      .map((n) => (
                        <label className="checkbox" key={n.id}>
                          <input
                            type="checkbox"
                            checked={selectedIds.has(n.id)}
                            onChange={(e) =>
                              setSelected((prev) =>
                                e.target.checked
                                  ? [...prev, n.id]
                                  : prev.filter((id) => id !== n.id),
                              )
                            }
                          />
                          {n.title}
                        </label>
                      ))}
                  </div>
                </details>
                <button
                  className="primary"
                  disabled={!pid || coreDown}
                  onClick={() => safe(() => exportDoc())}
                >
                  <FileOutput size={16} />
                  原稿を書き出す
                </button>
                <button
                  disabled={!pid || coreDown || !features.preview}
                  onClick={() => safe(previewExport)}
                >
                  出力対象をすぐ読み返す
                </button>
                <button
                  disabled={!pid || coreDown}
                  onClick={() => safe(() => exportDoc(["pdf"]))}
                >
                  PDFを生成して確認
                </button>
                {current && (
                  <details className="export-subsection" data-phase="2" open>
                    <summary>Web小説サイト向け変換・コピー</summary>
                    <WebNovelExportPanel
                      content={current.content}
                      title={nodeIndex.get(current.id)?.title || ""}
                      onNotify={(msg) => report(msg)}
                    />
                  </details>
                )}
                {current && (
                  <details className="export-subsection" data-phase="2">
                    <summary>日本語表記の簡易点検</summary>
                    <JapanesePanel
                      content={current.content}
                      jump={(line) =>
                        void safe(() =>
                          openNode(current.id, focusPane, current.pid, line),
                        )
                      }
                    />
                  </details>
                )}
                <details className="export-subsection" data-phase="3">
                  <summary>細かい組版設定・一括出力</summary>
                  <label>
                    プリセット名
                    <input
                      value={preset.name}
                      onChange={(e) =>
                        setPreset({ ...preset, name: e.target.value })
                      }
                    />
                  </label>
                  <label>
                    行の高さ（倍率）
                    <input
                      aria-label="行の高さ"
                      type="number"
                      min="1.2"
                      max="2.5"
                      step="0.1"
                      value={preset.line_height || 1.8}
                      onChange={(e) =>
                        setPreset({ ...preset, line_height: +e.target.value })
                      }
                    />
                  </label>
                  <div className="two-fields">
                    <label>
                      用紙
                      <select
                        value={preset.paper}
                        onChange={(e) =>
                          setPreset({ ...preset, paper: e.target.value })
                        }
                      >
                        <option value="a4">A4</option>
                        <option value="a5">A5</option>
                        <option value="b5">B5</option>
                        <option value="us-letter">Letter</option>
                      </select>
                    </label>
                    <label>
                      余白 mm
                      <input
                        type="number"
                        min="5"
                        max="70"
                        value={preset.margin_mm}
                        onChange={(e) =>
                          setPreset({ ...preset, margin_mm: +e.target.value })
                        }
                      />
                    </label>
                  </div>
                  <div className="two-fields">
                    <label>
                      文字 pt
                      <input
                        type="number"
                        min="6"
                        max="36"
                        value={preset.font_size}
                        onChange={(e) =>
                          setPreset({ ...preset, font_size: +e.target.value })
                        }
                      />
                    </label>
                    <label>
                      フォント
                      <input
                        value={preset.font}
                        onChange={(e) =>
                          setPreset({ ...preset, font: e.target.value })
                        }
                      />
                    </label>
                  </div>
                  {[
                    ["chapter_break", "章で改ページ"],
                    ["cover", "表紙"],
                    ["page_numbers", "ページ番号"],
                  ].map(([key, label]) => (
                    <label className="checkbox" key={key}>
                      <input
                        type="checkbox"
                        checked={preset[key]}
                        onChange={(e) =>
                          setPreset({ ...preset, [key]: e.target.checked })
                        }
                      />
                      {label}
                    </label>
                  ))}
                  <label>
                    成果物名（空欄なら一意の名前）
                    <input
                      value={preset.output_name || ""}
                      onChange={(e) =>
                        setPreset({ ...preset, output_name: e.target.value })
                      }
                    />
                  </label>
                  <label className="checkbox">
                    <input
                      type="checkbox"
                      checked={exportRange}
                      onChange={(e) => setExportRange(e.target.checked)}
                    />
                    現在の選択範囲のみ
                  </label>
                  <label className="checkbox">
                    <input
                      type="checkbox"
                      checked={selectionOrder}
                      onChange={(e) => setSelectionOrder(e.target.checked)}
                    />
                    選択した順序で結合
                  </label>
                  <button
                    disabled={!pid}
                    onClick={() =>
                      safe(async () => {
                        await api.call("presets.set", {
                          project_id: pid,
                          data: {
                            ...preset,
                            node_ids: selected,
                            format,
                            selection_order: selectionOrder,
                          },
                        });
                        setPresets(
                          await api.call("presets.get", { project_id: pid }),
                        );
                        setMessage("プリセットを保存しました");
                      })
                    }
                  >
                    <Save size={14} />
                    プリセット保存
                  </button>
                  <button
                    disabled={!pid || coreDown}
                    onClick={() =>
                      safe(() => exportDoc(["pdf", "docx", "epub", "html"]))
                    }
                  >
                    PDF・DOCX・EPUB・HTMLを一括出力
                  </button>
                </details>
                <details className="export-subsection" data-phase="4">
                  <summary>テンプレート・外部変換・プリセット共有</summary>
                  {format === "pdf" && (
                    <label>
                      PDF変換方式
                      <select
                        aria-label="PDF変換方式"
                        value={preset.pdf_engine || "typst"}
                        onChange={(e) =>
                          setPreset({ ...preset, pdf_engine: e.target.value })
                        }
                      >
                        <option value="typst">Typst（同梱）</option>
                        <option value="libreoffice">
                          DOCX → LibreOffice（任意導入）
                        </option>
                      </select>
                    </label>
                  )}
                  {format === "pdf" && preset.pdf_engine === "libreoffice" && (
                    <ExportToolsPanel />
                  )}
                  <label>
                    reference.docx（作品内相対パス）
                    <input
                      placeholder="assets/reference.docx"
                      value={preset.reference_doc}
                      onChange={(e) =>
                        setPreset({ ...preset, reference_doc: e.target.value })
                      }
                    />
                  </label>
                  <label>
                    PDFテンプレート（作品内相対パス）
                    <input
                      placeholder="assets/template.typ"
                      value={preset.pdf_template}
                      onChange={(e) =>
                        setPreset({ ...preset, pdf_template: e.target.value })
                      }
                    />
                  </label>
                  <button
                    onClick={() =>
                      safe(() => api.system("preset.share", { preset }))
                    }
                  >
                    プリセットを共有用JSONに保存
                  </button>
                  <button
                    onClick={() =>
                      safe(async () => {
                        const imported = await api.system("preset.import");
                        if (imported) {
                          await api.call("presets.set", {
                            project_id: pid,
                            data: imported,
                          });
                          setPresets(
                            await api.call("presets.get", { project_id: pid }),
                          );
                          setPreset({ ...defaultPreset, ...imported });
                        }
                      })
                    }
                  >
                    プリセットJSONを取り込む
                  </button>
                </details>
              </div>
            )}
            {panel === "plugins" && (
              <div className="panel-content">
                <BuiltinExtensionsPanel features={features} changeFeature={changeFeature} />
                <h3>外部拡張</h3>
                <button
                  onClick={() =>
                    safe(async () => {
                      await api.system("plugins.install");
                      setPlugins(await api.system("plugins.list"));
                    })
                  }
                >
                  <Plus size={14} />
                  フォルダから導入
                </button>
                <p className="muted">
                  外観や機能を追加できます。外観だけの拡張は原稿へのアクセスを要求しません。
                  機能拡張はWASMで隔離し、ファイル・ネットワーク・シェルへの直接アクセスを禁止します。
                </p>
                {pid && (
                  <ExtensionProposalsPanel
                    key={pid}
                    projectId={pid}
                    locked={
                      coreDown || !!memoryState?.locked || restoringSnapshot
                    }
                    open={openNode}
                    decide={async (method, params) => {
                      const owner = pid;
                      if (liveProject.current !== owner)
                        throw new Error("作品が切り替わりました");
                      const applying =
                        method === "extension.proposal.decide" &&
                        params.decision === "apply";
                      if (applying) {
                        if (aiBusy)
                          throw new Error(
                            "AIの処理が終わってから提案を登録してください",
                          );
                        if (!(await saveAll()))
                          throw new Error(
                            "未保存の原稿・構成・スニペットを保存してから登録してください",
                          );
                      }
                      if (
                        liveProject.current !== owner ||
                        composing.current ||
                        memoryLocked.current
                      )
                        throw new Error(
                          "入力を確定し、作品と保護状態を確認してください",
                        );
                      beginProjectChange();
                      try {
                        const result = await api.call(method, params);
                        if (
                          liveProject.current === owner &&
                          applying &&
                          result.kind === "snippet"
                        ) {
                          const updated = await api.call("snippets.read", {
                            project_id: owner,
                          });
                          applySnippets(owner, updated);
                        }
                        return result;
                      } finally {
                        endProjectChange();
                      }
                    }}
                  />
                )}
                {plugins.map((pl) => (
                  <div className="plugin-card" key={pl.plugin_id}>
                    <strong>{pl.name || pl.plugin_id}</strong>
                    <small>
                      {pl.publisher} · {pl.version} · API {pl.api_version}
                    </small>
                    <p>{pl.description}</p>
                    <small>
                      要求権限: {pl.capabilities.join(", ") || "なし"} /
                      署名未検証
                    </small>
                    {pl.runtime !== "ui" && !pl.api_version.startsWith("1.1.") && (
                      <small>
                        読取・出力・提案の承認範囲:{" "}
                        {current?.node.title || "文書を開いてください"}
                      </small>
                    )}
                    {pl.runtime === "ui" ? (
                      <><p>外観設定のみの拡張です。コードの実行や原稿の読取は行いません。</p>
                        <button onClick={() => setPanel("settings")}>UI設定を開く</button></>
                    ) : !enabledIds.has(pl.plugin_id) &&
                    pl.api_version.startsWith("1.1.") ? (
                      <PluginGrantPanel
                        key={`${pid}:${pl.plugin_id}`}
                        manifest={pl}
                        projectId={pid || undefined}
                        nodes={nodes}
                        currentId={current?.id}
                        activate={async (approval) => {
                          const owner = pid;
                          await api.system("plugins.activate", {
                            plugin_id: pl.plugin_id,
                            ...approval,
                          });
                          if (liveProject.current !== owner)
                            throw new Error(
                              "作品が切り替わりました。共有範囲を確認してください",
                            );
                          setEnabled((prev) => [
                            ...new Set([...prev, pl.plugin_id]),
                          ]);
                        }}
                      />
                    ) : (
                      <button
                        onClick={() =>
                          safe(async () => {
                            if (enabledIds.has(pl.plugin_id)) {
                              await api.system("plugins.deactivate", {
                                plugin_id: pl.plugin_id,
                              });
                              setEnabled((prev) =>
                                prev.filter((id) => id !== pl.plugin_id),
                              );
                              setPluginResults((prev) => {
                                const next = { ...prev };
                                delete next[pl.plugin_id];
                                return next;
                              });
                            } else {
                              await api.system("plugins.activate", {
                                plugin_id: pl.plugin_id,
                                project_id: pid || undefined,
                                node_ids:
                                  pl.capabilities.length && current
                                    ? [current.id]
                                    : [],
                              });
                              setEnabled((prev) => [...prev, pl.plugin_id]);
                            }
                          })
                        }
                      >
                        {enabledIds.has(pl.plugin_id)
                          ? "無効化"
                          : "権限を確認して有効化"}
                      </button>
                    )}
                    {enabledIds.has(pl.plugin_id) && (
                      <button
                        onClick={() =>
                          safe(async () => {
                            const result = await api.system("plugins.run", {
                              plugin_id: pl.plugin_id,
                            });
                            setPluginResults((prev) => ({
                              ...prev,
                              [pl.plugin_id]: result,
                            }));
                          })
                        }
                      >
                        <Play size={13} />
                        実行
                      </button>
                    )}
                    {!pl.bundled && <button
                      onClick={() =>
                        safe(async () => {
                          await api.system("plugins.uninstall", {
                            plugin_id: pl.plugin_id,
                          });
                          setEnabled((prev) =>
                            prev.filter((id) => id !== pl.plugin_id),
                          );
                          setPlugins(await api.system("plugins.list"));
                        })
                      }
                    >
                      アンインストール
                    </button>}
                    {enabledIds.has(pl.plugin_id) && (
                      <>
                        {Object.entries(pl.settings?.properties || {}).map(
                          ([key, spec]: [string, any]) => (
                            <label key={key}>
                              {spec.title || key}
                              <input
                                aria-label={`${pl.plugin_id}.${key}`}
                                type={
                                  spec.type === "boolean"
                                    ? "checkbox"
                                    : spec.type === "number"
                                      ? "number"
                                      : "text"
                                }
                                checked={
                                  spec.type === "boolean"
                                    ? !!(
                                        pluginSettings[pl.plugin_id]?.[key] ??
                                        spec.default
                                      )
                                    : undefined
                                }
                                value={
                                  spec.type === "boolean"
                                    ? undefined
                                    : (pluginSettings[pl.plugin_id]?.[key] ??
                                      spec.default ??
                                      "")
                                }
                                onChange={(e) =>
                                  setPluginSettings((prev) => ({
                                    ...prev,
                                    [pl.plugin_id]: {
                                      ...prev[pl.plugin_id],
                                      [key]:
                                        spec.type === "boolean"
                                          ? e.target.checked
                                          : spec.type === "number"
                                            ? +e.target.value
                                            : e.target.value,
                                    },
                                  }))
                                }
                              />
                            </label>
                          ),
                        )}
                        {pl.export_providers?.map((provider: any) => (
                          <button
                            key={provider.id}
                            onClick={() =>
                              safe(async () => {
                                if (!(await saveAll()))
                                  throw new Error("先に原稿を保存してください");
                                const r = await api.system("plugins.export", {
                                  plugin_id: pl.plugin_id,
                                  provider_id: provider.id,
                                });
                                setJobs((prev) => [
                                  {
                                    id: r.data.job_id,
                                    state: "queued",
                                    percent: 0,
                                    artifacts: [],
                                    diagnostics: [],
                                  },
                                  ...prev,
                                ]);
                                setBottom(true);
                              })
                            }
                          >
                            {provider.title}で出力
                          </button>
                        ))}
                        {pl.document_providers?.map((provider: any) => (
                          <section key={provider.id}>
                            <h3>{provider.title}</h3>
                            {provider.presentation === "markdown" ? (
                              <div
                                className="extension-document"
                                dangerouslySetInnerHTML={{
                                  __html: renderExtensionMarkdown(
                                    typeof pluginResults[pl.plugin_id]
                                      ?.value === "string"
                                      ? pluginResults[pl.plugin_id].value
                                      : pluginResults[pl.plugin_id]?.data
                                          ?.content || "",
                                  ),
                                }}
                              />
                            ) : (
                              <pre>
                                {provider.presentation === "text"
                                  ? String(
                                      pluginResults[pl.plugin_id]?.data
                                        ?.content ||
                                        pluginResults[pl.plugin_id]?.value ||
                                        "",
                                    )
                                  : JSON.stringify(
                                      pluginResults[pl.plugin_id]?.value ??
                                        pluginResults[pl.plugin_id]?.data,
                                      null,
                                      2,
                                    )}
                              </pre>
                            )}
                          </section>
                        ))}
                        {pl.events?.length > 0 && (
                          <details>
                            <summary>購読イベント</summary>
                            {pluginEvents
                              .filter((e) => pl.events.includes(e.type))
                              .slice(0, 10)
                              .map((e, i) => (
                                <pre key={i}>{JSON.stringify(e)}</pre>
                              ))}
                          </details>
                        )}
                      </>
                    )}
                    {enabledIds.has(pl.plugin_id) &&
                      pluginResults[pl.plugin_id]?.bridge_version === "1.1" &&
                      pluginResults[pl.plugin_id].project_id === pid && (
                        <PluginBridgeView
                          key={pluginResults[pl.plugin_id].view_token}
                          pluginId={pl.plugin_id}
                          result={pluginResults[pl.plugin_id]}
                          action={async (params) => {
                            const owner = pid;
                            const result = await api.system(
                              "plugins.bridge.action",
                              params,
                            );
                            if (liveProject.current !== owner)
                              throw new Error("作品が切り替わりました");
                            if (result.result)
                              setPluginResults((prev) => ({
                                ...prev,
                                [pl.plugin_id]: result.result,
                              }));
                            if (result.open_node_id)
                              await openNode(result.open_node_id);
                            if (result.continuous_node_ids) {
                              if (!features.continuous)
                                throw new Error(
                                  "通し原稿は設定でオフになっています",
                                );
                              if (!(await saveAll()))
                                throw new Error(
                                  "原稿を保存してから通読を開いてください",
                                );
                              if (liveProject.current !== owner)
                                throw new Error("作品が切り替わりました");
                              setContinuousIds(result.continuous_node_ids);
                              setContinuousOpen(true);
                              setWritingOpen(false);
                              setBrowserOpen(false);
                            }
                          }}
                          continue={async (token) => {
                            const owner = pid;
                            const result = await api.system(
                              "plugins.bridge.continue",
                              { plugin_id: pl.plugin_id, token },
                            );
                            if (liveProject.current !== owner)
                              throw new Error("作品が切り替わりました");
                            setPluginResults((prev) => ({
                              ...prev,
                              [pl.plugin_id]: result,
                            }));
                          }}
                        />
                      )}
                    {pluginResults[pl.plugin_id] &&
                      pluginResults[pl.plugin_id].bridge_version !== "1.1" && (
                        <pre>{JSON.stringify(pluginResults[pl.plugin_id])}</pre>
                      )}
                    {enabledIds.has(pl.plugin_id) &&
                      pl.views?.map((view: any) => (
                        <div key={view.id} className="plugin-view">
                          <h3>{view.title}</h3>
                          <p>{view.content}</p>
                          {view.type === "timeline" &&
                            nodes
                              .filter((n) => n.kind === "timeline")
                              .map((n) => (
                                <button
                                  key={n.id}
                                  onClick={() => safe(() => openNode(n.id))}
                                >
                                  {n.title}
                                </button>
                              ))}
                        </div>
                      ))}
                  </div>
                ))}
                <button
                  onClick={() =>
                    safe(async () =>
                      setPlugins(await api.system("plugins.list")),
                    )
                  }
                >
                  <RefreshCw size={14} />
                  再読込
                </button>
              </div>
            )}
            {panel === "research" && features.research && pid && (
              <ResearchPanel
                key={pid}
                pid={pid}
                nodes={nodes}
                open={openNode}
                safe={safe}
                pdf={setPdfUrl}
                planning={
                  features.planning ? () => setPlanningOpen(true) : undefined
                }
                browse={(url) => {
                  setBrowserAddress(url);
                  setBrowserNavigation((value) => value + 1);
                  setBrowserOpen(true);
                }}
              />
            )}
            {panel === "settings" && (
              <div className="panel-content">
                <CustomizationPanel
                  draft={uiCustomizationDraft}
                  changeDraft={setUICustomizationDraft}
                  ui={ui}
                  theme={theme}
                  profiles={plugins.flatMap((plugin) =>
                    (plugin.ui_profiles || []).map((profile: any) => ({
                      pluginId: plugin.plugin_id,
                      pluginName: plugin.name || plugin.plugin_id,
                      profile,
                    })),
                  )}
                  changeUI={setUI}
                  features={features}
                  changeFeature={changeFeature}
                  sidebarWidth={sidebarWidth}
                  assistantWidth={assistantWidth}
                  changeSidebarWidth={setSidebarWidth}
                  changeAssistantWidth={setAssistantWidth}
                  sidebar={sidebar}
                  bottom={bottom}
                  aiVisible={aiVisible}
                  changeSidebar={setSidebar}
                  changeBottom={setBottom}
                  changeAIVisible={setAiVisible}
                  reset={resetUI}
                  workspaceUI={workspaceUI}
                  changeWorkspaceUI={updateWorkspaceUI}
                  changeTheme={setTheme}
                  editorBasics={
                    <>
                      <label>
                        テーマ
                        <select
                          value={theme}
                          onChange={(e) => setTheme(e.target.value)}
                        >
                          <option value="dark">夜 · Dark</option>
                          <option value="light">昼 · Light</option>
                        </select>
                      </label>
                      <label>
                        本文の文字サイズ
                        <input
                          type="range"
                          min="10"
                          max="40"
                          value={fontSize}
                          onChange={(e) => setFontSize(+e.target.value)}
                        />
                        <span>{fontSize} px</span>
                      </label>
                      <label className="checkbox">
                        <input
                          type="checkbox"
                          checked={wrap}
                          onChange={(e) => setWrap(e.target.checked)}
                        />
                        折り返し
                      </label>
                    </>
                  }
                  phase2Extra={
                    <>
                      <label className="checkbox">
                        <input
                          type="checkbox"
                          checked={lineNumbers}
                          onChange={(e) => setLineNumbers(e.target.checked)}
                        />
                        行番号
                      </label>
                      <label className="checkbox">
                        <input
                          type="checkbox"
                          checked={markdownTools}
                          onChange={(e) => setMarkdownTools(e.target.checked)}
                        />
                        内部リンク補完・簡易診断
                      </label>
                      <p className="muted">
                        自動保存:
                        入力停止後2秒。成功した保存のみ「保存済み」。履歴は文書ごとに直近100版を保持。
                      </p>
                      <div className="settings-action-group">
                        <button onClick={() => safe(changeWorkspace)}>
                          <FolderOpen size={14} />
                          ワークスペースを開く
                        </button>
                        <button onClick={() => safe(importText)}>
                          Markdown / TXT取込
                        </button>
                        <button onClick={() => safe(importAsset)}>
                          <Paperclip size={14} />
                          資料取込
                        </button>
                        <button
                          hidden={!features.ai}
                          onClick={() => safe(importDocx)}
                        >
                          DOCXの編集差分を取り込む
                        </button>
                        <GuideButton section="24" label="原稿と資料の取込方法" />
                        <button onClick={() => safe(() => api.system("backup.save"))}>
                          <Download size={14} />
                          全体バックアップ
                        </button>
                        <button
                          onClick={() =>
                            safe(async () => {
                              await api.system("backup.restore");
                              setProjects(await api.call("workspace.list"));
                            })
                          }
                        >
                          バックアップから復元
                        </button>
                        <GuideButton
                          guide="26-14"
                          label="バックアップと復元の使い方"
                        />
                      </div>
                    </>
                  }
                  phase3Extra={
                    <>
                      <section aria-label="AIの推論設定">
                        <h3>AIの推論設定</h3>
                        <p className="muted">
                          現在の接続先: {provider} / {model || "未選択"}。接続先とモデルは執筆アシスタントで変更できます。
                        </p>
                        <ReasoningEffortControl
                          provider={provider}
                          model={model}
                          value={reasoningEffort}
                          disabled={!!(aiBusy || careAnalysis?.busy)}
                          change={setReasoningEffort}
                        />
                      </section>
                      <ExportToolsPanel />
                      <details className="settings-shortcuts">
                        <summary>キーボードショートカット</summary>
                        {Object.entries(keybindings).map(([name, key]) => (
                          <label key={name}>
                            {KEYBINDING_LABELS[name] || name}
                            <input
                              aria-label={KEYBINDING_LABELS[name] || name}
                              value={key}
                              onChange={(e) =>
                                setKeybindings((prev) => ({
                                  ...prev,
                                  [name]: e.target.value,
                                }))
                              }
                            />
                          </label>
                        ))}
                      </details>
                      <p className="muted">
                        編集・保存・出力にアカウントは不要です。AIの実モデルを使う場合は、接続先の設定が必要です。
                      </p>
                    </>
                  }
                  phase4Extra={
                    <>
                      <button onClick={() => setPanel("plugins")}>
                        <Wrench size={14} />
                        外部拡張パネルを開く
                      </button>
                      <details>
                        <summary>Git連携（任意・ローカルのみ）</summary>
                        <GuideButton guide="28-13" label="Git履歴の使い方" />
                        <p className="muted">
                          Gitがある環境で、本文・構成・設定をコミットします。添付・会話・出力・ローカル履歴は全体バックアップをご利用ください。
                        </p>
                        <button
                          onClick={() =>
                            safe(async () => {
                              await saveAll();
                              await api.call("git.init", { project_id: pid });
                              setMessage("Gitを初期化しました");
                            })
                          }
                        >
                          作品でGitを初期化
                        </button>
                        <button
                          onClick={() =>
                            safe(async () => {
                              const status = await api.call("git.status", {
                                project_id: pid,
                              });
                              setLogs((l) => [JSON.stringify(status), ...l]);
                              setBottom(true);
                            })
                          }
                        >
                          Git変更を確認
                        </button>
                        <input
                          aria-label="Gitコミットメッセージ"
                          placeholder="コミットメッセージ"
                          value={form.git_message || ""}
                          onChange={(e) =>
                            setForm({ ...form, git_message: e.target.value })
                          }
                        />
                        <button
                          onClick={() =>
                            safe(async () => {
                              if (!(await saveAll()))
                                throw new Error("先に保存競合を解決してください");
                              const result = await api.call("git.commit", {
                                project_id: pid,
                                message: form.git_message || "執筆の保存",
                              });
                              setMessage(`コミット済み ${result.commit.slice(0, 8)}`);
                            })
                          }
                        >
                          保存してコミット
                        </button>
                      </details>
                      <UpdatePanel safe={safe} />
                      <HardwarePanel />
                      <SelfCarePanel
                        memory={memoryState}
                        state={careState}
                        analysis={careAnalysis}
                        otherBusy={aiBusy || !features.ai}
                        destination={providerSummaryLabel()}
                        analyze={() => {
                          if (features.ai) setModal({ type: "care-consent" });
                        }}
                        approve={(id) =>
                          void safe(async () =>
                            setCareState(
                              await api.system("self-care.ai-apply", {
                                proposal_id: id,
                              }),
                            ),
                          )
                        }
                        reject={(id) =>
                          void safe(async () =>
                            setCareAnalysis(
                              await api.system("self-care.ai-reject", {
                                proposal_id: id,
                              }),
                            ),
                          )
                        }
                        cancel={() => void safe(() => api.system("ai.cancel"))}
                        configure={(config) => {
                          setCareState((prev) => (prev ? { ...prev, config } : prev));
                          void safe(async () =>
                            setCareState(
                              await api.system("self-care.configure", config),
                            ),
                          );
                        }}
                        run={() =>
                          void safe(async () =>
                            setCareState(await api.system("self-care.run")),
                          )
                        }
                      />
                    </>
                  }
                />
              </div>
            )}
          </aside>
        )}
        {sidebar && (
          <PanelResizer
            label="サイドバーの幅"
            width={sidebarWidth}
            defaultWidth={275}
            direction={customUI.sidebarPosition === "right" ? -1 : 1}
            change={setSidebarWidth}
          />
        )}
        <main className="center" ref={workbenchCenterRef} data-ui-region="editor">
          {ui.commandHints && ready && (
            <div
              className="command-hints"
              role="group"
              aria-label="操作ガイド"
              data-ui-region="command-hints"
            >
              <button
                title={`操作を探す（${keybindings.palette}）`}
                onClick={() => {
                  setPalette("command");
                  setPaletteQuery("");
                }}
              >
                操作を探す <kbd>{keybindings.palette}</kbd>
              </button>
              {commands
                .filter((command) => ["search", "focus", "help"].includes(command.id))
                .map((command) => (
                  <button
                    key={command.id}
                    title={`${command.name}（${command.key}）`}
                    disabled={command.id === "focus" && !active}
                    onClick={command.run}
                  >
                    {command.name} <kbd>{command.key}</kbd>
                  </button>
                ))}
            </div>
          )}
          {pid && features.planning && (
            <PlanningPanel
              key={`${workspace}/${pid}`}
              ref={planningRef}
              pid={pid}
              nodes={nodes}
              visible={planningOpen}
              reorder={async (id, delta) => {
                const node = nodeIndex.get(id);
                if (node) await reorder(node, delta);
              }}
              locked={!!memoryState?.locked}
              close={() => setPlanningOpen(false)}
              dock={() => {
                setPlanningOpen(false);
                setPlanningDocked(true);
                setSidebar(false);
                setAiVisible(false);
              }}
              open={async (id) => {
                await openNode(id);
              }}
            />
          )}
          <div className="tabs-bar" inert={!ready}>
            <div className="tabs">
              {tabs.some((id) => docs[id]) && (
                <div
                  role="tablist"
                  aria-label="開いている文書"
                  aria-owns={tabs
                    .filter((id) => docs[id])
                    .map((id) => `document-tab-${id}`)
                    .join(" ")}
                />
              )}
              {tabs
                .filter((id) => docs[id])
                .map((id) => (
                  <div
                    key={id}
                    className={`tab ${active === id ? "active" : ""}`}
                    draggable
                    onDragStart={(e) => e.dataTransfer.setData("novel-tab", id)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      const from = e.dataTransfer.getData("novel-tab");
                      setTabs((prev) => {
                        if (
                          from === id ||
                          !prev.includes(from) ||
                          !prev.includes(id)
                        )
                          return prev;
                        const next = prev.filter((t) => t !== from);
                        next.splice(next.indexOf(id), 0, from);
                        return next;
                      });
                    }}
                  >
                    <button
                      role="tab"
                      id={`document-tab-${id}`}
                      aria-selected={active === id}
                      tabIndex={active === id ? 0 : -1}
                      onKeyDown={(event) => {
                        if (event.nativeEvent.isComposing) return;
                        const open = tabs.filter((tab) => docs[tab]);
                        const index = open.indexOf(id);
                        const next =
                          event.key === "ArrowRight"
                            ? open[(index + 1) % open.length]
                            : event.key === "ArrowLeft"
                              ? open[(index + open.length - 1) % open.length]
                              : event.key === "Home"
                                ? open[0]
                                : event.key === "End"
                                  ? open.at(-1)
                                  : undefined;
                        if (next) {
                          event.preventDefault();
                          void safe(() =>
                            openNode(next, "main", docs[next]?.pid || pid),
                          );
                          const buttons = event.currentTarget
                            .closest(".tabs")
                            ?.querySelectorAll<HTMLButtonElement>('[role="tab"]');
                          buttons?.[open.indexOf(next)]?.focus();
                        }
                      }}
                      onClick={() => {
                        void safe(() =>
                          openNode(id, "main", docs[id]?.pid || pid),
                        );
                      }}
                    >
                      <FileText size={13} />
                      {docs[id]?.node.title}
                      {docs[id]?.dirty && <span className="dirty" />}
                    </button>
                    <button
                      aria-label={`閉じる ${docs[id]?.node.title}`}
                      onClick={() => closeTab(id)}
                    >
                      <X size={12} />
                    </button>
                  </div>
                ))}
            </div>
            <div className="tabs-bar-actions">
              {features.continuous &&
                !continuousOpen &&
                readingAnchor?.projectId === pid && (
                  <button
                    onClick={() => {
                      setContinuousOpen(true);
                      setWritingOpen(false);
                      setReviewOpen(false);
                      setBrowserOpen(false);
                    }}
                  >
                    通読位置へ戻る
                  </button>
                )}
              <details
                hidden={!features.writing && !features.planning && !features.ai}
                className="story-tools-menu"
                onClick={(e) => {
                  if ((e.target as HTMLElement).closest("button"))
                    e.currentTarget.open = false;
                }}
              >
                <summary>場面・構成</summary>
                <div className="story-tools-popover">
                  {Object.entries(storyToolLabels)
                    .filter(
                      ([id]) =>
                        STORY_TOOL_PHASE[id as StoryTool] === 2 &&
                        commandEnabled(`story:${id}`, features),
                    )
                    .map(([id, name]) => (
                      <button
                        disabled={!pid || !ready}
                        key={id}
                        onClick={() => openStoryTool(id as StoryTool)}
                      >
                        {name}
                      </button>
                    ))}
                  <details className="story-tools-advanced" data-phase="3">
                    <summary>高度な一覧・分析・AI相談</summary>
                    <div>
                      {Object.entries(storyToolLabels)
                        .filter(
                          ([id]) =>
                            STORY_TOOL_PHASE[id as StoryTool] === 3 &&
                            commandEnabled(`story:${id}`, features),
                        )
                        .map(([id, name]) => (
                          <button
                            disabled={!pid || !ready}
                            key={id}
                            onClick={() => openStoryTool(id as StoryTool)}
                          >
                            {name}
                          </button>
                        ))}
                      {features.ai &&
                        aiActions.map((name) => (
                          <button
                            disabled={!current || aiBusy}
                            key={name}
                            onClick={() => prepareAIAction(name)}
                          >
                            選択範囲を{name}
                          </button>
                        ))}
                    </div>
                  </details>
                </div>
              </details>
              {active && (
                <details
                  className="workflow-popover"
                  onClick={(e) => {
                    if ((e.target as HTMLElement).closest("button"))
                      e.currentTarget.open = false;
                  }}
                >
                  <summary>配置: {workflowLabels[workflow]}</summary>
                  <div
                    className="workflow-switcher"
                    role="group"
                    aria-label="作業に合わせた配置"
                  >
                    {Object.entries(workflowLabels).map(([id, label]) => (
                      <button
                        key={id}
                        aria-pressed={workflow === id}
                        onClick={() => chooseWorkflow(id)}
                      >
                        {label}
                      </button>
                    ))}
                    <small>配置の調整は自動で記憶します</small>
                  </div>
                </details>
              )}
            </div>
          </div>
          {markdownTools && ui.toolbar && active && (
            <WritingToolbar
              items={ui.toolbarItems}
              features={features}
              disabled={!ready || coreDown || !!memoryState?.locked}
              action={toolbarAction}
            />
          )}
          {coreDown && (
            <div className="core-alert">
              Coreとの接続が停止しています。入力内容は画面に保持しています。
              復旧用原稿の記録も停止しています。再接続して保存してください。
              <button
                onClick={() =>
                  safe(async () => {
                    await api.system("core.restart");
                    setCoreDown(false);
                    await refresh();
                  })
                }
              >
                <RefreshCw size={13} />
                再接続
              </button>
            </div>
          )}
          {ready && (recoveryItems.length > 0 || recoveryIssues > 0) && (
            <section
              className="recovery-notice"
              role="status"
              aria-label="未保存原稿の復旧"
            >
              <span>
                {recoveryItems.length > 0
                  ? `${recoveryItems.length}件の復旧用原稿があります。保存済み原稿と比較できます。`
                  : "読み込めない復旧用原稿があります。元のファイルは保持しています。"}
              </span>
              <button onClick={() => setModal({ type: "recovery-list" })}>
                復旧用原稿を確認
              </button>
            </section>
          )}
          {ready && (
            <MemoryResumePanel
              locked={!!memoryState?.locked}
              drafts={() =>
                safe(async () => {
                  await loadRecoveries(true);
                  setModal({ type: "recovery-list" });
                })
              }
              task={(stage) =>
                safe(async () => {
                  if (!features.writing)
                    throw new Error("執筆管理は設定でオフになっています");
                  if (stage.project_id !== liveProject.current)
                    await switchProject(stage.project_id);
                  setMemoryTaskTarget((previous) => ({
                    id: stage.task_id,
                    key: (previous?.key ?? 0) + 1,
                  }));
                  setReviewOpen(false);
                  setWritingOpen(true);
                  setBrowserOpen(false);
                  setContinuousOpen(false);
                })
              }
              proposals={(ids) =>
                safe(async () => {
                  if (!features.ai)
                    throw new Error("AIアシスタントは設定でオフになっています");
                  if (aiBusy)
                    throw new Error(
                      "BUSY: 実行中のAI作業が終わってから未適用提案を確認してください",
                    );
                  const selected = new Set(ids);
                  setProposals(
                    (await api.call("ai.proposals")).filter((proposal: any) =>
                      selected.has(proposal.id),
                    ),
                  );
                  setAiVisible(true);
                })
              }
            />
          )}
          <div
            ref={editorsContainerRef}
            className={`editors ${storyTool === "matrix" && features.planning && !matrixBeside ? "matrix-alone" : ""}`}
            data-split={split && features.split ? "true" : undefined}
            data-split-direction={
              split && features.split ? workspaceUI.splitDirection : undefined
            }
            style={
              split && features.split
                ? ({
                    "--split-ratio": `${workspaceUI.splitRatio}%`,
                  } as React.CSSProperties)
                : undefined
            }
          >
            {exportReading && features.preview && (
              <ExportReading
                key={exportReading.created}
                value={exportReading}
                dirtyIds={Object.values(docs)
                  .filter((d) => d.dirty)
                  .map((d) => d.id)}
                close={() => setExportReading(undefined)}
                pdf={features.export ? () => safe(() => exportDoc(["pdf"], exportReading)) : undefined}
              />
            )}
            {storyTool &&
              pid &&
              commandEnabled(`story:${storyTool}`, features) && (
                <StoryTools
                  key={`story:${workspace}:${pid}:${storyTool}`}
                  mode={storyTool}
                  beside={matrixBeside}
                  toggleBeside={() => setMatrixBeside((v) => !v)}
                  pid={pid}
                  nodes={nodes}
                  current={current}
                  locked={!!memoryState?.locked || coreDown || aiBusy}
                  close={closeStoryTool}
                  filter={viewFilter}
                  clearFilter={() => setViewFilter(undefined)}
                  views={savedViews()}
                  save={saveAll}
                  collection={readSavedView}
                  cursor={() =>
                    current
                      ? (enginesFor(current.id)[0]?.cursorPoint() ?? null)
                      : null
                  }
                  selection={() =>
                    current
                      ? enginesFor(current.id)[0]?.selection() || null
                      : null
                  }
                  compare={() => editWritingTab("milestones")}
                  editScene={async (id) => {
                    setPlanningOpen(true);
                    await planningRef.current?.editScene(id);
                  }}
                  transform={transformScene}
                  open={async (id, point, revision) => {
                    if (revision) {
                      const checked = await api.call("document.check", {
                        project_id: pid,
                        node_id: id,
                      });
                      if (checked.revision !== revision)
                        throw Error(
                          "位置の再確認が必要です。出典の本文版が変わっています。",
                        );
                    }
                    const existing = docsRef.current[id];
                    if (
                      revision &&
                      existing &&
                      (existing.dirty ||
                        existing.saving ||
                        existing.revision !== revision)
                    )
                      throw Error(
                        "位置の再確認が必要です。未保存編集または本文版の違いがあります。",
                      );
                    await openNode(id);
                    if (revision && docsRef.current[id]?.revision !== revision)
                      throw Error(
                        "開く間に本文が変わりました。位置を再確認してください。",
                      );
                    if (storyTool === "matrix") setMatrixBeside(true);
                    if (point != null) {
                      pendingReadPoint.current = {
                        projectId: pid,
                        nodeId: id,
                        point,
                      };
                      enginesFor(id)[0]?.jumpToCodePoint(point);
                    }
                  }}
                />
              )}
            {planningDocked && features.planning && pid && (
              <SceneOutlinePanel
                key={`scene-outline:${workspace}:${pid}`}
                projectId={pid}
                nodes={nodes}
                currentId={current?.pid === pid ? current.id : active}
                locked={!!memoryState?.locked || coreDown}
                open={(id) => openNode(id)}
                close={() => setPlanningDocked(false)}
                edit={async (id) => {
                  setPlanningOpen(true);
                  await planningRef.current?.editScene(id);
                }}
                reorder={async (id, delta) => {
                  const node = nodeIndex.get(id);
                  if (node) await reorder(node, delta);
                }}
              />
            )}
            {dashboardOpen ? (
              <WritingDashboard
                projectId={pid}
                projectName={projectIndex.get(pid)?.name || ""}
                projects={projects}
                hasActiveDoc={Boolean(active)}
                activeDocTitle={active ? nodeIndex.get(active)?.title : undefined}
                sessionStartedAtMs={makingSessionStartRef.current}
                lastActivityAtMs={crunchLastKeystrokeRef.current}
                sessionChars={crunchSessionCharsRef.current}
                totalOpenDocChars={crunchTotalChars}
                sprintActive={sprintState.active}
                sprintRemainingText={
                  sprintState.active
                    ? formatClockMmSs(crunchSnapshot.sprint.remainingSec)
                    : undefined
                }
                launchStats={launchStats}
                onResumeWriting={() => {
                  setDashboardOpen(false);
                  if (!active && ready && nodes.length > 0) {
                    const firstScene = nodes.find(
                      (n) => n.kind === "scene" || n.kind === "note",
                    );
                    if (firstScene) void safe(() => openNode(firstScene.id));
                  }
                }}
                onSelectProject={(id) => {
                  void safe(() => resumeProject(id));
                }}
                onStartSprint={() => {
                  if (pid && !sprintState.active) {
                    void startCrunchSprint(25 * 60, 1000, "25分集中スプリント");
                  }
                }}
                onOpenCrunch={() => {
                  if (pid) setCrunchModal({ open: true, tab: "crunch" });
                }}
                onOpenWritingProgress={() => {
                  setDashboardOpen(false);
                  setReviewOpen(false);
                  setWritingOpen(true);
                  setContinuousOpen(false);
                  setBrowserOpen(false);
                  setDeskView({ key: Date.now(), tab: "progress" });
                }}
                onClose={() => setDashboardOpen(false)}
              />
            ) : active ? (
              renderEditor(active, "main")
            ) : (
              <div className="welcome">
                {!ready && !startupError && (
                  <p role="status">ワークスペースを読み込み中…</p>
                )}
                {!ready && startupError && (
                  <section
                    className="startup-recovery"
                    role="alert"
                    aria-label="起動エラー"
                  >
                    <h2>ワークスペースを開けませんでした</h2>
                    <GuideButton guide="26-12" label="起動エラーの対処方法" />
                    <p>{startupError.message}</p>
                    <p>作品や原稿を削除せず、接続と設定を確認できます。</p>
                    <div className="recovery-actions">
                      <button
                        disabled={starting}
                        onClick={() => void startWorkbench()}
                      >
                        再試行
                      </button>
                      {startupError.code === "SETTINGS" && (
                        <button
                          disabled={starting}
                          onClick={() => void startWorkbench(true)}
                        >
                          設定を退避して初期化
                        </button>
                      )}
                      <button
                        disabled={starting}
                        onClick={() =>
                          safe(async () => {
                            await api.system("core.restart");
                            await startWorkbench();
                          })
                        }
                      >
                        Coreに再接続
                      </button>
                      <button
                        disabled={starting}
                        onClick={() => safe(changeWorkspace)}
                      >
                        別のワークスペースを開く
                      </button>
                    </div>
                  </section>
                )}
                <div className="welcome-icon">
                  <BookOpen size={42} />
                </div>
                <div className="eyebrow">A PLACE FOR YOUR NEXT STORY</div>
                <h1>
                  物語に、
                  <br />
                  ひとつのワークスペースを。
                </h1>
                <p>
                  原稿も、登場人物も、思いつきの断片も。
                  <br />
                  あなたの手元に残る、執筆のための場所。
                </p>
                <button
                  className="primary"
                  disabled={!ready}
                  onClick={() => {
                    setForm({ name: "" });
                    setModal({ type: "project" });
                  }}
                >
                  <Plus size={16} />
                  新しい作品をはじめる
                </button>
                <button
                  className="text-button"
                  disabled={!ready}
                  onClick={() => safe(changeWorkspace)}
                >
                  <FolderOpen size={15} />
                  ワークスペースを開く
                </button>
                {ready && projects.length > 0 && (
                  <section className="resume-projects" aria-label="作品を再開">
                    <h2>作品に戻る</h2>
                    {projects.slice(0, 4).map((project) => (
                      <button
                        key={project.id}
                        onClick={() => safe(() => resumeProject(project.id))}
                      >
                        <BookOpen size={17} />
                        <span>
                          {project.name}
                          <small>原稿を開いて執筆を続ける</small>
                        </span>
                        <ChevronRight size={16} />
                      </button>
                    ))}
                  </section>
                )}
                <div className="welcome-shortcuts">
                  <span>
                    <kbd>Ctrl P</kbd>文書を開く
                  </span>
                  <span>
                    <kbd>Ctrl ⇧ P</kbd>コマンド
                  </span>
                  <span>
                    <kbd>Ctrl S</kbd>保存
                  </span>
                </div>
                <div className="local-note">
                  <Check size={13} />
                  オフラインで執筆・保存・出力できます
                </div>
                {ready && (
                  <div className="welcome-pressure-strip" role="status" aria-label="現在時刻と起動回数">
                    <span className="welcome-pressure-clock">
                      <Clock size={13} aria-hidden="true" />
                      {formatClockHms(welcomeNowMs)}
                    </span>
                    <span>
                      今日残り{" "}
                      {formatCountdownHms(
                        Math.max(
                          0,
                          new Date(welcomeNowMs).setHours(24, 0, 0, 0) - welcomeNowMs,
                        ),
                      )}
                    </span>
                    <span>
                      起動 {launchStats.totalLaunches}回（今日{" "}
                      {launchStats.todayDate === localDateKey(welcomeNowMs)
                        ? launchStats.todayLaunches
                        : 0}
                      回）
                    </span>
                    <button
                      type="button"
                      className="welcome-dashboard-btn"
                      onClick={() => setDashboardOpen(true)}
                    >
                      <Gauge size={13} aria-hidden="true" />
                      ダッシュボードを開く
                    </button>
                  </div>
                )}
              </div>
            )}
            {split && features.split && (
              <>
                <AxisResizer
                  className="split-resizer"
                  label="分割ペインの比率"
                  orientation={
                    workspaceUI.splitDirection === "vertical"
                      ? "horizontal"
                      : "vertical"
                  }
                  unit="%"
                  min={25}
                  max={75}
                  defaultValue={50}
                  value={workspaceUI.splitRatio}
                  containerRef={editorsContainerRef}
                  change={(next) => updateWorkspaceUI({ splitRatio: next })}
                />
                <section
                  className="secondary-pane-shell"
                  aria-label="分割サブペイン"
                  data-kind={workspaceUI.secondaryPaneKind}
                >
                  <div className="secondary-pane-header">
                    <select
                      aria-label="分割ペインの表示"
                      value={workspaceUI.secondaryPaneKind}
                      onChange={(e) =>
                        updateWorkspaceUI({
                          secondaryPaneKind: e.target.value as SecondaryPaneKind,
                        })
                      }
                    >
                      <option value="editor">別文書エディタ</option>
                      <option value="reference">資料・メモ比較</option>
                      <option value="preview">縦横プレビュー</option>
                      <option value="scratchpad">一時メモ</option>
                      <option value="outline">章アウトライン</option>
                    </select>
                    <button
                      type="button"
                      title={
                        workspaceUI.splitDirection === "horizontal"
                          ? "上下分割に切り替え"
                          : "左右分割に切り替え"
                      }
                      aria-label="分割方向を切り替え"
                      onClick={() =>
                        updateWorkspaceUI({
                          splitDirection:
                            workspaceUI.splitDirection === "horizontal"
                              ? "vertical"
                              : "horizontal",
                        })
                      }
                    >
                      {workspaceUI.splitDirection === "horizontal" ? (
                        <Rows2 size={13} />
                      ) : (
                        <Columns2 size={13} />
                      )}
                    </button>
                    <button
                      type="button"
                      title="画面内子ウィンドウとして開く"
                      aria-label="子ウィンドウとして開く"
                      onClick={() =>
                        openFloating(
                          workspaceUI.secondaryPaneKind === "editor"
                            ? "reference"
                            : workspaceUI.secondaryPaneKind,
                        )
                      }
                    >
                      <PictureInPicture2 size={13} />
                    </button>
                    <button
                      type="button"
                      title="独立した別ウィンドウで開く"
                      aria-label="別ウィンドウで開く"
                      onClick={() =>
                        void safe(() =>
                          openDetached(
                            workspaceUI.secondaryPaneKind === "editor"
                              ? "reference"
                              : workspaceUI.secondaryPaneKind,
                          ),
                        )
                      }
                    >
                      <ExternalLink size={13} />
                    </button>
                    <button
                      type="button"
                      title="分割ペインを閉じる"
                      aria-label="分割ペインを閉じる"
                      onClick={() => setSplit(false)}
                    >
                      <X size={13} />
                    </button>
                  </div>
                  <div className="secondary-pane-body">
                    {workspaceUI.secondaryPaneKind === "editor" &&
                      renderEditor(secondary, "secondary")}
                    {workspaceUI.secondaryPaneKind === "reference" && (() => {
                      const readable = nodes.filter(
                        (n) => n.kind !== "folder" && n.kind !== "chapter",
                      );
                      const chosenId =
                        (reference && docs[reference] ? reference : "") ||
                        (secondary && docs[secondary] ? secondary : "") ||
                        readable.find((n) => n.id !== active)?.id ||
                        readable[0]?.id ||
                        "";
                      const chosenDoc = chosenId ? docs[chosenId] : undefined;
                      const chosenNode = chosenId
                        ? nodeIndex.get(chosenId)
                        : undefined;
                      return (
                        <div className="secondary-reference">
                          <div className="floating-reference-bar">
                            <select
                              aria-label="分割資料を選択"
                              value={chosenId}
                              onChange={(e) => {
                                const nextId = e.target.value;
                                setReference(nextId);
                                void safe(() => loadReferenceDoc(nextId));
                              }}
                            >
                              {readable.map((n) => (
                                <option key={n.id} value={n.id}>
                                  {n.title}
                                </option>
                              ))}
                            </select>
                            {chosenId && (
                              <button
                                type="button"
                                onClick={() =>
                                  void safe(() =>
                                    openNode(chosenId, "secondary", pid),
                                  )
                                }
                              >
                                エディタで編集
                              </button>
                            )}
                          </div>
                          <div className="floating-reference-content">
                            {chosenDoc ? (
                              <pre>{chosenDoc.content}</pre>
                            ) : chosenNode ? (
                              <div className="floating-reference-empty">
                                <p className="muted">
                                  「{chosenNode.title}」を読み込んで表示できます。
                                </p>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void safe(() =>
                                      loadReferenceDoc(chosenNode.id),
                                    )
                                  }
                                >
                                  読み込んで表示
                                </button>
                              </div>
                            ) : (
                              <p className="muted">資料文書がありません。</p>
                            )}
                          </div>
                        </div>
                      );
                    })()}
                    {workspaceUI.secondaryPaneKind === "preview" && current && (
                      <ReadingPreview
                        html={manuscriptPreview.html}
                        updating={manuscriptPreview.updating}
                        dirty={current.dirty}
                        fontSize={fontSize}
                        initialDirection={
                          workspaceUI.uiStyle === "bunko"
                            ? "vertical"
                            : "horizontal"
                        }
                        onFloat={() => openFloating("preview")}
                        onPopout={() => void safe(() => openDetached("preview"))}
                        close={() => setSplit(false)}
                        edit={(line) => {
                          if (
                            manuscriptPreview.updating ||
                            manuscriptPreview.content !== current.content
                          )
                            return;
                          void safe(() =>
                            openNode(current.id, "main", current.pid, line, true),
                          );
                        }}
                        link={(href) => {
                          if (href.startsWith("novel:"))
                            showQuickReference(href.slice(6));
                          else setMessage("外部リンク: " + href);
                        }}
                      />
                    )}
                    {workspaceUI.secondaryPaneKind === "preview" && !current && (
                      <div className="empty-editor">
                        <p>原稿を開くとここに縦横プレビューが表示されます。</p>
                      </div>
                    )}
                    {workspaceUI.secondaryPaneKind === "scratchpad" && (
                      <ScratchpadView
                        notes={workspaceUI.scratchpad}
                        change={(scratchpad) => updateWorkspaceUI({ scratchpad })}
                        onInsert={current ? insertTextAtMain : undefined}
                      />
                    )}
                    {workspaceUI.secondaryPaneKind === "outline" && (
                      <div className="floating-outline">
                        {nodes.map((n) => (
                          <button
                            key={n.id}
                            type="button"
                            className={`floating-outline-item${active === n.id ? " active" : ""}`}
                            disabled={n.kind === "folder"}
                            onClick={() =>
                              void safe(() =>
                                openNode(n.id, "main", pid, undefined, true),
                              )
                            }
                          >
                            <span className="floating-outline-kind">{n.kind}</span>
                            <span className="floating-outline-title">{n.title}</span>
                            {n.status && (
                              <span className="floating-outline-status">
                                {n.status}
                              </span>
                            )}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </section>
              </>
            )}
            {continuousOpen && features.continuous && pid && (
              <ContinuousManuscript
                key={`continuous:${workspace}:${pid}`}
                projectId={pid}
                nodeIds={continuousIds}
                settings={hardwareSettings}
                memory={memoryState}
                resume={
                  readingAnchor?.projectId === pid ? readingAnchor : undefined
                }
                remember={(anchor) =>
                  setReadingAnchor({ ...anchor, projectId: pid })
                }
                open={(id, point, revision) =>
                  void safe(() => openReadingTarget(id, point, revision))
                }
                close={() => setContinuousOpen(false)}
              />
            )}
            {browserMounted && features.research && pid && (
              <ResearchBrowserPanel
                key={`research-browser:${workspace}:${pid}`}
                projectId={pid}
                initialURL={browserAddress}
                navigationKey={browserNavigation}
                inactive={!browserOpen}
                hidden={
                  !browserOpen ||
                  !!helpRequest ||
                  !!palette ||
                  !!modal ||
                  snippetEditorOpen ||
                  !!memoryState?.locked ||
                  !ready
                }
                close={() => {
                  setBrowserOpen(false);
                  setBrowserMounted(false);
                }}
              />
            )}
            {reviewOpen && features.writing && pid && (
              <RevisionWorkspace
                key={`revision:${workspace}:${pid}`}
                projectId={pid}
                current={current}
                documents={docs}
                nodes={nodes}
                aiEnabled={features.ai}
                locked={coreDown || !!memoryState?.locked}
                close={() => setReviewOpen(false)}
                legacy={() => {
                  setReviewOpen(false);
                  setWritingOpen(true);
                }}
                review={(proposal) => {
                  if (featureRef.current.ai)
                    setModal({ type: "proposal", proposal });
                }}
                locate={async (id, range, line) => {
                  if (composing.current || memoryLocked.current) return;
                  await openNode(id, "main", pid, line, true);
                  if (range) {
                    pendingReviewRange.current = {
                      projectId: pid,
                      nodeId: id,
                      ...range,
                    };
                    restorePendingLocation(editorRefs.current.main);
                    setNavigationEpoch((v) => v + 1);
                  }
                }}
              />
            )}
            {(writingOpen || writingMounted) && pid && (
              <WritingPanel
                hidden={
                  !features.writing || !writingOpen || reviewOpen || !!storyTool
                }
                key={`writing:${workspace}:${pid}`}
                projectId={pid}
                aiConnection={{ provider: provider as any, model, endpoint, reasoning_effort: reasoningEffort }}
                openProject={async (id) => {
                  setProjects(await api.call("workspace.list"));
                  await switchProject(id);
                }}
                openForkStudio={(tab = "create") =>
                  setForkStudio({ open: true, tab })
                }
                initialTaskId={memoryTaskTarget?.id}
                initialTaskKey={memoryTaskTarget?.key}
                initialTab={deskView?.tab}
                initialViewKey={deskView?.key}
                current={current}
                nodes={nodes}
                selection={() =>
                  current
                    ? (enginesFor(current.id)[0]?.selection() ?? null)
                    : null
                }
                save={saveAll}
                sourceVersion={() => inspectionSourceVersion.current}
                open={(id) => safe(() => openNode(id))}
                inspect={(source) => safe(() => inspectEvidence(source))}
                close={() => setWritingOpen(false)}
                restore={async (params) => {
                  if (composing.current)
                    throw new Error("入力を確定してから復元してください");
                  if (!(await saveAll()))
                    throw new Error("原稿と構成を保存してから復元してください");
                  if (aiBusy)
                    throw new Error("AIの処理を終了してから復元してください");
                  beginProjectChange();
                  const protectedIds = Object.keys(docsRef.current);
                  for (const id of protectedIds) {
                    locks.current.add(id);
                    for (const engine of enginesFor(id))
                      engine.setReadOnly(true);
                  }
                  try {
                    const restored = await api.call(
                      "milestone.restore",
                      params,
                    );
                    const s = await api.call("project.structure", {
                      project_id: pid,
                    });
                    setNodes(s.nodes);
                    const restoredIds = new Set<string>(
                      s.nodes.map((node: Node) => node.id),
                    );
                    removeTabs(
                      protectedIds.filter((id) => !restoredIds.has(id)),
                    );
                    for (const id of protectedIds) {
                      if (!restoredIds.has(id)) continue;
                      const d = await api.call("document.read", {
                        project_id: pid,
                        node_id: id,
                      });
                      for (const engine of enginesFor(id))
                        engine.replaceAllUndoable(d.content);
                      updateDocs((prev) => ({
                        ...prev,
                        [id]: {
                          ...prev[id],
                          content: d.content,
                          revision: d.revision,
                          dirty: false,
                          conflict: undefined,
                          saveError: undefined,
                        },
                      }));
                    }
                    setMessage(
                      restored.replayed
                        ? "この操作の復元は完了済みです。現在の原稿を読み直しました。"
                        : restored.review_task_id
                          ? "固定版を復元しました。選択した文書の点検作業を「AI作業」に追加しました。復元前の内容も復旧記録に保持しています。"
                          : "固定版を復元しました。復元前の内容は復旧記録に保持しています。",
                    );
                    await annotationController.changed(pid);
                  } finally {
                    endProjectChange();
                    for (const id of protectedIds) {
                      locks.current.delete(id);
                      for (const engine of enginesFor(id))
                        engine.setReadOnly(memoryLocked.current);
                    }
                  }
                }}
                resume={async (task) => {
                  if (!features.ai)
                    throw new Error("AIアシスタントは設定でオフになっています");
                  if (aiBusy)
                    throw new Error("AIの処理を終了してから再開してください");
                  if (!(await saveAll()))
                    throw new Error("原稿を保存してから再開してください");
                  setAiTaskId(task.id);
                  setAiScope(task.scope);
                  setAiPrompt(
                    task.goal + "\n保存した作業を現在版で続けてください。",
                  );
                  setAiVisible(true);
                  setMessage(
                    "作業の再開を準備しました。依頼と送信範囲を確認して送信してください。",
                  );
                }}
                collection={async (ids) => {
                  if (!features.continuous)
                    throw new Error("通し原稿は設定でオフになっています");
                  if (!(await saveAll()))
                    throw new Error("原稿を保存してください");
                  setContinuousIds(ids);
                  setContinuousOpen(true);
                  setWritingOpen(false);
                  setBrowserOpen(false);
                }}
              />
            )}
            {reference &&
              referenceVisible &&
              features.split &&
              !storyTool &&
              !exportReading && (
                <div className="reference-pane">
                  <div className="panel-heading">
                    <span>資料</span>
                    <button
                      type="button"
                      title="子ウィンドウとして浮かせる"
                      onClick={() => openFloating("reference", reference)}
                    >
                      <PictureInPicture2 size={12} />
                    </button>
                    <button
                      type="button"
                      title="別ウィンドウで開く"
                      onClick={() =>
                        void safe(() => openDetached("reference", reference))
                      }
                    >
                      <ExternalLink size={12} />
                    </button>
                    <button onClick={() => setReference("")}>
                      <X size={13} />
                    </button>
                  </div>
                  {renderEditor(reference, "reference")}
                </div>
              )}
            {preview && features.preview && !planningOpen && current && (
              <ReadingPreview
                html={manuscriptPreview.html}
                updating={manuscriptPreview.updating}
                dirty={current.dirty}
                fontSize={fontSize}
                initialDirection={
                  workspaceUI.uiStyle === "bunko" ? "vertical" : "horizontal"
                }
                onFloat={() => openFloating("preview")}
                onPopout={() => void safe(() => openDetached("preview"))}
                close={() => setPreview(false)}
                edit={(line) => {
                  if (
                    manuscriptPreview.updating ||
                    manuscriptPreview.content !== current.content
                  )
                    return;
                  void safe(() =>
                    openNode(current.id, focusPane, current.pid, line, true),
                  );
                }}
                link={(href) => {
                  if (href.startsWith("novel:"))
                    showQuickReference(href.slice(6));
                  else setMessage("外部リンク: " + href);
                }}
              />
            )}
            {pdfUrl && (
              <div className="pdf-preview">
                <div className="panel-heading">
                  PDF Preview
                  <button title="閉じる" onClick={() => setPdfUrl("")}>
                    <X size={13} />
                  </button>
                </div>
                {jobs.find((j) => j.preview_url === pdfUrl)?.project_id && (
                  <GeneratedExportInfo
                    key={pdfUrl}
                    job={jobs.find((j) => j.preview_url === pdfUrl)}
                    dirtyIds={Object.values(docs)
                      .filter((d) => d.dirty)
                      .map((d) => d.id)}
                  />
                )}
                <iframe title="PDFプレビュー" src={pdfUrl} />
              </div>
            )}
          </div>
          {active &&
            ready &&
            !selectionDismissed &&
            workspaceUI.floatingSelectionBar &&
            editorSelection?.text && (
              <FloatingSelectionBar
                selectedText={editorSelection.text}
                aiEnabled={features.ai}
                researchEnabled={features.research}
                onAction={toolbarAction}
                onLookup={() =>
                  showQuickReference(
                    undefined,
                    "main",
                    true,
                    editorSelection.text.slice(0, 24),
                  )
                }
                onSaveScratchpad={() => {
                  const note = {
                    id: `note-${Date.now().toString(36)}`,
                    title: current?.node.title
                      ? `${current.node.title} 抜粋`
                      : "選択抜粋",
                    body: editorSelection.text,
                    updatedAt: Date.now(),
                  };
                  updateWorkspaceUI({
                    scratchpad: [note, ...workspaceUI.scratchpad].slice(0, 30),
                  });
                  setSelectionDismissed(true);
                  setMessage("選択範囲を一時メモへ退避しました");
                }}
                onDismiss={() => setSelectionDismissed(true)}
              />
            )}
          <FloatingWindowsLayer
            windows={workspaceUI.floatingWindows}
            containerRef={workbenchCenterRef}
            docs={docs}
            nodes={nodes}
            activeDoc={current}
            previewHtml={manuscriptPreview.html}
            previewUpdating={manuscriptPreview.updating}
            fontSize={fontSize}
            defaultDirection={
              workspaceUI.uiStyle === "bunko" ? "vertical" : "horizontal"
            }
            scratchpad={workspaceUI.scratchpad}
            onChangeWindows={(floatingWindows) =>
              updateWorkspaceUI({ floatingWindows })
            }
            onChangeScratchpad={(scratchpad) => updateWorkspaceUI({ scratchpad })}
            onOpenNode={(id, line) =>
              void safe(() => openNode(id, "main", pid, line, true))
            }
            onLoadReference={(id) => void safe(() => loadReferenceDoc(id))}
            onInsertText={insertTextAtMain}
            onDetach={(kind, nodeId) =>
              void safe(() => openDetached(kind, nodeId))
            }
          />
          {bottom && (
            <AxisResizer
              className="bottom-resizer"
              label="出力ログパネルの高さ"
              orientation="horizontal"
              direction={-1}
              min={120}
              max={480}
              defaultValue={220}
              value={workspaceUI.bottomHeight}
              change={(bottomHeight) => updateWorkspaceUI({ bottomHeight })}
            />
          )}
          {bottom && (
            <section className="bottom-panel">
              <div className="panel-heading">
                <span>出力ジョブ・診断</span>
                <GuideButton guide="25-13" label="出力ジョブと診断の読み方" />
                <button
                  aria-label="診断パネルを閉じる"
                  onClick={() => setBottom(false)}
                >
                  <X size={13} />
                </button>
              </div>
              <div className="job-list">
                {jobs.map((j) => (
                  <div key={j.id} className="job">
                    <FileOutput size={15} />
                    <span className="job-state">
                      {
                        {
                          queued: "待機",
                          running: "変換中",
                          succeeded: "生成完了",
                          failed: "失敗",
                          cancelled: "中止",
                        }[j.state as string]
                      }
                    </span>
                    <progress max={100} value={j.percent} />
                    <small>{j.percent}%</small>
                    <span className="spacer" />
                    {["queued", "running"].includes(j.state) && (
                      <button
                        onClick={() =>
                          safe(() =>
                            api.call("export.cancel", { job_id: j.id }),
                          )
                        }
                      >
                        <Square size={12} />
                        中止
                      </button>
                    )}
                    {j.state === "succeeded" && (
                      <>
                        <button
                          onClick={() =>
                            safe(() =>
                              api.system("artifact.open", { job_id: j.id }),
                            )
                          }
                        >
                          開く
                        </button>
                        <button
                          onClick={() =>
                            safe(() =>
                              api.system("artifact.save", { job_id: j.id }),
                            )
                          }
                        >
                          <Download size={12} />
                          別名保存
                        </button>
                        {j.artifacts[0]?.endsWith(".pdf") && (
                          <button onClick={() => setPdfUrl(j.preview_url)}>
                            プレビュー
                          </button>
                        )}
                      </>
                    )}
                    {j.state === "failed" && (
                      <button onClick={() => safe(() => exportDoc())}>
                        再実行
                      </button>
                    )}
                    {j.diagnostics?.length > 0 && (
                      <pre>{j.diagnostics.join("\n")}</pre>
                    )}
                  </div>
                ))}
                {logs.slice(0, 12).map((l, i) => (
                  <div className="log" key={i}>
                    {l}
                  </div>
                ))}
                {!jobs.length && !logs.length && (
                  <p className="muted">
                    書き出しの進捗と、保存・拡張機能の診断がここに表示されます。
                  </p>
                )}
              </div>
            </section>
          )}
        </main>
        {aiVisible && features.ai && (
          <PanelResizer
            label="アシスタントの幅"
            className="assistant-resizer"
            width={assistantWidth}
            defaultWidth={310}
            direction={ui.assistantPosition === "left" ? 1 : -1}
            change={setAssistantWidth}
          />
        )}
        {aiVisible && features.ai && (
          <aside className="ai-sidebar" data-ui-region="assistant">
            <div className="panel-heading">
              <span>
                <Sparkles size={14} />
                執筆アシスタント
              </span>
              <button
                aria-label="アシスタントを閉じる"
                onClick={() => setAiVisible(false)}
              >
                <X size={13} />
              </button>
            </div>
            <div className="ai-config">
              <div className="ai-config-top">
                <span className="ai-badge">執筆アシスタント</span>
                <select
                  aria-label="AIモード"
                  disabled={aiBusy || careAnalysis?.busy}
                  value={aiMode}
                  onChange={(e) => setAiMode(e.target.value)}
                >
                  {Object.entries(modeNames).map(([k, v]) => (
                    <option value={k} key={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
              <div className="ai-quick-model-bar">
                <div className="ai-quick-model-head">
                  <span>使用モデル</span>
                  {provider === "custom_api" && activeApiProfile ? (
                    <span
                      className={`ai-auth-pill${
                        (activeApiProfile as any).hasKey ? " is-ok" : " is-warn"
                      }`}
                      title={
                        (activeApiProfile as any).keyMasked
                          ? `認証済 (${(activeApiProfile as any).keySource}: ${(activeApiProfile as any).keyMasked})`
                          : "APIキー未設定"
                      }
                    >
                      {(activeApiProfile as any).hasKey
                        ? (activeApiProfile as any).keySource === "dsh-credentials"
                          ? "✓ DSH自動認証"
                          : (activeApiProfile as any).keySource === "env" ||
                              (activeApiProfile as any).keySource === "workspace-env" ||
                              (activeApiProfile as any).keySource === "dsh-env"
                            ? "✓ 環境変数"
                            : "✓ 認証済"
                        : "⚠ キー未設定"}
                    </span>
                  ) : null}
                </div>
                <div className="ai-quick-model-row">
                  <select
                    aria-label="使用モデルのクイック切替"
                    disabled={aiBusy || careAnalysis?.busy}
                    value={
                      provider === "custom_api" && activeApiProfile
                        ? `profile:${activeApiProfile.id}`
                        : `provider:${provider}`
                    }
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val.startsWith("profile:")) {
                        const nextId = val.slice("profile:".length);
                        void safe(async () => {
                          const updated = await api.system("api_profile.select", {
                            id: nextId,
                          });
                          if (updated) {
                            setApiProfilesState(updated);
                            const chosen = updated.profiles?.find(
                              (pr: any) => pr.id === nextId,
                            );
                            aiModels.current[provider] = model;
                            setProvider("custom_api");
                            if (chosen?.model) {
                              setModel(chosen.model);
                              aiModels.current.custom_api = chosen.model;
                            }
                          }
                        });
                      } else if (val.startsWith("provider:")) {
                        changeProvider(val.slice("provider:".length) as AIProvider);
                      }
                    }}
                  >
                    {apiProfilesState.profiles.length > 0 && (
                      <optgroup label="DSH 自動連携・カスタムAPI">
                        {apiProfilesState.profiles.map((prof: any) => (
                          <option key={prof.id} value={`profile:${prof.id}`}>
                            {prof.hasKey ? "✓ " : "⚠ "}
                            {prof.name}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    <optgroup label="標準プロバイダー">
                      <option value="provider:openai">OpenAI API ({aiModels.current.openai || "gpt-4.1-mini"})</option>
                      <option value="provider:chatgpt">ChatGPT プラン</option>
                      <option value="provider:local">ローカルモデル ({endpoint})</option>
                      <option value="provider:mock">デモ · 外部送信なし</option>
                    </optgroup>
                  </select>
                  <button
                    type="button"
                    title="モデル・APIキー・DSH連携設定を開く"
                    onClick={() =>
                      setHarnessModal({ open: true, tab: "providers" })
                    }
                  >
                    キー・管理
                  </button>
                </div>
              </div>
              <div className="scope-label">
                <FileText size={12} />
                {aiScope.length
                  ? `${aiScope.length}文書を選択`
                  : current?.node.title || "本文を開いてください"}
              </div>
              <details
                className="ai-connection-details"
                open={aiConfigOpen}
                onToggle={(e) => setAiConfigOpen(e.currentTarget.open)}
              >
                <summary>
                  接続・読取範囲の設定（{providerSummaryLabel()}）
                </summary>
                <div className="ai-connection-body">
                  <GuideButton section="19" label="AI接続と会話の使い方" />
                  <GuideButton section="20" label="AI相談と差分承認の使い方" />
                  <select
                    aria-label="AI接続"
                    disabled={aiBusy || careAnalysis?.busy}
                    value={provider}
                    onChange={(e) => changeProvider(e.target.value as AIProvider)}
                  >
                    <option value="mock">デモ · 外部送信なし</option>
                    <option value="local">ローカルモデル</option>
                    <option value="openai">OpenAI API</option>
                    <option value="chatgpt">ChatGPTプラン</option>
                    <option value="custom_api">DSH互換 カスタムAPI（5形式）</option>
                  </select>
                  {provider === "custom_api" && (
                    <div className="harness-inline-select">
                      <span>APIプロファイル（5形式対応）</span>
                      <div className="harness-inline-row">
                        <select
                          aria-label="使用するAPIプロファイル"
                          disabled={aiBusy || careAnalysis?.busy}
                          value={apiProfilesState.activeId}
                          onChange={(e) => {
                            const nextId = e.target.value;
                            void safe(async () => {
                              const updated = await api.system("api_profile.select", {
                                id: nextId,
                              });
                              if (updated) {
                                setApiProfilesState(updated);
                                const chosen = updated.profiles?.find(
                                  (pr: any) => pr.id === nextId,
                                );
                                if (chosen?.model) setModel(chosen.model);
                              }
                            });
                          }}
                        >
                          {!apiProfilesState.profiles.length && (
                            <option value="">未登録（右の設定から追加）</option>
                          )}
                          {apiProfilesState.profiles.map((prof) => (
                            <option key={prof.id} value={prof.id}>
                              {prof.name} ({prof.api} · {prof.model})
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() =>
                            setHarnessModal({ open: true, tab: "providers" })
                          }
                        >
                          設定を開く
                        </button>
                      </div>
                    </div>
                  )}
                  {provider === "openai" && (
                    <OpenAIKeyPanel disabled={!!(aiBusy || careAnalysis?.busy)} />
                  )}
                  {provider === "chatgpt" && (
                    <ChatGPTPanel
                      model={model}
                      onModel={setModel}
                      disabled={!!(aiBusy || careAnalysis?.busy)}
                    />
                  )}
                  {provider === "openai" && (
                    <OpenAIModelSelect
                      model={model}
                      disabled={!!(aiBusy || careAnalysis?.busy)}
                      change={setModel}
                    />
                  )}
                  {provider === "local" && (
                    <input
                      aria-label="モデル名"
                      disabled={aiBusy || careAnalysis?.busy}
                      value={model}
                      onChange={(e) => setModel(e.target.value)}
                    />
                  )}
                  <ReasoningEffortControl
                    provider={provider}
                    model={model}
                    value={reasoningEffort}
                    disabled={!!(aiBusy || careAnalysis?.busy)}
                    change={setReasoningEffort}
                  />
                  {provider === "local" && (
                    <input
                      aria-label="ローカル接続先"
                      disabled={aiBusy || careAnalysis?.busy}
                      value={endpoint}
                      onChange={(e) => setEndpoint(e.target.value)}
                    />
                  )}
                  <div className="harness-inline-select">
                    <span>AIハーネス</span>
                    <div className="harness-inline-row">
                      <select
                        aria-label="使用するAIハーネス"
                        disabled={aiBusy || careAnalysis?.busy}
                        value={harnessState.activeId}
                        onChange={(e) => {
                          const nextId = e.target.value;
                          void safe(async () => {
                            const updated = await api.system("harness.select", {
                              id: nextId,
                            });
                            if (updated) setHarnessState(updated);
                          });
                        }}
                      >
                        <option value="builtin:pi">内蔵 Pi ハーネス（標準）</option>
                        {harnessState.harnesses.map((h) => (
                          <option key={h.id} value={h.id}>
                            {h.name} (
                            {h.kind === "cli"
                              ? "CLI"
                              : h.kind === "stdio"
                                ? "STDIO"
                                : "HTTP"}
                            )
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() =>
                          setHarnessModal({ open: true, tab: "harnesses" })
                        }
                      >
                        管理・API
                      </button>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="chimera-launch-btn"
                    disabled={!pid}
                    onClick={() => setChimeraModalOpen(true)}
                  >
                    Chimera 囲い（並列執筆・監督リワーク）を開く
                  </button>
                  <details>
                    <summary>
                      読取対象を選択{" "}
                      <small>{aiScope.length || Number(!!current)}文書</small>
                    </summary>
                    <button
                      disabled={aiBusy || careAnalysis?.busy || !current}
                      onClick={() => {
                        const focus = current?.id;
                        const priority = [
                          focus,
                          ...nodes
                            .filter((n) =>
                              ["character", "world", "chapter", "part"].includes(
                                n.kind,
                              ),
                            )
                            .map((n) => n.id),
                          ...nodes.map((n) => n.id),
                        ].filter(Boolean) as string[];
                        setAiScope([...new Set(priority)].slice(0, 128));
                        setMessage(
                          "長編用の読取候補を選択しました。送信前に対象を確認してください（最大128文書）。",
                        );
                      }}
                    >
                      長編の文脈を選択
                    </button>
                    <p className="muted">
                      開いている文書が焦点場面です。本文を一括送信せず、資料と現在版の要約から必要な抜粋を取得します。
                    </p>
                    <div className="ai-scope">
                      {nodes.map((n) => (
                        <label className="checkbox" key={n.id}>
                          <input
                            type="checkbox"
                            disabled={
                              aiBusy ||
                              careAnalysis?.busy ||
                              (!aiScope.includes(n.id) && aiScope.length >= 128)
                            }
                            checked={aiScope.includes(n.id)}
                            onChange={(e) =>
                              setAiScope((prev) =>
                                e.target.checked
                                  ? [...prev, n.id]
                                  : prev.filter((id) => id !== n.id),
                              )
                            }
                          />
                          {n.title}
                        </label>
                      ))}
                    </div>
                  </details>
                </div>
              </details>
            </div>
            <div className="chat">
              <AIContext
                pid={pid}
                current={current}
                scope={aiScope}
                nodes={nodes}
                map={aiMap}
                reads={contextReads}
                open={(id) => safe(() => openNode(id))}
                inspect={(source) => safe(() => inspectEvidence(source))}
              />
              <PiProgressMeter progress={aiProgress} />
              {review && (
                <section
                  className="writing-card"
                  aria-label="観点別レビュー結果"
                >
                  <h3>観点別の点検</h3>
                  <p>{review.busy ? "順番に点検中…" : "点検を終了"}</p>
                  {review.error && <p role="alert">{review.error}</p>}
                  <ReviewListeningPanel
                    key={review.id + ":listening"}
                    projectId={pid}
                    review={review}
                    save={saveAll}
                    openWriting={() => {
                      if (features.writing) {
                        setReviewOpen(false);
                        setWritingOpen(true);
                      }
                    }}
                  />
                  <ReviewDisagreementPanel
                    key={review.id}
                    projectId={pid}
                    review={review}
                    current={current}
                    save={saveAll}
                    inspect={(source) => safe(() => inspectEvidence(source))}
                  />
                  <p className="muted">
                    複数の観点が同じ指摘を返しても事実の証明にはなりません。確認済みの出典と不確実性を比較してください。
                  </p>
                  {review.results.map((r: any) => (
                    <details key={r.run_id}>
                      <summary>
                        {
                          {
                            orthography: "表記・文体",
                            perspective: "人物の知識・視点",
                            causality: "時間・因果",
                          }[r.pass as string]
                        }{" "}
                        · {r.findings.length}件
                      </summary>
                      {r.findings.map((f: any) => (
                        <article className="writing-card" key={f.id}>
                          <p>{f.claim}</p>
                          <p>{f.uncertainty}</p>
                          <p>{f.suggested_action}</p>
                          {f.sources.map((s: any) => (
                            <button
                              key={s.evidence_id}
                              onClick={() => safe(() => inspectEvidence(s))}
                            >
                              出典を読む（{s.start}–{s.end}）
                            </button>
                          ))}
                        </article>
                      ))}
                      <small>
                        取得範囲{" "}
                        {r.coverage.reduce(
                          (n: number, c: any) => n + c.retrieved_codepoints,
                          0,
                        )}
                        文字。点検完了率ではありません。
                      </small>
                    </details>
                  ))}
                </section>
              )}
              {aiQuestion && (
                <section className="writing-card" aria-label="著者への質問">
                  <h3>{aiQuestion.question.question}</h3>
                  <p>{aiQuestion.question.reason}</p>
                  {aiQuestion.question.options.map((option: string) => (
                    <button
                      key={option}
                      onClick={() => setAuthorAnswer(option)}
                    >
                      {option}
                    </button>
                  ))}
                  <label>
                    著者の回答
                    <textarea
                      value={authorAnswer}
                      maxLength={4096}
                      onChange={(e) => setAuthorAnswer(e.target.value)}
                    />
                  </label>
                  <button
                    disabled={aiBusy || !authorAnswer.trim()}
                    onClick={() =>
                      safe(async () => {
                        const task = await api.call("writing_task.get", {
                          project_id: pid,
                          task_id: aiQuestion.task_id,
                        });
                        await api.call("writing_task.answer", {
                          project_id: pid,
                          task_id: aiQuestion.task_id,
                          revision: task.revision,
                          question_id: aiQuestion.question.id,
                          answer_id: crypto.randomUUID(),
                          answer: authorAnswer,
                        });
                        setAiPrompt("著者の回答：" + authorAnswer);
                        setAuthorAnswer("");
                        setAiQuestion(undefined);
                        setMessage(
                          "回答を保存しました。再開する依頼と送信範囲を確認して送信してください。",
                        );
                      })
                    }
                  >
                    回答を保存して再開を準備
                  </button>
                  <button
                    onClick={() =>
                      safe(async () => {
                        const task = await api.call("writing_task.get", {
                          project_id: pid,
                          task_id: aiQuestion.task_id,
                        });
                        await api.call("writing_task.cancel", {
                          project_id: pid,
                          task_id: task.data.id,
                          revision: task.revision,
                        });
                        setAiQuestion(undefined);
                        setAiTaskId(undefined);
                      })
                    }
                  >
                    質問と作業を取り消す
                  </button>
                </section>
              )}
              {aiBusy && (
                <section className="writing-card" aria-label="AIへの途中指示">
                  <label>
                    今回の実行への途中指示
                    <textarea
                      value={steering}
                      maxLength={4096}
                      onChange={(e) => setSteering(e.target.value)}
                    />
                  </label>
                  <button
                    disabled={!steering.trim()}
                    onClick={() =>
                      safe(async () => {
                        await api.system("pi.steer", {
                          run_id: aiRun.current,
                          text: steering,
                          kind: "content",
                        });
                        setSteering("");
                      })
                    }
                  >
                    次の応答前に伝える
                  </button>
                  <button
                    disabled={!steering.trim()}
                    onClick={() =>
                      safe(async () => {
                        await api.system("pi.follow_up", {
                          run_id: aiRun.current,
                          text: steering,
                          kind: "content",
                        });
                        setSteering("");
                      })
                    }
                  >
                    今回の処理に続けて伝える
                  </button>
                  <small>
                    対象範囲や接続先を変える場合は、停止して新しい依頼を送信してください。
                  </small>
                </section>
              )}
              {!!aiCoverage.length && (
                <details>
                  <summary>
                    取得した範囲（理解・点検完了率ではありません）
                  </summary>
                  {aiCoverage.map((c: any) => (
                    <p key={c.node_id + ":" + c.revision}>
                      <button onClick={() => safe(() => openNode(c.node_id))}>
                        {nodeIndex.get(c.node_id)?.title ||
                          c.node_id.slice(0, 8)}
                      </button>{" "}
                      · {c.retrieved_codepoints}文字 · 版{" "}
                      {c.revision.slice(0, 8)}
                    </p>
                  ))}
                </details>
              )}
              {aiFindings.map((f: any) => (
                <section className="writing-card" key={f.id}>
                  <small>
                    {
                      {
                        quote: "引用",
                        interpretation: "解釈",
                        contradiction: "矛盾の指摘",
                        question: "確認事項",
                      }[f.category as string]
                    }
                  </small>
                  <p>{f.claim}</p>
                  <p>{f.uncertainty}</p>
                  <p>{f.suggested_action}</p>
                  {f.sources.map((s: any) => (
                    <button
                      key={s.evidence_id}
                      onClick={() => safe(() => inspectEvidence(s))}
                    >
                      出典：
                      {nodeIndex.get(s.node_id)?.title || s.node_id.slice(0, 8)}
                      （{s.start}–{s.end}）
                    </button>
                  ))}
                </section>
              ))}
              {!chat.length && (
                <div className="ai-welcome">
                  <div className="sparkle-box">
                    <Sparkles size={25} />
                  </div>
                  <h3>もうひとつの視点を。</h3>
                  <p>
                    矛盾の確認、言葉の推敲、構成の相談。
                    <br />
                    原稿を変える前に、必ず差分で確認します。
                  </p>
                  {[
                    "この場面の表現を校正して",
                    "人物の行動に矛盾がないか確認して",
                    "伏線と時系列を整理して",
                  ].map((t) => (
                    <button key={t} onClick={() => setAiPrompt(t)}>
                      {t}
                      <ChevronRight size={13} />
                    </button>
                  ))}
                  <small>
                    {provider === "mock"
                      ? "デモでは相談・差分・承認の流れを試せます。実際の文章の提案にはモデルへの接続が必要です。"
                      : "選択した接続先に、承認した文書の範囲を送信します。送信前に内容を確認できます。"}
                  </small>
                </div>
              )}
              {chat.length > chatVisible && (
                <button onClick={() => setChatVisible((n) => n + 50)}>
                  以前の会話を50件表示
                </button>
              )}
              {chat.slice(-chatVisible).map((m, i) => (
                <div
                  className={`chat-message ${m.role}`}
                  key={Math.max(0, chat.length - chatVisible) + i}
                >
                  <span>{m.role === "user" ? "あなた" : "Pi"}</span>
                  <p>{m.text}</p>
                </div>
              ))}
              {aiBusy && (
                <div className="working">
                  <span />
                  処理中…
                </div>
              )}
              {proposals.map((prop) => (
                <div className="proposal-card" key={prop.id}>
                  <span className="ai-badge">修正提案 · 未適用</span>
                  <strong>{prop.title}</strong>
                  <p>{prop.reason}</p>
                  <button
                    className="primary"
                    onClick={() =>
                      setModal({ type: "proposal", proposal: prop })
                    }
                  >
                    差分をレビュー
                  </button>
                  <button
                    onClick={() =>
                      safe(async () => {
                        await api.call("ai.reject", { proposal_id: prop.id });
                        setProposals((prev) =>
                          prev.filter((p) => p.id !== prop.id),
                        );
                      })
                    }
                  >
                    却下
                  </button>
                </div>
              ))}
            </div>
            <div className="ai-compose">
              <textarea
                aria-label="AIへの依頼"
                placeholder="この場面について相談する…"
                value={aiPrompt}
                onChange={(e) => setAiPrompt(e.target.value)}
                onKeyDown={(e) => {
                  if (
                    e.key === "Enter" &&
                    (e.ctrlKey || e.metaKey) &&
                    !e.nativeEvent.isComposing
                  ) {
                    e.preventDefault();
                    safe(sendAi);
                  }
                }}
              />
              <div>
                <small>読取・検索・提案のみ</small>
                {aiBusy ? (
                  <button onClick={() => safe(() => api.system("ai.cancel"))}>
                    <Square size={13} />
                    中止
                  </button>
                ) : (
                  <button
                    className="primary"
                    disabled={
                      !current || !aiPrompt.trim() || careAnalysis?.busy
                    }
                    onClick={() => safe(sendAi)}
                  >
                    送信
                    <ChevronRight size={14} />
                  </button>
                )}
              </div>
              <div className="ai-session-controls">
                <button
                  disabled={aiBusy || careAnalysis?.busy}
                  onClick={() =>
                    safe(async () => {
                      await api.system("ai.stop");
                      setChat([]);
                      setSessionId(crypto.randomUUID());
                    })
                  }
                >
                  新しい会話
                </button>
                <button
                  disabled={aiBusy || careAnalysis?.busy}
                  onClick={() =>
                    safe(async () => {
                      const rows = await api.call("session.list", {
                        project_id: pid,
                      });
                      setSessions(rows);
                      setSessionQuery("");
                      setSessionMode("all");
                      setSessionsMore(rows.length === 50);
                      setModal({ type: "sessions" });
                    })
                  }
                >
                  履歴
                </button>
              </div>
              <details className="ai-more-actions">
                <summary>高度なAI操作</summary>
                <div className="ai-more-actions-body">
                  <button
                    disabled={
                      aiBusy || careAnalysis?.busy || !current || !aiPrompt.trim()
                    }
                    onClick={() => safe(() => sendAi(true))}
                  >
                    3つの観点で点検
                  </button>
                  <button
                    disabled={aiBusy || careAnalysis?.busy || !chat.length}
                    onClick={() => {
                      setForm({ branchLabel: "別案" });
                      setModal({ type: "branch" });
                    }}
                  >
                    完了した会話から別案を作る
                  </button>
                  <button
                    disabled={aiBusy || careAnalysis?.busy}
                    onClick={() => {
                      setAiTaskId(undefined);
                      setAiQuestion(undefined);
                      setAiFindings([]);
                      setAiCoverage([]);
                      setMessage(
                        "新しいAI作業を準備しました。次の依頼は新しい作業記録と予算で開始します。",
                      );
                    }}
                  >
                    新しいAI作業
                  </button>
                  <button onClick={() => safe(() => api.system("ai.stop"))}>
                    AIを停止
                  </button>
                </div>
              </details>
            </div>
          </aside>
        )}
      </div>
      <footer className="statusbar" data-ui-region="statusbar">
        {shortStoryMode ? (
          <div className="short-story-statusbar" data-tick={makingSessionTick}>
            <span className="saved-state" role="status" aria-live="polite">
              {coreDown
                ? "Core停止"
                : current?.saving
                  ? "保存中…"
                  : current?.conflict
                    ? "競合"
                    : current?.dirty
                      ? "未保存"
                      : current
                        ? "✓ 保存済み"
                        : "準備完了"}
            </span>
            {current && (
              <>
                <span className="short-story-count">
                  {characterCount.toLocaleString()} 字（原稿用紙 約{" "}
                  {Math.max(0, Math.ceil(characterCount / 400)).toLocaleString()} 枚）
                </span>
                <div className="short-story-goal">
                  <div className="short-story-progress" aria-hidden="true">
                    <div
                      className="short-story-progress-fill"
                      style={{
                        width: `${Math.min(100, Math.round((characterCount / Math.max(1, shortStoryTargetChars)) * 100))}%`,
                      }}
                    />
                  </div>
                  {shortTargetEditing ? (
                    <input
                      className="short-story-target-input"
                      type="number"
                      min={200}
                      max={200_000}
                      step={1}
                      required
                      aria-label="短編目標文字数"
                      defaultValue={shortStoryTargetChars}
                      autoFocus
                      onInput={({ currentTarget: input }) => {
                        // Chromium tolerates tiny fractions even with step=1.
                        const value = input.valueAsNumber;
                        input.setCustomValidity(
                          Number.isFinite(value) && !Number.isInteger(value)
                            ? "目標文字数は整数で入力してください。"
                            : "",
                        );
                      }}
                      onBlur={({ currentTarget: input }) => {
                        if (input.validity.valid)
                          setShortStoryTargetChars(input.valueAsNumber);
                        setShortTargetEditing(false);
                      }}
                      onKeyDown={(e) => {
                        if (
                          e.defaultPrevented ||
                          e.nativeEvent.isComposing ||
                          e.nativeEvent.keyCode === 229 ||
                          (e.key !== "Enter" && e.key !== "Escape")
                        )
                          return;
                        e.preventDefault();
                        const input = e.currentTarget;
                        if (e.key === "Escape") input.value = input.defaultValue;
                        else if (!input.reportValidity()) return;
                        input.blur();
                        requestAnimationFrame(() => {
                          if (document.activeElement === document.body)
                            shortTargetButton.current?.focus();
                        });
                      }}
                    />
                  ) : (
                    <button
                      ref={shortTargetButton}
                      className="short-story-target-btn"
                      title="クリックして目標文字数を変更"
                      onClick={() => setShortTargetEditing(true)}
                    >
                      目標 {characterCount.toLocaleString()} /{" "}
                      {shortStoryTargetChars.toLocaleString()} 字
                    </button>
                  )}
                </div>
              </>
            )}
            <span className="spacer" />
            <span className="short-story-elapsed">
              今回 {formatDurationJa(Date.now() - makingSessionStartRef.current)}
            </span>
            {pid && (crunchConfig.deadline.enabled || sprintState.active) && (
              <button
                type="button"
                className={`crunch-statusbar-pill level-${crunchSnapshot.pressureLevel}`}
                onClick={() => setCrunchModal({ open: true, tab: "crunch" })}
              >
                <Flame size={11} />
                <span>
                  {sprintState.active
                    ? `スプリント ${formatClockMmSs(crunchSnapshot.sprint.remainingSec)} (${crunchSnapshot.sprint.writtenChars}/${crunchSnapshot.sprint.targetChars}字)`
                    : `${crunchSnapshot.remainingMs !== null ? formatRemainingJa(crunchSnapshot.remainingMs) : ""} (${crunchSnapshot.writtenChars}/${crunchSnapshot.targetChars}字)`}
                </span>
              </button>
            )}
            {pid &&
              (crunchConfig.gdrive.enabled ||
                gdriveSyncState.status === "syncing" ||
                gdriveSyncState.status === "error") && (
              <button
                type="button"
                className={`crunch-statusbar-pill${gdriveSyncState.status === "ok" ? " is-ok" : gdriveSyncState.status === "error" ? " is-error" : ""}`}
                title={gdriveSyncState.message || "Google Drive 同期設定を開く"}
                onClick={() => setCrunchModal({ open: true, tab: "gdrive" })}
              >
                <Cloud size={11} />
                <span>
                  {gdriveSyncState.status === "syncing"
                    ? "Drive同期中…"
                    : gdriveSyncState.status === "ok"
                      ? "Drive済"
                      : "Drive"}
                </span>
              </button>
            )}
          </div>
        ) : (
          <>
            <span className="saved-state" role="status" aria-live="polite">
              {coreDown
                ? "Core停止"
                : current?.saving
                  ? "保存中…"
                  : current?.conflict
                    ? "競合"
                    : current?.dirty
                      ? current.saveError
                        ? "保存失敗・未保存"
                        : "未保存"
                      : current
                        ? "✓ 保存済み"
                        : "準備完了"}
            </span>
            {pid && features.writing && ui.progressVisible && (
              <CompactProgress
                key={`${workspace}:${pid}`}
                projectId={pid}
                open={() => {
                  setReviewOpen(false);
                  setWritingOpen(true);
                  setContinuousOpen(false);
                  setBrowserOpen(false);
                  setDeskView({ key: Date.now(), tab: "progress" });
                }}
              />
            )}
            {message && (
              <button
                className="status-message"
                aria-label="状態メッセージを閉じる"
                data-error={messageIsError}
                onClick={() => setMessage("")}
              >
                {message}
              </button>
            )}
            <span className="spacer" />
            {current && (
              <>
                {focusMode && (
                  <span className="focus-status">集中モード · Escで戻る</span>
                )}
                <span>{characterCount.toLocaleString()} 文字</span>
                <span className="status-manuscript-pages">
                  約 {Math.max(0, Math.ceil(characterCount / 400)).toLocaleString()} 枚
                </span>
              </>
            )}
            {pid && (crunchConfig.deadline.enabled || sprintState.active) && (
              <button
                type="button"
                className={`crunch-statusbar-pill level-${crunchSnapshot.pressureLevel}`}
                title="追い込み・修羅場スタジオを開く"
                onClick={() => setCrunchModal({ open: true, tab: "crunch" })}
              >
                <Flame size={11} />
                <span>
                  {sprintState.active
                    ? `スプリント ${formatClockMmSs(crunchSnapshot.sprint.remainingSec)} · ${crunchSnapshot.sprint.writtenChars}/${crunchSnapshot.sprint.targetChars}字`
                    : `${crunchSnapshot.remainingMs !== null ? formatRemainingJa(crunchSnapshot.remainingMs) : "締切"} · ${crunchSnapshot.writtenChars}/${crunchSnapshot.targetChars}字`}
                </span>
              </button>
            )}
            {pid &&
              (crunchConfig.gdrive.enabled ||
                gdriveSyncState.status === "syncing" ||
                gdriveSyncState.status === "error") && (
              <button
                type="button"
                className={`crunch-statusbar-pill${gdriveSyncState.status === "ok" ? " is-ok" : gdriveSyncState.status === "error" ? " is-error" : ""}`}
                title={
                  gdriveSyncState.message ||
                  "クリックして Google Drive 同期設定 / 即時同期を開く"
                }
                onClick={() =>
                  crunchConfig.gdrive.enabled
                    ? void syncGDriveProject()
                    : setCrunchModal({ open: true, tab: "gdrive" })
                }
              >
                <Cloud size={11} />
                <span>
                  {gdriveSyncState.status === "syncing"
                    ? "Drive同期中…"
                    : gdriveSyncState.status === "ok"
                      ? "Drive同期済み"
                      : gdriveSyncState.status === "error"
                        ? "Drive失敗"
                        : "Drive同期"}
                </span>
              </button>
            )}
            {pid && crunchConfig.xPost.enabled && (
              <button
                type="button"
                className="crunch-statusbar-pill"
                title="X へ進捗を投稿 / 設定"
                aria-label="X へ進捗を投稿"
                onClick={() => setCrunchModal({ open: true, tab: "x" })}
              >
                <Share2 size={11} />
                <span>X進捗</span>
              </button>
            )}
            <button aria-label="すべて保存" onClick={() => safe(saveAll)}>
              <Save size={12} />
            </button>
            <details className="status-details">
              <summary>詳細</summary>
              <div className="status-details-popover">
                <div className="status-details-meta">
                  <span className="status-brand">
                    <BookOpen size={12} />
                    ローカル保存
                  </span>
                  {current && (
                    <>
                      <span>{current.eol}</span>
                      <span>UTF-8</span>
                      <span>Markdown</span>
                    </>
                  )}
                </div>
                <button
                  onClick={(e) => {
                    const container = e.currentTarget.closest("details");
                    if (container) container.open = false;
                    toggleSurface(setBottom);
                  }}
                >
                  出力ジョブ・診断を開く
                </button>
              </div>
            </details>
          </>
        )}
      </footer>
      {message && (
        <div
          className={`notification${messageIsError ? " error" : ""}`}
          role={messageIsError ? "alert" : "status"}
        >
          <p>{message}</p>
          {messageIsError && (
            <button
              onClick={() => {
                setBottom(true);
                setFocusMode(false);
              }}
            >
              診断を表示
            </button>
          )}
          <button aria-label="通知を閉じる" onClick={() => setMessage("")}>
            <X size={16} />
          </button>
        </div>
      )}
      <SnippetDialog
        draft={snippetDraft}
        visible={snippetEditorOpen}
        busy={snippetBusy}
        error={snippetError}
        change={changeSnippetDraft}
        save={() => {
          void saveSnippetChanges();
        }}
        hide={() => {
          if (!composing.current) setSnippetEditorOpen(false);
        }}
        discard={() => {
          if (!composing.current) {
            changeSnippetDraft(null);
            setSnippetEditorOpen(false);
          }
        }}
      />
      {palette && ready && (
        <CommandPalette
          mode={palette}
          query={paletteQuery}
          items={paletteItems}
          composing={composing}
          changeQuery={setPaletteQuery}
          close={() => setPalette("")}
          search={openWorkspaceSearch}
        />
      )}
      {modal && (
        <div
          className="overlay"
          onMouseDown={() => {
            if (!modal.busy) setModal(null);
          }}
        >
          <div
            className={`modal ${["proposal", "history-diff", "conflict-diff", "draft-recovery", "delete", "today-desk"].includes(modal.type) ? "wide" : ""}`}
            role="dialog"
            aria-modal="true"
            aria-labelledby="novel-dialog-title"
            tabIndex={-1}
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="modal-title">
              <h2 id="novel-dialog-title">
                {
                  {
                    "today-desk": "今日の執筆机",
                    project: "新しい作品",
                    node: modal.node
                      ? "章・シーンの詳細"
                      : "章・シーン・資料を追加",
                    proposal: "修正差分のレビュー",
                    consent: "AIへの送信内容を確認",
                    "care-consent": "点検数値の送信を確認",
                    history: "ローカル履歴",
                    "history-diff": "履歴の比較",
                    conflict: "外部変更との競合",
                    "conflict-diff": "外部変更との差分",
                    exit: "未保存の文書があります",
                    "close-tab": "未保存の文書があります",
                    sessions: "会話履歴",
                    help: "使い方・ショートカット",
                    "recovery-list": "復旧用原稿",
                    "draft-recovery": "未保存原稿を復旧",
                    ruby: "ルビを付ける",
                  }[modal.type as string]
                }
              </h2>
              <button
                aria-label="ダイアログを閉じる"
                disabled={!!modal.busy}
                onClick={() => setModal(null)}
              >
                <X size={18} />
              </button>
            </div>
            {modal.type === "ruby" && (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void safe(async () => {
                    if (composing.current || memoryLocked.current || coreDown)
                      return;
                    const reading = String(form.reading || "").trim();
                    if (
                      !reading ||
                      reading.length > 256 ||
                      /[\r\n《》｜|]/u.test(reading)
                    )
                      throw new Error(
                        "読みは1〜256文字で入力してください。改行・ルビ記号は使えません。",
                      );
                    const engine = editorRefs.current[modal.pane],
                      doc = docsRef.current[modal.id];
                    const selection = engine?.selection();
                    if (
                      !engine ||
                      !doc ||
                      doc.pid !== modal.pid ||
                      doc.content !== modal.source ||
                      engine.projectId !== modal.pid ||
                      engine.path !== `/${modal.id}.md` ||
                      selection?.start !== modal.selected.start ||
                      selection?.end !== modal.selected.end
                    )
                      throw new Error(
                        "原稿または選択範囲が変わりました。閉じて本文を選び直してください。",
                      );
                    engine.surroundSelection("｜", `《${reading}》`);
                    setModal(null);
                  });
                }}
              >
                <p>本文：{modal.selected.text}</p>
                <label>
                  ルビの読み
                  <input
                    autoFocus
                    required
                    maxLength={256}
                    value={form.reading || ""}
                    onChange={(e) =>
                      setForm({ ...form, reading: e.target.value })
                    }
                  />
                </label>
                <button type="submit">ルビを付ける</button>
              </form>
            )}
            {modal.type === "today-desk" && pid && (
              <TodayDeskPanel
                key={`${pid}:${modal.request_id}`}
                projectId={pid}
                nodes={nodes}
                display={{
                  focus: focusMode,
                  theme: theme as DeskProfile["theme"],
                  font_size: fontSize,
                  wrap,
                  line_numbers: lineNumbers,
                  workbench: { workflow, layout: captureLayout() },
                }}
                locked={coreDown || !!memoryState?.locked}
                busy={(value) =>
                  setModal((prev: any) =>
                    prev?.request_id === modal.request_id
                      ? { ...prev, busy: value }
                      : prev,
                  )
                }
                apply={applyTodayDesk}
              />
            )}
            {modal.type === "recovery-list" && (
              <div className="recovery-list">
                <GuideButton guide="26-09" label="復旧用原稿の確認方法" />
                <p>
                  保存済み原稿は自動で上書きしません。内容を比較し、編集に戻すか別の原稿として保存できます。
                </p>
                {recoveryItems.map((entry) => (
                  <button
                    key={`${entry.project_id}-${entry.node_id}`}
                    onClick={() => safe(() => reviewRecovery(entry))}
                  >
                    <FileText size={18} />
                    <span>
                      <strong>{entry.title}</strong>
                      <small>
                        {projectIndex.get(entry.project_id)?.name ||
                          "元の作品が見つかりません"}{" "}
                        · {new Date(entry.saved_at).toLocaleString()} ·{" "}
                        {Math.ceil(entry.bytes / 1024)} KiB
                      </small>
                    </span>
                    <ChevronRight size={16} />
                  </button>
                ))}
                {!recoveryItems.length && (
                  <p>確認待ちの復旧用原稿はありません。</p>
                )}
                {recoveryIssues > 0 && (
                  <p role="alert">
                    {recoveryIssues}
                    件の復旧用ファイルを読み込めませんでした。ファイルは削除していません。
                  </p>
                )}
              </div>
            )}
            {modal.type === "draft-recovery" && (
              <>
                <p>
                  <strong>{modal.record.title}</strong> ·{" "}
                  {new Date(modal.record.saved_at).toLocaleString()}
                </p>
                {!modal.disk && (
                  <p role="status">
                    元の原稿を読み込めません。作品が残っていれば別の原稿として保存できます。
                  </p>
                )}
                {modal.disk &&
                  modal.disk.revision !== modal.record.base_revision && (
                    <p role="status">
                      保存済み原稿が変更されています。両方の内容を残すため、別の原稿として保存してください。
                    </p>
                  )}
                <div className="diff-labels">
                  <span>保存済み原稿</span>
                  <span>復旧用の未保存原稿</span>
                </div>
                <div className="diff-container">
                  <DiffEditor
                    original={modal.disk?.content || ""}
                    modified={modal.record.content}
                    language="markdown"
                    theme={theme === "light" ? "light" : "vs-dark"}
                    options={{ readOnly: true, automaticLayout: true }}
                  />
                </div>
                <div className="recovery-actions">
                  <button
                    className="primary"
                    disabled={
                      recoveryBusy ||
                      !modal.disk ||
                      modal.disk.revision !== modal.record.base_revision ||
                      !!docsRef.current[modal.record.node_id]?.dirty
                    }
                    onClick={() => safe(() => useRecovery(false))}
                  >
                    編集に戻して復旧
                  </button>
                  <button
                    disabled={
                      recoveryBusy ||
                      !projects.some((p) => p.id === modal.record.project_id)
                    }
                    onClick={() => safe(() => useRecovery(true))}
                  >
                    別の原稿として保存
                  </button>
                  <button
                    disabled={recoveryBusy}
                    onClick={() => setModal({ type: "recovery-list" })}
                  >
                    一覧に戻る
                  </button>
                  <button
                    className="danger"
                    disabled={recoveryBusy}
                    onClick={() => setModal({ ...modal, discardConfirm: true })}
                  >
                    復旧用原稿を削除
                  </button>
                </div>
                {modal.discardConfirm && (
                  <div className="recovery-discard" role="alert">
                    <p>
                      この復旧用原稿を削除します。未保存だった内容を取り戻せなくなります。保存済みの原稿は保持します。
                    </p>
                    <button
                      className="danger"
                      disabled={recoveryBusy}
                      onClick={() => safe(discardRecovery)}
                    >
                      削除を確定
                    </button>
                    <button
                      disabled={recoveryBusy}
                      onClick={() =>
                        setModal({ ...modal, discardConfirm: false })
                      }
                    >
                      削除しない
                    </button>
                  </div>
                )}
              </>
            )}
            {modal.type === "ai-action" && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const d = docsRef.current[modal.id];
                  if (!d || d.pid !== modal.pid || d.content !== modal.source) {
                    report("選択後に本文が変わりました。準備し直してください");
                    return;
                  }
                  aiActionSource.current = {
                    pid: d.pid,
                    id: d.id,
                    content: d.content,
                  };
                  setAiPrompt(
                    `目的：${form.purpose}\n維持する条件：${form.keep}\n追加の依頼：${form.instruction}\n対象：${d.node.title}（${modal.selected.start}〜${modal.selected.end}）\n\n${modal.selected.text}`,
                  );
                  setAiScope([d.id]);
                  setAiMode(
                    form.purpose === "視点の逸脱を確認する"
                      ? "consistency"
                      : "generate",
                  );
                  setStoryTool(undefined);
                  setAiVisible(true);
                  setModal(null);
                  setMessage(
                    "依頼を準備しました。追加で参照する資料を選び、送信してください。",
                  );
                }}
              >
                <p>
                  対象：{docs[modal.id]?.node.title} · {modal.selected.start}〜
                  {modal.selected.end}。実行するまで送信しません。
                </p>
                <label>
                  目的
                  <select
                    value={form.purpose}
                    onChange={(e) =>
                      setForm({ ...form, purpose: e.target.value })
                    }
                  >
                    {aiActions.map((name) => (
                      <option key={name}>{name}</option>
                    ))}
                  </select>
                </label>
                <label>
                  維持する条件
                  <textarea
                    value={form.keep}
                    maxLength={2000}
                    onChange={(e) => setForm({ ...form, keep: e.target.value })}
                  />
                </label>
                <label>
                  追加の依頼
                  <textarea
                    value={form.instruction}
                    maxLength={2000}
                    onChange={(e) =>
                      setForm({ ...form, instruction: e.target.value })
                    }
                  />
                </label>
                <p>準備後にAI欄の「読取対象を選択」で追加資料を選べます。</p>
                <button className="primary" type="submit">
                  依頼欄に準備
                </button>
              </form>
            )}
            {modal.type === "project" && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  safe(createProject);
                }}
              >
                <GuideButton guide="01-02" label="作品作成の使い方" />
                <label>
                  作品名
                  <input
                    aria-label="作品名"
                    autoFocus
                    required
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                  />
                </label>
                <p className="muted">
                  原稿・設定・出力プリセットをローカルに保存します。
                </p>
                <label>
                  作品の型
                  <select
                    aria-label="作品の型"
                    value={form.template || "blank"}
                    onChange={(e) =>
                      setForm({ ...form, template: e.target.value })
                    }
                  >
                    {Object.entries(projectTemplateLabels).map(([id, name]) => (
                      <option key={id} value={id}>
                        {name}
                      </option>
                    ))}
                  </select>
                </label>
                <p>
                  追加予定：
                  {(projectTemplates[form.template || "blank"] || [])
                    .map(([, title]) => title)
                    .join("、") || "文書を作らず、すぐに自由に始められます"}
                </p>
                <button className="primary" type="submit">
                  作品を作成
                </button>
              </form>
            )}
            {modal.type === "branch" && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  safe(async () => {
                    const status = await api.system("ai.checkpoint.status", {
                      project_id: pid,
                      session_id: sessionId,
                    });
                    const branch = await api.system("ai.branch", {
                      project_id: pid,
                      parent_id: sessionId,
                      checkpoint_revision: status.revision,
                      label: form.branchLabel,
                    });
                    const history = await api.call("session.read", {
                      project_id: pid,
                      session_id: branch.session_id,
                    });
                    setSessionId(branch.session_id);
                    setChat(history.messages);
                    setProposals([]);
                    setAiTaskId(undefined);
                    setModal(null);
                    setMessage(
                      "別案の会話を作成しました。正本は変えていません。採用には現在版との比較が必要です。",
                    );
                  });
                }}
              >
                <label>
                  別案の名前
                  <input
                    value={form.branchLabel || ""}
                    maxLength={256}
                    onChange={(e) =>
                      setForm({ ...form, branchLabel: e.target.value })
                    }
                  />
                </label>
                <button
                  className="primary"
                  disabled={!form.branchLabel?.trim()}
                >
                  別案を作成
                </button>
              </form>
            )}
            {modal.type === "node" && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  safe(submitNode);
                }}
              >
                <GuideButton
                  guide={modal.node ? "01-07" : "01-05"}
                  label="文書と種類の使い方"
                />
                <label>
                  タイトル
                  <input
                    aria-label="タイトル"
                    required
                    autoFocus
                    value={form.title}
                    onChange={(e) =>
                      setForm({ ...form, title: e.target.value })
                    }
                  />
                </label>
                <label>
                  種類
                  <select
                    disabled={!!modal.node}
                    value={form.kind}
                    onChange={(e) => setForm({ ...form, kind: e.target.value })}
                  >
                    {[
                      ["part", "部"],
                      ["chapter", "章"],
                      ["scene", "シーン"],
                      ["character", "人物"],
                      ["world", "世界観"],
                      ["term", "用語"],
                      ["note", "メモ"],
                      ["reference", "資料"],
                      ["timeline", "時系列"],
                    ].map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  親
                  <select
                    value={form.parent}
                    onChange={(e) =>
                      setForm({ ...form, parent: e.target.value })
                    }
                  >
                    <option value="">作品直下</option>
                    {nodes
                      .filter(
                        (n) =>
                          ["part", "chapter"].includes(n.kind) &&
                          n.id !== modal.node?.id,
                      )
                      .map((n) => (
                        <option value={n.id} key={n.id}>
                          {n.title}
                        </option>
                      ))}
                  </select>
                </label>
                {modal.node && (
                  <>
                    <label>
                      状態
                      <select
                        value={form.status}
                        onChange={(e) =>
                          setForm({ ...form, status: e.target.value })
                        }
                      >
                        <option value="draft">草稿</option>
                        <option value="review">推敲中</option>
                        <option value="done">完成</option>
                      </select>
                    </label>
                    <label>
                      メモ
                      <textarea
                        value={form.memo}
                        onChange={(e) =>
                          setForm({ ...form, memo: e.target.value })
                        }
                      />
                    </label>
                  </>
                )}
                <div className="modal-actions">
                  {modal.node && (
                    <button
                      type="button"
                      className="danger"
                      onClick={() =>
                        setModal({ type: "delete", node: modal.node })
                      }
                    >
                      削除
                    </button>
                  )}
                  <button className="primary">
                    {modal.node ? "変更を保存" : "追加"}
                  </button>
                </div>
              </form>
            )}
            {modal.type === "delete" && (
              <NodeDeletionPanel
                key={`${pid}:${modal.node.id}`}
                projectId={pid}
                node={modal.node}
                nodes={nodes}
                prepare={prepareNodeDeletion}
                apply={applyNodeDeletion}
                open={(id) => {
                  setModal(null);
                  void safe(() => openNode(id));
                }}
              />
            )}
            {modal.type === "care-consent" && (
              <>
                <p>
                  送信先:{" "}
                  <strong>{providerSummaryLabel()}</strong>
                </p>
                <p>
                  送る内容はCoreの応答、メモリ、開いている原稿・未保存・保存失敗・競合の件数です。原稿本文、原稿名、執筆会話、パス、認証情報は渡しません。
                </p>
                <p className="muted">
                  Piは診断と定型対処の提案だけを行います。実行前に現在の状態を再確認します。デモの分析は実モデルによる原因評価ではありません。
                </p>
                <button
                  className="primary"
                  disabled={aiBusy || careAnalysis?.busy}
                  onClick={() =>
                    safe(async () => {
                      setModal(null);
                      await api.system("self-care.ai-analyze", {
                        provider,
                        model,
                        reasoning_effort: reasoningEffort,
                        endpoint,
                        consented: true,
                      });
                    })
                  }
                >
                  点検数値だけを送信して分析
                </button>
              </>
            )}
            {modal.type === "consent" && (
              <>
                <GuideButton guide="20-06" label="送信前確認の使い方" />
                <p>
                  送信先:{" "}
                  <strong>
                    {harnessState.activeId !== "builtin:pi"
                      ? `外部ハーネス: ${
                          harnessState.harnesses.find(
                            (h) => h.id === harnessState.activeId,
                          )?.name || harnessState.activeId
                        }`
                      : providerSummaryLabel()}
                  </strong>
                </p>
                <p>
                  {modal.reviewMode
                    ? "表記・文体、人物の知識・視点、時間・因果を順番に点検します。全体の予算は10応答・32取得・120秒。各観点は独立した文脈から始めます。"
                    : "モード: " + modeNames[aiMode]}
                </p>
                <p>
                  許可済み拡張ツール:{" "}
                  {plugins
                    .filter(
                      (pl) =>
                        enabledIds.has(pl.plugin_id) &&
                        pl.capabilities.includes("ai.tool"),
                    )
                    .flatMap((pl) => pl.agent_tools || [])
                    .map((t) => t.name)
                    .join(", ") || "なし"}
                </p>
                {modal.reviewMode && (
                  <p>
                    点検は変更提案と拡張ツールを使いません。原文の根拠と不確実性を残し、結果を著者が比較します。
                  </p>
                )}
                <ul>
                  {modal.ids.map((id: string) => (
                    <li key={id}>{nodeIndex.get(id)?.title}</li>
                  ))}
                </ul>
                <p className="muted">
                  選択した文書と、その範囲の場面カード・現在版の要約・知識・時系列・関係・伏線・構成ボードを取得できます。開いている文書を焦点に、人物と読者の知識を場面までに制限します。本文の変更は別途、差分の承認が必要です。
                </p>
                <button className="primary" onClick={() => safe(confirmAi)}>
                  この範囲を承認して送信
                </button>
              </>
            )}
            {modal.type === "evidence" && (
              <>
                <h3>取得した出典</h3>
                <p>
                  文書 {nodeIndex.get(modal.source.node_id)?.title} · 版{" "}
                  {modal.source.revision.slice(0, 8)} · {modal.source.start}–
                  {modal.source.end}文字
                </p>
                <pre className="evidence-source">{modal.content}</pre>
                <button onClick={() => setModal(null)}>閉じる</button>
              </>
            )}
            {modal.type === "proposal" && (
              <>
                <GuideButton guide="20-13" label="差分提案の確認方法" />
                <p>{modal.proposal.reason}</p>
                <div className="diff-labels">
                  <span>現在の原稿</span>
                  <span>提案</span>
                </div>
                <div className="diff-container">
                  <DiffEditor
                    keepCurrentOriginalModel
                    keepCurrentModifiedModel
                    original={modal.proposal.before}
                    modified={modal.proposal.after}
                    language="markdown"
                    theme={theme === "dark" ? "vs-dark" : "vs"}
                    options={{
                      readOnly: true,
                      automaticLayout: true,
                      renderSideBySide: true,
                      fontSize: 14,
                    }}
                  />
                </div>
                <div className="modal-actions">
                  <small>承認時にCoreが版を検査し、履歴を残します。</small>
                  <button
                    className="primary"
                    disabled={!!applyingProposal}
                    onClick={() => safe(() => applyProposal(modal.proposal))}
                  >
                    承認して適用
                  </button>
                </div>
              </>
            )}
            {modal.type === "history" && (
              <>
                <GuideButton guide="26-06" label="保存履歴の使い方" />
                <div className="history-list">
                  {modal.files.map((file: string) => (
                    <button
                      key={file}
                      onClick={() =>
                        safe(async () => {
                          const old = await api.call("history.read", {
                            project_id: modal.pid,
                            node_id: modal.node_id,
                            snapshot: file,
                          });
                          setModal({
                            ...modal,
                            type: "history-diff",
                            snapshot: file,
                            original: old.content,
                            modified:
                              modal.node_id === "structure"
                                ? JSON.stringify(
                                    await api.call("project.structure", {
                                      project_id: modal.pid,
                                    }),
                                    null,
                                    2,
                                  )
                                : docsRef.current[modal.node_id]?.content || "",
                          });
                        })
                      }
                    >
                      {new Date(Number(file.split("-")[0])).toLocaleString()}
                      <ChevronRight size={13} />
                    </button>
                  ))}
                  {!modal.files.length && <p>保存すると履歴が作成されます。</p>}
                </div>
              </>
            )}
            {modal.type === "history-diff" && (
              <>
                <div className="diff-container">
                  <DiffEditor
                    keepCurrentOriginalModel
                    keepCurrentModifiedModel
                    original={modal.original}
                    modified={modal.modified}
                    language={
                      modal.node_id === "structure" ? "json" : "markdown"
                    }
                    theme="vs-dark"
                    options={{ readOnly: true, automaticLayout: true }}
                  />
                </div>
                <button
                  className="primary"
                  onClick={() =>
                    safe(async () => {
                      if (
                        modal.node_id !== "structure" &&
                        docsRef.current[modal.node_id]?.dirty
                      )
                        throw new Error("先に現在の文書を保存してください");
                      const d = docsRef.current[modal.node_id];
                      await api.call("history.restore", {
                        project_id: modal.pid,
                        node_id: modal.node_id,
                        snapshot: modal.snapshot,
                        ...(d ? { revision: d.revision } : {}),
                      });
                      if (modal.node_id === "structure") await refresh();
                      else {
                        const disk = await api.call("document.read", {
                          project_id: modal.pid,
                          node_id: modal.node_id,
                        });
                        updateDocs((prev) => ({
                          ...prev,
                          [modal.node_id]: {
                            ...prev[modal.node_id],
                            ...disk,
                            dirty: false,
                          },
                        }));
                      }
                      setModal(null);
                    })
                  }
                >
                  この版へ復元
                </button>
              </>
            )}
            {modal.type === "conflict" && (
              <>
                <GuideButton guide="26-04" label="保存競合の対処方法" />
                <p>
                  ローカルの未保存内容を保持しています。自動で外部変更を上書きしません。
                </p>
                <button
                  onClick={() =>
                    safe(async () => {
                      const d = docsRef.current[modal.id];
                      const disk = await api.call("document.read", {
                        project_id: d.pid,
                        node_id: d.id,
                      });
                      setModal({
                        ...modal,
                        type: "conflict-diff",
                        original: disk.content,
                        modified: d.content,
                        disk,
                      });
                    })
                  }
                >
                  差分を確認
                </button>
                <button
                  onClick={() =>
                    safe(async () => {
                      const d = docsRef.current[modal.id];
                      const disk = await api.call("document.read", {
                        project_id: d.pid,
                        node_id: d.id,
                      });
                      updateDocs((prev) => ({
                        ...prev,
                        [d.id]: {
                          ...prev[d.id],
                          ...disk,
                          dirty: false,
                          conflict: undefined,
                          saveError: undefined,
                        },
                      }));
                      setModal(null);
                    })
                  }
                >
                  外部版を再読込（未保存分を破棄）
                </button>
                <button
                  onClick={() =>
                    safe(async () => {
                      const d = docsRef.current[modal.id];
                      const n = await api.call("node.create", {
                        project_id: d.pid,
                        title: d.node.title + "（競合コピー）",
                        kind: d.node.kind,
                        parent: d.node.parent,
                        content: d.content,
                      });
                      const disk = await api.call("document.read", {
                        project_id: d.pid,
                        node_id: d.id,
                      });
                      updateDocs((prev) => ({
                        ...prev,
                        [d.id]: {
                          ...prev[d.id],
                          ...disk,
                          dirty: false,
                          conflict: undefined,
                          saveError: undefined,
                        },
                      }));
                      await refresh();
                      await openNode(n.id, "main", d.pid);
                      setModal(null);
                    })
                  }
                >
                  未保存分を別文書へ保存
                </button>
              </>
            )}
            {modal.type === "conflict-diff" && (
              <>
                <div className="diff-labels">
                  <span>外部ファイル</span>
                  <span>未保存の編集</span>
                </div>
                <div className="diff-container">
                  <DiffEditor
                    keepCurrentOriginalModel
                    keepCurrentModifiedModel
                    original={modal.original}
                    modified={modal.modified}
                    language="markdown"
                    theme="vs-dark"
                    options={{ readOnly: true, automaticLayout: true }}
                  />
                </div>
                <button
                  onClick={() => setModal({ type: "conflict", id: modal.id })}
                >
                  選択肢に戻る
                </button>
              </>
            )}
            {modal.type === "exit" && (
              <>
                <p>
                  {modal.docs.length}
                  文書、または構成ボードに未保存の入力があります。保存失敗や競合を解決してから終了できます。
                </p>
                <button onClick={() => setModal(null)}>編集に戻る</button>
                <button
                  className="danger"
                  onClick={() => safe(closeWorkbench)}
                >
                  未保存分を破棄して終了
                </button>
              </>
            )}
            {modal.type === "close-tab" && (
              <>
                <p>保存してから閉じるか、編集を続けてください。</p>
                <button
                  onClick={() =>
                    safe(async () => {
                      await saveDoc(modal.id);
                      if (!docsRef.current[modal.id].dirty) {
                        await journalDrafts();
                        await journalDrafts();
                        removeTab(modal.id);
                        setModal(null);
                      }
                    })
                  }
                >
                  保存して閉じる
                </button>
                <button onClick={() => setModal(null)}>戻る</button>
              </>
            )}
            {modal.type === "sessions" && (
              <div className="history-list">
                <div className="session-filters">
                  <input
                    aria-label="読み込んだ会話履歴を検索"
                    maxLength={200}
                    value={sessionQuery}
                    onChange={(e) => setSessionQuery(e.target.value)}
                    placeholder="会話の題名で検索…"
                  />
                  <select
                    aria-label="会話履歴のモード"
                    value={sessionMode}
                    onChange={(e) => setSessionMode(e.target.value)}
                  >
                    <option value="all">すべてのモード</option>
                    {Object.entries(modeNames).map(([id, label]) => (
                      <option key={id} value={id}>
                        {label}
                      </option>
                    ))}
                  </select>
                  <small>
                    読み込んだ{sessions.length}件
                    {sessionsMore ? "（続きあり）" : ""}から検索
                  </small>
                </div>
                {filteredSessions.map((s) => (
                  <button
                    key={s.id}
                    className="session-history-row"
                    aria-label={s.title || s.id}
                    aria-describedby={`session-meta-${s.id}`}
                    disabled={!!s.damaged}
                    onClick={() =>
                      safe(async () => {
                        await api.system("ai.stop");
                        const data = await api.call("session.read", {
                          project_id: pid,
                          session_id: s.id,
                        });
                        setChat(data.messages || []);
                        setSessionId(s.id);
                        setModal(null);
                        if (modeNames[data.mode]) setAiMode(data.mode);
                        if (
                          ["mock", "local", "openai", "chatgpt", "custom_api"].includes(
                            data.provider,
                          )
                        )
                          changeProvider(data.provider);
                      })
                    }
                  >
                    <span>{s.title || s.id}</span>
                    <small id={`session-meta-${s.id}`}>
                      {s.damaged
                        ? "元のファイルを保持しています"
                        : `${modeNames[s.mode] || "モード不明"} · ${s.message_count || 0}メッセージ`}
                      {Number.isFinite(s.updated_at) &&
                      !Number.isNaN(new Date(s.updated_at).getTime())
                        ? ` · ${new Date(s.updated_at).toLocaleString()}`
                        : ""}
                    </small>
                  </button>
                ))}
                {!sessions.length && <p>会話履歴はありません。</p>}
                {!!sessions.length && !filteredSessions.length && (
                  <p>読み込んだ履歴に該当する会話はありません。</p>
                )}
                {sessionsMore && (
                  <button
                    onClick={() =>
                      safe(async () => {
                        const rows = await api.call("session.list", {
                          project_id: pid,
                          cursor: sessions.length,
                        });
                        setSessions((prev) => [...prev, ...rows]);
                        setSessionsMore(rows.length === 50);
                      })
                    }
                  >
                    次の会話履歴を50件表示
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}
      {pid && (
        <ForkStudioModal
          open={forkStudio.open}
          initialTab={forkStudio.tab}
          projectId={pid}
          projectName={projectIndex.get(pid)?.name || ""}
          nodes={nodes}
          activeNodeId={current?.id}
          save={saveAll}
          onOpenProject={async (id) => {
            setProjects(await api.call("workspace.list"));
            await switchProject(id);
          }}
          onOpenNode={(id) => {
            void safe(() => openNode(id, "main", pid, undefined, true));
          }}
          onClose={() => setForkStudio((prev) => ({ ...prev, open: false }))}
        />
      )}
      <AIHarnessModal
        open={harnessModal.open}
        initialTab={harnessModal.tab}
        projectId={pid}
        onChanged={setHarnessState}
        onApiProfilesChanged={setApiProfilesState}
        onSelectCustomApiProvider={() => changeProvider("custom_api")}
        onClose={() => setHarnessModal((prev) => ({ ...prev, open: false }))}
      />
      {pid && (
        <HierarchyOrganizerModal
          open={hierarchyModalOpen}
          projectId={pid}
          nodes={nodes}
          docs={docs}
          activeNodeId={active}
          provider={provider}
          model={
            provider === "custom_api"
              ? activeApiProfile?.model || model || "custom"
              : model
          }
          endpoint={endpoint}
          activeApiProfileId={activeApiProfile?.id}
          onApplied={async (firstCreatedId) => {
            const structure = await api.call("project.structure", {
              project_id: pid,
            });
            if (structure?.nodes) setNodes(structure.nodes);
            if (firstCreatedId) {
              await openNode(firstCreatedId, "main", pid, undefined, true);
            }
          }}
          onClose={() => setHierarchyModalOpen(false)}
        />
      )}
      {pid && (
        <ChimeraStudioModal
          open={chimeraModalOpen}
          projectId={pid}
          projectName={projectIndex.get(pid)?.name || ""}
          nodes={nodes}
          harnesses={harnessState.harnesses}
          apiProfiles={apiProfilesState.profiles}
          onOpenHarnessSettings={(tab) => {
            setChimeraModalOpen(false);
            setHarnessModal({ open: true, tab: tab || "harnesses" });
          }}
          onRefreshNodes={async () => {
            const structure = await api.call("project.structure", {
              project_id: pid,
            });
            if (structure?.nodes) setNodes(structure.nodes);
          }}
          onClose={() => setChimeraModalOpen(false)}
        />
      )}
      <MakingStudioModal
        open={makingStudio.open}
        initialTab={makingStudio.tab}
        projectId={pid}
        projectName={projectIndex.get(pid)?.name || ""}
        onBeforeLoad={() => flushMakingQueue(pid)}
        onClose={() => setMakingStudio((prev) => ({ ...prev, open: false }))}
      />
      {pid && (
        <CrunchStudioModal
          open={crunchModal.open}
          initialTab={crunchModal.tab}
          projectId={pid}
          projectName={projectIndex.get(pid)?.name || ""}
          config={crunchConfig}
          snapshot={crunchSnapshot}
          sprint={sprintState}
          totalChars={crunchTotalChars}
          gdriveSyncState={gdriveSyncState}
          onConfigChange={(next) => saveCrunchConfig(next, pid)}
          onStartSprint={(dur, target, label, announce) =>
            startCrunchSprint(dur, target, label, announce)
          }
          onStopSprint={stopCrunchSprint}
          onTriggerTestNag={(personaOverride) => {
            const snap = computeCrunchSnapshot({
              settings: crunchConfig,
              sprint: sprintState,
              nowMs: Date.now(),
              sessionChars: crunchSessionCharsRef.current,
              totalDocChars: crunchTotalCharsRef.current,
              lastActivityAtMs: crunchLastKeystrokeRef.current,
              recentSamples: crunchSamplesRef.current,
            });
            const msg = pickPressureMessage(
              personaOverride ?? crunchConfig.pressure.persona,
              "idle_escalation",
              snap,
              Math.floor(Date.now() / 1000),
            );
            setCrunchNagToast({ ...msg, trigger: "idle_escalation" });
            playCrunchCue(msg.severity);
          }}
          onPostToX={(ev, txt, opts) =>
            postCrunchToX(ev, txt, { ...opts, manual: true })
          }
          onSyncGDriveNow={() => syncGDriveProject(pid)}
          onClose={() => setCrunchModal((prev) => ({ ...prev, open: false }))}
        />
      )}
      {pid &&
        crunchConfig.pressure.enabled &&
        crunchConfig.pressure.vignetteEffect &&
        (crunchSnapshot.pressureLevel >= 2 ||
          (sprintState.active &&
            crunchConfig.pressure.strictSprintDim &&
            crunchSnapshot.idleSeconds >= crunchConfig.pressure.idleWarningSec)) && (
          <div
            aria-hidden="true"
            className={`crunch-vignette level-${crunchSnapshot.pressureLevel}${
              sprintState.active &&
              crunchConfig.pressure.strictSprintDim &&
              crunchSnapshot.idleSeconds >= crunchConfig.pressure.idleWarningSec
                ? " is-idle-dim"
                : ""
            }`}
          />
        )}
      {pid && sprintState.active && (
        <div className="crunch-sprint-hud" role="status" aria-live="off">
          <Timer size={14} />
          <strong>{formatClockMmSs(crunchSnapshot.sprint.remainingSec)}</strong>
          <span>
            {crunchSnapshot.sprint.writtenChars.toLocaleString()} /{" "}
            {crunchSnapshot.sprint.targetChars.toLocaleString()}字
          </span>
          <button
            type="button"
            onClick={() => setCrunchModal({ open: true, tab: "crunch" })}
          >
            詳細
          </button>
          <button type="button" onClick={stopCrunchSprint} aria-label="スプリント中断">
            <Square size={12} />
          </button>
        </div>
      )}
      {pid && crunchNagToast && (
        <div
          className={`crunch-nag-toast severity-${crunchNagToast.severity}`}
          role="status"
          aria-live="polite"
        >
          <div className="crunch-nag-head">
            <span className="crunch-nag-persona">
              {crunchNagToast.personaLabel}
            </span>
            <strong>{crunchNagToast.title}</strong>
            <button
              type="button"
              aria-label="通知を閉じる"
              onClick={() => setCrunchNagToast(null)}
            >
              <X size={13} />
            </button>
          </div>
          <p>{crunchNagToast.body}</p>
          <div className="crunch-nag-actions">
            <button
              type="button"
              onClick={() => {
                setCrunchNagToast(null);
                editorRefs.current.main?.focus();
              }}
            >
              執筆に戻る
            </button>
            <button
              type="button"
              onClick={() => setCrunchModal({ open: true, tab: "crunch" })}
            >
              設定
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
const isDetachedWindow = new URLSearchParams(window.location.search).has(
  "detached",
);
createRoot(document.getElementById("root")!).render(
  isDetachedWindow ? <DetachedWindowApp /> : <App />,
);
