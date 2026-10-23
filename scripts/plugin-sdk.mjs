import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { manifestSchema, bridgeOutputSchema, isUIPlugin } from "../dist/plugin-sdk.mjs";
const dir = path.resolve(process.argv[2] || "plugins/novel.timeline");
try {
  const m = manifestSchema.parse(
    JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8")),
  );
  const declarative = isUIPlugin(m);
  if (process.argv.includes("--test") && !declarative) {
    const bridge = m.api_version.startsWith("1.1.");
    const result = spawnSync(
      process.execPath,
      [
        fileURLToPath(new URL("../dist/plugin-host.cjs", import.meta.url)),
        path.join(dir, m.entry),
        ...(bridge ? ["--input"] : []),
      ],
      {
        timeout: 3000,
        encoding: "utf8",
        maxBuffer: 120000,
        ...(bridge
          ? {
              input: JSON.stringify({
                api_version: "1.1.0",
                bridge_version: "1.1",
                run_id: randomUUID(),
                round: 0,
                operation_ids: Array.from({ length: 32 }, () => randomUUID()),
                settings: Object.fromEntries(
                  Object.entries(m.settings?.properties || {}).map(
                    ([key, spec]) => [key, spec.default],
                  ),
                ),
                scope: {
                  grant_id: randomUUID(),
                  scope_fingerprint: "0".repeat(64),
                  node_ids: [],
                  missing_node_ids: [],
                  domains: [],
                  disclosure: {},
                  structure_revision: "0".repeat(64),
                  available: [],
                },
                invocation: null,
                cursor: null,
                receipts: [],
                budget: {
                  rounds_remaining: 1,
                  requests_remaining: 0,
                  receipt_bytes: 0,
                },
              }),
            }
          : {}),
      },
    );
    if (result.status !== 0) throw new Error("WASM sandbox test failed");
    const response = JSON.parse(result.stdout);
    if (bridge) bridgeOutputSchema.parse(response.value);
  }
  console.log(
    JSON.stringify({
      valid: true,
      plugin_id: m.plugin_id,
      api_version: m.api_version,
      runtime: m.runtime,
      ...(declarative ? { ui_profile_count: m.ui_profiles.length } : {}),
      ...(process.argv.includes("--test")
        ? {
            ...(declarative
              ? { declaration_only: true }
              : { sandbox_only: true }),
            native_requests_executed: false,
          }
        : {}),
    }),
  );
} catch (e) {
  console.error("Plugin validation failed:", e.message);
  process.exit(1);
}
