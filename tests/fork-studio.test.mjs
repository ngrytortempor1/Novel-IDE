import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  FORK_PRESETS,
  computeLineDiff,
  resolvePresetNodes,
  suggestForkName,
} from "../dist/fork-presets.mjs";
import { librarySchemas } from "../dist/library-contract.mjs";

const sampleNodes = [
  { id: "part-1", title: "第一部", kind: "part" },
  { id: "ch-1", title: "第一章", kind: "chapter", parent: "part-1" },
  { id: "s-1", title: "発端", kind: "scene", parent: "ch-1" },
  { id: "s-2", title: "邂逅", kind: "scene", parent: "ch-1" },
  { id: "ch-2", title: "第二章", kind: "chapter", parent: "part-1" },
  { id: "s-3", title: "決戦", kind: "scene", parent: "ch-2" },
  { id: "c-1", title: "主人公", kind: "character" },
  { id: "w-1", title: "設定集", kind: "world" },
];

test("FORK_PRESETS と resolvePresetNodes が各分岐意図どおりの対象ノードを返す", () => {
  assert.equal(FORK_PRESETS.length, 4);
  assert.equal(FORK_PRESETS[0].id, "full-if");

  assert.deepEqual(resolvePresetNodes("full-if", sampleNodes), [
    "s-1",
    "s-2",
    "s-3",
    "c-1",
    "w-1",
  ]);

  assert.deepEqual(resolvePresetNodes("from-here", sampleNodes, "s-2"), [
    "s-1",
    "s-2",
    "c-1",
    "w-1",
  ]);

  // 章ノードを指定した場合は、その章に属する最後のシーンまでを含める
  assert.deepEqual(resolvePresetNodes("from-here", sampleNodes, "ch-1"), [
    "s-1",
    "s-2",
    "c-1",
    "w-1",
  ]);

  assert.deepEqual(resolvePresetNodes("world-spinoff", sampleNodes), [
    "c-1",
    "w-1",
  ]);

  assert.deepEqual(resolvePresetNodes("custom", sampleNodes), []);
});

test("suggestForkName がネストした接尾辞を増やさず自然な分岐名を提案する", () => {
  assert.equal(suggestForkName("星降る夜", "full-if"), "星降る夜（IF）");
  assert.equal(
    suggestForkName("星降る夜（IF）", "world-spinoff"),
    "星降る夜（スピンオフ）",
  );
  assert.equal(
    suggestForkName("星降る夜（発端から分岐）", "from-here", "邂逅"),
    "星降る夜（邂逅から分岐）",
  );
  assert.equal(suggestForkName("", "custom"), "無題の作品（別案）");
});

test("computeLineDiff が日本語行の追加・削除・一致を正確に検出する", () => {
  const diff = computeLineDiff("一行目\n二行目\n三行目", "一行目\n二行目改\n三行目\n四行目");
  assert.deepEqual(
    diff.map((d) => [d.type, d.text]),
    [
      ["same", "一行目"],
      ["removed", "二行目"],
      ["added", "二行目改"],
      ["same", "三行目"],
      ["added", "四行目"],
    ],
  );
});

test("librarySchemas が world_branch の新RPCと互換パラメータを正しく検証する", () => {
  const pid = randomUUID();
  const nid = randomUUID();
  const op = randomUUID();

  assert.ok(
    librarySchemas["world_branch.plan"].parse({
      project_id: pid,
      node_ids: [nid],
      auto_include_dependencies: true,
    }),
  );
  assert.ok(librarySchemas["world_branch.lineage"].parse({ project_id: pid }));
  assert.ok(
    librarySchemas["world_branch.diff"].parse({
      project_id: pid,
      node_id: nid,
    }),
  );
  assert.ok(
    librarySchemas["world_branch.fork"].parse({
      project_id: pid,
      operation_id: op,
      revision: "",
      name: "分岐案",
      node_ids: [nid],
      mode: "if",
      boundary: "第一章から分岐",
      preset: "from-here",
      auto_include_dependencies: true,
    }),
  );
  assert.throws(() =>
    librarySchemas["world_branch.fork"].parse({
      project_id: pid,
      operation_id: op,
      revision: "",
      name: "分岐案",
      node_ids: [nid],
      mode: "invalid",
    }),
  );
});
