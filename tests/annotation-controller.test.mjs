import test from "node:test";
import assert from "node:assert/strict";
import { AnnotationController } from "../apps/desktop/src/annotation-controller.ts";

function fixture() {
  const docs = new Map(
    ["a", "b"].map((id) => [
      id,
      {
        pid: "p",
        id,
        revision: `body-${id}`,
        content: "引用",
        dirty: false,
      },
    ]),
  );
  let snapshot = {
    revision: "annotations-1",
    data: {
      items: ["a", "b"].map((id) => ({
        id: `note-${id}`,
        node_id: id,
        body_revision: `body-${id}`,
        start: 0,
        end: 2,
        exact: "引用",
        status: "open",
      })),
    },
  };
  let version = 1,
    visible = "a",
    failTracking = false;
  const models = new Map(),
    calls = [],
    installed = [];
  const engine = {
    get projectId() {
      return "p";
    },
    get path() {
      return `/${visible}.md`;
    },
    setAnnotations(items, revision) {
      installed.push(visible);
      models.set(visible, {
        revision,
        anchors: items.map(({ id, start, end, exact }) => ({
          id,
          start,
          end,
          exact,
          changed: false,
          deleted: false,
        })),
      });
    },
  };
  const controller = new AnnotationController(
    {
      async call(method, params) {
        calls.push({ method, params });
        if (method === "annotations.list") return snapshot;
        assert.equal(method, "annotations.track");
        if (failTracking) throw new Error("tracking failed");
        if (params.revision !== snapshot.revision)
          throw new Error("CONFLICT: annotation revision changed");
        snapshot = {
          revision: `annotations-${++version}`,
          data: {
            items: snapshot.data.items.map((row) =>
              row.node_id === params.node_id
                ? {
                    ...row,
                    ...params.anchors.find((a) => a.id === row.id),
                    body_revision: params.body_revision,
                  }
                : row,
            ),
          },
        };
        return snapshot;
      },
    },
    (id) => docs.get(id),
    () => [engine],
    {
      capture(pid, id) {
        assert.equal(pid, "p");
        return structuredClone(models.get(id));
      },
      adopt(pid, id, items, revision) {
        assert.equal(pid, "p");
        const model = models.get(id);
        model.revision = revision;
        for (const anchor of model.anchors)
          anchor.changed =
            anchor.exact !== items.find((item) => item.id === anchor.id).exact;
      },
    },
  );
  return {
    controller,
    docs,
    models,
    calls,
    installed,
    engine,
    show(id) {
      visible = id;
      return controller.attach(id, engine);
    },
    fail(value) {
      failTracking = value;
    },
    externalEdit(id) {
      snapshot = {
        revision: `external-${++version}`,
        data: {
          items: snapshot.data.items.map((item) =>
            item.node_id === id
              ? { ...item, note: "外部で編集した注釈" }
              : item,
          ),
        },
      };
      return structuredClone(snapshot);
    },
    snapshot() {
      return structuredClone(snapshot);
    },
  };
}

test("visiting another model preserves a dirty document's tracked ranges and snapshot", async () => {
  const f = fixture();
  await f.show("a");
  f.docs.get("a").dirty = true;
  f.models.get("a").anchors[0].start = 4;
  f.models.get("a").anchors[0].end = 6;
  await f.show("b");
  assert.deepEqual(f.installed, ["a", "b"]);
  await f.show("a");
  assert.deepEqual(
    f.installed,
    ["a", "b"],
    "dirty A must not be replaced by its saved offsets",
  );
  const capture = f.controller.capture(f.docs.get("a"));
  assert.equal(capture.revision, "annotations-1");
  assert.deepEqual(
    capture.anchors.map(({ start, end }) => [start, end]),
    [[4, 6]],
  );
});

test("saving a background document tracks its own model and updates the next save baseline", async () => {
  const f = fixture();
  await f.show("a");
  f.docs.get("a").dirty = true;
  f.models.get("a").anchors[0].start = 4;
  f.models.get("a").anchors[0].end = 6;
  await f.show("b");
  const before = { ...f.docs.get("a") };
  const capture = f.controller.capture(before);
  f.docs.get("a").revision = "saved-a";
  await f.controller.saved(before, "saved-a", capture);
  const saved = f.calls.find((call) => call.method === "annotations.track");
  assert.equal(saved.params.node_id, "a");
  assert.deepEqual(
    saved.params.anchors.map(({ id, start }) => [id, start]),
    [["note-a", 4]],
  );
  assert.equal(f.controller.capture(f.docs.get("a")).revision, "annotations-2");
  assert.equal(
    f.controller.capture(f.docs.get("b")).revision,
    "annotations-2",
    "the visible clean document also needs the new project annotation revision",
  );
  assert.equal(
    f.docs.get("a").dirty,
    true,
    "new input during save must survive",
  );
  await f.show("a");
  assert.equal(f.controller.capture(f.docs.get("a")).anchors[0].start, 4);
});

test("failed tracking preserves the model baseline and anchors for a later retry", async () => {
  const f = fixture();
  await f.show("a");
  const before = { ...f.docs.get("a") };
  f.docs.get("a").revision = "saved-a";
  f.fail(true);
  const capture = f.controller.capture(before);
  await assert.rejects(
    f.controller.saved(before, "saved-a", capture),
    /tracking failed/,
  );
  assert.deepEqual(f.controller.capture(before), capture);
  f.fail(false);
  await f.controller.saved(before, "saved-a", capture);
  assert.equal(f.controller.capture(before).revision, "annotations-2");
});

test("concurrent saves of two dirty documents track both frozen captures without losing later input", async () => {
  const f = fixture();
  await f.show("a");
  await f.show("b");
  const submitted = [];
  for (const [id, start] of [
    ["a", 4],
    ["b", 3],
  ]) {
    const doc = f.docs.get(id);
    doc.dirty = true;
    Object.assign(f.models.get(id).anchors[0], { start, end: start + 2 });
    submitted.push({ doc: { ...doc }, capture: f.controller.capture(doc) });
    doc.revision = `saved-${id}`;
  }
  const saves = submitted.map(({ doc, capture }) =>
    f.controller.saved(doc, `saved-${doc.id}`, capture),
  );
  // Typing can continue while the first save/track is in flight. B's RPC must
  // use the frozen offsets for its saved body, while its model keeps new input.
  Object.assign(f.models.get("b").anchors[0], { start: 9, end: 11 });
  await Promise.all(saves);
  assert.deepEqual(
    f.calls
      .filter((call) => call.method === "annotations.track")
      .map(({ params }) => [params.node_id, params.revision]),
    [
      ["a", "annotations-1"],
      ["b", "annotations-2"],
    ],
  );
  assert.deepEqual(
    f
      .snapshot()
      .data.items.map(({ node_id, start, end, body_revision }) => [
        node_id,
        start,
        end,
        body_revision,
      ]),
    [
      ["a", 4, 6, "saved-a"],
      ["b", 3, 5, "saved-b"],
    ],
  );
  const nextB = f.controller.capture(f.docs.get("b"));
  assert.equal(nextB.revision, "annotations-3");
  assert.deepEqual(
    nextB.anchors.map(({ start, end }) => [start, end]),
    [[9, 11]],
  );
  assert.equal(f.docs.get("b").dirty, true);
  assert.equal(f.controller.capture(f.docs.get("a")).revision, "annotations-3");
  assert.deepEqual(f.installed, ["a", "b"]);
});

test("a sibling save does not authorize overwriting an external annotation edit", async () => {
  const f = fixture();
  await f.show("a");
  await f.show("b");
  const a = { ...f.docs.get("a") },
    b = { ...f.docs.get("b") };
  const captureA = f.controller.capture(a),
    captureB = f.controller.capture(b);
  f.docs.get("a").revision = "saved-a";
  await f.controller.saved(a, "saved-a", captureA);
  const external = f.externalEdit("b");
  f.docs.get("b").revision = "saved-b";
  await assert.rejects(f.controller.saved(b, "saved-b", captureB), /CONFLICT/);
  assert.deepEqual(f.snapshot(), external);
});

test("a stale capture cannot cross a successful track of the same document", async () => {
  const f = fixture();
  await f.show("a");
  const before = { ...f.docs.get("a") },
    capture = f.controller.capture(before);
  f.docs.get("a").revision = "saved-a";
  await f.controller.saved(before, "saved-a", capture);
  const saved = f.snapshot();
  await assert.rejects(
    f.controller.saved(before, "saved-a", capture),
    /CONFLICT/,
  );
  assert.deepEqual(f.snapshot(), saved);
});

const deferred = () => {
  let resolve;
  const promise = new Promise((r) => (resolve = r));
  return { promise, resolve };
};

test("I11: 古い注釈応答が新しい一覧を上書きせず、作品切替後へ反映しない", async () => {
  const first = deferred(),
    second = deferred();
  let requests = 0;
  const c = new AnnotationController(
    { call: () => (++requests === 1 ? first.promise : second.promise) },
    () => undefined,
    () => [],
    { capture: () => undefined, adopt: () => {} },
  );
  const older = c.read("project");
  const rejected = assert.rejects(older, /CANCELLED/);
  const newer = c.read("project", true);
  second.resolve({ revision: "new", data: { items: [] } });
  await newer;
  first.resolve({ revision: "old", data: { items: [] } });
  await rejected;
  assert.equal((await c.read("project")).revision, "new");
  const pending = deferred();
  c.api.call = () => pending.promise;
  const request = c.read("another");
  const cancelled = assert.rejects(request, /CANCELLED/);
  c.clear();
  pending.resolve({ revision: "late", data: { items: [] } });
  await cancelled;
  assert.equal(c.snapshots.size, 0);
});

test("I11: 保存中の追加入力を保ち、注釈の追従と版を100回更新する", async () => {
  let doc = {
    pid: "p",
    id: "n",
    revision: "body0",
    content: "引用",
    dirty: false,
  };
  let annotation = {
    revision: "annotation0",
    data: {
      items: [
        { id: "a", node_id: "n", body_revision: doc.revision, exact: "引用" },
      ],
    },
  };
  let ranges = 0,
    adopted = 0,
    modelRevision;
  const engine = {
    projectId: "p",
    path: "/n.md",
    setAnnotations: (_items, revision) => {
      ranges++;
      modelRevision = revision;
    },
    annotationRanges: () => [
      {
        id: "a",
        start: 0,
        end: 2,
        exact: "引用",
        changed: false,
        deleted: false,
      },
    ],
    adoptAnnotationBaseline: () => adopted++,
  };
  const controller = new AnnotationController(
    {
      call: async (method, p) => {
        if (method === "annotations.list") return annotation;
        assert.equal(p.revision, annotation.revision);
        annotation = {
          revision: `annotation${adopted + 1}`,
          data: {
            items: [
              { ...annotation.data.items[0], body_revision: p.body_revision },
            ],
          },
        };
        return annotation;
      },
    },
    () => doc,
    () => [engine],
    {
      capture: () => ({
        revision: modelRevision,
        anchors: engine.annotationRanges(),
      }),
      adopt: (_pid, _id, items, revision) => {
        engine.adoptAnnotationBaseline(items);
        modelRevision = revision;
      },
    },
  );
  await controller.attach("n", engine);
  for (let i = 1; i <= 100; i++) {
    const capture = controller.capture(doc),
      before = doc;
    doc = {
      ...doc,
      revision: `body${i}`,
      content: `引用・未保存${i}`,
      dirty: true,
    };
    await controller.saved(before, doc.revision, capture);
    assert.equal(doc.content, `引用・未保存${i}`);
    assert.equal(doc.dirty, true);
    assert.equal(controller.capture(doc).revision, annotation.revision);
  }
  assert.equal(adopted, 100);
  assert.equal(ranges, 1);
});
