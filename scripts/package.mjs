import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { build, Platform, Arch } from "electron-builder";
import { prepareTools } from "./prepare-tools.mjs";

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
const core = path.join(
  "target",
  ...(process.env.NOVEL_CORE_TARGET ? [process.env.NOVEL_CORE_TARGET] : []),
  "release",
  platform === "win32" ? "novel-core.exe" : "novel-core",
);
if (!fs.existsSync(core)) throw new Error(`Missing Core: ${core}`);
const tools =
  platform === "win32" ? await prepareTools("win32-x64") : "resources";
const targets =
  platform === "win32"
    ? Platform.WINDOWS.createTarget(
        process.argv.includes("--dir-only")
          ? ["dir"]
          : process.argv.includes("--installer") ? ["zip", "nsis"] : ["zip"],
        Arch.x64,
      )
    : Platform.LINUX.createTarget(["dir"], Arch.x64);
await build({
  targets,
  config: {
    electronDist:
      process.env.NOVEL_ELECTRON_DIST ||
      (platform === process.platform
        ? "node_modules/electron/dist"
        : undefined),
    extraResources: [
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
      signAndEditExecutable: false,
      artifactName: "Novel-IDE-${version}-windows-x64.${ext}",
    },
    nsis: {
      oneClick: false,
      perMachine: false,
      allowToChangeInstallationDirectory: true,
    },
    afterPack: async ({ appOutDir }) => {
      fs.cpSync("docs", path.join(appOutDir, "docs"), { recursive: true });
      fs.cpSync("demo-workspace", path.join(appOutDir, "demo-workspace"), {
        recursive: true,
      });
      fs.copyFileSync(
        platform === "win32" ? "docs/windows11.md" : "README.md",
        path.join(appOutDir, "README-ja.md"),
      );
    },
  },
});
