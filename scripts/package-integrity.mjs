import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";

function inventory(root) {
  const files = new Map();
  function visit(directory, prefix = "") {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const relative = prefix + entry.name;
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) visit(file, relative + "/");
      else if (entry.isFile()) {
        const hash = createHash("sha256");
        const descriptor = fs.openSync(file, "r");
        const buffer = Buffer.allocUnsafe(1024 * 1024);
        try {
          let read;
          while ((read = fs.readSync(descriptor, buffer)) > 0)
            hash.update(buffer.subarray(0, read));
        } finally {
          fs.closeSync(descriptor);
        }
        files.set(relative, hash.digest("hex"));
      } else {
        throw new Error(`Unsupported package resource: ${file}`);
      }
    }
  }
  visit(root);
  return files;
}

/** Verify copied resources, including additions and removals, against the build inputs. */
export function verifyBundledDirectory(source, packaged) {
  const expected = inventory(source);
  const actual = inventory(packaged);
  if (!expected.size) throw new Error(`Empty package resource source: ${source}`);
  const missing = [...expected.keys()].filter((name) => !actual.has(name)).sort();
  const extra = [...actual.keys()].filter((name) => !expected.has(name)).sort();
  const changed = [...expected.keys()]
    .filter((name) => actual.has(name) && actual.get(name) !== expected.get(name))
    .sort();
  if (missing.length || extra.length || changed.length)
    throw new Error(
      `Package resources differ: ${JSON.stringify({ source, missing, extra, changed })}`,
    );
  return Object.fromEntries([...actual].sort(([a], [b]) => a.localeCompare(b)));
}
