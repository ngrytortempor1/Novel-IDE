import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { japaneseIssues, manuscriptCharacters } from "../dist/japanese.mjs";
import { speechText, speechRange } from "../dist/speech-text.mjs";

async function sourceModule(file) {
  const result = await build({
    entryPoints: [file],
    bundle: true,
    write: false,
    format: "esm",
    platform: "node",
  });
  return import(
    `data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString("base64")}`
  );
}
const { AnnotationController } = await sourceModule(
  "apps/desktop/src/annotation-controller.ts",
);
const { allGuides, searchGuides } = await sourceModule(
  "apps/desktop/src/guide-catalog.ts",
);

test("I10: 現行5系統の正例・反例各20件、行番号とMarkdown除外", () => {
  const rules = [
    ["ellipsis", (i) => `文章${i}…続く。`, (i) => `文章${i}……続く。`],
    ["dash", (i) => `文章${i}―続く。`, (i) => `文章${i}――続く。`],
    ["punctuation-space", (i) => `文章${i}！次`, (i) => `文章${i}！　次`],
    ["dialogue-period", (i) => `「文章${i}。」`, (i) => `「文章${i}」`],
    ["bracket", (i) => `「文章${i}`, (i) => `「文章${i}『引用』」`],
  ];
  let positives = 0,
    negatives = 0;
  for (const [rule, positive, negative] of rules)
    for (let i = 0; i < 20; i++) {
      const result = japaneseIssues(`前置き𠮷😀。\r\n${positive(i)}`);
      assert.ok(
        result.some((item) => item.rule === rule && item.line === 2),
        `${rule} ${i}`,
      );
      assert.equal(
        japaneseIssues(negative(i)).length,
        0,
        `${rule} negative ${i}`,
      );
      positives++;
      negatives++;
    }
  assert.equal(positives, 100);
  assert.equal(negatives, 100);
  for (const excluded of [
    "``「…！次`を含む``",
    "**`` `「…` ``**",
    "`「\n…！次`",
    "[「…！次](https://example.org/a_(b))",
    "![「…！次](image.png)",
    "[「…！次][ref]\n\n[ref]: https://example.org/",
    "```md\n```これは閉じない\n「…！次\n```",
    "~~~md\n「…！次\n~~~~",
    "    「…！次",
  ])
    assert.deepEqual(japaneseIssues(excluded), [], excluded);
  assert.ok(
    japaneseIssues("``この後は原文…").some((i) => i.rule === "ellipsis"),
  );
  assert.equal(japaneseIssues("…\n".repeat(150)).length, 120);
  assert.equal(manuscriptCharacters("#\n次の行"), 4);
  assert.equal(manuscriptCharacters("# 題名\r\n　｜𠮷野《よしの》😀。"), 6);
});

test("I01: 索引検索が全319操作・全角検索・複数条件で同じ対象を返す", () => {
  const normalize = (s) => s.normalize("NFKC").toLocaleLowerCase("ja").trim();
  const queries = [
    "",
    "文字の大きさ",
    "ｕｎｄｏ",
    "人物 追加",
    "ネタバレ",
    "採用 版",
    "保存 失敗",
    "読み上げ",
    "存在しない検索語",
  ];
  for (const query of queries) {
    const words = normalize(query).split(/\s+/u).filter(Boolean);
    const expected = allGuides
      .filter((g) =>
        words.every((w) =>
          normalize(
            [
              g.title,
              g.sectionTitle,
              g.when,
              g.entry,
              g.before,
              ...g.steps,
              g.result,
              g.changes,
              g.trouble,
              ...g.keywords,
            ].join(" "),
          ).includes(w),
        ),
      )
      .map((g) => g.id);
    assert.deepEqual(
      searchGuides(query).map((g) => g.id),
      expected,
    );
  }
  assert.equal(allGuides.length, 319);
});

test("I14: 辞書・ルビ・Unicodeの音声位置を全単語範囲で原文に対応させる", () => {
  const raw = "𠮷｜黒猫《くろねこ》と黒猫、黒。\r\n".repeat(80);
  const result = speechText(
    raw,
    [
      { text: "黒", reading: "くろ" },
      { text: "黒猫", reading: "ブラックキャット" },
    ],
    17,
  );
  const expected = (start, length) => {
    const hits = result.spans.filter(
      (s) => s.speechEnd > start && s.speechStart < start + length,
    );
    return hits.length
      ? { start: hits[0].rawStart, end: hits.at(-1).rawEnd }
      : undefined;
  };
  for (let start = 0; start < result.text.length; start++)
    for (const size of [1, 2, 7])
      if (start + size <= result.text.length)
        assert.deepEqual(
          speechRange(result.spans, start, size),
          expected(start, size),
        );
  for (const [start, length] of [
    [0, 0],
    [-1, 1],
    [1, NaN],
    [0, Infinity],
    [0.5, 2],
    [result.text.length, 1],
  ])
    assert.equal(speechRange(result.spans, start, length), undefined);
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
