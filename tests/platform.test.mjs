import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { relativeWithin, trustedPathWithin } from "../dist/path-security.mjs";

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

test("Windows短縮名を解決し、同じ物理workspaceの成果物を開く", () => {
  const canonicalRoot = "C:\\Users\\runneradmin\\work";
  const aliasRoot = "C:\\Users\\RUNNER~1\\work";
  const canonicalFile = canonicalRoot + "\\exports\\作品.pdf";
  const aliasFile = aliasRoot + "\\exports\\作品.pdf";
  const io = {
    realpathSync: (file) => file.replace("RUNNER~1", "runneradmin"),
    lstatSync: () => ({ isSymbolicLink: () => false }),
  };
  assert.equal(
    trustedPathWithin(aliasRoot, canonicalFile, io, path.win32),
    canonicalFile,
  );
  assert.equal(
    trustedPathWithin(canonicalRoot, aliasFile, io, path.win32),
    canonicalFile,
  );
  assert.throws(
    () =>
      trustedPathWithin(canonicalRoot, "C:\\other\\作品.pdf", io, path.win32),
    /PATH/,
  );
});

test("解決先がworkspace内でも元のパスにシンボリックリンクがあれば拒否する", () => {
  const root = "/work";
  const io = {
    realpathSync: (file) => file.replace("/link", "/exports"),
    lstatSync: (file) => ({ isSymbolicLink: () => file === "/work/link" }),
  };
  assert.throws(
    () => trustedPathWithin(root, "/work/link/作品.pdf", io, path.posix),
    /symlink/,
  );
  assert.equal(
    trustedPathWithin(root, "/work/exports/作品.pdf", io, path.posix),
    "/work/exports/作品.pdf",
  );
});
test(
  "実Windowsの8.3別名と通常パスを同じ物理作品として扱う",
  { skip: process.platform !== "win32" },
  (t) => {
    const root = fs.mkdtempSync(
        path.join(os.tmpdir(), "novel-native-alias-test-"),
      ),
      file = path.join(root, "fixture.txt");
    fs.writeFileSync(file, "synthetic fixture");
    try {
      const short = execFileSync(
        "powershell.exe",
        [
          "-NoProfile",
          "-File",
          path.resolve("tests/fixtures/windows-short-path.ps1"),
          "-LiteralDirectory",
          root,
        ],
        { encoding: "utf8", windowsHide: true },
      ).trim();
      if (short === root) {
        t.skip("このvolumeは8.3別名を生成しません");
        return;
      }
      assert.equal(
        trustedPathWithin(short, file),
        fs.realpathSync.native(file),
      );
      assert.throws(
        () =>
          trustedPathWithin(
            root,
            path.join(os.tmpdir(), "outside-fixture.txt"),
          ),
        /ENOENT|PATH/,
      );
    } finally {
      if (
        path.dirname(root) !== path.resolve(os.tmpdir()) ||
        !path.basename(root).startsWith("novel-native-alias-test-")
      )
        throw Error("Unexpected cleanup");
      fs.rmSync(root, { recursive: true, force: true });
    }
  },
);
