// Compare the unchanged 1.5.1 algorithms with the candidate on this process.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { performance } from "node:perf_hooks";
import { build } from "esbuild";
import assert from "node:assert/strict";
async function load(file, baseline) {
  const result = await build({
    ...(baseline
      ? {
          stdin: {
            contents: execFileSync("git", ["show", `9e4dd41:${file}`], {
              encoding: "utf8",
            }),
            resolveDir: path.dirname(path.resolve(file)),
            sourcefile: file,
            loader: "ts",
          },
        }
      : { entryPoints: [file] }),
    bundle: true,
    write: false,
    format: "esm",
    platform: "node",
  });
  return import(
    `data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString("base64")}`
  );
}
const oldGuides = await load("apps/desktop/src/guide-catalog.ts", true);
const newGuides = await load("apps/desktop/src/guide-catalog.ts", false);
const oldJapanese = await load("apps/desktop/src/japanese.ts", true);
const newJapanese = await load("apps/desktop/src/japanese.ts", false);
const queries = [
  "保存",
  "資料",
  "原稿",
  "PDF",
  "版",
  "注釈",
  "音声",
  "参照",
  "人物 追加",
  "ｕｎｄｏ",
  "保存 失敗",
  "読み上げ",
  "存在しない検索語",
];
for (const query of queries) {
  const current = new Set(newGuides.searchGuides(query).map((g) => g.id));
  assert.ok(oldGuides.searchGuides(query).every((g) => current.has(g.id)));
}
const samples = { baseline: [], candidate: [] };
for (let round = 0; round < 1100; round++)
  for (const key of round % 2
    ? ["baseline", "candidate"]
    : ["candidate", "baseline"]) {
    const module = key === "baseline" ? oldGuides : newGuides;
    const start = performance.now();
    module.searchGuides(queries[round % queries.length]);
    if (round >= 100) samples[key].push(performance.now() - start);
  }
const p95 = (a) => [...a].sort((a, b) => a - b)[Math.ceil(a.length * 0.95) - 1];
const contexts = [
  (x) => x,
  (x) => `前文。\n${x}`,
  (x) => `前文。\r\n${x}`,
  (x) => `𠮷😀${x}`,
  (x) => `${x}𠮷😀`,
  (x) => `# 見出し\n\n${x}`,
  (x) => `**${x}**`,
  (x) => `*${x}*`,
  (x) => `> ${x}`,
  (x) => `- ${x}`,
  (x) => `1. ${x}`,
  (x) => `(${x})`,
  (x) => `日本語${x}日本語`,
  (x) => `　${x}`,
  (x) => `\n\n${x}\n`,
  (x) => `## 題\r\n\r\n${x}`,
  (x) => `| 欄 |\n| --- |\n| ${x} |`,
  (x) => `${x}\n次の行。`,
  (x) => `前\n\n**${x}**\n\n後`,
  (x) => `é${x}終`,
];
const rules = [
  ["ellipsis", "文章…続く。", "文章……続く。"],
  ["dash", "文章―続く。", "文章――続く。"],
  ["punctuation-space", "文章！次", "文章！　次"],
  ["dialogue-period", "「文章。」", "「文章」"],
  ["bracket", "「文章", "「文章『引用』」"],
];
const exclusions = [
  (x) => `\`\`${x}\`\``,
  (x) => `\`\` \`${x}\` \`\``,
  (x) => `**\`\`${x}\`\`**`,
  (x) => `[${x}](https://example.org/a_(b))`,
  (x) => `![${x}](image.png)`,
  (x) => `[${x}][ref]\n\n[ref]: https://example.org/`,
  (x) => `\`\`\`md\n${x}\n\`\`\``,
  (x) => `~~~md\n${x}\n~~~~`,
  (x) => `    ${x}`,
  (x) => `\t${x}`,
  (x) => `前文。\n\n[${x}](https://example.org/)`,
  (x) => `*![${x}](image.png)*`,
  (x) => `\`\`\`md\n\`\`\`これは閉じない\n${x}\n\`\`\``,
  (x) => `[**${x}**](https://example.org/)`,
  (x) => `> \`\`${x}\`\``,
  (x) => `- \`\`${x}\`\``,
  (x) => `前\n\`\`${x}\n後\`\``,
  (x) => `\`\`\`\`md\n\`\`\`\n${x}\n\`\`\`\``,
  (x) => `[${x}](<https://example.org/a b>)`,
  (x) => `\`\`\`\`\`md\n${x}\n\`\`\`\`\`\``,
];
const evaluate = (module) => {
  const per_rule = {};
  for (const [rule, positive, negative] of rules) {
    let tp = 0,
      fn = 0,
      fp = 0,
      tn = 0;
    for (const wrap of contexts) {
      module.japaneseIssues(wrap(positive)).some((i) => i.rule === rule)
        ? tp++
        : fn++;
      module.japaneseIssues(wrap(negative)).some((i) => i.rule === rule)
        ? fp++
        : tn++;
    }
    for (const wrap of exclusions)
      module.japaneseIssues(wrap(positive)).some((i) => i.rule === rule)
        ? fp++
        : tn++;
    per_rule[rule] = {
      tp,
      fn,
      fp,
      tn,
      precision: tp / (tp + fp),
      recall: tp / (tp + fn),
    };
  }
  return per_rule;
};
const report = {
  baseline_commit: "9e4dd41",
  measured_at: new Date().toISOString(),
  guide_search: {
    samples_each: 1000,
    warmup_each: 100,
    queries,
    baseline_results_preserved: true,
    baseline_p95_ms: p95(samples.baseline),
    candidate_p95_ms: p95(samples.candidate),
    method:
      "Same process, alternating order; loaded source modules, not UI paint timing",
  },
  japanese: {
    case_definition:
      "Each rule: 20 prose positives, 20 prose negatives, 20 excluded Markdown positives; fixed expected labels defined by source syntax",
    baseline: evaluate(oldJapanese),
    candidate: evaluate(newJapanese),
  },
};
fs.writeFileSync(
  "docs/quality/v1.6.0/algorithm-comparison.json",
  JSON.stringify(report, null, 2) + "\n",
);
console.log(JSON.stringify(report, null, 2));
for (const row of Object.values(report.japanese.candidate)) {
  assert.equal(row.fn, 0);
  assert.equal(row.fp, 0);
}
assert.ok(
  report.guide_search.candidate_p95_ms < report.guide_search.baseline_p95_ms,
);
