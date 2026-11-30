import { test } from "node:test";
import assert from "node:assert/strict";
import {
  japaneseIssues,
  manuscriptCharacters,
  rubyToken,
  boutenToken,
  escapeRubyHtml,
} from "../dist/japanese.mjs";
test("日本語の括弧と約物を点検するがコードは点検しない", () => {
  const issues = japaneseIssues(
    "「会話。』\n…ひとつ！次\n```md\n「コード…\n```\n`「inline…`",
  );
  assert.ok(issues.some((i) => i.rule === "bracket"));
  assert.ok(issues.some((i) => i.rule === "ellipsis"));
  assert.ok(issues.some((i) => i.rule === "punctuation-space"));
  assert.ok(issues.every((i) => i.line <= 2));
  assert.deepEqual(
    japaneseIssues("「会話……」\n『引用』\n――問い？　返事。"),
    [],
  );
});
test("ルビの読みと空白を除いたUnicode文字数を計算する", () => {
  assert.equal(manuscriptCharacters("　｜𠮷野《よしの》\n😀。"), 4);
  assert.equal(rubyToken("｜漢字《かんじ》続き").base, "漢字");
  assert.equal(rubyToken("｜未完《よみ"), undefined);
  assert.equal(boutenToken("《《強調》》続き").text, "強調");
  assert.equal(boutenToken("《《改行\n》》"), undefined);
  assert.equal(manuscriptCharacters("｜夜明け《よあけ》の《《光》》"), 5);
  assert.deepEqual(japaneseIssues("《《おい！》》"), []);
  assert.equal(escapeRubyHtml('<&"'), "&lt;&amp;&quot;");
});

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
