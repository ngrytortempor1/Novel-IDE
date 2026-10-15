import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!doctype html><body></body>");
globalThis.window = dom.window;
globalThis.DOMParser = dom.window.DOMParser;
const { renderManuscriptMarkdown, renderExtensionMarkdown } =
  await import("../dist/manuscript-preview.mjs");

test("本文プレビューのルビ・改行・内部リンクと作品内画像のURLを維持する", () => {
  const html = renderManuscriptMarkdown(
    "｜夜明け《よあけ》\n次の行。\n\n[人物](novel:person)\n![挿絵](../assets/illustration.png)",
    "project",
    "manuscript/scene.md",
  );
  const document = new dom.window.DOMParser().parseFromString(
    html,
    "text/html",
  );
  assert.equal(document.querySelector("ruby rt").textContent, "よあけ");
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
