import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { relativeWithin } from "../dist/path-security.mjs";

test("Windows: Rustの長いパス形式、空白、日本語を同じ作品として扱う", () => {
  assert.equal(
    relativeWithin(
      "C:\\日本語 原稿",
      "\\\\?\\C:\\日本語 原稿\\exports\\小説.pdf",
      path.win32,
    ),
    "exports\\小説.pdf",
  );
  assert.equal(
    relativeWithin(
      "\\\\server\\共有 原稿",
      "\\\\?\\UNC\\server\\共有 原稿\\assets\\図.png",
      path.win32,
    ),
    "assets\\図.png",
  );
});
test("Windows: ドライブ、別ルート、親への移動、ルートそのものを拒否", () => {
  for (const file of [
    "D:\\原稿\\a.md",
    "C:\\原稿2\\a.md",
    "C:\\原稿\\..\\秘密.txt",
    "C:\\原稿",
  ]) {
    assert.throws(() => relativeWithin("C:\\原稿", file, path.win32), /PATH/);
  }
});
test("Windows: 大文字小文字をOSのパス規則で比較", () => {
  assert.equal(
    relativeWithin("C:\\Work", "c:\\work\\a.md", path.win32),
    "a.md",
  );
});
test("Linux: ルート境界と大文字小文字を維持", () => {
  assert.equal(relativeWithin("/work", "/work/作品.md", path.posix), "作品.md");
  for (const file of [
    "/work2/作品.md",
    "/Work/作品.md",
    "/work/../secret",
    "/work",
  ]) {
    assert.throws(() => relativeWithin("/work", file, path.posix), /PATH/);
  }
});
