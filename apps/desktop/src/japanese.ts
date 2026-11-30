import { Lexer } from "marked";
import { countNonWhitespace } from "./text-metrics";

// Keep newlines in excluded Markdown, so diagnostics still address the source.
// Use the same Markdown tokenizer as the preview for nested links and exact
// backtick lengths. In particular, `` `…` `` is one code span, not prose.
function proseForInspection(source: string): string {
  if (!/[`\[\t]|^ {4}|^ {0,3}~{3,}/m.test(source)) return source;
  let fence: { char: string; length: number } | undefined;
  const blocks = source
    .split(/(\r?\n)/)
    .map((raw, i) => {
      if (i % 2) return raw;
      if (fence) {
        const close = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(raw);
        if (
          close &&
          close[1][0] === fence.char &&
          close[1].length >= fence.length
        )
          fence = undefined;
        return " ".repeat(raw.length);
      }
      const open = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(raw);
      if (open && !(open[1][0] === "`" && open[2].includes("`"))) {
        fence = { char: open[1][0], length: open[1].length };
        return " ".repeat(raw.length);
      }
      return /^(?: {4}|\t)/.test(raw) ? " ".repeat(raw.length) : raw;
    })
    .join("");
  const lexer = new Lexer();
  // Reference definitions are needed to recognize reference-style links too.
  lexer.lex(blocks);
  const mask = (token: ReturnType<Lexer["inlineTokens"]>[number]): string => {
    if (["codespan", "link", "image"].includes(token.type))
      return token.raw.replace(/[^\r\n]/g, " ");
    if (!("tokens" in token) || !token.tokens) return token.raw;
    let cursor = 0;
    const pieces: string[] = [];
    for (const child of token.tokens) {
      const start = token.raw.indexOf(child.raw, cursor);
      if (start < 0) continue;
      pieces.push(token.raw.slice(cursor, start), mask(child));
      cursor = start + child.raw.length;
    }
    pieces.push(token.raw.slice(cursor));
    return pieces.join("");
  };
  return lexer.inlineTokens(blocks).map(mask).join("");
}
export type WritingIssue = { line: number; message: string; rule: string };
export function japaneseIssues(source: string, limit = 120): WritingIssue[] {
  const issues: WritingIssue[] = [];
  const pairs: Record<string, string> = {
    "「": "」",
    "『": "』",
    "（": "）",
    "【": "】",
  };
  const opening = "「『（【", closing = "」』）】";
  // Packed numbers avoid allocating an object for every opening bracket in a
  // malformed long manuscript. The source limit keeps line * 4 exact.
  const stack: number[] = [];
  const add = (line: number, rule: string, message: string) => {
    if (issues.length < limit) issues.push({ line, rule, message });
  };
  proseForInspection(source)
    .split(/\r?\n/)
    .forEach((text, index) => {
      const line = index + 1;
      if (/(^|[^…])…([^…]|$)/u.test(text))
        add(
          line,
          "ellipsis",
          "三点リーダーが1つです。作風に応じて「……」を検討してください。",
        );
      if (/(^|[^―])―([^―]|$)/u.test(text))
        add(
          line,
          "dash",
          "ダッシュが1つです。作風に応じて「――」を検討してください。",
        );
      if (/[!?！？][^\s!?！？」』）】》\n]/u.test(text))
        add(
          line,
          "punctuation-space",
          "感嘆符・疑問符の後の空きを確認してください。",
        );
      if (/。(?=[」』])/u.test(text))
        add(
          line,
          "dialogue-period",
          "会話の閉じ括弧前に句点があります。提出先の表記規則を確認してください。",
        );
      for (const char of text) {
        if (pairs[char]) stack.push(line * 4 + opening.indexOf(char));
        else if (
          char === "」" ||
          char === "』" ||
          char === "）" ||
          char === "】"
        ) {
          if (stack.length && closing[stack.at(-1)! % 4] === char) stack.pop();
          else
            add(
              line,
              "bracket",
              `閉じ括弧「${char}」に対応する開き括弧を確認してください。`,
            );
        }
      }
    });
  for (const open of stack)
    add(Math.floor(open / 4), "bracket", `開き括弧「${opening[open % 4]}」が閉じていません。`);
  return issues.sort((a, b) => a.line - b.line);
}
export function manuscriptCharacters(source: string): number {
  return countNonWhitespace(
    source
      .replace(/[｜|]([^\s｜|《》]{1,80})《([^\s《》]{1,80})》/gu, "$1")
      .replace(/《《([^《》\r\n]{1,80})》》/gu, "$1")
      .replace(/^#{1,6}[ \t]+/gm, ""),
  );
}
export function escapeRubyHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
export function rubyToken(
  source: string,
): { raw: string; base: string; reading: string } | undefined {
  const match = /^[｜|]([^\s｜|《》]{1,80})《([^\s《》]{1,80})》/u.exec(source);
  if (match) return { raw: match[0], base: match[1], reading: match[2] };
}
export function boutenToken(
  source: string,
): { raw: string; text: string } | undefined {
  const match = /^《《([^《》\r\n]{1,80})》》/u.exec(source);
  if (match) return { raw: match[0], text: match[1] };
}
