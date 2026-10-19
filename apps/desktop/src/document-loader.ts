/** Share a document read until its authoritative buffer has been installed. */
export class DocumentLoader<D extends { pid: string }> {
  private pending = new Map<string, Promise<D>>();
  private generation = 0;
  private current: (id: string) => D | undefined;
  private read: (projectId: string, id: string) => Promise<D>;
  private install: (id: string, document: D) => void;

  constructor(
    current: (id: string) => D | undefined,
    read: (projectId: string, id: string) => Promise<D>,
    install: (id: string, document: D) => void,
  ) {
    this.current = current;
    this.read = read;
    this.install = install;
  }

  async load(projectId: string, id: string): Promise<D> {
    const existing = this.current(id);
    if (existing) return this.owned(existing, projectId);
    const key = `${projectId}/${id}`;
    const pending = this.pending.get(key);
    if (pending) return pending;
    const generation = this.generation;
    const work = Promise.resolve()
      .then(() => this.read(projectId, id))
      .then((document) => {
        if (generation !== this.generation)
          throw new Error(
            "CANCELLED: 作業フォルダーが変わったため読込を中止しました",
          );
        // Recovery or another view may have installed/edited the document while
        // the read was pending. The live buffer always wins over a disk reply.
        const current = this.current(id);
        if (current) return this.owned(current, projectId);
        this.install(id, document);
        return document;
      })
      .finally(() => {
        if (this.pending.get(key) === work) this.pending.delete(key);
      });
    this.pending.set(key, work);
    return work;
  }

  private owned(document: D, projectId: string) {
    if (document.pid !== projectId)
      throw new Error(
        "別作品の同じ文書IDが開かれています。先に文書を閉じてください。",
      );
    return document;
  }

  reset() {
    this.generation++;
    this.pending.clear();
  }
}
