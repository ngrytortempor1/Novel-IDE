import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { download } from "./prepare-tools.mjs";

// The legacy Windows resource editor bundle used by electron-builder contains
// macOS symlinks. They are unnecessary on Windows and require extra privileges.
const digest =
  "cdaec7154dda7cc31f88d886e2489379a0625a737d610b5ae7f62a12f16743a4";
const url =
  "https://github.com/electron-userland/electron-builder-binaries/releases/download/winCodeSign-2.6.0/winCodeSign-2.6.0.7z";
const sha = (file) =>
  createHash("sha256").update(fs.readFileSync(file)).digest("hex");

export async function prepareWindowsBuilder() {
  if (process.platform !== "win32") return;
  const cache = path.resolve(
    process.env.ELECTRON_BUILDER_CACHE || ".tool-cache/electron-builder",
  );
  process.env.ELECTRON_BUILDER_CACHE = cache;
  fs.mkdirSync(cache, { recursive: true });
  const archive = path.join(cache, "winCodeSign-2.6.0.7z");
  if (!fs.existsSync(archive) || sha(archive) !== digest) {
    await download(url, archive);
  }
  if (sha(archive) !== digest) throw new Error("SHA-256 mismatch: winCodeSign");
  const destination = path.join(cache, "winCodeSign/winCodeSign-2.6.0");
  fs.mkdirSync(destination, { recursive: true });
  const require = createRequire(import.meta.url);
  const { getPath7za } = require("app-builder-lib/out/toolsets/7zip.js");
  const sevenZip = await getPath7za();
  execFileSync(
    sevenZip,
    ["x", "-y", "-bd", "-xr!darwin", "-xr!linux", `-o${destination}`, archive],
    { windowsHide: true, stdio: "pipe" },
  );
  for (const file of [
    "rcedit-x64.exe",
    "rcedit-ia32.exe",
    "windows-10/x64/signtool.exe",
  ]) {
    if (!fs.existsSync(path.join(destination, file)))
      throw new Error(`Missing Windows builder tool: ${file}`);
  }
}
