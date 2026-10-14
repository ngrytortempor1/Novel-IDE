import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";

const sha = (value) => createHash("sha256").update(value).digest("hex");
const notices = [];
const components = [];
function add(name, version, license, directory, fallback) {
  let files = fs
    .readdirSync(directory)
    .filter((name) =>
      /^(licen[cs]e|copying|copyright|notice)([._-]|$)/i.test(name),
    )
    .map((name) => ({ file: path.join(directory, name), label: name }));
  files = files.filter(({ file }) => fs.statSync(file).isFile());
  if (!files.length && fallback)
    files = [{ file: fallback, label: path.basename(fallback) }];
  if (!files.length) {
    const readme = fs
      .readdirSync(directory)
      .find((name) => /^readme(\.|$)/i.test(name));
    if (
      readme &&
      fs
        .readFileSync(path.join(directory, readme), "utf8")
        .includes("Permission is hereby granted")
    )
      files = [{ file: path.join(directory, readme), label: readme }];
  }
  const entry = { name, version, license: license || "UNKNOWN", texts: [] };
  notices.push(
    `\n${"=".repeat(72)}\n${name} ${version}\nDeclared license: ${entry.license}\n`,
  );
  for (const { file, label } of files) {
    const text = fs.readFileSync(file, "utf8");
    entry.texts.push({ file: label, sha256: sha(text) });
    // Keep the inventory hash of the original license file, but avoid mixed
    // CRLF/LF in the generated repository document on native Windows.
    notices.push(
      `\n--- ${label} ---\n${text.replace(/\r\n/g, "\n").replace(/[ \t]+$/gm, "")}\n`,
    );
  }
  if (!files.length)
    notices.push(
      "License text not present in installed package. Distribution review is pending.\n",
    );
  components.push(entry);
}
const lock = JSON.parse(fs.readFileSync("package-lock.json"));
add("Sign in with ChatGPT DevKit (local)", "0.1.0 (0a36fef)", "DevKit Noncommercial License v1.0", "vendor/siwc-local");
const awsLicense = Object.keys(lock.packages)
  .filter((p) => p.endsWith("/@aws-sdk/client-bedrock-runtime"))
  .map((p) => path.join(p, "LICENSE"))
  .find((p) => fs.existsSync(p));
const piLicense = "resources/licenses/Pi-1.1.0.txt";
const piLicenseDigest =
  "0457f5bcec3b3b211605dfb5d1a49042fd638f3686a410fe099c24a25af13c48";
if (
  fs.existsSync(piLicense) &&
  sha(fs.readFileSync(piLicense)) !== piLicenseDigest
)
  throw new Error("Pinned upstream Pi license SHA-256 mismatch");
for (const [directory, item] of Object.entries(lock.packages).sort(([a], [b]) =>
  a.localeCompare(b),
)) {
  if (
    !directory ||
    item.dev ||
    !fs.existsSync(path.join(directory, "package.json"))
  )
    continue;
  const pkg = JSON.parse(fs.readFileSync(path.join(directory, "package.json")));
  let fallback;
  // These packages share the Pi monorepo's existing upstream MIT notice.
  if (/^@mariozechner\/pi-/.test(pkg.name))
    fallback = "resources/licenses/Pi.txt";
  if (
    /^@earendil-works\/(pi-|chord$)/.test(pkg.name) &&
    pkg.version === "1.1.0"
  )
    fallback = piLicense;
  if (/^@aws-sdk\//.test(pkg.name)) fallback = awsLicense;
  if (/^@esbuild\//.test(pkg.name)) {
    const parent = "node_modules/esbuild/package.json";
    if (
      fs.existsSync(parent) &&
      JSON.parse(fs.readFileSync(parent)).version === pkg.version
    )
      fallback = "node_modules/esbuild/LICENSE.md";
  }
  add(
    `npm:${pkg.name}`,
    pkg.version,
    pkg.license,
    directory,
    fallback && fs.existsSync(fallback) ? fallback : undefined,
  );
}
const target =
  process.env.NOVEL_CORE_TARGET ||
  (process.platform === "win32"
    ? "x86_64-pc-windows-msvc"
    : "x86_64-unknown-linux-gnu");
const cargo = spawnSync(
  process.env.CARGO ||
    path.join(
      os.homedir(),
      ".cargo",
      "bin",
      process.platform === "win32" ? "cargo.exe" : "cargo",
    ),
  [
    "metadata",
    "--locked",
    "--offline",
    "--filter-platform",
    target,
    "--format-version=1",
  ],
  { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 },
);
if (cargo.status !== 0)
  throw new Error("Cargo license inventory could not be generated offline");
const metadata = JSON.parse(cargo.stdout);
const packages = new Map(metadata.packages.map((p) => [p.id, p]));
const graph = new Map(metadata.resolve.nodes.map((n) => [n.id, n]));
const visited = new Set(metadata.workspace_members);
const queue = [...visited];
while (queue.length) {
  const id = queue.shift();
  for (const dependency of graph.get(id)?.deps || []) {
    if (
      !dependency.dep_kinds.some((k) => k.kind !== "dev") ||
      visited.has(dependency.pkg)
    )
      continue;
    visited.add(dependency.pkg);
    queue.push(dependency.pkg);
  }
}
for (const id of [...visited].sort()) {
  if (metadata.workspace_members.includes(id)) continue;
  const pkg = packages.get(id);
  add(
    `cargo:${pkg.name}`,
    pkg.version,
    pkg.license,
    path.dirname(pkg.manifest_path),
  );
}
const electron = JSON.parse(
  fs.readFileSync("node_modules/electron/package.json"),
);
add(
  "Electron",
  electron.version,
  "MIT and Chromium third-party licenses",
  process.env.NOVEL_ELECTRON_DIST || "node_modules/electron/dist",
);
fs.mkdirSync("docs/quality", { recursive: true });
fs.writeFileSync(
  "docs/third-party-notices.txt",
  `Novel IDE - third-party notices\n\nInstalled production npm packages, normal/build Cargo dependencies (${target}), and Electron.\nOptional packages installed on another OS may add notices at packaging time.\nBundled converter/font licenses are in resources/tools/licenses.\nAn inventory is not a complete distribution/legal clearance.\n` +
    notices.join(""),
);
const report = {
  checked_at: new Date().toISOString(),
  cargo_target: target,
  package_lock_sha256: sha(fs.readFileSync("package-lock.json")),
  cargo_lock_sha256: sha(fs.readFileSync("Cargo.lock")),
  components,
  missing_license_text: components
    .filter((c) => !c.texts.length)
    .map((c) => ({ name: c.name, version: c.version, license: c.license })),
  release_gates: [
    "Review missing license texts",
    "Provide corresponding source for bundled GPL converter and its dependencies",
    "Confirm redistribution terms of bundled VC runtime",
    "Confirm product license and publisher information",
  ],
};
fs.writeFileSync(
  "docs/quality/third-party-inventory.json",
  JSON.stringify(report, null, 2) + "\n",
);
console.log(
  JSON.stringify({
    components: components.length,
    missing_license_text: report.missing_license_text,
  }),
);
if (process.argv.includes("--strict") && report.missing_license_text.length)
  process.exitCode = 1;
