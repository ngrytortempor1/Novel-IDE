import type { EditorEngine } from "./editor-adapter";
type Doc = {
  pid: string;
  id: string;
  revision: string;
  dirty: boolean;
  content: string;
};
export type AnnotationCapture = {
  revision: string;
  anchors: ReturnType<EditorEngine["annotationRanges"]>;
};
type ModelAnnotations = {
  capture(projectId: string, id: string): AnnotationCapture | undefined;
  adopt(
    projectId: string,
    id: string,
    items: { id: string; exact: string }[],
    revision: string,
  ): void;
};
export class AnnotationController {
  private snapshots = new Map<string, any>();
  private loads = new Map<string, Promise<any>>();
  private generation = 0;
  private requests = new Map<string, number>();
  private tracking = new Map<string, Promise<void>>();
  private trackedRevisions = new Map<
    string,
    { revision: string; nodeId: string }
  >();
  private api: { call: (method: string, params: any) => Promise<any> };
  private document: (id: string) => Doc | undefined;
  private engines: () => EditorEngine[];
  private models: ModelAnnotations;
  constructor(
    api: { call: (method: string, params: any) => Promise<any> },
    document: (id: string) => Doc | undefined,
    engines: () => EditorEngine[],
    models: ModelAnnotations,
  ) {
    this.api = api;
    this.document = document;
    this.engines = engines;
    this.models = models;
  }
  async read(pid: string, refresh = false) {
    if (!refresh && this.snapshots.has(pid)) return this.snapshots.get(pid);
    let pending = refresh ? undefined : this.loads.get(pid);
    if (!pending) {
      const generation = this.generation;
      const request = (this.requests.get(pid) || 0) + 1;
      this.requests.set(pid, request);
      pending = this.api
        .call("annotations.list", { project_id: pid })
        .then((s) => {
          if (
            generation !== this.generation ||
            this.requests.get(pid) !== request
          )
            throw new Error("CANCELLED: 注釈の読込が失効しました");
          this.snapshots.set(pid, s);
          while (this.snapshots.size > 8)
            this.snapshots.delete(this.snapshots.keys().next().value!);
          return s;
        })
        .finally(() => {
          if (this.loads.get(pid) === pending) this.loads.delete(pid);
        });
      this.loads.set(pid, pending);
    }
    return pending;
  }
  async attach(id: string, engine: EditorEngine) {
    const d = this.document(id);
    if (!d) return;
    let snapshot: any;
    try {
      snapshot = await this.read(d.pid);
    } catch (e) {
      if (String(e).includes("CANCELLED:")) return;
      throw e;
    }
    const latest = this.document(id);
    if (
      !latest ||
      latest.pid !== d.pid ||
      latest.revision !== d.revision ||
      this.snapshots.get(d.pid) !== snapshot ||
      engine.projectId !== d.pid ||
      engine.path !== `/${id}.md` ||
      latest.dirty
    )
      return;
    engine.setAnnotations(
      snapshot.data.items.filter(
        (a: any) => a.node_id === id && a.body_revision === latest.revision,
      ),
      snapshot.revision,
    );
  }
  async changed(pid: string) {
    try {
      await this.read(pid, true);
    } catch (e) {
      if (String(e).includes("CANCELLED:")) return;
      throw e;
    }
    for (const engine of this.engines()) {
      if (engine.projectId !== pid) continue;
      const id = engine.path.slice(1).replace(/\.md$/, "");
      await this.attach(id, engine);
    }
  }
  capture(d: Pick<Doc, "pid" | "id">) {
    const capture = this.models.capture(d.pid, d.id);
    return capture
      ? { ...capture, revision: this.trackingRevision(d, capture.revision) }
      : undefined;
  }
  private trackingRevision(d: Pick<Doc, "pid" | "id">, revision: string) {
    const seen = new Set<string>();
    while (!seen.has(revision)) {
      seen.add(revision);
      const next = this.trackedRevisions.get(`${d.pid}/${revision}`);
      // Only a successful track of another document is safe to cross. An
      // external annotation edit has no edge here, so Core still rejects it.
      if (!next || next.nodeId === d.id) break;
      revision = next.revision;
    }
    return revision;
  }
  saved(
    d: Doc,
    bodyRevision: string,
    capture: ReturnType<AnnotationController["capture"]>,
  ): Promise<void> {
    if (!capture?.anchors.length) return Promise.resolve();
    const generation = this.generation;
    const previous = this.tracking.get(d.pid) || Promise.resolve();
    const work = previous
      .catch(() => {})
      .then(() => this.track(d, bodyRevision, capture, generation))
      .finally(() => {
        if (this.tracking.get(d.pid) === work) this.tracking.delete(d.pid);
      });
    this.tracking.set(d.pid, work);
    return work;
  }
  private async track(
    d: Doc,
    bodyRevision: string,
    capture: AnnotationCapture,
    generation: number,
  ) {
    if (generation !== this.generation) return;
    const revision = this.trackingRevision(d, capture.revision);
    const updated = await this.api.call("annotations.track", {
      project_id: d.pid,
      node_id: d.id,
      revision,
      body_revision: bodyRevision,
      anchors: capture.anchors,
    });
    if (generation !== this.generation) return;
    if (revision !== updated.revision) {
      // A content hash can recur after Undo. Keep the committed revision as a
      // terminal so an older edge cannot send a future capture around a cycle.
      this.trackedRevisions.delete(`${d.pid}/${updated.revision}`);
      this.trackedRevisions.set(`${d.pid}/${revision}`, {
        revision: updated.revision,
        nodeId: d.id,
      });
      while (this.trackedRevisions.size > 256)
        this.trackedRevisions.delete(
          this.trackedRevisions.keys().next().value!,
        );
    }
    const current = this.document(d.id);
    if (!current || current.pid !== d.pid || current.revision !== bodyRevision)
      return;
    // Invalidate an older list request before installing the committed anchors.
    this.requests.set(d.pid, (this.requests.get(d.pid) || 0) + 1);
    this.loads.delete(d.pid);
    this.snapshots.set(d.pid, updated);
    // A dirty document can be saved while its model is in a background tab.
    // Update that model's baseline even when no editor currently displays it.
    this.models.adopt(d.pid, d.id, updated.data.items, updated.revision);
    for (const engine of this.engines())
      if (engine.projectId === d.pid && engine.path === `/${d.id}.md`)
        await this.attach(d.id, engine);
  }
  clear() {
    this.generation++;
    this.snapshots.clear();
    this.loads.clear();
    this.requests.clear();
    this.tracking.clear();
    this.trackedRevisions.clear();
  }
}
