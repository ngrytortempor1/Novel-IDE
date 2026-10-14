import fs from "node:fs";
import path from "node:path";
import https from "node:https";
import { createHash, randomUUID } from "node:crypto";
import { pipeline } from "node:stream/promises";
import { HttpsProxyAgent } from "https-proxy-agent";
import extract from "@electron-internal/extract-zip";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const manifest = JSON.parse(
  fs.readFileSync(path.join(root, "resources/toolchains.json")),
);
const sha = (file) =>
  createHash("sha256").update(fs.readFileSync(file)).digest("hex");
export async function download(address, target, redirects = 0) {
  if (redirects > 8 || new URL(address).protocol !== "https:")
    throw new Error("Unsafe download redirect");
  const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
  const response = await new Promise((resolve, reject) => {
    const request = https.get(
      address,
      {
        agent: proxy ? new HttpsProxyAgent(proxy) : undefined,
        headers: { "User-Agent": "Novel-IDE-build" },
      },
      resolve,
    );
    request.on("error", reject);
    request.setTimeout(120_000, () =>
      request.destroy(new Error("Tool download timeout")),
    );
  });
  if ([301, 302, 303, 307, 308].includes(response.statusCode)) {
    const next = new URL(response.headers.location, address).href;
    response.resume();
    return download(next, target, redirects + 1);
  }
  if (response.statusCode !== 200) {
    response.resume();
    throw new Error(`Tool download HTTP ${response.statusCode}`);
  }
  await pipeline(response, fs.createWriteStream(target));
}
export async function prepareTools(platform) {
  const tools = manifest[platform];
  if (!tools) throw new Error(`Toolchain not available: ${platform}`);
  const cache = path.join(root, ".tool-cache");
  const destination = path.join(root, "resources/platforms", platform);
  fs.mkdirSync(cache, { recursive: true });
  fs.mkdirSync(path.join(destination, "bin"), { recursive: true });
  fs.mkdirSync(path.join(destination, "licenses"), { recursive: true });
  for (const tool of tools) {
    const archive = path.join(
      cache,
      `${tool.name}-${tool.version}-${platform}.${tool.kind === "file" ? "exe" : "zip"}`,
    );
    if (!fs.existsSync(archive) || sha(archive) !== tool.sha256) {
      const pending = `${archive}.${randomUUID()}.tmp`;
      try {
        console.log(`Downloading ${tool.name} ${tool.version} (${platform})`);
        await download(tool.url, pending);
        if (sha(pending) !== tool.sha256)
          throw new Error(`SHA-256 mismatch: ${tool.name}`);
        // Windows cannot rename over an existing corrupt cached archive.
        fs.rmSync(archive, { force: true });
        fs.renameSync(pending, archive);
      } finally {
        fs.rmSync(pending, { force: true });
      }
    }
    if (tool.kind === "file") {
      const target = path.join(destination, tool.destination);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.copyFileSync(archive, target);
      continue;
    }
    const expanded = path.join(cache, `${tool.name}-${randomUUID()}`);
    try {
      await extract(archive, { dir: expanded });
      fs.copyFileSync(
        path.join(expanded, tool.entry),
        path.join(destination, "bin", `${tool.name}.exe`),
      );
      for (const [source, name] of Object.entries(tool.licenses || {})) {
        fs.copyFileSync(
          path.join(expanded, path.dirname(tool.entry), source),
          path.join(destination, "licenses", name),
        );
      }
    } finally {
      fs.rmSync(expanded, { recursive: true, force: true });
    }
  }
  fs.cpSync(
    path.join(root, "resources/fonts"),
    path.join(destination, "fonts"),
    { recursive: true },
  );
  fs.cpSync(
    path.join(root, "resources/licenses"),
    path.join(destination, "licenses"),
    { recursive: true },
  );
  return destination;
}
if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  await prepareTools(
    process.argv[2] ||
      (process.platform === "win32" ? "win32-x64" : "win32-x64"),
  );
}
