import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { manifestSchema } from "../dist/plugin-sdk.mjs";
const dir = path.resolve(process.argv[2] || "plugins/novel.timeline");
try {
  const m = manifestSchema.parse(
    JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8")),
  );
  if (process.argv.includes("--test")) {
    const result = spawnSync(
      process.execPath,
      ["dist/plugin-host.cjs", path.join(dir, m.entry)],
      { timeout: 3000, encoding: "utf8" },
    );
    if (result.status !== 0) throw new Error("WASM sandbox test failed");
    JSON.parse(result.stdout);
  }
  console.log(
    JSON.stringify({
      valid: true,
      plugin_id: m.plugin_id,
      api_version: m.api_version,
    }),
  );
} catch (e) {
  console.error("Plugin validation failed:", e.message);
  process.exit(1);
}
