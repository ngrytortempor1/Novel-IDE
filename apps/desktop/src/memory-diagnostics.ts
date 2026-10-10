import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { MemoryIncident } from "./memory-guard";

/** Numeric/process metadata only. Main validates renderer data before this call. */
export function writeMemoryDiagnostic(
  directory: string,
  incident: MemoryIncident,
): string {
  const text = JSON.stringify(incident, null, 2) + "\n";
  if (Buffer.byteLength(text) > 256 * 1024) throw new Error("LIMIT");
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const logs = fs
    .readdirSync(directory)
    .filter((name) => /^memory-\d+-[\da-f-]+\.json$/.test(name))
    .sort();
  // At most eight files including the next one; never remove unrelated files.
  for (const name of logs.slice(0, Math.max(0, logs.length - 7)))
    fs.unlinkSync(path.join(directory, name));
  const name = `memory-${incident.time}-${randomUUID()}.json`;
  const target = path.join(directory, name),
    temporary = target + ".tmp";
  try {
    const fd = fs.openSync(temporary, "wx", 0o600);
    try {
      fs.writeFileSync(fd, text);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(temporary, target);
  } finally {
    fs.rmSync(temporary, { force: true });
  }
  return name;
}

export function finishMemoryDiagnostic(
  directory: string,
  name: string,
  after: MemoryIncident["before"],
  actions: string[],
) {
  if (!/^memory-\d+-[\da-f-]+\.json$/.test(name)) throw new Error("PATH");
  const target = path.join(directory, name),
    temporary = target + ".tmp";
  if (fs.statSync(target).size > 256 * 1024) throw new Error("LIMIT");
  const before = JSON.parse(fs.readFileSync(target, "utf8"));
  const text = JSON.stringify({ ...before, after, actions }, null, 2) + "\n";
  if (Buffer.byteLength(text) > 256 * 1024) throw new Error("LIMIT");
  try {
    const fd = fs.openSync(temporary, "wx", 0o600);
    try {
      fs.writeFileSync(fd, text);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(temporary, target);
  } finally {
    fs.rmSync(temporary, { force: true });
  }
}
