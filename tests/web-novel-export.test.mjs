import { test } from "node:test";
import assert from "node:assert/strict";
import { convertForWebNovel, WEB_NOVEL_TARGETS } from "../dist/web-novel-export.mjs";

test("WEB_NOVEL_TARGETS が主要5形式を定義している", () => {
  assert.deepEqual(
    WEB_NOVEL_TARGETS.map((t) => t.id),
    ["narou", "kakuyomu", "alphapolis", "pixiv", "plain"],
  );
});

test("ルビと傍点を1パスでサイト別記法へ変換し二重変換しない", () => {
  const src = "｜夜明け《よあけ》の《《光》》が｜𠮷野《よしの》を照らす。\n《《𠮷》》も一文字。";

  const narou = convertForWebNovel(src, "narou");
  assert.equal(
    narou.text,
    "｜夜明け《よあけ》の｜光《・》が｜𠮷野《よしの》を照らす。\n｜𠮷《・》も一文字。",
  );
  assert.equal(narou.rubyCount, 2);
  assert.equal(narou.boutenCount, 2);

  const kakuyomu = convertForWebNovel(src, "kakuyomu");
  assert.equal(kakuyomu.text, src);

  const alphapolis = convertForWebNovel(src, "alphapolis");
  assert.equal(
    alphapolis.text,
    "#夜明け__よあけ#の#光__・#が#𠮷野__よしの#を照らす。\n#𠮷__・#も一文字。",
  );

  const pixiv = convertForWebNovel(src, "pixiv");
  assert.equal(
    pixiv.text,
    "[[rb:夜明け > よあけ]]の[[rb:光 > ・]]が[[rb:𠮷野 > よしの]]を照らす。\n[[rb:𠮷 > ・]]も一文字。",
  );

  const plain = convertForWebNovel(src, "plain");
  assert.equal(plain.text, "夜明けの光が𠮷野を照らす。\n𠮷も一文字。");
  assert.equal(plain.outputChars, plain.sourceChars);
});

test("見出し・区切り線と自動字下げオプションを正しく扱う", () => {
  const src = "# 第一章 ｜旅立《たびだ》ち\n\n地の文です。\n「会話文」\n　すでに字下げ済み。\n---";

  const pixiv = convertForWebNovel(src, "pixiv", {
    autoIndent: true,
    convertHeadings: true,
    convertHr: true,
  });
  assert.equal(
    pixiv.text,
    "[chapter:第一章 [[rb:旅立 > たびだ]]ち]\n\n　地の文です。\n「会話文」\n　すでに字下げ済み。\n[newpage]",
  );

  const narou = convertForWebNovel(src, "narou", {
    autoIndent: true,
    convertHeadings: true,
    convertHr: true,
  });
  assert.equal(
    narou.text,
    "第一章 ｜旅立《たびだ》ち\n\n　地の文です。\n「会話文」\n　すでに字下げ済み。\n＊　＊　＊",
  );

  const plain = convertForWebNovel(src, "plain", {
    autoIndent: false,
    convertHeadings: true,
    convertHr: true,
  });
  assert.equal(
    plain.text,
    "第一章 旅立ち\n\n地の文です。\n「会話文」\n　すでに字下げ済み。\n",
  );
});
