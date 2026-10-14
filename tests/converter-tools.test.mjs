import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";

const tools = path.resolve(
  process.env.NOVEL_TEST_TOOLS ||
    (process.platform === "win32"
      ? "resources/platforms/win32-x64"
      : "resources"),
);
const pandoc = path.join(
  tools,
  "bin",
  process.platform === "win32" ? "pandoc.exe" : "pandoc",
);

test("Bundled Pandoc converts Japanese without host data files", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "novel-pandoc-"));
  try {
    const data = path.join(root, "empty-data");
    fs.mkdirSync(data);
    const input = "# 第一章\n\n　日本語の本文。\n\n脚注[^1]\n\n[^1]: 注釈。\n";
    for (const format of ["json", "html", "docx", "epub"]) {
      const file = path.join(root, `output.${format}`);
      const result = spawnSync(
        pandoc,
        ["--data-dir", data, "-f", "markdown", "-t", format, "-o", file],
        {
          input,
          encoding: "utf8",
          cwd: root,
          windowsHide: true,
          env: { ...process.env, HOME: root, XDG_DATA_HOME: root },
        },
      );
      assert.equal(
        result.status,
        0,
        `${format}: ${result.error || result.stderr}`,
      );
      const bytes = fs.readFileSync(file);
      assert.ok(bytes.length > 0);
      if (format === "json" || format === "html")
        assert.match(bytes.toString("utf8"), /日本語/);
      else assert.equal(bytes.subarray(0, 2).toString(), "PK");
    }
    if (process.platform === "linux") {
      const manifest = JSON.parse(
        fs.readFileSync("resources/linux-pandoc.json", "utf8"),
      );
      assert.equal(
        createHash("sha256").update(fs.readFileSync(pandoc)).digest("hex"),
        manifest.binary_sha256,
      );
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
