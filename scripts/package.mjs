import fs from "node:fs";
import path from "node:path";
import { spawnSync, execFile } from "node:child_process";
import { promisify } from "node:util";
import { build, Platform, Arch } from "electron-builder";
import { prepareTools } from "./prepare-tools.mjs";
import { prepareWindowsBuilder } from "./prepare-windows-builder.mjs";
import { createRequire } from "node:module";

const platform = process.argv.includes("--win")
  ? "win32"
  : process.argv.includes("--linux")
    ? "linux"
    : process.platform;
if (!["linux", "win32"].includes(platform))
  throw new Error("Supported package targets: Windows x64, Linux x64");
if (
  platform === "win32" &&
  process.platform !== "win32" &&
  !process.env.NOVEL_CORE_TARGET?.includes("windows")
) {
  throw new Error(
    "Set NOVEL_CORE_TARGET=x86_64-pc-windows-gnu and install its Rust/linker toolchain for cross builds",
  );
}
const built = spawnSync(process.execPath, ["scripts/build.mjs"], {
  stdio: "inherit",
  env: process.env,
});
if (built.status !== 0) process.exit(built.status || 1);
const notices = spawnSync(
  process.execPath,
  ["scripts/third-party-notices.mjs"],
  { stdio: "inherit" },
);
if (notices.status !== 0) process.exit(notices.status || 1);
const core = path.join(
  "target",
  ...(process.env.NOVEL_CORE_TARGET ? [process.env.NOVEL_CORE_TARGET] : []),
  "release",
  platform === "win32" ? "novel-core.exe" : "novel-core",
);
if (!fs.existsSync(core)) throw new Error(`Missing Core: ${core}`);
const tools =
  platform === "win32" ? await prepareTools("win32-x64") : "resources";
if (platform === "win32") await prepareWindowsBuilder();
const targets =
  platform === "win32"
    ? Platform.WINDOWS.createTarget(
        process.argv.includes("--dir-only")
          ? ["dir"]
          : process.argv.includes("--zip-only")
            ? ["zip"]
            : process.argv.includes("--installer-only")
              ? ["nsis"]
              : ["zip", "nsis"],
        Arch.x64,
      )
    : Platform.LINUX.createTarget(["dir"], Arch.x64);
// The pinned builder already provides a static NSIS uninstaller reader for
// hosts that cannot execute the temporary PE32 generator. Use it on Linux;
// native Windows retains the normal generator/signing path.
let restoreWine;
if (platform === "win32" && process.platform === "linux") {
  const require = createRequire(import.meta.url);
  const wine = require("app-builder-lib/out/wine.js");
  const {
    UninstallerReader,
  } = require("app-builder-lib/out/targets/nsis/nsisUtil.js");
  const original = wine.execWine;
  wine.execWine = async (file, file64, args = [], options) => {
    // Some Linux hosts have a working 64-bit Wine runtime but cannot run
    // builder's default 32-bit resource editor. Use an explicitly configured
    // runtime only for the resource editor; retain the native Windows path.
    if (
      process.env.NOVEL_WINE64 &&
      file64 &&
      path.basename(file).startsWith("rcedit-")
    ) {
      const mapped = args.map((value, index) =>
        index === 0 || args[index - 1] === "--set-icon"
          ? "Z:" + path.resolve(value).replaceAll("/", "\\")
          : value,
      );
      return promisify(execFile)(
        process.env.NOVEL_WINE64,
        [file64, ...mapped],
        { ...options, timeout: 120_000, maxBuffer: 4 * 1024 * 1024 },
      );
    }
    if (
      path.basename(file).endsWith("-Setup.exe") &&
      file64 == null &&
      args.length === 0
    ) {
      return UninstallerReader.exec(
        file,
        path.join(path.dirname(file), "__uninstaller-nsis-novel-ide.exe"),
      );
    }
    return original(file, file64, args, options);
  };
  restoreWine = () => {
    wine.execWine = original;
  };
}
try {
  await build({
    targets,
    publish: "never",
    config: {
      ...(process.env.NOVEL_PACKAGE_OUTPUT
        ? {
            directories: {
              output: path.resolve(process.env.NOVEL_PACKAGE_OUTPUT),
            },
          }
        : {}),
      publish: [],
      copyright: "",
      electronDist:
        process.env.NOVEL_ELECTRON_DIST ||
        (platform === process.platform
          ? "node_modules/electron/dist"
          : undefined),
      extraResources: [
        {
          from: "vendor/siwc-local",
          to: "licenses/siwc-local",
          filter: ["LICENSE", "UPSTREAM.md", "THIRD_PARTY_NOTICES.md"],
        },
        { from: "build/icon.png", to: "icon.png" },
        {
          from: core,
          to: platform === "win32" ? "bin/novel-core.exe" : "bin/novel-core",
        },
        {
          from: tools,
          to: "tools",
          filter: ["bin/**", "fonts/**", "licenses/**", "runtime/**"],
        },
        { from: "templates", to: "templates" },
        { from: "plugins", to: "plugins" },
      ],
      win: {
        target: ["zip"],
        signAndEditExecutable: true,
        icon: "build/icon.ico",
        artifactName: "Novel-IDE-${version}-windows-x64.${ext}",
      },
      nsis: {
        installerIcon: "build/icon.ico",
        uninstallerIcon: "build/icon.ico",
        artifactName: "Novel-IDE-${version}-windows-x64-Setup.${ext}",
        oneClick: false,
        perMachine: false,
        allowElevation: false,
        allowToChangeInstallationDirectory: true,
        installerLanguages: ["ja_JP", "en_US"],
        language: "1041",
        menuCategory: "Novel IDE",
        createStartMenuShortcut: true,
        deleteAppDataOnUninstall: false,
        include: "build/installer.nsh",
      },
      afterPack: async ({ appOutDir }) => {
        fs.copyFileSync("HANDOFF.md", path.join(appOutDir, "HANDOFF.md"));
        fs.copyFileSync("説明.md", path.join(appOutDir, "説明.md"));
        fs.copyFileSync(
          "説明チェックシート.md",
          path.join(appOutDir, "説明チェックシート.md"),
        );
        fs.copyFileSync("提案.md", path.join(appOutDir, "提案.md"));
        fs.copyFileSync("提案01.md", path.join(appOutDir, "提案01.md"));
        fs.copyFileSync("改善案.md", path.join(appOutDir, "改善案.md"));
        fs.copyFileSync("Bridge.md", path.join(appOutDir, "Bridge.md"));
        fs.copyFileSync("EXmemory.md", path.join(appOutDir, "EXmemory.md"));
        fs.cpSync("Bridge", path.join(appOutDir, "Bridge"), {
          recursive: true,
        });
        fs.cpSync("Gomibako", path.join(appOutDir, "Gomibako"), {
          recursive: true,
        });
        fs.copyFileSync(
          "docs/third-party-notices.txt",
          path.join(appOutDir, "THIRD-PARTY-NOTICES.txt"),
        );
        fs.cpSync("docs", path.join(appOutDir, "docs"), { recursive: true });
        fs.cpSync("demo-workspace", path.join(appOutDir, "demo-workspace"), {
          recursive: true,
        });
        fs.copyFileSync(
          platform === "win32" ? "docs/windows11.md" : "README.md",
          path.join(appOutDir, "README-ja.md"),
        );
        if (platform === "win32") {
          const readme = fs
            .readFileSync("docs/windows11.md", "utf8")
            .replace(
              /\]\((?![a-z]+:|#)([^)]+)\)/gi,
              (_, target) => `](docs/${target.replace(/^docs\//, "")})`,
            );
          fs.writeFileSync(path.join(appOutDir, "README-ja.md"), readme);
          // BOM and CRLF make the Japanese guide readable in Windows Notepad.
          fs.writeFileSync(
            path.join(appOutDir, "README-ja.txt"),
            "\uFEFF" + readme.replace(/\r?\n/g, "\r\n"),
          );
        }
      },
    },
  });
} finally {
  restoreWine?.();
}
