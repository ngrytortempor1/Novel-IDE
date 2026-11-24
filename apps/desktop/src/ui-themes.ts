import type { CustomColors, CustomUI } from "./ui-customization";

export type UIThemeStyle = "washi" | "editorial" | "bunko" | "atelier";
export type SplitDirection = "horizontal" | "vertical";
export type SecondaryPaneKind =
  | "editor"
  | "preview"
  | "reference"
  | "scratchpad"
  | "outline";
export type FloatingWindowKind =
  | "reference"
  | "preview"
  | "scratchpad"
  | "outline";

export type UIThemeStyleMeta = {
  id: UIThemeStyle;
  label: string;
  eng: string;
  tagline: string;
  recommendedTheme: "light" | "dark";
  radius: number;
  swatches: [string, string, string];
  colors: {
    light: Required<CustomColors>;
    dark: Required<CustomColors>;
  };
};

export const UI_THEME_STYLES: Record<UIThemeStyle, UIThemeStyleMeta> = {
  washi: {
    id: "washi",
    label: "書斎・和紙",
    eng: "Washi Studio",
    tagline: "和紙の温もりと枠線のない淡い階層",
    recommendedTheme: "light",
    radius: 10,
    swatches: ["#faf7f2", "#a63d32", "#f2ede4"],
    colors: {
      light: {
        bg: "#f2ede4",
        surface: "#faf7f2",
        sidebar: "#ede6da",
        raised: "#fffdf9",
        line: "#e2dad0",
        text: "#231f1c",
        muted: "#74695f",
        accent: "#a63d32",
        "accent-bg": "#f3e1de",
        hover: "#e7dfd3",
        danger: "#b83c3c",
        green: "#2f6d4f",
      },
      dark: {
        bg: "#161412",
        surface: "#201d1a",
        sidebar: "#1a1714",
        raised: "#272320",
        line: "#342e28",
        text: "#eae3d8",
        muted: "#9c9186",
        accent: "#d4956a",
        "accent-bg": "#372920",
        hover: "#2d2823",
        danger: "#e07b7b",
        green: "#7db595",
      },
    },
  },
  editorial: {
    id: "editorial",
    label: "編集机・カード",
    eng: "Editorial Desk",
    tagline: "角丸カードの浮遊レイアウトと工程管理",
    recommendedTheme: "light",
    radius: 12,
    swatches: ["#ffffff", "#2f5d8c", "#eef0f4"],
    colors: {
      light: {
        bg: "#eef0f4",
        surface: "#ffffff",
        sidebar: "#f7f8fb",
        raised: "#f2f4f8",
        line: "#dce1ea",
        text: "#1c2430",
        muted: "#626e82",
        accent: "#2f5d8c",
        "accent-bg": "#e2ecf7",
        hover: "#e6ebf2",
        danger: "#bd3c4b",
        green: "#256e57",
      },
      dark: {
        bg: "#101318",
        surface: "#181c23",
        sidebar: "#151920",
        raised: "#1e232c",
        line: "#2a313e",
        text: "#e4e9f2",
        muted: "#8b95a8",
        accent: "#79a8d8",
        "accent-bg": "#213042",
        hover: "#242a35",
        danger: "#e68692",
        green: "#79bfa4",
      },
    },
  },
  bunko: {
    id: "bunko",
    label: "文庫・縦組",
    eng: "Bunko Zen",
    tagline: "紙面主体の静かな組版・没入フォーカス",
    recommendedTheme: "light",
    radius: 8,
    swatches: ["#f8f5ec", "#2e6b5e", "#ebe5d8"],
    colors: {
      light: {
        bg: "#ebe5d8",
        surface: "#f8f5ec",
        sidebar: "#f3efe4",
        raised: "#fcfaf4",
        line: "#ddd6c7",
        text: "#1c1c1b",
        muted: "#6c6a63",
        accent: "#2e6b5e",
        "accent-bg": "#dfeee9",
        hover: "#e5dfd1",
        danger: "#b54141",
        green: "#2e6b5e",
      },
      dark: {
        bg: "#0f1318",
        surface: "#171d25",
        sidebar: "#141920",
        raised: "#1d242e",
        line: "#293240",
        text: "#e2e5ea",
        muted: "#8b96a3",
        accent: "#6ec2ae",
        "accent-bg": "#1c3531",
        hover: "#232c38",
        danger: "#e58585",
        green: "#6ec2ae",
      },
    },
  },
  atelier: {
    id: "atelier",
    label: "洗練ミニマル",
    eng: "Atelier Slate",
    tagline: "極細線と低刺激スレートによるモダン構成",
    recommendedTheme: "dark",
    radius: 6,
    swatches: ["#15181f", "#9d8cf8", "#0e1014"],
    colors: {
      dark: {
        bg: "#0e1014",
        surface: "#15181f",
        sidebar: "#11141a",
        raised: "#1b1f29",
        line: "#262b36",
        text: "#e6eaf2",
        muted: "#858e9e",
        accent: "#9d8cf8",
        "accent-bg": "#292442",
        hover: "#212633",
        danger: "#ea8b97",
        green: "#8abdaf",
      },
      light: {
        bg: "#f4f6f9",
        surface: "#ffffff",
        sidebar: "#f8f9fc",
        raised: "#eef1f6",
        line: "#e2e6ee",
        text: "#1e2430",
        muted: "#647084",
        accent: "#5b4ce6",
        "accent-bg": "#eae8fc",
        hover: "#eaedf4",
        danger: "#bf394b",
        green: "#256e57",
      },
    },
  },
};

export const UI_FONT_PRESETS = [
  { id: "system", label: "システム標準", stack: "" },
  {
    id: "yugothic",
    label: "游ゴシック体",
    stack: '"Yu Gothic UI", "Yu Gothic", "Hiragino Kaku Gothic ProN", sans-serif',
  },
  {
    id: "bizud",
    label: "BIZ UDPゴシック",
    stack: '"BIZ UDPGothic", "Yu Gothic UI", "Meiryo", sans-serif',
  },
  {
    id: "meiryo",
    label: "メイリオ",
    stack: '"Meiryo UI", "Meiryo", sans-serif',
  },
  {
    id: "yumincho",
    label: "游明朝体",
    stack: '"Yu Mincho", "BIZ UDPMincho", "Hiragino Mincho ProN", serif',
  },
  {
    id: "udkyokasho",
    label: "UDデジタル教科書体",
    stack: '"UD Digi Kyokasho N-R", "BIZ UDPMincho", sans-serif',
  },
] as const;

export type FloatingWindowSpec = {
  id: string;
  kind: FloatingWindowKind;
  title: string;
  x: number;
  y: number;
  width: number;
  height: number;
  minimized: boolean;
  pinned: boolean;
  z: number;
  nodeId?: string;
};

export type ScratchpadNote = {
  id: string;
  title: string;
  body: string;
  updatedAt: number;
};

export type SavedWorkspaceLayout = {
  id: string;
  name: string;
  uiStyle: UIThemeStyle;
  theme: "light" | "dark";
  sidebar: boolean;
  sidebarWidth: number;
  aiVisible: boolean;
  assistantWidth: number;
  bottom: boolean;
  bottomHeight: number;
  split: boolean;
  splitDirection: SplitDirection;
  splitRatio: number;
  secondaryPaneKind: SecondaryPaneKind;
  focusMode: boolean;
  uiScale: number;
  uiFontSize: number;
};

export type WorkspaceUISettings = {
  uiStyle: UIThemeStyle;
  uiScale: number;
  bottomHeight: number;
  splitDirection: SplitDirection;
  splitRatio: number;
  secondaryPaneKind: SecondaryPaneKind;
  proseGuide: boolean;
  floatingSelectionBar: boolean;
  floatingWindows: FloatingWindowSpec[];
  scratchpad: ScratchpadNote[];
  savedLayouts: SavedWorkspaceLayout[];
};

export const workspaceUIDefaults: WorkspaceUISettings = {
  uiStyle: "atelier",
  uiScale: 100,
  bottomHeight: 220,
  splitDirection: "horizontal",
  splitRatio: 50,
  secondaryPaneKind: "editor",
  proseGuide: false,
  floatingSelectionBar: true,
  floatingWindows: [],
  scratchpad: [],
  savedLayouts: [],
};

export type BuiltInLayoutPreset = {
  id: string;
  label: string;
  description: string;
  sidebar: boolean;
  aiVisible: boolean;
  bottom: boolean;
  split: boolean;
  splitDirection?: SplitDirection;
  splitRatio?: number;
  secondaryPaneKind?: SecondaryPaneKind;
  focusMode: boolean;
  preview: boolean;
  floatingKind?: FloatingWindowKind;
};

export const BUILT_IN_LAYOUT_PRESETS: BuiltInLayoutPreset[] = [
  {
    id: "focus",
    label: "執筆集中",
    description: "周辺UIを閉じて原稿だけに集中",
    sidebar: false,
    aiVisible: false,
    bottom: false,
    split: false,
    focusMode: true,
    preview: false,
  },
  {
    id: "reference",
    label: "資料を見ながら執筆",
    description: "左に本文、右に資料ペインを 60:40 で表示",
    sidebar: true,
    aiVisible: false,
    bottom: false,
    split: true,
    splitDirection: "horizontal",
    splitRatio: 60,
    secondaryPaneKind: "reference",
    focusMode: false,
    preview: false,
  },
  {
    id: "outline",
    label: "構成を練る",
    description: "右ペインに章アウトライン・場面一覧を表示",
    sidebar: true,
    aiVisible: false,
    bottom: false,
    split: true,
    splitDirection: "horizontal",
    splitRatio: 62,
    secondaryPaneKind: "outline",
    focusMode: false,
    preview: false,
  },
  {
    id: "vertical-proof",
    label: "推敲・縦組み比較",
    description: "左に原稿、右に縦書きプレビューを並べて確認",
    sidebar: false,
    aiVisible: false,
    bottom: false,
    split: true,
    splitDirection: "horizontal",
    splitRatio: 54,
    secondaryPaneKind: "preview",
    focusMode: false,
    preview: false,
  },
  {
    id: "floating-study",
    label: "書斎フローティング",
    description: "集中画面の上に移動可能な一時メモ子ウィンドウを配置",
    sidebar: true,
    aiVisible: false,
    bottom: false,
    split: false,
    focusMode: false,
    preview: false,
    floatingKind: "scratchpad",
  },
];

const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

const clampInt = (value: unknown, fallback: number, min: number, max: number) =>
  typeof value === "number" && Number.isFinite(value)
    ? Math.max(min, Math.min(max, Math.round(value)))
    : fallback;

export const clampUIScale = (value: unknown, fallback = 100) =>
  clampInt(value, fallback, 80, 150);

export const clampBottomHeight = (value: unknown, fallback = 220) =>
  clampInt(value, fallback, 120, 480);

export const clampSplitRatio = (value: unknown, fallback = 50) =>
  clampInt(value, fallback, 25, 75);

const UI_STYLES = new Set<UIThemeStyle>(["washi", "editorial", "bunko", "atelier"]);
const SPLIT_DIRECTIONS = new Set<SplitDirection>(["horizontal", "vertical"]);
const SECONDARY_PANES = new Set<SecondaryPaneKind>([
  "editor",
  "preview",
  "reference",
  "scratchpad",
  "outline",
]);
const FLOATING_KINDS = new Set<FloatingWindowKind>([
  "reference",
  "preview",
  "scratchpad",
  "outline",
]);

const FLOATING_TITLES: Record<FloatingWindowKind, string> = {
  reference: "参照資料",
  preview: "縦書きプレビュー",
  scratchpad: "一時メモ",
  outline: "章アウトライン",
};

export function createFloatingWindow(
  kind: FloatingWindowKind,
  existing: FloatingWindowSpec[],
  nodeId?: string,
): FloatingWindowSpec {
  const offset = (existing.length % 5) * 28;
  const maxZ = existing.reduce((acc, item) => Math.max(acc, item.z), 10);
  const id = `fw-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  return {
    id,
    kind,
    title: FLOATING_TITLES[kind],
    x: 40 + offset,
    y: 44 + offset,
    width: kind === "preview" ? 440 : 380,
    height: kind === "scratchpad" ? 320 : 360,
    minimized: false,
    pinned: true,
    z: maxZ + 1,
    ...(nodeId ? { nodeId } : {}),
  };
}

function normalizeFloatingWindow(raw: unknown): FloatingWindowSpec | null {
  if (!isObject(raw)) return null;
  const kind = FLOATING_KINDS.has(raw.kind as FloatingWindowKind)
    ? (raw.kind as FloatingWindowKind)
    : null;
  if (!kind || typeof raw.id !== "string" || !raw.id.trim()) return null;
  const title =
    typeof raw.title === "string" && raw.title.trim()
      ? raw.title.trim().slice(0, 60)
      : FLOATING_TITLES[kind];
  const nodeId =
    typeof raw.nodeId === "string" && raw.nodeId.trim()
      ? raw.nodeId.trim().slice(0, 128)
      : undefined;
  return {
    id: raw.id.trim().slice(0, 64),
    kind,
    title,
    x: clampInt(raw.x, 40, 0, 2400),
    y: clampInt(raw.y, 44, 0, 1600),
    width: clampInt(raw.width, 380, 240, 960),
    height: clampInt(raw.height, 340, 180, 820),
    minimized: typeof raw.minimized === "boolean" ? raw.minimized : false,
    pinned: typeof raw.pinned === "boolean" ? raw.pinned : true,
    z: clampInt(raw.z, 10, 1, 10000),
    ...(nodeId ? { nodeId } : {}),
  };
}

function normalizeScratchpadNote(raw: unknown): ScratchpadNote | null {
  if (!isObject(raw) || typeof raw.id !== "string" || !raw.id.trim())
    return null;
  return {
    id: raw.id.trim().slice(0, 64),
    title:
      typeof raw.title === "string"
        ? raw.title.slice(0, 120)
        : "メモ",
    body: typeof raw.body === "string" ? raw.body.slice(0, 50_000) : "",
    updatedAt:
      typeof raw.updatedAt === "number" && Number.isFinite(raw.updatedAt)
        ? raw.updatedAt
        : 0,
  };
}

function normalizeSavedLayout(raw: unknown): SavedWorkspaceLayout | null {
  if (!isObject(raw) || typeof raw.id !== "string" || !raw.id.trim())
    return null;
  const name =
    typeof raw.name === "string" && raw.name.trim()
      ? raw.name.trim().slice(0, 60)
      : "保存レイアウト";
  return {
    id: raw.id.trim().slice(0, 64),
    name,
    uiStyle: UI_STYLES.has(raw.uiStyle as UIThemeStyle)
      ? (raw.uiStyle as UIThemeStyle)
      : "atelier",
    theme: raw.theme === "light" ? "light" : "dark",
    sidebar: typeof raw.sidebar === "boolean" ? raw.sidebar : true,
    sidebarWidth: clampInt(raw.sidebarWidth, 275, 240, 460),
    aiVisible: typeof raw.aiVisible === "boolean" ? raw.aiVisible : false,
    assistantWidth: clampInt(raw.assistantWidth, 310, 240, 460),
    bottom: typeof raw.bottom === "boolean" ? raw.bottom : false,
    bottomHeight: clampBottomHeight(raw.bottomHeight, 220),
    split: typeof raw.split === "boolean" ? raw.split : false,
    splitDirection: SPLIT_DIRECTIONS.has(raw.splitDirection as SplitDirection)
      ? (raw.splitDirection as SplitDirection)
      : "horizontal",
    splitRatio: clampSplitRatio(raw.splitRatio, 50),
    secondaryPaneKind: SECONDARY_PANES.has(
      raw.secondaryPaneKind as SecondaryPaneKind,
    )
      ? (raw.secondaryPaneKind as SecondaryPaneKind)
      : "editor",
    focusMode: typeof raw.focusMode === "boolean" ? raw.focusMode : false,
    uiScale: clampUIScale(raw.uiScale, 100),
    uiFontSize: clampInt(raw.uiFontSize, 12, 10, 20),
  };
}

export function normalizeWorkspaceUI(raw: unknown): WorkspaceUISettings {
  const value = isObject(raw) ? raw : {};
  const floatingWindows: FloatingWindowSpec[] = [];
  if (Array.isArray(value.floatingWindows)) {
    for (const item of value.floatingWindows) {
      const normalized = normalizeFloatingWindow(item);
      if (
        normalized &&
        !floatingWindows.some((w) => w.id === normalized.id)
      ) {
        floatingWindows.push(normalized);
        if (floatingWindows.length >= 8) break;
      }
    }
  }
  const scratchpad: ScratchpadNote[] = [];
  if (Array.isArray(value.scratchpad)) {
    for (const item of value.scratchpad) {
      const normalized = normalizeScratchpadNote(item);
      if (normalized && !scratchpad.some((n) => n.id === normalized.id)) {
        scratchpad.push(normalized);
        if (scratchpad.length >= 30) break;
      }
    }
  }
  const savedLayouts: SavedWorkspaceLayout[] = [];
  if (Array.isArray(value.savedLayouts)) {
    for (const item of value.savedLayouts) {
      const normalized = normalizeSavedLayout(item);
      if (normalized && !savedLayouts.some((l) => l.id === normalized.id)) {
        savedLayouts.push(normalized);
        if (savedLayouts.length >= 20) break;
      }
    }
  }

  return {
    uiStyle: UI_STYLES.has(value.uiStyle as UIThemeStyle)
      ? (value.uiStyle as UIThemeStyle)
      : workspaceUIDefaults.uiStyle,
    uiScale: clampUIScale(value.uiScale, workspaceUIDefaults.uiScale),
    bottomHeight: clampBottomHeight(
      value.bottomHeight,
      workspaceUIDefaults.bottomHeight,
    ),
    splitDirection: SPLIT_DIRECTIONS.has(value.splitDirection as SplitDirection)
      ? (value.splitDirection as SplitDirection)
      : workspaceUIDefaults.splitDirection,
    splitRatio: clampSplitRatio(
      value.splitRatio,
      workspaceUIDefaults.splitRatio,
    ),
    secondaryPaneKind: SECONDARY_PANES.has(
      value.secondaryPaneKind as SecondaryPaneKind,
    )
      ? (value.secondaryPaneKind as SecondaryPaneKind)
      : workspaceUIDefaults.secondaryPaneKind,
    proseGuide:
      typeof value.proseGuide === "boolean"
        ? value.proseGuide
        : workspaceUIDefaults.proseGuide,
    floatingSelectionBar:
      typeof value.floatingSelectionBar === "boolean"
        ? value.floatingSelectionBar
        : workspaceUIDefaults.floatingSelectionBar,
    floatingWindows,
    scratchpad,
    savedLayouts,
  };
}

export function effectiveThemeColors(
  style: UIThemeStyle,
  theme: string,
  custom: CustomUI,
): Required<CustomColors> {
  const mode = theme === "light" ? "light" : "dark";
  const base = (UI_THEME_STYLES[style] || UI_THEME_STYLES.atelier).colors[mode];
  const overrides = custom.enabled ? custom.colors[mode] : {};
  return { ...base, ...overrides };
}
