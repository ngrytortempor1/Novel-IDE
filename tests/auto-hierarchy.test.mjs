import test from "node:test";
import assert from "node:assert/strict";
import {
  analyzeDocumentHeuristic,
  buildHierarchyPrompt,
  classifyHeadingKind,
  parseAiHierarchyResponse,
  validateHierarchyPlan,
} from "../dist/auto-hierarchy.mjs";
import { commandPhase } from "../dist/ui-phases.mjs";

test("日本語プロットを標準/詳細/フラット粒度で適切にノード分割できる", () => {
  const source = `# 第1部 覚醒篇

## 登場人物

### 佐藤レン
高校二年生。異能を持つ。

### 美咲
幼馴染。

## 世界観

### 蒼穹市
海沿いの学園都市。

## 第1章 出会い
雨が降っていた。

### シーン1 校門前
レンは傘を忘れた。
`;

  const detailed = analyzeDocumentHeuristic("プロット", source, {
    granularity: "detailed",
  });
  assert.equal(detailed.source, "heuristic");
  const part = detailed.nodes.find((n) => n.kind === "part");
  const ch1 = detailed.nodes.find((n) => n.kind === "chapter" && n.title.includes("第1章"));
  const scene1 = detailed.nodes.find((n) => n.kind === "scene" && n.title.includes("シーン1"));
  const characters = detailed.nodes.filter((n) => n.kind === "character");
  const worlds = detailed.nodes.filter((n) => n.kind === "world");

  assert.ok(part);
  assert.ok(ch1);
  assert.equal(ch1.parentTempId, part.tempId);
  assert.ok(scene1);
  assert.equal(scene1.parentTempId, ch1.tempId);
  assert.equal(characters.length, 2);
  assert.equal(characters[0].parentTempId, "");
  assert.equal(worlds.length, 1);

  const flat = analyzeDocumentHeuristic("プロット", source, {
    granularity: "flat",
  });
  assert.equal(flat.nodes.some((n) => n.kind === "part" || n.kind === "chapter"), false);
  assert.ok(flat.nodes.every((n) => n.parentTempId === ""));
});

test("見出しのない長文やシーン区切り記号付きテキストも場面分割できる", () => {
  const withBreaks = "場面Aの文章です。\n\n***\n\n場面Bの文章です。";
  const split = analyzeDocumentHeuristic("一括下書き", withBreaks, {
    granularity: "flat",
  });
  assert.equal(split.nodes.length, 2);
  assert.equal(split.nodes[0].title, "場面 1");
  assert.equal(split.nodes[1].content, "場面Bの文章です。");

  const longParagraphs = Array.from({ length: 12 }, (_, i) => `段落${i + 1}：` + "あ".repeat(450)).join(
    "\n\n",
  );
  const chunked = analyzeDocumentHeuristic("長文", longParagraphs, {
    granularity: "flat",
  });
  assert.ok(chunked.nodes.length >= 2);
  assert.equal(classifyHeadingKind("エピローグ", 1, "standard"), "chapter");
  assert.equal(classifyHeadingKind("エピローグ", 1, "flat"), "scene");
});

test("AI応答のJSON抽出・循環参照防御・プロンプト生成が正しく動く", () => {
  const { system, user } = buildHierarchyPrompt("短編プロット", "本文テスト", {
    granularity: "flat",
    instruction: "人物を分離",
  });
  assert.ok(system.includes("ゆるめ・フラット"));
  assert.ok(user.includes("人物を分離"));

  const fenced = [
    "以下が整理案です：",
    "```json",
    JSON.stringify({
      summary: "3件に整理",
      nodes: [
        { tempId: "s1", parentTempId: "c1", kind: "scene", title: "導入", content: "朝" },
        { tempId: "c1", parentTempId: "s1", kind: "chapter", title: "第一章", content: "" },
        { tempId: "ch", parentTempId: "missing", kind: "character", title: "主人公", content: "特徴" },
      ],
    }),
    "```",
  ].join("\n");

  const plan = parseAiHierarchyResponse(fenced);
  assert.equal(plan.source, "ai");
  assert.equal(plan.nodes.length, 3);
  assert.equal(plan.nodes.find((n) => n.tempId === "ch")?.parentTempId, "");

  // Validate non-container parent gets cleared
  const cleaned = validateHierarchyPlan(
    {
      nodes: [
        { tempId: "a", parentTempId: "", kind: "scene", title: "A", content: "x" },
        { tempId: "b", parentTempId: "a", kind: "scene", title: "B", content: "y" },
      ],
    },
    "ai",
  );
  assert.equal(cleaned.nodes[1].parentTempId, "");
});

test("コマンド段階登録に openPlotHub と aiOrganizeHierarchy が含まれる", () => {
  assert.equal(commandPhase("openPlotHub"), 1);
  assert.equal(commandPhase("aiOrganizeHierarchy"), 2);
});
