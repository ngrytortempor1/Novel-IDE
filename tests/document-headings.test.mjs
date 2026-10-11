import { test } from "node:test";
import assert from "node:assert/strict";
import { documentHeadings } from "../dist/document-headings.mjs";

test("見出しの行位置・階層・CRLF・Unicodeを保ち、コードブロックを除外する", () => {
  const content =
    "# 第一章 𠮷😀 ###\r\n本文\r\n```md\r\n# 偽の見出し\r\n```\r\n第二章\r\n===\r\n~~~\r\n## 偽の節\r\n~~~~\r\n  ### 本当の節\r\n    # インデントコード\r\n####### 多すぎる\r\n#空白なし\r\n";
  assert.deepEqual(documentHeadings(content).entries, [
    { line: 1, level: 1, title: "第一章 𠮷😀" },
    { line: 6, level: 1, title: "第二章" },
    { line: 11, level: 3, title: "本当の節" },
  ]);
});
test("短い閉じフェンスでコード領域を終了せず、引用・リストをSetextにしない", () => {
  assert.deepEqual(
    documentHeadings(
      "````\n```\n# 非見出し\n````\n> 引用\n---\n- リスト\n---\n節\n---",
    ).entries,
    [{ line: 9, level: 2, title: "節" }],
  );
});
test("数万件の見出しでも保持を256件に制限し、末尾を検索できる", () => {
  const content = Array.from({ length: 20000 }, (_, i) => `## 節 ${i}`).join(
    "\n",
  );
  const result = documentHeadings(content);
  assert.equal(result.entries.length, 256);
  assert.equal(result.truncated, true);
  assert.deepEqual(documentHeadings(content, "節 19999").entries, [
    { line: 20000, level: 2, title: "節 19999" },
  ]);
  assert.equal(documentHeadings(content, "", Infinity).entries.length, 256);
  assert.equal(documentHeadings(content, "", 100000).entries.length, 256);
  assert.equal(documentHeadings("# A\n# B", "", 2).truncated, false);
});
test("巨大な行の表示名をコードポイント120文字に制限する", () => {
  const result = documentHeadings("# " + "😀".repeat(500000));
  assert.equal(Array.from(result.entries[0].title).length, 120);
  assert.equal(result.entries[0].title.endsWith("😀"), true);
  assert.equal(
    documentHeadings("# EMPTY ###\n#").entries[1].title,
    "無題の見出し",
  );
});
