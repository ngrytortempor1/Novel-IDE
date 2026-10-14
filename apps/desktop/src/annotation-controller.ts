import type { EditorEngine } from "./editor-adapter";
type Doc = {
  pid: string;
  id: string;
  revision: string;
  dirty: boolean;
  content: string;
};
export class AnnotationController {
  private snapshots = new Map<string, any>();
  private loads = new Map<string, Promise<any>>();
  private attached = new WeakMap<EditorEngine, string>();
  private generation = 0;
  constructor(
    private api: { call: (method: string, params: any) => Promise<any> },
    private document: (id: string) => Doc | undefined,
    private engines: () => EditorEngine[],
  ) {}
  async read(pid: string, refresh = false) {
    if (!refresh && this.snapshots.has(pid)) return this.snapshots.get(pid);
    let pending = this.loads.get(pid);
    if (!pending) {
      const generation = this.generation;
      pending = this.api
        .call("annotations.list", { project_id: pid })
        .then((s) => {
          if (generation !== this.generation)
            throw new Error("CANCELLED: 注釈の読込が失効しました");
          this.snapshots.set(pid, s);
          while (this.snapshots.size > 8)
            this.snapshots.delete(this.snapshots.keys().next().value!);
          return s;
        })
        .finally(() => {if(this.loads.get(pid)===pending)this.loads.delete(pid);});
      this.loads.set(pid, pending);
    }
    return pending;
  }
  async attach(id: string, engine: EditorEngine) {
    const d = this.document(id);
    if (!d) return;
    const snapshot = await this.read(d.pid);
    const latest = this.document(id);
    if (
      !latest ||
      latest.pid !== d.pid ||
      engine.projectId !== d.pid ||
      engine.path !== `/${id}.md` ||
      latest.dirty
    )
      return;
    engine.setAnnotations(
      snapshot.data.items.filter(
        (a: any) => a.node_id === id && a.body_revision === latest.revision,
      ),
    );
    this.attached.set(engine, snapshot.revision);
  }
  async changed(pid: string) {
    await this.read(pid, true);
    for (const engine of this.engines()) {
      if (engine.projectId !== pid) continue;
      const id = engine.path.slice(1).replace(/\.md$/, "");
      await this.attach(id, engine);
    }
  }
  capture(engine?: EditorEngine) {
    if (!engine || !this.attached.has(engine)) return undefined;
    return {
      revision: this.attached.get(engine)!,
      anchors: engine.annotationRanges(),
    };
  }
  async saved(
    d: Doc,
    bodyRevision: string,
    capture: ReturnType<AnnotationController["capture"]>,
  ) {
    if (!capture?.anchors.length) return;
    const updated = await this.api.call("annotations.track", {
      project_id: d.pid,
      node_id: d.id,
      revision: capture.revision,
      body_revision: bodyRevision,
      anchors: capture.anchors,
    });
    this.snapshots.set(d.pid, updated);
    for (const engine of this.engines())
      if (engine.projectId === d.pid && engine.path === `/${d.id}.md`) {
        engine.adoptAnnotationBaseline(updated.data.items);
        this.attached.set(engine, updated.revision);
        await this.attach(d.id, engine);
      }
  }
  clear() {
    this.generation++;
    this.snapshots.clear();
    this.loads.clear();
    this.attached = new WeakMap();
  }
}
