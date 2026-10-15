import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";

// Inspect payloads without running the installer. Keep extracted evidence.
const root = path.resolve(process.argv[2] || "release");
const sevenZip = path.resolve(process.argv[3] || "");
const version = JSON.parse(fs.readFileSync("package.json", "utf8")).version;
if (!fs.statSync(sevenZip).isFile()) throw new Error("Supply the 7za executable");
const stage = path.join(root, "win-unpacked");
const evidence = fs.mkdtempSync(path.join(root, "payload-check-"));
const sha = async (file) => {
  const digest = createHash("sha256");
  for await (const chunk of fs.createReadStream(file)) digest.update(chunk);
  return digest.digest("hex");
};
const files = (dir) => fs.readdirSync(dir, { recursive: true })
  .filter((file) => fs.statSync(path.join(dir, file)).isFile())
  .map((file) => file.replaceAll("\\", "/")).sort();
const expected = new Map();
for (const file of files(stage)) expected.set(file, await sha(path.join(stage, file)));
const checks = {};
for (const [kind, suffix] of [["zip", ".zip"], ["installer", "-Setup.exe"]]) {
  const artifact = `Novel-IDE-${version}-windows-x64${suffix}`;
  const target = path.join(evidence, kind);
  const extraction = spawnSync(sevenZip, ["x", "-y", `-o${target}`, path.join(root, artifact)], {
    encoding: "utf8", windowsHide: true, maxBuffer: 4 * 1024 * 1024,
  });
  fs.writeFileSync(path.join(evidence, `${kind}-extraction.txt`),
    (extraction.stdout || "") + (extraction.stderr || ""));
  if (extraction.status !== 0) throw new Error(`${kind}: extraction failed (${extraction.status})`);
  const actual = files(target);
  for (const file of actual) {
    if (!expected.has(file) || expected.get(file) !== await sha(path.join(target, file)))
      throw new Error(`${kind}: unexpected or different payload ${file}`);
  }
  const present = new Set(actual);
  const missing = [...expected.keys()].filter((file) => !present.has(file));
  if (missing.some((file) => kind !== "zip" || file !== "resources/elevate.exe"))
    throw new Error(`${kind}: missing payload ${missing.join(", ")}`);
  checks[kind] = {
    artifact, artifact_bytes: fs.statSync(path.join(root, artifact)).size,
    artifact_sha256: await sha(path.join(root, artifact)),
    payload_files: actual.length, all_payload_sha256_match_stage: true,
    absent_stage_helpers: missing,
  };
}
const report = {
  version, checked_at: new Date().toISOString(), evidence_directory: evidence,
  checks, limits: ["Unsigned app; installer install/uninstall lifecycle not exercised"],
};
fs.writeFileSync(path.join(root, "distribution-checks.json"), JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify(report, null, 2));
