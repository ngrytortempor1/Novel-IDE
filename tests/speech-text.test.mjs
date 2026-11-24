import test from "node:test";
import assert from "node:assert/strict";
import {speechText,speechRange}from "../dist/speech-text.mjs";
test("ruby readings take priority; longest dictionary entries map to raw codepoints",()=>{
 const raw="𠮷｜黒猫《くろねこ》と黒猫、黒。\r\n";
 const result=speechText(raw,[{text:"黒",reading:"くろ"},{text:"黒猫",reading:"ブラックキャット"}],10);
 assert.equal(result.text,"𠮷くろねことブラックキャット、くろ。\r\n");
 assert.deepEqual(speechRange(result.spans,2,4),{start:12,end:14});
 const start=result.text.indexOf("ブラック");assert.deepEqual(speechRange(result.spans,start,1),{start:21,end:23});
});
test("conflicting entries and oversized blocks are rejected before speaking",()=>{
 assert.throws(()=>speechText("猫",[{text:"猫",reading:"ねこ"},{text:"猫",reading:"キャット"}]),/CONFLICT/);
 assert.throws(()=>speechText("あ".repeat(16385),[]),/LIMIT/);
});

test("I14: 辞書・ルビ・Unicodeの音声位置を全単語範囲で原文に対応させる", () => {
  const raw = "𠮷｜黒猫《くろねこ》と黒猫、黒。\r\n".repeat(80);
  const result = speechText(
    raw,
    [
      { text: "黒", reading: "くろ" },
      { text: "黒猫", reading: "ブラックキャット" },
    ],
    17,
  );
  const expected = (start, length) => {
    const hits = result.spans.filter(
      (s) => s.speechEnd > start && s.speechStart < start + length,
    );
    return hits.length
      ? { start: hits[0].rawStart, end: hits.at(-1).rawEnd }
      : undefined;
  };
  for (let start = 0; start < result.text.length; start++)
    for (const size of [1, 2, 7])
      if (start + size <= result.text.length)
        assert.deepEqual(
          speechRange(result.spans, start, size),
          expected(start, size),
        );
  for (const [start, length] of [
    [0, 0],
    [-1, 1],
    [1, NaN],
    [0, Infinity],
    [0.5, 2],
    [result.text.length, 1],
  ])
    assert.equal(speechRange(result.spans, start, length), undefined);
});
