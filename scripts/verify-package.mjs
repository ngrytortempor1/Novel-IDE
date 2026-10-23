import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { extractFile } from "@electron/asar";
import { verifyTools } from "./verify-tools.mjs";
import { verifyBundledDirectory } from "./package-integrity.mjs";

const platform = process.argv[2];
if (!["linux", "win32"].includes(platform))
  throw new Error("Specify linux or win32");
const pkg = JSON.parse(fs.readFileSync("package.json"));
const root = path.resolve(
  process.env.NOVEL_PACKAGE_OUTPUT || "release",
  platform === "win32" ? "win-unpacked" : "linux-unpacked",
);
const archive = path.join(root, "resources/app.asar");
const sha = (value) => createHash("sha256").update(value).digest("hex");
const checks = {},
  hashes = {};
const ensure = (name, condition) => {
  checks[name] = !!condition;
  if (!condition) throw new Error(`Package check failed: ${name}`);
};
ensure(
  "version",
  JSON.parse(extractFile(archive, "package.json").toString()).version ===
    pkg.version,
);
for (const file of fs
  .readdirSync("dist", { recursive: true })
  .filter((file) => fs.statSync(path.join("dist", file)).isFile())
  .sort()) {
  const packaged = extractFile(archive, path.join("dist", file));
  hashes[file] = sha(packaged);
  ensure(
    `source:${file}`,
    hashes[file] === sha(fs.readFileSync(path.join("dist", file))),
  );
}
const core = platform === "win32" ? "novel-core.exe" : "novel-core";
const builtCore = path.join(
  "target",
  ...(platform === "win32" &&
  (process.env.NOVEL_CORE_TARGET || process.platform !== "win32")
    ? [process.env.NOVEL_CORE_TARGET || "x86_64-pc-windows-gnu"]
    : []),
  "release",
  core,
);
hashes.core = sha(fs.readFileSync(path.join(root, "resources/bin", core)));
ensure("source:core", hashes.core === sha(fs.readFileSync(builtCore)));
hashes.icon = sha(fs.readFileSync(path.join(root, "resources/icon.png")));
ensure("source:icon", hashes.icon === sha(fs.readFileSync("build/icon.png")));
for (const file of [
  "README-ja.md",
  "THIRD-PARTY-NOTICES.txt",
  "説明.md",
  "説明チェックシート.md",
  "docs/recovery.md",
  "docs/release-1.0.md",
  "docs/release-1.1.md",
  "提案.md",
  "提案01.md",
  "改善案.md",
  "docs/proposal01-implementation.md",
  `docs/release-${pkg.version}.md`,
  "Gomibako/Algorithm.md",
  "Gomibako/Report.md",
  "Gomibako/Strata.md",
  "Bridge.md",
  "EXmemory.md",
  "Bridge/README.md",
  "Bridge/selected/implementation.md",
  "docs/chatgpt-integration.md",
  "resources/licenses/siwc-local/LICENSE",
  "resources/licenses/siwc-local/UPSTREAM.md",
  "docs/pi-harness.md",
  "docs/product-readiness.md",
  "docs/reasoning-effort.md",
  "docs/ui-customization.md",
  "docs/ui-patterns.md",
  "docs/builtin-extensions.md",
  "docs/ui-extension-testing.md",
  "demo-workspace",
  "resources/tools/licenses/GPL-2.0.txt",
  "resources/tools/licenses/GPL-3.0.txt",
])
  ensure(`included:${file}`, fs.existsSync(path.join(root, file)));
for (const directory of ["plugins", "templates"]) {
  const resources = verifyBundledDirectory(
    directory,
    path.join(root, "resources", directory),
  );
  for (const [file, hash] of Object.entries(resources)) {
    hashes[`${directory}/${file}`] = hash;
    ensure(`source:${directory}/${file}`, true);
  }
}
const readme = fs.readFileSync(path.join(root, "README-ja.md"), "utf8");
for (const match of readme.matchAll(/\]\((?![a-z]+:|#)([^)]+)\)/gi)) {
  const file = match[1].split("#")[0];
  ensure(`readme-link:${file}`, fs.existsSync(path.resolve(root, file)));
}
if (platform === "win32") {
  const text = fs.readFileSync(path.join(root, "README-ja.txt"));
  ensure(
    "readme-utf8-bom",
    text.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf])),
  );
  ensure("readme-crlf", !/(?<!\r)\n/.test(text.toString("utf8")));
  ensure(
    "windows-core-pe",
    fs
      .readFileSync(path.join(root, "resources/bin", core))
      .subarray(0, 2)
      .toString() === "MZ",
  );
}
if (platform === process.platform) {
  verifyTools(path.join(root, "resources/tools"));
  ensure("bundled-tools:embedded-data", true);
  execFileSync(process.execPath, ["--test", "tests/converter-tools.test.mjs"], {
    stdio: "inherit",
    env: {
      ...process.env,
      NOVEL_TEST_TOOLS: path.join(root, "resources/tools"),
    },
  });
  checks["bundled-pandoc-without-host-data"] = true;
}
const report = {
  checked_at: new Date().toISOString(),
  version: pkg.version,
  platform,
  package_root: root,
  source_base_commit: execFileSync("git", ["rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim(),
  source_state:
    "Build contents verified against current dist and target outputs; source base alone does not identify uncommitted changes",
  package_lock_sha256: sha(fs.readFileSync("package-lock.json")),
  checks,
  hashes,
  limits:
    platform === "win32"
      ? [
          "This package-integrity check does not itself perform browser sign-in or real inference; those require separate evaluation reports",
          "Installer lifecycle is outside this local directory build",
          "Unsigned validation build",
        ]
      : ["Linux Xvfb checks do not establish other OS acceptance"],
};
fs.writeFileSync(
  `docs/quality/package-${platform}-${pkg.version}.json`,
  JSON.stringify(report, null, 2) + "\n",
);
console.log(
  JSON.stringify({
    platform,
    version: pkg.version,
    passed: Object.keys(checks).length,
  }),
);
