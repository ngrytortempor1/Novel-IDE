const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

export const toolbarLabels: Record<string, string> = {
  snippet: "定型文を挿入",
  bold: "太字",
  italic: "斜体",
  dialogue: "会話括弧",
  link: "内部リンク",
  selectionSnippet: "選択文を定型文に",
  ruby: "ルビ",
  annotation: "注釈",
  consult: "選択範囲の相談",
};
export const uiDefaults = {
  accent: "violet",
  density: "comfortable",
  editorFont: "serif",
  lineHeight: 2,
  assistantPosition: "right",
  toolbar: true,
  proseWidth: "legacy",
  textFocus: "none",
  typewriter: false,
  progressVisible: false,
  toolbarItems: [
    "snippet",
    "bold",
    "italic",
    "dialogue",
    "link",
    "selectionSnippet",
  ],
};
export type UIPreferences = typeof uiDefaults;
export const editorFonts: Record<string, string> = {
  serif: '"Noto Serif CJK JP", "Yu Mincho", "Hiragino Mincho ProN", serif',
  sans: '"Yu Gothic", "Meiryo", "Noto Sans CJK JP", sans-serif',
  mono: 'Consolas, "BIZ UDGothic", monospace',
};
export const featureLabels = {
  ai: "AIアシスタント",
  planning: "構成ボード",
  research: "資料・構成とWeb資料",
  writing: "執筆管理・今日の執筆机",
  continuous: "通し原稿",
  snippets: "スニペット",
  export: "DOCX / PDF出力",
  split: "エディタの分割・資料ペイン",
  preview: "Markdownプレビュー",
};
export type Feature = keyof typeof featureLabels;
export type FeatureSettings = Record<Feature, boolean>;
export const featureDefaults = Object.fromEntries(
  Object.keys(featureLabels).map((key) => [key, true]),
) as FeatureSettings;

export function normalizeUI(raw: unknown): UIPreferences {
  const value = object(raw) ? raw : {};
  const result = { ...uiDefaults };
  for (const [key, choices] of Object.entries({
    accent: ["violet", "blue", "green", "amber"],
    density: ["comfortable", "compact"],
    editorFont: Object.keys(editorFonts),
    assistantPosition: ["left", "right"],
    proseWidth: ["legacy", "32", "40", "48", "fluid"],
    textFocus: ["none", "paragraph", "sentence"],
  })) {
    if (choices.includes(value[key] as string))
      (result as Record<string, unknown>)[key] = value[key];
  }
  if (typeof value.lineHeight === "number" && Number.isFinite(value.lineHeight))
    result.lineHeight = Math.max(
      1.4,
      Math.min(2.6, Math.round(value.lineHeight * 10) / 10),
    );
  if (typeof value.toolbar === "boolean") result.toolbar = value.toolbar;
  if (typeof value.typewriter === "boolean")
    result.typewriter = value.typewriter;
  if (typeof value.progressVisible === "boolean")
    result.progressVisible = value.progressVisible;
  if (Array.isArray(value.toolbarItems))
    result.toolbarItems = [
      ...new Set(
        value.toolbarItems.filter(
          (id): id is string =>
            typeof id === "string" && Object.hasOwn(toolbarLabels, id),
        ),
      ),
    ];
  return result;
}

export const workflowLabels: Record<string, string> = {
  manual: "元の配置",
  draft: "執筆",
  reference: "資料参照",
  revision: "推敲",
};
export type WorkbenchLayout = {
  panel: string;
  referenceVisible: boolean;
  sidebar: boolean;
  bottom: boolean;
  aiVisible: boolean;
  split: boolean;
  preview: boolean;
  writingOpen: boolean;
  reviewOpen: boolean;
  planningDocked: boolean;
  focusMode: boolean;
  deskFocus: boolean;
  sidebarWidth: number;
  assistantWidth: number;
  ui: UIPreferences;
};
export function normalizeLayout(raw: unknown): WorkbenchLayout {
  const value = object(raw) ? raw : {};
  const result: WorkbenchLayout = {
    panel: "explorer",
    referenceVisible: true,
    sidebar: true,
    bottom: false,
    aiVisible: false,
    split: false,
    preview: false,
    writingOpen: false,
    reviewOpen: false,
    planningDocked: false,
    focusMode: false,
    deskFocus: false,
    sidebarWidth: 275,
    assistantWidth: 310,
    ui: normalizeUI(value.ui),
  };
  for (const key of [
    "sidebar",
    "bottom",
    "aiVisible",
    "split",
    "preview",
    "writingOpen",
    "reviewOpen",
    "planningDocked",
    "focusMode",
    "deskFocus",
    "referenceVisible",
  ] as const)
    if (typeof value[key] === "boolean") result[key] = value[key];
  for (const key of ["sidebarWidth", "assistantWidth"] as const)
    if (typeof value[key] === "number" && Number.isFinite(value[key]))
      result[key] = Math.max(240, Math.min(460, value[key]));
  if (
    [
      "explorer",
      "search",
      "snippets",
      "export",
      "plugins",
      "settings",
      "research",
    ].includes(value.panel as string)
  )
    result.panel = value.panel as string;
  return result;
}

export function normalizeFeatures(raw: unknown): FeatureSettings {
  const value = object(raw) ? raw : {};
  return Object.fromEntries(
    Object.entries(featureDefaults).map(([key, fallback]) => [
      key,
      typeof value[key] === "boolean" ? value[key] : fallback,
    ]),
  ) as FeatureSettings;
}

/** The palette and keyboard use the same feature policy as visible controls. */
export function commandEnabled(id: string, features: FeatureSettings): boolean {
  if (id.startsWith("aiAction:")) return features.ai;
  if (id.startsWith("story:"))
    return ["scene", "matrix"].includes(id.slice(6))
      ? features.planning
      : features.writing;
  const owners: Record<string, Feature> = {
    ai: "ai",
    importDocx: "ai",
    todayDesk: "writing",
    "today-desk": "writing",
    snippet: "snippets",
    selectionSnippet: "snippets",
    split: "split",
    reference: "split",
    preview: "preview",
    export: "export",
    annotation: "writing",
    consult: "ai",
    quickReference: "research",
    dockedPlanning: "planning",
    revisionWorkspace: "writing",
  };
  return !owners[id] || features[owners[id]];
}

/** Legacy or manually edited settings must not strand the welcome screen. */
export function normalizeWorkbenchSettings(raw: unknown): Record<string, any> {
  const settings: Record<string, any> = object(raw) ? { ...raw } : {};
  if (!Object.hasOwn(workflowLabels, settings.workflow))
    delete settings.workflow;
  if (object(settings.workflowProfiles))
    settings.workflowProfiles = Object.fromEntries(
      Object.entries(settings.workflowProfiles)
        .filter(([id]) => Object.hasOwn(workflowLabels, id))
        .map(([id, value]) => [id, normalizeLayout(value)]),
    );
  else delete settings.workflowProfiles;
  if (settings.ui !== undefined) settings.ui = normalizeUI(settings.ui);
  if (settings.features !== undefined)
    settings.features = normalizeFeatures(settings.features);
  const features = normalizeFeatures(settings.features);
  if (!features.ai) settings.aiVisible = false;
  if (!features.split) {
    settings.split = false;
    settings.reference = "";
  }
  if (
    ["snippets", "export", "research"].includes(settings.panel) &&
    !features[settings.panel as Feature]
  )
    settings.panel = "settings";
  for (const key of [
    "sidebar",
    "bottom",
    "aiVisible",
    "wrap",
    "lineNumbers",
    "markdownTools",
    "split",
    "focusMode",
    "deskFocus",
  ])
    if (typeof settings[key] !== "boolean") delete settings[key];
  if (!["dark", "light"].includes(settings.theme)) delete settings.theme;
  if (
    ![
      "explorer",
      "search",
      "snippets",
      "export",
      "plugins",
      "settings",
      "research",
    ].includes(settings.panel)
  )
    delete settings.panel;
  if (
    typeof settings.fontSize === "number" &&
    Number.isFinite(settings.fontSize)
  )
    settings.fontSize = Math.max(
      10,
      Math.min(40, Math.round(settings.fontSize)),
    );
  else delete settings.fontSize;
  for (const key of ["active_project", "active", "secondary", "reference"])
    if (typeof settings[key] !== "string") delete settings[key];
  if (object(settings.keybindings)) {
    settings.keybindings = Object.fromEntries(
      Object.entries(settings.keybindings).filter(
        ([name, key]) =>
          [
            "save",
            "palette",
            "quick",
            "search",
            "sidebar",
            "bottom",
            "split",
            "export",
            "ai",
            "snippet",
            "focus",
            "help",
          ].includes(name) &&
          typeof key === "string" &&
          key.length > 0 &&
          key.length <= 64,
      ),
    );
  } else delete settings.keybindings;
  if (!object(settings.plugin_settings)) delete settings.plugin_settings;
  if (Array.isArray(settings.tabs))
    settings.tabs = settings.tabs.filter(
      (entry: unknown) =>
        typeof entry === "string" ||
        (object(entry) &&
          typeof entry.id === "string" &&
          typeof entry.project_id === "string"),
    );
  else delete settings.tabs;
  return settings;
}
