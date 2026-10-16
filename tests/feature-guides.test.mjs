import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { build } from "esbuild";

const bundle = await build({
  entryPoints: ["apps/desktop/src/guide-catalog.ts"],
  bundle: true,
  write: false,
  format: "esm",
  platform: "node",
});
const { guideSections, allGuides, searchGuides } = await import(
  `data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString("base64")}`
);
const checklist = fs.readFileSync("説明チェックシート.md", "utf8");
const lines = [...checklist.matchAll(/^- \[([ x])\] (.+)。$/gm)];

test("全29分類の319項目を網羅し、画面の案内先に存在しないガイドがない", () => {
  assert.equal(lines.length, 319);
  assert.equal(allGuides.length, lines.length);
  assert.equal(guideSections.length, 29);
  const sections = new Set(guideSections.map((s) => s.id));
  const ids = new Set(allGuides.map((g) => g.id));
  const linked = new Set();
  for (const file of fs
    .readdirSync("apps/desktop/src")
    .filter((f) => f.endsWith(".tsx"))) {
    const source = fs.readFileSync(`apps/desktop/src/${file}`, "utf8");
    for (const match of source.matchAll(/<GuideButton\b[^>]*\/>/g)) {
      const section = /\bsection="([^"]+)"/.exec(match[0])?.[1];
      const guide = /\bguide="([^"]+)"/.exec(match[0])?.[1];
      if (section) {
        assert.ok(sections.has(section), `${file}: ${section}`);
        linked.add(section);
      }
      const conditional = /\bsection=\{([^}]+)\}/.exec(match[0])?.[1];
      for (const item of (conditional || "").matchAll(/"(\d{2})"/g)) {
        assert.ok(sections.has(item[1]), `${file}: ${item[1]}`);
        linked.add(item[1]);
      }
      if (guide) {
        assert.ok(ids.has(guide), `${file}: ${guide}`);
        linked.add(guide.split("-")[0]);
      }
    }
  }
  for (const section of sections)
    assert.ok(linked.has(section), `画面の案内がない分類: ${section}`);
});

test("掲載ガイドはチェックシートの先頭から順に対応し、チェック済み項目を欠落させない", () => {
  assert.deepEqual(
    allGuides.map((g) => g.title),
    lines.slice(0, allGuides.length).map((m) => m[2]),
  );
  const completed = lines.filter((m) => m[1] === "x").map((m) => m[2]);
  for (const title of completed)
    assert.ok(
      allGuides.some((g) => g.title === title),
      `説明がない完了項目: ${title}`,
    );
  assert.equal(new Set(allGuides.map((g) => g.id)).size, allGuides.length);
  for (const section of guideSections) {
    assert.ok(section.guides.length > 0);
    for (const guide of section.guides) {
      for (const key of ["when", "before", "result", "changes", "trouble"]) {
        assert.ok(guide[key]?.length >= 20, `${guide.title}: ${key}`);
        assert.doesNotMatch(
          guide[key],
          /TODO|後で記入|準備中|ダミー|\[.*を記入\]/,
        );
      }
      assert.ok(guide.steps.length >= 2, guide.title);
      assert.ok((guide.entry || section.entry).length > 10);
    }
  }
});

test("目的の言葉・全角英字・複数語からガイドを探し、分類で絞り込める", () => {
  assert.ok(searchGuides("文字の大きさ").some((g) => g.id === "04-08"));
  assert.ok(searchGuides("ｕｎｄｏ").some((g) => g.id === "02-02"));
  assert.ok(searchGuides("人物 追加").some((g) => g.id === "01-06"));
  assert.ok(searchGuides("ネタバレ").some((g) => g.sectionId === "14"));
  assert.ok(searchGuides("ｉｆ").some((g) => g.sectionId === "11"));
  assert.ok(searchGuides("", "03").every((g) => g.sectionId === "03"));
  assert.equal(searchGuides("該当しない検索語です").length, 0);
});

test("ガイドのキー表示は実在する設定キーのみを参照する", () => {
  const keys = new Set([
    "quick",
    "search",
    "palette",
    "save",
    "focus",
    "snippet",
    "split",
    "export",
    "help",
    "sidebar",
    "bottom",
    "ai",
  ]);
  for (const guide of allGuides) {
    for (const match of JSON.stringify(guide).matchAll(/\{\{(\w+)\}\}/g))
      assert.ok(keys.has(match[1]), guide.id);
  }
});
