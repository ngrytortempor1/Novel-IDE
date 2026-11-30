import { manuscriptCharacters } from "./japanese";
import { countNonWhitespace } from "./text-metrics";

export type WebNovelTarget =
  | "narou"
  | "kakuyomu"
  | "alphapolis"
  | "pixiv"
  | "plain";

export type WebNovelOptions = {
  autoIndent?: boolean;
  convertHeadings?: boolean;
  convertHr?: boolean;
};

export type WebNovelConversion = {
  text: string;
  sourceChars: number;
  outputChars: number;
  rubyCount: number;
  boutenCount: number;
};

export const WEB_NOVEL_TARGETS: ReadonlyArray<{
  id: WebNovelTarget;
  label: string;
  note: string;
}> = [
  {
    id: "narou",
    label: "小説家になろう",
    note: "ルビは｜親《ルビ》、傍点は｜字《・》へ1文字ずつ展開します。",
  },
  {
    id: "kakuyomu",
    label: "カクヨム",
    note: "ルビ｜親《ルビ》・傍点《《文字》》をそのまま保持します。",
  },
  {
    id: "alphapolis",
    label: "アルファポリス",
    note: "ルビは#親__ルビ#、傍点は#字__・#形式へ変換します。",
  },
  {
    id: "pixiv",
    label: "pixiv小説",
    note: "ルビ[[rb:親 > ルビ]]、見出し[chapter:...]、区切り線[newpage]へ変換します。",
  },
  {
    id: "plain",
    label: "プレーンテキスト",
    note: "ルビ・傍点・見出し記号を除去した素の本文を出力します。",
  },
];

const INLINE_SYNTAX_RE =
  /[｜|]([^\s｜|《》]{1,80})《([^\s《》]{1,80})》|《《([^《》\r\n]{1,80})》》/gu;

const AUTO_INDENT_SKIP_RE = /^[　 \t「『（(【［\[〈《―…＊*\-]/u;

function formatBouten(text: string, target: WebNovelTarget): string {
  if (target === "kakuyomu") return `《《${text}》》`;
  if (target === "plain") return text;
  const chars = Array.from(text);
  if (target === "narou") return chars.map((c) => `｜${c}《・》`).join("");
  if (target === "alphapolis") return chars.map((c) => `#${c}__・#`).join("");
  return chars.map((c) => `[[rb:${c} > ・]]`).join("");
}

function formatRuby(
  base: string,
  reading: string,
  target: WebNovelTarget,
): string {
  switch (target) {
    case "narou":
    case "kakuyomu":
      return `｜${base}《${reading}》`;
    case "alphapolis":
      return `#${base}__${reading}#`;
    case "pixiv":
      return `[[rb:${base} > ${reading}]]`;
    case "plain":
      return base;
  }
}

export function convertForWebNovel(
  source: string,
  target: WebNovelTarget,
  options: WebNovelOptions = {},
): WebNovelConversion {
  const convertHeadings = options.convertHeadings ?? true;
  const convertHr = options.convertHr ?? true;
  const autoIndent = options.autoIndent ?? false;

  let rubyCount = 0;
  let boutenCount = 0;

  const convertInline = (line: string): string =>
    line.replace(
      INLINE_SYNTAX_RE,
      (_match, base?: string, reading?: string, bouten?: string) => {
        if (base !== undefined && reading !== undefined) {
          rubyCount += 1;
          return formatRuby(base, reading, target);
        }
        if (bouten !== undefined) {
          boutenCount += 1;
          return formatBouten(bouten, target);
        }
        return _match;
      },
    );

  const normalized = source.replace(/\r\n?/g, "\n");
  const convertedLines = normalized.split("\n").map((line) => {
    if (convertHr && /^(?:---+|___+|\*\*\*+)[ \t]*$/.test(line)) {
      if (target === "pixiv") return "[newpage]";
      if (target === "plain") return "";
      return "＊　＊　＊";
    }
    if (convertHeadings) {
      const heading = /^#{1,6}[ \t]+(.+?)[ \t]*$/.exec(line);
      if (heading) {
        const title = convertInline(heading[1]);
        return target === "pixiv" ? `[chapter:${title}]` : title;
      }
    }
    const next = convertInline(line);
    if (autoIndent && next.length > 0 && !AUTO_INDENT_SKIP_RE.test(next)) {
      return `　${next}`;
    }
    return next;
  });

  const text = convertedLines.join("\n");
  return {
    text,
    sourceChars: manuscriptCharacters(source),
    outputChars: countNonWhitespace(text),
    rubyCount,
    boutenCount,
  };
}
