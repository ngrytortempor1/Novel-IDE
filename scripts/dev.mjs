import { spawn } from "node:child_process";
import { build } from "esbuild";
import { createServer } from "vite";
import electron from "electron";
for (const [source, out] of [
  ["main", "main.cjs"],
  ["preload", "preload.cjs"],
  ["plugin-host", "plugin-host.cjs"],
])
  await build({
    entryPoints: [`apps/desktop/src/${source}.ts`],
    bundle: true,
    platform: "node",
    format: "cjs",
    external: ["electron"],
    outfile: `dist/${out}`,
  });
await build({
  entryPoints: ["services/pi-host/host.ts"],
  bundle: true,
  platform: "node",
  format: "esm",
  packages: "external",
  outfile: "dist/pi-host.mjs",
});
const server = await createServer();
await server.listen();
const desktop = spawn(electron, ["."], {
  stdio: "inherit",
  env: { ...process.env, NOVEL_DEV_URL: "http://127.0.0.1:5173" },
});
desktop.on("exit", async () => {
  await server.close();
  process.exit();
});
