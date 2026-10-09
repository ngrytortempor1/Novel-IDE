import os from "node:os";
import { build } from "esbuild";
import { build as viteBuild } from "vite";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
fs.mkdirSync("dist", { recursive: true });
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
  entryPoints: ["services/pi-host/host.ts"],
  bundle: true,
  platform: "node",
  format: "esm",
  packages: "external",
  outfile: "dist/pi-host.mjs",
  target: "node22",
});
fs.copyFileSync("dist/pi-host.mjs", "services/pi-host/host.mjs");
await build({entryPoints:["packages/plugin-sdk/src/index.ts"],bundle:true,platform:"node",format:"esm",outfile:"dist/plugin-sdk.mjs"});
await viteBuild();
const cargo = spawnSync(
  process.env.CARGO ||
    path.join(
      os.homedir(),
      ".cargo",
      "bin",
      process.platform === "win32" ? "cargo.exe" : "cargo",
    ),
  ["build", "--release"],
  { stdio: "inherit" },
);
if (cargo.status !== 0) process.exit(1);
