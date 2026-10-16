/** UTF-16 spans, matching Monaco positions. The caller supplies a bounded window. */
export function focusSpan(
  text: string,
  cursor: number,
  mode: string,
): [number, number] {
  const position = Math.max(0, Math.min(text.length, cursor));
  let start = 0,
    end = text.length;
  for (const gap of text.matchAll(/\r?\n[\t ]*\r?\n/g)) {
    if (gap.index + gap[0].length <= position)
      start = gap.index + gap[0].length;
    else if (gap.index >= position) {
      end = gap.index;
      break;
    }
  }
  if (mode !== "sentence") return [start, end];
  const paragraph = text.slice(start, end);
  let sentenceStart = start;
  for (const boundary of paragraph.matchAll(
    /[。！？!?]+[」』）】”’]*|…{2,}[」』）】”’]+|\r?\n/g,
  )) {
    const next = start + boundary.index + boundary[0].length;
    if (next <= position && next < end) sentenceStart = next;
    else return [sentenceStart, next];
  }
  return [sentenceStart, end];
}

export type EditorLocation = {
  line: number;
  column: number;
  anchorLine: number;
  anchorColumn: number;
  scrollTop: number;
  scrollLeft: number;
};
export type DocumentLocation = {
  projectId: string;
  nodeId: string;
  location?: EditorLocation;
};
const samePlace = (a: DocumentLocation, b: DocumentLocation) =>
  a.projectId === b.projectId &&
  a.nodeId === b.nodeId &&
  a.location?.line === b.location?.line &&
  a.location?.column === b.location?.column;

export class NavigationHistory {
  private entries: DocumentLocation[] = [];
  private cursor = -1;
  lastEdit?: DocumentLocation;
  mark() {
    return this.cursor;
  }
  rewind(cursor: number) {
    this.cursor = Math.max(-1, Math.min(this.entries.length - 1, cursor));
  }
  get canBack() {
    return this.cursor > 0;
  }
  get canForward() {
    return this.cursor >= 0 && this.cursor + 1 < this.entries.length;
  }
  updateCurrent(location?: DocumentLocation) {
    if (location && this.cursor >= 0) this.entries[this.cursor] = location;
  }
  visit(from: DocumentLocation | undefined, to: DocumentLocation) {
    this.updateCurrent(from);
    this.entries = this.entries.slice(0, this.cursor + 1);
    if (!this.entries.length && from) this.entries.push(from);
    if (!this.entries.length || !samePlace(this.entries.at(-1)!, to))
      this.entries.push(to);
    this.entries = this.entries.slice(-100);
    this.cursor = this.entries.length - 1;
  }
  step(delta: -1 | 1) {
    if (!(delta < 0 ? this.canBack : this.canForward)) return undefined;
    this.cursor += delta;
    return this.entries[this.cursor];
  }
  get count() {
    return this.entries.length;
  }
}
