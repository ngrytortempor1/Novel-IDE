export const navigationDefaults = [
  { id: "explorer", label: "作品", visible: true },
  { id: "search", label: "検索", visible: true },
  { id: "snippets", label: "スニペット", visible: true },
  { id: "export", label: "出力", visible: true },
  { id: "plugins", label: "拡張", visible: true },
  { id: "research", label: "資料・構成", visible: true },
];
export const colorLabels = {
  bg: "背景",
  surface: "画面",
  sidebar: "サイドバー",
  raised: "浮き上がる面",
  line: "境界線",
  text: "文字",
  muted: "補助文字",
  accent: "アクセント",
  "accent-bg": "アクセント背景",
  hover: "ホバー",
  danger: "エラー",
  green: "成功",
};
export type ColorToken = keyof typeof colorLabels;
export type CustomColors = Partial<Record<ColorToken, string>>;
export type CustomUI = {
  enabled: boolean;
  colors: { dark: CustomColors; light: CustomColors };
  fontFamily: string;
  fontSize: number;
  editorFontFamily: string;
  radius: number;
  sidebarPosition: "left" | "right";
  navigation: typeof navigationDefaults;
  css: string;
};
export const customUIDefaults: CustomUI = {
  enabled: true,
  colors: { dark: {}, light: {} },
  fontFamily: "",
  fontSize: 12,
  editorFontFamily: "",
  radius: 5,
  sidebarPosition: "left",
  navigation: navigationDefaults,
  css: "",
};
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const number = (value: unknown, fallback: number, min: number, max: number) =>
  typeof value === "number" && Number.isFinite(value)
    ? Math.max(min, Math.min(max, Math.round(value)))
    : fallback;
// Font stacks are values, not arbitrary CSS declarations. Custom CSS has its own field.
const font = (value: unknown) =>
  typeof value === "string" &&
  value.length <= 256 &&
  !/[{};<>\\\r\n]/.test(value)
    ? value
    : "";
// Native profiles also limit labels to 40 UTF-16 code units. Preserve whole
// Unicode characters when shortening an imported label; splitting a surrogate
// pair would produce JSON that the native settings reader cannot deserialize.
function navigationLabel(value: string): string {
  let label = "";
  for (const character of value.trim()) {
    const text = /^[\uD800-\uDFFF]$/.test(character) ? "\uFFFD" : character;
    if (label.length + text.length > 40) break;
    label += text;
  }
  return label;
}

export function normalizeCustomUI(raw: unknown): CustomUI {
  const value = record(raw),
    colors = record(value.colors);
  const palette = (raw: unknown): CustomColors =>
    Object.fromEntries(
      Object.entries(record(raw)).filter(
        ([key, color]) =>
          Object.hasOwn(colorLabels, key) &&
          typeof color === "string" &&
          /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(color),
      ),
    );
  const navigation: typeof navigationDefaults = [];
  if (Array.isArray(value.navigation))
    for (const raw of value.navigation) {
      const item = record(raw);
      const fallback = navigationDefaults.find(({ id }) => id === item.id);
      if (!fallback || navigation.some(({ id }) => id === item.id)) continue;
      navigation.push({
        id: fallback.id,
        label:
          typeof item.label === "string" && item.label.trim()
            ? navigationLabel(item.label)
            : fallback.label,
        visible: typeof item.visible === "boolean" ? item.visible : true,
      });
    }
  for (const item of navigationDefaults)
    if (!navigation.some(({ id }) => id === item.id))
      navigation.push({ ...item });
  return {
    enabled: typeof value.enabled === "boolean" ? value.enabled : true,
    colors: { dark: palette(colors.dark), light: palette(colors.light) },
    fontFamily: font(value.fontFamily),
    fontSize: number(value.fontSize, 12, 10, 20),
    editorFontFamily: font(value.editorFontFamily),
    radius: number(value.radius, 5, 0, 24),
    sidebarPosition: value.sidebarPosition === "right" ? "right" : "left",
    navigation,
    css:
      typeof value.css === "string" && value.css.length <= 32_768
        ? value.css
        : "",
  };
}

/** Replaces one stylesheet on updates; it never remounts editor models. */
export function customUIStyles(raw: CustomUI, theme: string): string {
  const ui = normalizeCustomUI(raw);
  if (!ui.enabled) return "";
  const colors = Object.entries(ui.colors[theme === "light" ? "light" : "dark"])
    .map(([key, color]) => `--${key}:${color};`)
    .join("");
  return `:root:root { ${colors} --ui-font-size:${ui.fontSize}px; font-size:${ui.fontSize}px; ${ui.fontFamily ? `font-family:${ui.fontFamily};` : ""} }
  .app :is(button,input,select,textarea) { border-radius:${ui.radius}px; }
  ${ui.css}`;
}

/** The navigation stays beside its sidebar; assistant placement is independent. */
export function workbenchOrders(sidebar: string, assistant: string) {
  const group =
    sidebar === "right"
      ? ["sidebar-resizer", "sidebar", "navigation"]
      : ["navigation", "sidebar", "sidebar-resizer"];
  const ai =
    assistant === "left"
      ? ["assistant", "assistant-resizer"]
      : ["assistant-resizer", "assistant"];
  const order = [
    ...(sidebar === "left" ? group : []),
    ...(assistant === "left" ? ai : []),
    "editor",
    ...(assistant === "right" ? ai : []),
    ...(sidebar === "right" ? group : []),
  ];
  return Object.fromEntries(order.map((id, index) => [`--${id}-order`, index]));
}
