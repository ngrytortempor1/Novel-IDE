import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { writeProviderKey } from "../dist/provider-key-store.mjs";

test("APIキーは暗号化後に置換し、暗号化・書込・同期・置換の失敗で保存済みのキーを失わない", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "novel-key-store-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, "provider.enc");
  const encrypted = Buffer.from([0, 10, 240, 255]);
  fs.writeFileSync(file, "previous-ciphertext");
  for (const fault of ["encrypt", "writeFileSync", "fsyncSync", "renameSync"]) {
    const io = fault === "encrypt" ? fs : { ...fs, [fault]() { throw Error("fixture failure"); } };
    assert.throws(() => writeProviderKey(file, "synthetic-key", () => {
      if (fault === "encrypt") throw Error("fixture failure");
      return encrypted;
    }, io));
    assert.equal(fs.readFileSync(file, "utf8"), "previous-ciphertext");
    assert.deepEqual(fs.readdirSync(root), ["provider.enc"]);
  }
  writeProviderKey(file, "synthetic-key", (value) => {
    assert.equal(value, "synthetic-key");
    return encrypted;
  });
  assert.deepEqual(fs.readFileSync(file), encrypted);
  assert.deepEqual(fs.readdirSync(root), ["provider.enc"]);
  if (process.platform !== "win32") assert.equal(fs.statSync(file).mode & 0o777, 0o600);
});
