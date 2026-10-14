const whitespace = /\s/;
const newline = /[\n\r\u2028\u2029]/;

// Preserve /^\s*```/gm, including whitespace across lines. A failed whitespace
// run cannot contain a later successful line start, so scan it only once.
export function unclosedFenceOffset(text: string): number | null {
  let odd = false,
    last = 0,
    i = 0;
  while (i < text.length) {
    if (i !== 0 && !newline.test(text[i - 1])) {
      i++;
      continue;
    }
    let end = i;
    while (end < text.length && whitespace.test(text[end])) end++;
    if (text.startsWith("```", end)) {
      odd = !odd;
      last = i;
      i = end + 3;
    } else {
      i = Math.max(end, i + 1);
    }
  }
  return odd ? last : null;
}

// Exact string-level semantics of /!?\[[^\]]*\]\([^)]*\)/g; this is not a
// new Markdown parser. Keep image prefixes, nesting and malformed input behavior.
export function stripLinkText(text: string): string {
  const pieces: string[] = [];
  let cursor = 0,
    kept = 0;
  for (;;) {
    const open = text.indexOf("[", cursor);
    if (open < 0) break;
    const close = text.indexOf("]", open + 1);
    if (close < 0) break;
    if (text[close + 1] !== "(") {
      cursor = close + 1;
      continue;
    }
    const end = text.indexOf(")", close + 2);
    if (end < 0) break;
    const start = open > kept && text[open - 1] === "!" ? open - 1 : open;
    pieces.push(text.slice(kept, start));
    kept = cursor = end + 1;
  }
  pieces.push(text.slice(kept));
  return pieces.join("");
}
