import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

// Exercise the bundled tools with no user data, from outside the source tree.
// A version check alone accepts distro Pandoc builds with missing system data.
export function verifyTools(directory) {
  const root = path.resolve(directory);
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "novel-tools-"));
  const data = path.join(temporary, "empty-data");
  fs.mkdirSync(data);
  const suffix = process.platform === "win32" ? ".exe" : "";
  const run = (name, args, input) =>
    execFileSync(path.join(root, "bin", name + suffix), args, {
      cwd: temporary,
      input,
      windowsHide: true,
      timeout: 15_000,
      maxBuffer: 4 * 1024 * 1024,
      env: { ...process.env, HOME: temporary, XDG_DATA_HOME: temporary },
    });
  try {
    const pandoc = run("pandoc", ["--version"]).toString();
    assert.match(pandoc, /^pandoc(?:\.exe)? 3\.1\.11\.1\r?\n/);
    const args = ["--data-dir", data];
    const ast = JSON.parse(
      run("pandoc", [...args, "-f", "markdown", "-t", "json"], "日本語。\n"),
    );
    assert.equal(ast.blocks[0].c[0].c, "日本語。");
    const reference = run("pandoc", [
      ...args,
      "--print-default-data-file",
      "reference.docx",
    ]);
    assert.equal(reference.subarray(0, 2).toString(), "PK");
    const html = run("pandoc", [...args, "-D", "html"]).toString();
    assert.match(html, /\$body\$/);
    const typst = run("typst", ["--version"]).toString();
    assert.match(typst, /^typst 0\.14\.0\b/);
    return {
      pandoc: pandoc.split(/\r?\n/)[0],
      typst: typst.trim(),
      embeddedData: true,
    };
  } finally {
    fs.rmSync(temporary, { recursive: true, force: true });
  }
}
