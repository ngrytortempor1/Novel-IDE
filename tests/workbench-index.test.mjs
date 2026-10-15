import { test } from "node:test";
import assert from "node:assert/strict";
import {
  visibleTreeRows,
  siblingPositions,
} from "../dist/collection-index.mjs";
import { orderedScenes } from "../dist/scene-planning.mjs";

function legacyRows(nodes, expanded = {}, parent = "", depth = 0) {
  return nodes
    .filter((n) => n.parent === parent)
    .sort((a, b) => a.order - b.order)
    .flatMap((node) => {
      const hasChildren = nodes.some((n) => n.parent === node.id);
      return [
        { node, depth, hasChildren },
        ...(expanded[node.id] !== false
          ? legacyRows(nodes, expanded, node.id, depth + 1)
          : []),
      ];
    });
}

test("階層・開閉状態・同順序の安定順・切り離されたノードを分割前と同じ順で表示する", () => {
  for (let seed = 0; seed < 80; seed++) {
    const nodes = Array.from({ length: 100 }, (_, i) => ({
      id: String(i),
      parent: i % 7 ? String(Math.floor((i - 1) / 3)) : "",
      order: (seed * 3 + i) % 9,
      kind: i % 4 ? "scene" : "chapter",
    }));
    nodes.push({ id: "orphan", parent: "absent", order: 0, kind: "scene" });
    const expanded = Object.fromEntries(
      nodes.filter((_, i) => (seed + i) % 5 === 0).map((n) => [n.id, false]),
    );
    const snapshot = JSON.stringify(nodes);
    assert.deepEqual(
      visibleTreeRows(nodes, expanded),
      legacyRows(nodes, expanded),
    );
    assert.deepEqual(
      orderedScenes(nodes),
      legacyRows(nodes)
        .filter(({ node }) => node.kind === "scene")
        .map(({ node }) => node),
    );
    const positions = siblingPositions(nodes);
    for (const node of nodes) {
      const siblings = nodes
        .filter((n) => n.parent === node.parent)
        .sort((a, b) => a.order - b.order);
      assert.deepEqual(positions.get(node.id), {
        index: siblings.findIndex((n) => n.id === node.id),
        count: siblings.length,
      });
    }
    assert.equal(JSON.stringify(nodes), snapshot);
  }
});

test("25000階層を再帰せず処理し、重複IDと不正な循環でも有限で終わる", () => {
  const nodes = Array.from({ length: 25000 }, (_, i) => ({
    id: String(i),
    parent: i ? String(i - 1) : "",
    order: 0,
    kind: "scene",
  }));
  const rows = visibleTreeRows(nodes);
  assert.equal(rows.length, nodes.length);
  assert.equal(rows.at(-1).depth, 24999);
  assert.equal(orderedScenes(nodes).length, nodes.length);
  assert.equal(visibleTreeRows(nodes, { 0: false }).length, 1);
  assert.deepEqual(
    visibleTreeRows([
      { id: "a", parent: "", order: 0 },
      { id: "a", parent: "a", order: 0 },
    ]).map(({ node }) => node.id),
    ["a"],
  );
  assert.deepEqual(
    visibleTreeRows([
      { id: "a", parent: "b", order: 0 },
      { id: "b", parent: "a", order: 0 },
    ]),
    [],
  );
});

test("50行の兄弟位置取得で親属性の走査を250000回から10000回以下へ減らす", () => {
  let reads = 0;
  const nodes = Array.from({ length: 5000 }, (_, i) => ({
    id: String(i),
    get parent() {
      reads++;
      return String(i % 10);
    },
    order: i % 7,
  }));
  for (const node of nodes.slice(0, 50)) {
    const parent = node.parent;
    nodes.filter((n) => n.parent === parent).sort((a, b) => a.order - b.order);
  }
  const legacyReads = reads;
  reads = 0;
  const positions = siblingPositions(nodes);
  for (const node of nodes.slice(0, 50)) assert.ok(positions.has(node.id));
  assert.ok(legacyReads >= 250000);
  assert.ok(reads <= 10000, `${reads} parent reads`);
});
