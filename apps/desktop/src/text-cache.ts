import { ResourceRegistry } from "./resource-registry";
/** Only reproducible, saved read ranges belong here; visible text and Undo are separate. */
export class TextCache {
  private entries = new Map<string, string>();
  private resources = new ResourceRegistry(32);
  private generation = 0;
  private bytes = 0;
  constructor(
    private limit = 8,
    private byteLimit = 1024 ** 2,
  ) {
    this.configure(limit, byteLimit);
  }
  configure(limit: number, byteLimit: number) {
    if (
      !Number.isInteger(limit) ||
      limit < 0 ||
      limit > 16 ||
      !Number.isSafeInteger(byteLimit) ||
      byteLimit < 0 ||
      byteLimit > 1024 ** 2
    )
      throw Error("SCHEMA: 通読cacheの上限");
    this.limit = limit;
    this.byteLimit = byteLimit;
    this.evict();
  }
  get(key: string) {
    const value = this.entries.get(key);
    if (value !== undefined) {
      this.entries.delete(key);
      this.entries.set(key, value);
      this.resources.touch(key, "saved-ranges", this.generation);
    }
    return value;
  }
  private size(key: string, value: string) {
    return (key.length + value.length) * 2;
  }
  private remove(key: string) {
    const value = this.entries.get(key);
    if (value !== undefined) {
      this.bytes -= this.size(key, value);
      this.entries.delete(key);
      this.resources.removed(key);
    }
  }
  private evict() {
    while (this.entries.size > this.limit || this.bytes > this.byteLimit)
      this.remove(this.entries.keys().next().value!);
  }
  set(key: string, value: string) {
    this.remove(key);
    const bytes = this.size(key, value);
    if (!this.limit || bytes > this.byteLimit) return;
    while (
      this.entries.size >= this.limit ||
      this.bytes + bytes > this.byteLimit
    )
      this.remove(this.entries.keys().next().value!);
    this.entries.set(key, value);
    this.bytes += bytes;
    this.resources.register({
      id: key,
      owner: "saved-ranges",
      generation: this.generation,
      estimatedBytes: bytes,
      lastUsed: Date.now(),
      reproducible: true,
      pins: new Set(),
      dispose: () => {
        this.remove(key);
        return true;
      },
    });
  }
  clear() {
    for (const key of [...this.entries.keys()]) this.remove(key);
    this.generation++;
  }
  stats() {
    return { ...this.resources.stats(), retainedTextEstimateBytes: this.bytes };
  }
}
