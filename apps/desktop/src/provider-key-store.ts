import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";

/** Replace only after encryption and a complete durable temporary write succeed. */
export function writeProviderKey(
  file: string,
  key: string,
  encrypt: (value: string) => Buffer,
  io: typeof fs = fs,
) {
  const encrypted = encrypt(key);
  const temporary = path.join(path.dirname(file), `.provider-${randomUUID()}.tmp`);
  let descriptor: number | undefined;
  try {
    descriptor = io.openSync(temporary, "wx", 0o600);
    io.writeFileSync(descriptor, encrypted);
    io.fsyncSync(descriptor);
    io.closeSync(descriptor);
    descriptor = undefined;
    io.renameSync(temporary, file);
  } finally {
    if (descriptor !== undefined) io.closeSync(descriptor);
    io.rmSync(temporary, { force: true });
  }
}
