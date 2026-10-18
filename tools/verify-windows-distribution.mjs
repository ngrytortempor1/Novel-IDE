import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";

// Inspect payloads without running the installer. Streaming ZIP checks avoid
// holding a second complete application copy beside the installer payload.
const root = path.resolve(process.argv[2] || "release");
const sevenZip = path.resolve(process.argv[3] || "");
const version = JSON.parse(fs.readFileSync("package.json", "utf8")).version;
if (!fs.statSync(sevenZip).isFile()) throw new Error("Supply the 7za executable");
const stage = path.join(root, "win-unpacked");
const extraArguments = process.argv.slice(4);
if (extraArguments.some(arg => arg !== "--stream-zip" && !arg.startsWith("--reuse-extraction=")))
  throw new Error("Use --reuse-extraction=directory and/or --stream-zip");
const reuseArgument = extraArguments.find(arg => arg.startsWith("--reuse-extraction="));
const streamZip = extraArguments.includes("--stream-zip");
const evidence = reuseArgument
  ? path.resolve(reuseArgument.slice("--reuse-extraction=".length))
  : fs.mkdtempSync(path.join(root, "payload-check-"));
if (reuseArgument && (
  path.dirname(evidence) !== root ||
  !/^payload-check-[A-Za-z0-9]+$/.test(path.basename(evidence)) ||
  !fs.lstatSync(evidence).isDirectory() ||
  fs.lstatSync(evidence).isSymbolicLink() ||
  fs.realpathSync(evidence) !== path.join(fs.realpathSync(root), path.basename(evidence))
)) throw new Error("Resume directory must be an existing direct payload-check child of the distribution directory");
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
  if (kind === "zip" && streamZip) {
    const inspected = spawnSync("python", ["tools/zip-payload-hashes.py", path.join(root, artifact)], {
      encoding: "utf8", windowsHide: true, maxBuffer: 4 * 1024 * 1024,
      env: {...process.env, PYTHONUTF8:"1"},
    });
    if (inspected.status !== 0) throw new Error(`ZIP stream/CRC validation failed: ${inspected.stderr}`);
    const rows = JSON.parse(inspected.stdout);
    const present = new Set();
    for (const row of rows) {
      if (present.has(row.path) || expected.get(row.path) !== row.sha256)
        throw new Error(`ZIP stream payload mismatch: ${row.path}`);
      present.add(row.path);
    }
    const missing = [...expected.keys()].filter(file => !present.has(file));
    if (missing.some(file => file !== "resources/elevate.exe"))
      throw new Error(`ZIP stream payload missing: ${missing.join(", ")}`);
    fs.writeFileSync(path.join(evidence, "zip-stream-sha256.json"), JSON.stringify(rows, null, 2) + "\n");
    checks.zip = {
      artifact, artifact_bytes: fs.statSync(path.join(root, artifact)).size,
      artifact_sha256: await sha(path.join(root, artifact)), payload_files: rows.length,
      all_payload_sha256_match_stage: true, absent_stage_helpers: missing,
      inspection: "Every ZIP member streamed through Python zipfile CRC validation and SHA-256; no extracted copy required",
    };
    continue;
  }
  let target = path.join(evidence, kind === "installer" ? "installer-wrapper" : kind);
  const extraction = spawnSync(sevenZip, ["x", "-y", `-o${target}`, path.join(root, artifact)], {
    encoding: "utf8", windowsHide: true, maxBuffer: 4 * 1024 * 1024,
  });
  fs.writeFileSync(path.join(evidence, `${kind}-extraction.txt`),
    (extraction.stdout || "") + (extraction.stderr || ""));
  if (extraction.status !== 0) throw new Error(`${kind}: extraction failed (${extraction.status})`);
  let installerWrapper;
  if (kind === "installer") {
    const wrapperFiles = files(target);
    const applicationArchives = wrapperFiles.filter(file => /(?:^|\/)app-[^/]+\.7z$/.test(file));
    if (applicationArchives.length) {
      if (applicationArchives.length !== 1 || applicationArchives[0] !== "$PLUGINSDIR/app-64.7z")
        throw new Error("Installer must contain exactly one x64 application archive");
      const applicationArchive = path.join(target, applicationArchives[0]);
      installerWrapper = { application_archive: applicationArchives[0], application_archive_sha256: await sha(applicationArchive), files: [] };
      for (const file of wrapperFiles)
        installerWrapper.files.push({ path: file, sha256: await sha(path.join(target, file)) });
      target = path.join(evidence, "installer");
      const unpacked = spawnSync(sevenZip, ["x", "-y", `-o${target}`, applicationArchive], {
        encoding: "utf8", windowsHide: true, maxBuffer: 4 * 1024 * 1024,
      });
      fs.writeFileSync(path.join(evidence, "installer-application-extraction.txt"), (unpacked.stdout || "") + (unpacked.stderr || ""));
      if (unpacked.status !== 0) throw new Error(`Installer application extraction failed (${unpacked.status})`);
    }
  }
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
    ...(installerWrapper ? { installer_wrapper: installerWrapper } : {}),
  };
}
const report = {
  version, checked_at: new Date().toISOString(), evidence_directory: evidence,
  reused_extraction_directory: Boolean(reuseArgument),
  checks, limits: ["Unsigned app; installer install/uninstall lifecycle not exercised"],
};
fs.writeFileSync(path.join(root, "distribution-checks.json"), JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify(report, null, 2));
