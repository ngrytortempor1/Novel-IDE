export type Snippet = {
  prefix: string | string[];
  body: string | string[];
  description?: string;
  favorite?: boolean;
  [key: string]: unknown;
};
export type Snippets = Record<string, Snippet>;
export const snippetBody = (s: Snippet) =>
  Array.isArray(s.body) ? s.body.join("\n") : s.body;
export const snippetPrefix = (s: Snippet) =>
  Array.isArray(s.prefix) ? s.prefix.join(", ") : s.prefix;
export const escapeSnippetText = (text: string) =>
  text.replace(/[\\$}]/g, "\\$&");
const bytes = (text: string) => new TextEncoder().encode(text).length;
export function validateSnippets(value: unknown): asserts value is Snippets {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error(
      "SCHEMA: スニペットは名前をキーにしたオブジェクトで指定してください",
    );
  const entries = Object.entries(value);
  if (entries.length > 256 || bytes(JSON.stringify(value, null, 2)) > 1_000_000)
    throw new Error("LIMIT: スニペットは256件・合計1MBまでです");
  for (const [name, raw] of entries) {
    if (
      !name.trim() ||
      name.length > 128 ||
      ["__proto__", "prototype", "constructor"].includes(name)
    )
      throw new Error("SCHEMA: スニペット名を確認してください（128文字まで）");
    if (!raw || typeof raw !== "object" || Array.isArray(raw))
      throw new Error("SCHEMA: スニペットの定義が不正です");
    const s = raw as Snippet;
    const prefixes = Array.isArray(s.prefix) ? s.prefix : [s.prefix];
    if (
      !prefixes.length ||
      prefixes.length > 8 ||
      prefixes.some((p) => typeof p !== "string" || !p.trim() || p.length > 128)
    )
      throw new Error("SCHEMA: 呼出語は空でない文字列で、128文字・8個までです");
    if (
      typeof s.body !== "string" &&
      (!Array.isArray(s.body) ||
        s.body.some((line) => typeof line !== "string"))
    )
      throw new Error("SCHEMA: 本文は文字列または文字列の配列です");
    if (bytes(snippetBody(s)) > 32_000)
      throw new Error("LIMIT: スニペット本文は32KBまでです");
    if (
      s.description !== undefined &&
      (typeof s.description !== "string" || s.description.length > 1000)
    )
      throw new Error("SCHEMA: 説明は1000文字までです");
    if (s.favorite !== undefined && typeof s.favorite !== "boolean")
      throw new Error("SCHEMA: お気に入りは真偽値です");
  }
}
export function findSnippets(data: Snippets, query: string) {
  const q = query.trim().toLocaleLowerCase();
  return Object.entries(data)
    .filter(
      ([name, s]) =>
        !q ||
        `${name}\n${snippetPrefix(s)}\n${s.description || ""}`
          .toLocaleLowerCase()
          .includes(q),
    )
    .sort(
      ([a, sa], [b, sb]) =>
        Number(!!sb.favorite) - Number(!!sa.favorite) ||
        a.localeCompare(b, "ja"),
    );
}
export const writingTemplates: Snippets = {
  会話と地の文: {
    prefix: "dialogue",
    description: "台詞と動作を順に入力",
    body: "「${1:台詞}」\n　${2:話し手の動作や表情}\n\n${0}",
  },
  人物プロフィール: {
    prefix: "character",
    description: "目的・弱点・変化を整理",
    body: "# ${1:名前}\n\n- 役割：${2:主人公}\n- 望んでいること：${3}\n- 恐れていること：${4}\n- 秘密：${5}\n- 物語での変化：${6}\n\n${0}",
  },
  場面の設計: {
    prefix: "scene-plan",
    description: "視点・目的・障害・転換",
    body: "## ${1:場面名}\n\n- 視点：${2}\n- 場所・時刻：${3}\n- 目的：${4}\n- 障害：${5}\n- 転換：${6}\n- 次の場面へ：${7}\n\n${0}",
  },
  世界設定: {
    prefix: "world",
    description: "世界の規則と生活",
    body: "# ${1:設定名}\n\n## 規則\n${2}\n\n## 人々の暮らし\n${3}\n\n## 物語への影響\n${4}\n\n${0}",
  },
  伏線メモ: {
    prefix: "foreshadow",
    description: "仕込み・回収・読者への見せ方",
    body: "## ${1:伏線名}\n\n- 仕込む場面：${2}\n- 見せ方：${3}\n- 回収する場面：${4}\n- 回収後の意味：${5}\n\n${0}",
  },
  推敲チェック: {
    prefix: "revise",
    description: "視点・会話・描写を確認",
    body: "## ${1:推敲メモ}\n\n- [ ] 視点のぶれ\n- [ ] 登場人物の目的\n- [ ] 台詞の話者\n- [ ] 重複した描写\n- [ ] 伏線と時系列\n\n${0}",
  },
  章の構成: {
    prefix: "chapter-plan",
    description: "章の始まり・転換・終わり",
    body: "# ${1:章名}\n\n## 導入\n${2}\n\n## 転換\n${3}\n\n## 余韻・次章への問い\n${4}\n\n${0}",
  },
};
