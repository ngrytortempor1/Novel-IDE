export type Pronunciation = { text: string; reading: string };
export type SpeechSpan = {
  speechStart: number;
  speechEnd: number;
  rawStart: number;
  rawEnd: number;
};
type Trie = { next: Map<string, Trie>; reading?: string };
export function speechText(
  raw: string,
  dictionary: Pronunciation[],
  rawStart = 0,
) {
  if (raw.length > 16384 || dictionary.length > 256)
    throw new Error("LIMIT: 読み上げ区間の上限です");
  const trie: Trie = { next: new Map() };
  for (const entry of dictionary) {
    if (
      !entry.text ||
      !entry.reading ||
      entry.text.length > 256 ||
      Array.from(entry.text).length > 128 ||
      entry.reading.length > 512 ||
      Array.from(entry.reading).length > 256
    )
      throw new Error("SCHEMA: 発音辞書");
    let node = trie;
    for (const char of entry.text) {
      let next = node.next.get(char);
      if (!next) {
        next = { next: new Map() };
        node.next.set(char, next);
      }
      node = next;
    }
    if (node.reading && node.reading !== entry.reading)
      throw new Error("CONFLICT: 同じ語に異なる読みがあります");
    node.reading = entry.reading;
  }
  const chars = Array.from(raw),
    spans: SpeechSpan[] = [];
  let text = "",
    i = 0;
  function append(reading: string, start: number, end: number) {
    if (text.length + reading.length > 16384)
      throw new Error("LIMIT: 読み上げ文字列の上限です");
    const a = text.length;
    text += reading;
    spans.push({
      speechStart: a,
      speechEnd: text.length,
      rawStart: rawStart + start,
      rawEnd: rawStart + end,
    });
  }
  while (i < chars.length) {
    if (chars[i] === "｜" || chars[i] === "|") {
      let a = i + 1,
        bracket = a;
      while (
        bracket < chars.length &&
        bracket - a < 80 &&
        !/[\s｜|《》]/u.test(chars[bracket])
      )
        bracket++;
      if (chars[bracket] === "《" && bracket > a) {
        let end = bracket + 1;
        while (
          end < chars.length &&
          end - bracket <= 80 &&
          !/[\s《》]/u.test(chars[end])
        )
          end++;
        if (chars[end] === "》" && end > bracket + 1) {
          append(chars.slice(bracket + 1, end).join(""), a, bracket);
          i = end + 1;
          continue;
        }
      }
    }
    let node = trie,
      j = i,
      reading: string | undefined,
      last = i;
    while (j < chars.length && (node = node.next.get(chars[j])!)) {
      j++;
      if (node.reading) {
        reading = node.reading;
        last = j;
      }
    }
    if (reading) {
      append(reading, i, last);
      i = last;
    } else {
      append(chars[i], i, i + 1);
      i++;
    }
  }
  if (text.length > 16384 || BufferAvailableBytes(text) > 65536)
    throw new Error("LIMIT: 読み上げ文字列の上限です");
  return { text, spans };
}
function BufferAvailableBytes(text: string) {
  return new TextEncoder().encode(text).length;
}
export function speechRange(
  spans: SpeechSpan[],
  start: number,
  length: number,
) {
  const end = start + length;
  let first: SpeechSpan | undefined, last: SpeechSpan | undefined;
  for (const span of spans) {
    if (span.speechEnd > start && span.speechStart < end) {
      first ??= span;
      last = span;
    }
  }
  return first && last
    ? { start: first.rawStart, end: last.rawEnd }
    : undefined;
}
