import {
  applyPluginUIProfile,
  normalizeUI,
  parseUIProfile,
  toolbarLabels,
  type UIPreferences,
} from "./workbench-settings";
import type { UIProfileContribution } from "../../../packages/plugin-sdk/src/ui";
import { colorLabels } from "./ui-customization";

export type UIProfileOption = {
  pluginId: string;
  pluginName: string;
  profile: UIProfileContribution;
};
export const profileKey = (option: UIProfileOption) =>
  `${option.pluginId}/${option.profile.id}`;
const validProfileKey =
  /^[a-z0-9][a-z0-9.-]{0,99}\/[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/;
function validateSelectedProfiles(raw: unknown): string[] {
  if (
    !Array.isArray(raw) ||
    raw.length > 20 ||
    raw.some((key) => typeof key !== "string" || !validProfileKey.test(key)) ||
    new Set(raw).size !== raw.length
  )
    throw Error(
      "組み合わせには重複しないUI部品のIDを20個以内で指定してください。",
    );
  return [...raw];
}
/** Keep the existing UI JSON usable, with an optional portable ordered recipe. */
export function serializeUICompositionProfile(
  ui: UIPreferences,
  selected: string[],
): string {
  const profiles = validateSelectedProfiles(selected);
  return JSON.stringify(
    {
      version: 1,
      ui: normalizeUI(ui),
      ...(profiles.length ? { composition: { profiles } } : {}),
    },
    null,
    2,
  );
}
export function parseUICompositionProfile(text: string) {
  const ui = parseUIProfile(text);
  const raw = JSON.parse(text);
  if (raw.composition === undefined) return { ui, selected: [] as string[] };
  const composition = raw.composition;
  if (
    !composition ||
    typeof composition !== "object" ||
    Array.isArray(composition) ||
    Object.keys(composition).some((key) => key !== "profiles")
  )
    throw Error(
      "組み合わせは composition.profiles にUI部品のID一覧を指定してください。",
    );
  return { ui, selected: validateSelectedProfiles(composition.profiles) };
}
export const uiCategoryLabels = {
  navigation: "操作・配置",
  writing: "執筆・集中",
  appearance: "配色・書体",
  accessibility: "読みやすさ",
};
export function filterUIProfiles(
  profiles: UIProfileOption[],
  query: string,
  category: string,
): UIProfileOption[] {
  const term = query.trim().toLocaleLowerCase();
  return profiles.filter(
    ({ pluginName, profile }) =>
      (!category || (profile.category || "appearance") === category) &&
      `${pluginName} ${profile.title} ${profile.description || ""}`
        .toLocaleLowerCase()
        .includes(term),
  );
}

const labels: Record<string, string> = {
  accent: "アクセントカラー",
  density: "表示密度",
  editorFont: "本文の書体",
  lineHeight: "本文の行間",
  assistantPosition: "AIパネルの配置",
  toolbar: "執筆補助ツールバー",
  toolbarItems: "ツールバーの項目と順序",
  proseWidth: "本文幅",
  textFocus: "本文内のフォーカス",
  typewriter: "入力行を中央に保つ",
  progressVisible: "今日の進捗",
  navigationLabels: "ナビゲーションの名前",
  commandHints: "操作ガイド",
  reduceMotion: "アニメーションを減らす",
  "custom.enabled": "自由なUI設定",
  "custom.fontFamily": "UIの書体",
  "custom.fontSize": "UI基準文字サイズ",
  "custom.editorFontFamily": "本文のカスタム書体",
  "custom.radius": "角丸",
  "custom.sidebarPosition": "サイドバーの配置",
  "custom.navigation": "ナビの名前・順序・表示",
  "custom.css": "カスタムCSS",
};
export function uiSettingLabel(path: string): string {
  const [, , theme, token] = path.split(".");
  return path.startsWith("custom.colors.")
    ? `${theme === "dark" ? "暗いテーマ" : "明るいテーマ"} / ${colorLabels[token as keyof typeof colorLabels] || token}`
    : labels[path] || path;
}

// Arrays are one setting: toolbar/navigation order is meaningful. Palettes merge
// token by token. Only schema-validated UI data reaches this traversal.
function leaves(value: unknown, prefix = ""): Map<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value))
    return new Map(
      Object.entries(value).flatMap(([key, child]) => [
        ...leaves(child, prefix ? `${prefix}.${key}` : key),
      ]),
    );
  return new Map([[prefix, value]]);
}
const equal = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);
export type UIChange = { path: string; before: unknown; after: unknown };
export type UIConflict = { path: string; previous: string; winner: string };
export function composeUIProfiles(
  base: UIPreferences,
  options: UIProfileOption[],
) {
  if (options.length > 20)
    throw Error("一度に組み合わせられるUI部品は20個までです。");
  if (new Set(options.map(profileKey)).size !== options.length)
    throw Error("同じUI部品は一度だけ選択してください。");
  let ui = normalizeUI(base);
  const owners = new Map<string, { key: string; value: unknown }>();
  const conflicts: UIConflict[] = [];
  for (const option of options) {
    // Validate before examining untrusted plugin fields; this also retains
    // personal CSS and merges partial navigation declarations by stable ID.
    ui = applyPluginUIProfile(ui, option.profile);
    const key = profileKey(option);
    for (const [path, value] of leaves(option.profile.ui)) {
      const previous = owners.get(path);
      if (previous && !equal(previous.value, value))
        conflicts.push({ path, previous: previous.key, winner: key });
      owners.set(path, { key, value });
    }
  }
  const before = leaves(normalizeUI(base));
  const after = leaves(ui);
  const changes: UIChange[] = [...new Set([...before.keys(), ...after.keys()])]
    .filter((path) => !equal(before.get(path), after.get(path)))
    .map((path) => ({
      path,
      before: before.get(path),
      after: after.get(path),
    }));
  return { ui, changes, conflicts };
}

/** Undo only values still equal to this apply operation; retain later edits. */
export function revertUIComposition(
  current: UIPreferences,
  before: UIPreferences,
  applied: UIPreferences,
) {
  const result = normalizeUI(current);
  const original = leaves(normalizeUI(before));
  const written = leaves(normalizeUI(applied));
  const now = leaves(result);
  for (const path of new Set([...original.keys(), ...written.keys()])) {
    if (
      equal(original.get(path), written.get(path)) ||
      !equal(now.get(path), written.get(path))
    )
      continue;
    const parts = path.split(".");
    const key = parts.pop()!;
    let target: Record<string, any> = result;
    for (const part of parts) target = target[part];
    if (original.has(path)) target[key] = structuredClone(original.get(path));
    else delete target[key];
  }
  return normalizeUI(result);
}

export function uiSettingValue(value: unknown): string {
  if (value === undefined || value === "") return "標準";
  if (typeof value === "boolean") return value ? "オン" : "オフ";
  if (Array.isArray(value))
    return (
      value
        .map((item) =>
          typeof item === "string"
            ? toolbarLabels[item] || item
            : `${item.label}${item.visible ? "" : "（非表示）"}`,
        )
        .join(" → ") || "なし"
    );
  const values: Record<string, string> = {
    comfortable: "標準",
    compact: "コンパクト",
    serif: "明朝体",
    sans: "ゴシック体",
    mono: "等幅",
    left: "左側",
    right: "右側",
    legacy: "従来の表示",
    fluid: "画面に合わせる",
    none: "なし",
    paragraph: "段落",
    sentence: "文",
    violet: "すみれ",
    blue: "青",
    green: "緑",
    amber: "琥珀",
  };
  return values[String(value)] || String(value);
}
