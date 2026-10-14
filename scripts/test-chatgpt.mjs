import { build } from "esbuild";
import { readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
for (const file of readdirSync("vendor/siwc-local/src").filter((file) =>
  file.endsWith(".ts"),
)) {
  await build({
    entryPoints: [`vendor/siwc-local/src/${file}`],
    outfile: `vendor/siwc-local/dist/${file.replace(/\.ts$/, ".js")}`,
    platform: "node",
    format: "esm",
    bundle: false,
    target: "node22",
  });
}
const result = spawnSync(
  process.execPath,
  [
    "--test",
    ...readdirSync("vendor/siwc-local/test")
      .filter((file) => file.endsWith(".test.mjs"))
      .map((file) => `vendor/siwc-local/test/${file}`),
    "tests/chatgpt-auth.test.mjs",
    "tests/chatgpt-bridge.test.mjs",
  ],
  { stdio: "inherit" },
);
process.exitCode = result.status ?? 1;
