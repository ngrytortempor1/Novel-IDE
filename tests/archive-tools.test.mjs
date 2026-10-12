import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import extract from "@electron-internal/extract-zip";

function fixture(t, kind) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "novel-zip-boundary-"));
  t.after(() =>
    fs.promises.rm(root, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 50,
    }),
  );
  const dir = path.join(root, "destination"),
    outside = path.join(root, "outside");
  fs.mkdirSync(dir);
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, "sentinel.txt"), "KEEP");
  const archive = path.join(root, "fixture.zip");
  execFileSync(
    process.env.PYTHON || "python",
    [
      "-c",
      `
import sys, zipfile, stat
with zipfile.ZipFile(sys.argv[1], 'w', zipfile.ZIP_DEFLATED) as z:
    kind=sys.argv[2]
    if kind=='safe': z.writestr('日本語 空白/本文.md', '日本語の本文。\\n')
    elif kind=='traversal': z.writestr('../outside/sentinel.txt', 'OVERWRITE')
    else:
        if kind=='symlink':
            link=zipfile.ZipInfo('bridge'); link.create_system=3
            link.external_attr=(stat.S_IFLNK | 0o777) << 16
            z.writestr(link, '../outside')
        z.writestr('bridge/sentinel.txt', 'OVERWRITE')
`,
      archive,
      kind,
    ],
    { windowsHide: true },
  );
  return { root, dir, outside, archive };
}

test("ZIP tools: extract Japanese paths and text", async (t) => {
  const { dir, archive } = fixture(t, "safe");
  await extract(archive, { dir });
  assert.equal(
    fs.readFileSync(path.join(dir, "日本語 空白/本文.md"), "utf8"),
    "日本語の本文。\n",
  );
});

for (const kind of ["traversal", "symlink", "existing-link"]) {
  test(`ZIP tools: reject ${kind} without overwriting outside the destination`, async (t) => {
    const { dir, outside, archive } = fixture(t, kind);
    if (kind === "existing-link")
      fs.symlinkSync(
        outside,
        path.join(dir, "bridge"),
        process.platform === "win32" ? "junction" : "dir",
      );
    await assert.rejects(extract(archive, { dir }));
    assert.equal(
      fs.readFileSync(path.join(outside, "sentinel.txt"), "utf8"),
      "KEEP",
    );
  });
}
