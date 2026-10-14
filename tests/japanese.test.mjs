import { test } from "node:test";
import assert from "node:assert/strict";
import {
  japaneseIssues,
  manuscriptCharacters,
  rubyToken,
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
  assert.equal(escapeRubyHtml('<&"'), "&lt;&amp;&quot;");
});
