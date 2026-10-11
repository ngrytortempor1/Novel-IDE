export type DocumentHeading = { line: number; level: number; title: string };

// Scan one line at a time instead of splitting a potentially 20MB manuscript
// into an unbounded array. Only matching, bounded metadata is retained.
export function documentHeadings(content: string, query = "", limit = 256) {
  limit = Number.isSafeInteger(limit) ? Math.max(1, Math.min(256, limit)) : 256;
  const entries: DocumentHeading[] = [];
  const needle = query.toLocaleLowerCase();
  let fence: { marker: string; length: number } | undefined;
  let previous: { title: string; line: number } | undefined;
  const add = (entry: DocumentHeading) => {
    if (!entry.title.toLocaleLowerCase().includes(needle)) return false;
    if (entries.length >= limit) return true;
    entries.push(entry);
    return false;
  };
  const title = (value: string) =>
    Array.from(value.trim()).slice(0, 120).join("");
  let lineNumber = 0;
  for (let start = 0; start <= content.length;) {
    lineNumber++;
    let end = content.indexOf("\n", start);
    if (end < 0) end = content.length;
    let line = content.slice(start, end);
    if (line.endsWith("\r")) line = line.slice(0, -1);
    const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (fence) {
      if (
        marker &&
        marker[1][0] === fence.marker &&
        marker[1].length >= fence.length &&
        /^[ \t]*$/.test(line.slice(marker[0].length))
      )
        fence = undefined;
      previous = undefined;
    } else if (
      marker &&
      (marker[1][0] === "~" || !line.slice(marker[0].length).includes("`"))
    ) {
      fence = { marker: marker[1][0], length: marker[1].length };
      previous = undefined;
    } else {
      const prefix = line.slice(0, 512);
      const atx = /^ {0,3}(#{1,6})(?:[ \t]+|$)(.*)$/.exec(prefix);
      if (atx) {
        const value =
          line.length <= 512 ? atx[2].replace(/[ \t]+#+[ \t]*$/, "") : atx[2];
        if (
          add({
            line: lineNumber,
            level: atx[1].length,
            title: title(value) || "無題の見出し",
          })
        )
          return { entries, truncated: true };
        previous = undefined;
      } else if (previous && /^ {0,3}(?:=+|-+)[ \t]*$/.test(line)) {
        if (
          add({
            line: previous.line,
            level: line.trimStart()[0] === "=" ? 1 : 2,
            title: previous.title,
          })
        )
          return { entries, truncated: true };
        previous = undefined;
      } else {
        previous =
          prefix.trim() &&
          !/^(?: {4}|\t| {0,3}(?:>|[-+*][ \t]|\d+[.)][ \t]))/.test(prefix)
            ? { title: title(prefix), line: lineNumber }
            : undefined;
      }
    }
    if (end === content.length) break;
    start = end + 1;
  }
  return { entries, truncated: false };
}
