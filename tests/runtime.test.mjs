import { test } from "node:test";
import assert from "node:assert/strict";
import { countCodePoints, countNonWhitespace } from "../dist/text-metrics.mjs";
import { describeError } from "../dist/errors.mjs";

test("文字数と選択位置は非BMP・結合文字・CRLFを維持", () => {
  const text = "　𠮷とé\r\n\t次の行。😀";
  assert.equal(
    countNonWhitespace(text),
    Array.from(text.replace(/\s/g, "")).length,
  );
  for (let end = 0; end <= text.length; end++)
    assert.equal(
      countCodePoints(text, end),
      Array.from(text.slice(0, end)).length,
    );
});
test("文字数はJavaScriptの全BMP空白規則と一致", () => {
  let text = "";
  for (let code = 0; code < 65536; code++) text += String.fromCharCode(code);
  assert.equal(
    countNonWhitespace(text),
    Array.from(text.replace(/\s/g, "")).length,
  );
});
test("Electronのエラーから競合と復旧手順を取り出す", () => {
  const result = describeError(
    new Error(
      "Error invoking remote method 'novel:call': Error: CONFLICT: 版が変わりました",
    ),
  );
  assert.equal(result.code, "CONFLICT");
  assert.match(result.message, /差分を確認/);
  assert.doesNotMatch(result.message, /invoking remote/);
});
test("Windowsパスをエラーコードと誤認しない", () => {
  assert.equal(describeError("C:\\原稿\\本文.md").code, "INTERNAL");
  assert.match(
    describeError(new Error("IO: 保存失敗")).message,
    /書き込み権限/,
  );
});
test("診断表示の巨大なメッセージを制限", () => {
  assert.ok(describeError("x".repeat(100_000)).message.length <= 2000);
  assert.ok(
    describeError("SCHEMA: " + "x".repeat(100_000)).message.length < 2100,
  );
});
