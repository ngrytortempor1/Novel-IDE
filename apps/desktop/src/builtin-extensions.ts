/** Trusted extensions shipped with the application. Keys also identify legacy settings. */
type BuiltinExtension = {
  id: string;
  name: string;
  description: string;
  commands: string[];
  prefixes: string[];
  panels: string[];
};

export const builtinExtensions = {
  ai: {
    id: "novel.builtin.ai",
    name: "AIアシスタント",
    description: "原稿の相談、選択範囲への提案、AI接続とDOCX取り込み。",
    commands: ["ai", "importDocx", "consult"],
    prefixes: ["aiAction:"],
    panels: [],
  },
  planning: {
    id: "novel.builtin.planning",
    name: "構成ボード",
    description: "構成ボード、場面インスペクター、構成マトリクスと場面一覧。",
    commands: ["dockedPlanning", "story:scene", "story:matrix"],
    prefixes: [],
    panels: [],
  },
  research: {
    id: "novel.builtin.research",
    name: "資料・構成とWeb資料",
    description: "Web資料の閲覧、資料検索とクイック参照。",
    commands: ["quickReference"],
    prefixes: [],
    panels: ["research"],
  },
  writing: {
    id: "novel.builtin.writing",
    name: "執筆管理・今日の執筆机",
    description:
      "注釈、目標・進捗、資料庫、時系列、読み上げ、推敲とAI作業の管理。",
    commands: [
      "todayDesk",
      "today-desk",
      "annotation",
      "revisionWorkspace",
      "story:views",
      "story:templates",
      "story:origins",
      "story:variants",
      "story:transform",
    ],
    prefixes: [],
    panels: [],
  },
  continuous: {
    id: "novel.builtin.continuous",
    name: "通し原稿",
    description: "複数の場面を連続して読む画面と保存ビューからの通読。",
    commands: ["continuous"],
    prefixes: [],
    panels: [],
  },
  snippets: {
    id: "novel.builtin.snippets",
    name: "スニペット",
    description: "定型文の管理、検索、挿入と選択文からの登録。",
    commands: ["snippet", "selectionSnippet"],
    prefixes: [],
    panels: ["snippets"],
  },
  export: {
    id: "novel.builtin.export",
    name: "DOCX / PDF出力",
    description: "組版設定とDOCX・PDFへの出力。",
    commands: ["export"],
    prefixes: [],
    panels: ["export"],
  },
  split: {
    id: "novel.builtin.split",
    name: "エディタの分割・資料ペイン",
    description: "原稿と資料を並べて編集するワークスペース配置。",
    commands: ["split", "reference"],
    prefixes: [],
    panels: [],
  },
  preview: {
    id: "novel.builtin.preview",
    name: "Markdownプレビュー",
    description: "原稿のMarkdown表示と出力前の読み合わせ。",
    commands: ["preview"],
    prefixes: [],
    panels: [],
  },
} satisfies Record<string, BuiltinExtension>;

export type Feature = keyof typeof builtinExtensions;
export type FeatureSettings = Record<Feature, boolean>;
export const builtinEntries = Object.entries(builtinExtensions) as [
  Feature,
  BuiltinExtension,
][];
export const featureLabels = Object.fromEntries(
  builtinEntries.map(([key, extension]) => [key, extension.name]),
) as Record<Feature, string>;
export const featureDefaults = Object.fromEntries(
  builtinEntries.map(([key]) => [key, true]),
) as FeatureSettings;

export function commandOwner(id: string): Feature | undefined {
  return builtinEntries.find(
    ([, extension]) =>
      extension.commands.includes(id) ||
      extension.prefixes.some((prefix) => id.startsWith(prefix)),
  )?.[0];
}

export function commandEnabled(id: string, features: FeatureSettings): boolean {
  const owner = commandOwner(id);
  return owner === undefined || features[owner];
}

export function panelEnabled(id: string, features: FeatureSettings): boolean {
  const owner = builtinEntries.find(([, extension]) =>
    extension.panels.includes(id),
  )?.[0];
  return owner === undefined || features[owner];
}
