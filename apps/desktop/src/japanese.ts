import { stripLinkText } from "./markdown-scans";
export type WritingIssue = { line: number; message: string; rule: string };
export function japaneseIssues(source: string, limit = 120): WritingIssue[] {
  const issues: WritingIssue[] = [];
  const pairs: Record<string, string> = {
    "「": "」",
    "『": "』",
    "（": "）",
    "【": "】",
  };
  const stack: { char: string; line: number }[] = [];
  let fence = "";
  const add = (line: number, rule: string, message: string) => {
    if (issues.length < limit) issues.push({ line, rule, message });
  };
  source.split(/\r?\n/).forEach((raw, index) => {
    const line = index + 1;
    const boundary = /^\s{0,3}(`{3,}|~{3,})/.exec(raw);
    if (boundary) {
      if (!fence) fence = boundary[1];
      else if (
        boundary[1][0] === fence[0] &&
        boundary[1].length >= fence.length
      )
        fence = "";
      return;
    }
    if (fence || /^\s{4}|^\t/.test(raw)) return;
    const text = stripLinkText(raw.replace(/(`+)(.*?)\1/g, ""));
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
      if (pairs[char]) stack.push({ char, line });
      else if (Object.values(pairs).includes(char)) {
        if (stack.length && pairs[stack.at(-1)!.char] === char) stack.pop();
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
    add(open.line, "bracket", `開き括弧「${open.char}」が閉じていません。`);
  return issues.sort((a, b) => a.line - b.line);
}
export function manuscriptCharacters(source: string): number {
  return Array.from(
    source
      .replace(/[｜|]([^\s｜|《》]{1,80})《([^\s《》]{1,80})》/gu, "$1")
      .replace(/^#{1,6}\s+/gm, "")
      .replace(/\s/g, ""),
  ).length;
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
