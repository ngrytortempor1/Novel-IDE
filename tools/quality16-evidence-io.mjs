import fs from 'node:fs';
import {randomUUID} from 'node:crypto';

// Windows readers/scanners can briefly deny replacement of an open file.
// Keep the previous complete record and retry only transient sharing errors.
export function writeJsonAtomic(destination, value, rename = fs.renameSync, wait = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)) {
  const pending = `${destination}.pending-${randomUUID()}`;
  fs.writeFileSync(pending, JSON.stringify(value, null, 2) + '\n');
  try {
    for (let attempt = 0; ; attempt++) {
      try { rename(pending, destination); return; }
      catch (error) {
        if (!['EPERM','EACCES','EBUSY'].includes(error.code) || attempt >= 9) throw error;
        wait(25 * (attempt + 1));
      }
    }
  } finally {
    try { if (fs.existsSync(pending)) fs.unlinkSync(pending); } catch { /* preserve the original failure */ }
  }
}
