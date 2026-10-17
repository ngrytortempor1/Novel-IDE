import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  AppUpdater,
  newerVersion,
  releaseRepository,
} from "../dist/updater.mjs";
const bytes = Buffer.from("verified installer fixture");
const digest = "sha256:" + createHash("sha256").update(bytes).digest("hex");
const url = `https://github.com/${releaseRepository}/releases/download/v1.3.0/Novel-IDE-1.3.0-windows-x64-Setup.exe`;
const release = (asset = {}) => ({
  tag_name: "v1.3.0",
  html_url: `https://github.com/${releaseRepository}/releases/tag/v1.3.0`,
  body: "更新内容",
  draft: false,
  prerelease: false,
  assets: [
    {
      name: "Novel-IDE-1.3.0-windows-x64-Setup.exe",
      size: bytes.length,
      digest,
      browser_download_url: url,
      ...asset,
    },
  ],
});
test("semver比較で同じ版・ダウングレード・pre-releaseを更新として扱わない", () => {
  assert.equal(newerVersion("v1.10.0", "1.2.0"), true);
  assert.equal(newerVersion("v1.2.0", "1.2.0"), false);
  assert.equal(newerVersion("0.4.1", "1.2.0"), false);
  assert.throws(() => newerVersion("1.3.0-beta.1", "1.2.0"), /UPDATE/);
});
async function fixture(t, request) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "novel-updater-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  return {
    root,
    updater: new AppUpdater("1.2.0", root, "win32", "x64", request),
  };
}
test("検証付きダウンロードと実行直前の改ざん検出", async (t) => {
  const { root, updater } = await fixture(t, async (u) =>
    u.endsWith("/latest") ? Response.json(release()) : new Response(bytes),
  );
  assert.equal((await updater.check()).downloadable, true);
  assert.equal((await updater.download()).downloaded, true);
  const file = await updater.verifiedFile();
  assert.deepEqual(await fs.readFile(file), bytes);
  await fs.writeFile(file, Buffer.alloc(bytes.length, 65));
  await assert.rejects(updater.verifiedFile(), /変更/);
  assert.equal(
    (await fs.readdir(root)).some((x) => x.endsWith(".part")),
    false,
  );
});
test("SHA-256の不一致では成果物を残さない", async (t) => {
  const { root, updater } = await fixture(t, async (u) =>
    u.endsWith("/latest")
      ? Response.json(release({ digest: "sha256:" + "0".repeat(64) }))
      : new Response(bytes),
  );
  await updater.check();
  await assert.rejects(updater.download(), /SHA-256/);
  assert.deepEqual(await fs.readdir(root), []);
});

test("I16: 再取得失敗と保存先消失の後は検証済み表示を解除する", async (t) => {
  let corrupt = false;
  const { updater } = await fixture(t, async (address) =>
    address.endsWith("/latest")
      ? Response.json(release())
      : new Response(corrupt ? Buffer.alloc(bytes.length) : bytes),
  );
  await updater.check();
  await updater.download();
  const initial = await updater.verifiedFile();
  corrupt = true;
  await assert.rejects(updater.download(), /SHA-256/);
  assert.equal(updater.getStatus().downloaded, false);
  await assert.rejects(updater.verifiedFile(), /検証済み/);
  corrupt = false;
  await updater.download();
  const current = await updater.verifiedFile();
  await fs.unlink(current);
  await assert.rejects(updater.verifiedFile());
  assert.equal(updater.getStatus().downloaded, false);
  assert.deepEqual(await fs.readFile(initial), bytes);
});
test("配信先の転送でHTTP・別ホストを拒否する", async (t) => {
  const { updater } = await fixture(t, async (u) =>
    u.endsWith("/latest")
      ? Response.json(release())
      : new Response(null, {
          status: 302,
          headers: { location: "http://127.0.0.1/installer.exe" },
        }),
  );
  await updater.check();
  await assert.rejects(updater.download(), /配信先/);
});
test("digestなし・パス偽装・別リポジトリのassetは自動取得しない", async (t) => {
  for (const asset of [
    { digest: null },
    { name: "../windows-x64-Setup.exe" },
    {
      browser_download_url:
        "https://github.com/other/repo/releases/download/v1.3.0/Setup.exe",
    },
  ]) {
    const { updater } = await fixture(t, async () =>
      Response.json(release(asset)),
    );
    assert.equal((await updater.check()).downloadable, false);
  }
});
test("非公開リリース・ネットワークエラーを最新と誤表示しない", async (t) => {
  const { updater } = await fixture(
    t,
    async () => new Response(null, { status: 404 }),
  );
  await assert.rejects(updater.check(), /非公開/);
  assert.equal(updater.getStatus().latest, undefined);
});
test("非公開assetのAPI読取でだけ資格を送り、転送先には送らない", async (t) => {
  const requests = [];
  const assetUrl = `https://api.github.com/repos/${releaseRepository}/releases/assets/123`;
  const { updater } = await fixture(t, async (address, options) => {
    requests.push({ address, headers: options.headers });
    if (address.endsWith("/latest"))
      return Response.json(release({ url: assetUrl }));
    if (address === assetUrl)
      return new Response(null, {
        status: 302,
        headers: {
          location: "https://release-assets.githubusercontent.com/fixture",
        },
      });
    return new Response(bytes);
  });
  updater.setToken("fixture_only");
  await updater.check();
  await updater.download();
  assert.equal(requests[0].headers.Authorization, "Bearer fixture_only");
  assert.equal(requests[1].headers.Accept, "application/octet-stream");
  assert.equal(requests[2].headers.Authorization, undefined);
});
