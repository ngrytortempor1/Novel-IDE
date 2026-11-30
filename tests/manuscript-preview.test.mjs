import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!doctype html><body></body>");
globalThis.window = dom.window;
globalThis.DOMParser = dom.window.DOMParser;
const {
  renderManuscriptMarkdown,
  renderExtensionMarkdown,
  renderNavigableManuscript,
} = await import("../dist/manuscript-preview.mjs");

test("本文プレビューのルビ・傍点・改行・内部リンクと作品内画像のURLを維持する", () => {
  const html = renderManuscriptMarkdown(
    "｜夜明け《よあけ》の《《閃光》》\n次の行。\n\n[人物](novel:person)\n![挿絵](../assets/illustration.png)",
    "project",
    "manuscript/scene.md",
  );
  const document = new dom.window.DOMParser().parseFromString(
    html,
    "text/html",
  );
  assert.equal(document.querySelector("ruby rt").textContent, "よあけ");
  assert.equal(document.querySelector("em.novel-bouten").textContent, "閃光");
  assert.ok(document.querySelector("br"));
  assert.equal(
    document.querySelector("a").getAttribute("href"),
    "novel:person",
  );
  assert.equal(
    document.querySelector("img").src,
    "novel-asset://project/assets/illustration.png",
  );
});

test("読み返しプレビューはCRLFの段落位置とルビ・傍点・2桁の縦中横を維持する", () => {
  const html = renderNavigableManuscript(
    "# 見出し\r\n\r\n｜本文《ほんぶん》《《強調》》12字。123字。𠮷🐈\r\n\r\n次の段落。",
    "project",
    "scene.md",
  );
  const document = new dom.window.DOMParser().parseFromString(
    html,
    "text/html",
  );
  assert.deepEqual(
    [...document.querySelectorAll("[data-source-line]")].map(
      (n) => n.dataset.sourceLine,
    ),
    ["1", "3", "5"],
  );
  assert.equal(document.querySelector("ruby rt").textContent, "ほんぶん");
  assert.equal(document.querySelector("em.novel-bouten").textContent, "強調");
  assert.deepEqual(
    [...document.querySelectorAll(".novel-tcy")].map((n) => n.textContent),
    ["12"],
  );
  assert.ok(document.body.textContent.includes("𠮷🐈"));
  const unsafe = renderNavigableManuscript(
    "<script>bad()</script>\n\n《《<script>bad()</script>》》\n\n![bad](https://bad.example/x.png)",
    "project",
    "scene.md",
  );
  assert.equal(
    new dom.window.DOMParser()
      .parseFromString(unsafe, "text/html")
      .querySelector("script,img"),
    null,
  );
});

test("スクリプト・フォーム・イベント属性・外部画像を本文プレビューへ通さない", () => {
  const html = renderManuscriptMarkdown(
    '<script>bad()</script><form><input></form><iframe src="https://bad.example"></iframe><object></object><style>body{display:none}</style><p style="color:red" onclick="bad()">本文</p>\n\n![外部](https://bad.example/a.png)\n![埋込](data:image/png;base64,AA)\n[危険](javascript:bad())',
    "project",
    "manuscript/scene.md",
  );
  const document = new dom.window.DOMParser().parseFromString(
    html,
    "text/html",
  );
  assert.equal(
    document.querySelector(
      "script,form,iframe,object,style,[onclick],[style],img",
    ),
    null,
  );
  assert.ok(document.body.textContent.includes("本文"));
  for (const link of document.querySelectorAll("a"))
    assert.ok(!link.href.startsWith("javascript:"));
  assert.ok(
    !renderExtensionMarkdown(
      '<script>bad()</script><b onclick="bad()">拡張</b>',
    ).includes("onclick"),
  );
});
