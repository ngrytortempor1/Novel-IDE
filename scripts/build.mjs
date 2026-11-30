import os from "node:os";
import { build } from "esbuild";
import { build as viteBuild } from "vite";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { prepareTools } from "./prepare-tools.mjs";
import { verifyTools } from "./verify-tools.mjs";
import { prepareSpeech } from "./prepare-speech.mjs";
prepareSpeech();
if (
  process.platform === "win32" ||
  process.env.NOVEL_CORE_TARGET?.includes("windows")
)
  await prepareTools("win32-x64");
// Cross builds prepare Windows tools but cannot execute them on the Linux host.
if (
  !process.env.NOVEL_CORE_TARGET?.includes("windows") ||
  process.platform === "win32"
)
  verifyTools(
    process.platform === "win32"
      ? "resources/platforms/win32-x64"
      : "resources",
  );
fs.mkdirSync("dist", { recursive: true });
fs.cpSync("services/pi-host/agents", "dist/research-agents", { recursive: true });
await build({
  entryPoints: ["apps/desktop/src/hardware-calibration-worker.ts"],
  platform: "node",
  bundle: true,
  format: "esm",
  outfile: "dist/hardware-calibration-worker.mjs",
  target: "node22",
});
await build({
  entryPoints: ["apps/desktop/src/research-reader-worker.ts"],
  platform: "node",
  bundle: true,
  packages: "external",
  format: "cjs",
  outfile: "dist/research-reader-worker.cjs",
  target: "node24",
});
for (const [file, out] of [
  ["main", "main.cjs"],
  ["preload", "preload.cjs"],
  ["plugin-host", "plugin-host.cjs"],
])
  await build({
    entryPoints: [`apps/desktop/src/${file}.ts`],
    bundle: true,
    platform: "node",
    format: "cjs",
    external: ["electron"],
    outfile: `dist/${out}`,
    target: "node22",
  });
await build({
  entryPoints: ["apps/desktop/src/speech.ts"],
  platform: "node",
  bundle: true,
  packages: "external",
  format: "esm",
  outfile: "dist/native-speech.mjs",
  target: "node24",
});
await build({
  entryPoints: ["services/pi-host/host.ts"],
  bundle: true,
  platform: "node",
  format: "esm",
  packages: "external",
  outfile: "dist/pi-host.mjs",
  target: "node22",
});
fs.copyFileSync("dist/pi-host.mjs", "services/pi-host/host.mjs");
await build({
  entryPoints: ["services/pi-host/checkpoint.ts"],
  bundle: true,
  platform: "node",
  format: "esm",
  outfile: "dist/pi-checkpoint.mjs",
  target: "node22",
});
await build({
  entryPoints: ["packages/plugin-sdk/src/index.ts"],
  bundle: true,
  platform: "node",
  format: "esm",
  outfile: "dist/plugin-sdk.mjs",
});
await build({
  entryPoints: ["apps/desktop/src/path-security.ts"],
  bundle: true,
  platform: "node",
  format: "esm",
  outfile: "dist/path-security.mjs",
});
for (const name of [
  "errors",
  "resource-registry",
  "boundary-maintenance",
  "reclamation-metrics",
  "task-source-resources",
  "reading-policy",
  "memory-resume-protocol",
  "plugin-bridge",
  "admission-ledger",
  "text-cache",
  "hardware-profile",
  "hardware-calibration",
  "hardware-runtime",
  "speech-text",
  "evidence",
  "collection-index",
  "pending-rpc",
  "rpc-contract",
  "scene-planning",
  "markdown-scans",
  "text-metrics",
  "self-care",
  "memory-guard",
  "memory-diagnostics",
  "workbench-settings",
  "builtin-extensions",
  "ui-customization",
  "ui-composition",
  "ui-phases",
  "ui-themes",
  "writing-experience",
  "pi-harness",
  "reasoning-effort",
  "ai-connection-settings",
  "settings-autosave",
  "export-tools",
  "provider-key-store",
  "reasoning-model",
  "research-runtime",
  "library-intake",
  "research-network",
  "research-import",
  "library-contract",
  "fork-presets",
  "harness-registry",
  "dsh-credentials",
  "dsh-api-profiles",
  "crunch-engine",
  "x-autopost",
  "gdrive-sync",
  "chimera-enclosure",
  "local-api-server",
  "making-log",
  "making-store",
  "ime-layout",
  "auto-hierarchy",
  "document-headings",
  "japanese",
  "web-novel-export",
  "writing-dashboard",
  "updater",
  "chatgpt-auth",
  "chatgpt-connector",
  "chatgpt-bridge",
])
  await build({
    entryPoints: [`apps/desktop/src/${name}.ts`],
    bundle: true,
    platform: "node",
    format: "esm",
    outfile: `dist/${name}.mjs`,
  });
await build({
  entryPoints: ["services/pi-host/compaction.ts"],
  bundle: true,
  platform: "node",
  format: "esm",
  outfile: "dist/pi-compaction.mjs",
  target: "node22",
});
await build({
  entryPoints: ["apps/desktop/src/manuscript-preview.tsx"],
  bundle: true,
  platform: "node",
  format: "esm",
  packages: "external",
  outfile: "dist/manuscript-preview.mjs",
});
await viteBuild();
const cargo = spawnSync(
  process.env.CARGO ||
    path.join(
      os.homedir(),
      ".cargo",
      "bin",
      process.platform === "win32" ? "cargo.exe" : "cargo",
    ),
  [
    "build",
    "--release",
    ...(process.env.NOVEL_CORE_TARGET
      ? ["--target", process.env.NOVEL_CORE_TARGET]
      : []),
  ],
  { stdio: "inherit" },
);
if (cargo.status !== 0) process.exit(1);
