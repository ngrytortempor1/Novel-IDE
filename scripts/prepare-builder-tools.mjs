import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";

// Upstream app-builder/pkg/download/tool.go pins this same SHA-512.
// Windows does not need the Darwin symlinks in the shared tool archive.
const version = "2.6.0";
const checksum =
  "6LQI2d9BPC3Xs0ZoTQe1o3tPiA28c7+PY69Q9i/pD8lY45psMtHuLwv3vRckiVr3Zx1cbNyLlBR8STwCdcHwtA==";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export function prepareBuilderTools() {
  if (process.platform !== "win32") return;
  const builder = JSON.parse(
    fs.readFileSync(
      path.join(root, "node_modules/app-builder-lib/package.json"),
    ),
  );
  if (builder.version !== "26.0.12")
    throw new Error(
      "Review the Windows builder tool pin when upgrading electron-builder",
    );
  const cache = path.resolve(
    process.env.ELECTRON_BUILDER_CACHE ||
      path.join(root, ".tool-cache/electron-builder"),
  );
  process.env.ELECTRON_BUILDER_CACHE = cache;
  const directory = path.join(cache, "winCodeSign", `winCodeSign-${version}`);
  if (
    fs.existsSync(path.join(directory, "rcedit-x64.exe")) &&
    fs.existsSync(path.join(directory, "windows-10/x64/signtool.exe"))
  )
    return directory;
  if (fs.existsSync(directory))
    throw new Error(
      "Incomplete Windows builder tool cache; use a fresh ELECTRON_BUILDER_CACHE directory",
    );
  const downloads = path.join(root, ".tool-cache/build-downloads");
  fs.mkdirSync(downloads, { recursive: true });
  const archive = path.join(downloads, `winCodeSign-${version}.7z`);
  if (!fs.existsSync(archive)) {
    execFileSync(
      path.join(root, "node_modules/app-builder-bin/win/x64/app-builder.exe"),
      [
        "download",
        "--url",
        `https://github.com/electron-userland/electron-builder-binaries/releases/download/winCodeSign-${version}/winCodeSign-${version}.7z`,
        "--output",
        archive,
        "--sha512",
        checksum,
      ],
      { windowsHide: true, timeout: 120_000 },
    );
  }
  if (
    createHash("sha512").update(fs.readFileSync(archive)).digest("base64") !==
    checksum
  )
    throw new Error("Windows builder tool SHA-512 mismatch");
  const parent = path.dirname(directory);
  fs.mkdirSync(parent, { recursive: true });
  const temporary = fs.mkdtempSync(path.join(parent, "windows-"));
  execFileSync(
    path.join(root, "node_modules/7zip-bin/win/x64/7za.exe"),
    ["x", archive, `-o${temporary}`, "-xr!darwin", "-xr!linux", "-y", "-bd"],
    { windowsHide: true, timeout: 30_000, maxBuffer: 8 * 1024 * 1024 },
  );
  for (const file of ["rcedit-x64.exe", "windows-10/x64/signtool.exe"]) {
    if (
      !fs
        .readFileSync(path.join(temporary, file))
        .subarray(0, 2)
        .equals(Buffer.from("MZ"))
    )
      throw new Error(`Invalid Windows builder tool: ${file}`);
  }
  fs.writeFileSync(
    path.join(temporary, "novel-preparation.json"),
    JSON.stringify(
      { version, checksum, excluded: ["darwin", "linux"] },
      null,
      2,
    ) + "\n",
  );
  fs.renameSync(temporary, directory);
  return directory;
}
