import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { z } from "zod";

export const releaseRepository = "ngrytortempor1/Dovel-IDE";
const apiUrl = `https://api.github.com/repos/${releaseRepository}/releases/latest`;
const maxDownload = 1024 * 1024 * 1024;
const assetSchema = z.object({
  name: z.string().max(200),
  size: z.number().int().positive().max(maxDownload),
  browser_download_url: z.string().url(),
  url: z.string().url().optional(),
  digest: z.string().nullable().optional(),
});
const releaseSchema = z.object({
  tag_name: z.string().max(64),
  html_url: z.string().url(),
  body: z.string().max(200_000).nullable(),
  draft: z.boolean(),
  prerelease: z.boolean(),
  assets: z.array(assetSchema).max(100),
});
export type UpdateStatus = {
  current: string;
  latest?: string;
  available: boolean;
  notes?: string;
  releaseUrl: string;
  downloadable: boolean;
  reason?: string;
  downloaded?: boolean;
};
function version(value: string): number[] {
  const match = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(value);
  if (!match) throw new Error("UPDATE: 正式版のバージョン形式が無効です");
  return match.slice(1).map(Number);
}
export function newerVersion(candidate: string, current: string): boolean {
  const a = version(candidate),
    b = version(current);
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}
function validAssetUrl(value: string): boolean {
  const u = new URL(value);
  return (
    u.protocol === "https:" &&
    u.hostname === "github.com" &&
    !u.username &&
    !u.password &&
    u.pathname.startsWith(`/${releaseRepository}/releases/download/`)
  );
}
function validRedirect(value: string): boolean {
  const u = new URL(value);
  return (
    u.protocol === "https:" &&
    !u.username &&
    !u.password &&
    [
      "github.com",
      "api.github.com",
      "release-assets.githubusercontent.com",
      "objects.githubusercontent.com",
    ].includes(u.hostname)
  );
}

// Main owns the release/asset identity. Renderer requests cannot supply paths or executables.
export class AppUpdater {
  private status: UpdateStatus;
  private asset?: z.infer<typeof assetSchema>;
  private downloadedPath?: string;
  private busy = false;
  private token = "";
  setToken(token: string): void {
    this.token = token;
  }
  constructor(
    private current: string,
    private directory: string,
    private platform = process.platform,
    private arch = process.arch,
    private request: typeof fetch = fetch,
  ) {
    this.status = {
      current,
      available: false,
      downloadable: false,
      releaseUrl: `https://github.com/${releaseRepository}/releases`,
    };
  }
  getStatus(): UpdateStatus {
    return { ...this.status };
  }
  private async response(url: string, signal: AbortSignal): Promise<Response> {
    for (let redirects = 0; redirects <= 5; redirects++) {
      const response = await this.request(url, {
        signal,
        redirect: "manual",
        headers: {
          Accept: new URL(url).pathname.startsWith(
            `/repos/${releaseRepository}/releases/assets/`,
          )
            ? "application/octet-stream"
            : "application/vnd.github+json",
          "User-Agent": "Dovel-IDE-updater",
          "X-GitHub-Api-Version": "2022-11-28",
          ...(this.token && new URL(url).hostname === "api.github.com"
            ? { Authorization: `Bearer ${this.token}` }
            : {}),
        },
      });
      if (![301, 302, 303, 307, 308].includes(response.status)) return response;
      const location = response.headers.get("location");
      await response.body?.cancel();
      if (!location) throw new Error("UPDATE: 更新URLの転送が無効です");
      const next = new URL(location, url).href;
      if (!validRedirect(next))
        throw new Error("UPDATE: 許可されていない更新配信先です");
      url = next;
    }
    throw new Error("UPDATE: 更新URLの転送回数を超えました");
  }
  async check(): Promise<UpdateStatus> {
    if (this.busy) throw new Error("BUSY: 更新処理中です");
    this.busy = true;
    try {
      const response = await this.response(apiUrl, AbortSignal.timeout(20_000));
      if (response.status === 404)
        throw new Error(
          "UPDATE: リリースが未公開、またはリポジトリが非公開です。GitHubで確認してください",
        );
      if (!response.ok)
        throw new Error(
          `UPDATE: 更新情報を取得できません（HTTP ${response.status}）`,
        );
      const reader = response.body?.getReader();
      if (!reader) throw new Error("UPDATE: 更新情報が空です");
      const chunks: Uint8Array[] = [];
      let size = 0;
      try {
        for (;;) {
          const result = await reader.read();
          if (result.done) break;
          size += result.value.length;
          if (size > 512 * 1024)
            throw new Error("UPDATE: 更新情報の容量上限です");
          chunks.push(result.value);
        }
      } finally {
        await reader.cancel();
      }
      const release = releaseSchema.parse(
        JSON.parse(Buffer.concat(chunks).toString("utf8")),
      );
      if (release.draft || release.prerelease)
        throw new Error("UPDATE: 正式版の更新情報ではありません");
      const releaseUrl = new URL(release.html_url);
      if (
        releaseUrl.origin !== "https://github.com" ||
        !releaseUrl.pathname.startsWith(`/${releaseRepository}/releases/tag/`)
      )
        throw new Error("UPDATE: リリースページが無効です");
      const available = newerVersion(release.tag_name, this.current);
      const suffix =
        this.platform === "win32"
          ? /windows-x64-Setup\.exe$/i
          : this.platform === "darwin"
            ? /\.dmg$/i
            : /linux-x64\.tar\.gz$/i;
      this.asset =
        this.arch === "x64" && available
          ? release.assets.find(
              (a) =>
                suffix.test(a.name) &&
                /^[\w. -]+$/.test(a.name) &&
                validAssetUrl(a.browser_download_url) &&
                /^sha256:[a-f0-9]{64}$/i.test(a.digest || ""),
            )
          : undefined;
      this.downloadedPath = undefined;
      this.status = {
        current: this.current,
        latest: release.tag_name.replace(/^v/, ""),
        available,
        notes: release.body || "",
        releaseUrl: releaseUrl.href,
        downloadable: !!this.asset,
        reason:
          available && !this.asset
            ? "この環境用のSHA-256付き配布物がありません。リリースページから確認してください。"
            : undefined,
      };
      return this.getStatus();
    } finally {
      this.busy = false;
    }
  }
  async download(): Promise<UpdateStatus> {
    if (this.busy) throw new Error("BUSY: 更新処理中です");
    if (!this.asset) throw new Error("UPDATE: 先に更新を確認してください");
    this.busy = true;
    // Do not leave a preceding successful download displayed after a failed retry.
    this.downloadedPath = undefined;
    this.status.downloaded = false;
    const temporary = path.join(this.directory, `${randomUUID()}.part`);
    try {
      await fs.mkdir(this.directory, { recursive: true });
      const response = await this.response(
        this.token &&
          this.asset.url &&
          this.asset.url.startsWith(
            `https://api.github.com/repos/${releaseRepository}/releases/assets/`,
          ) &&
          /^\d+$/.test(new URL(this.asset.url).pathname.split("/").at(-1) || "")
          ? this.asset.url
          : this.asset.browser_download_url,
        AbortSignal.timeout(300_000),
      );
      if (!response.ok || !response.body)
        throw new Error("UPDATE: 更新ファイルを取得できません");
      const file = await fs.open(temporary, "wx", 0o600);
      const hash = createHash("sha256");
      let size = 0;
      try {
        for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
          size += chunk.length;
          if (size > this.asset.size)
            throw new Error("UPDATE: 更新ファイルの容量が一致しません");
          hash.update(chunk);
          await file.writeFile(chunk);
        }
        if (
          size !== this.asset.size ||
          hash.digest("hex") !== this.asset.digest!.slice(7).toLowerCase()
        )
          throw new Error(
            "UPDATE: 更新ファイルのSHA-256または容量が一致しません",
          );
        await file.sync();
      } finally {
        await file.close();
      }
      const destination = path.join(
        this.directory,
        `${randomUUID()}-${this.asset.name}`,
      );
      await fs.rename(temporary, destination);
      this.downloadedPath = destination;
      this.status.downloaded = true;
      return this.getStatus();
    } finally {
      await fs.rm(temporary, { force: true }).catch(() => {});
      this.busy = false;
    }
  }
  async verifiedFile(): Promise<string> {
    if (!this.downloadedPath || !this.asset)
      throw new Error("UPDATE: 検証済み更新ファイルがありません");
    const savedPath = this.downloadedPath;
    let file: Awaited<ReturnType<typeof fs.open>> | undefined;
    try {
      file = await fs.open(savedPath, "r");
      const stat = await file.stat();
      if (stat.size !== this.asset.size)
        throw new Error("UPDATE: 更新ファイルが変更されています");
      const hash = createHash("sha256");
      for await (const chunk of file.createReadStream({ autoClose: false }))
        hash.update(chunk);
      if (hash.digest("hex") !== this.asset.digest!.slice(7).toLowerCase())
        throw new Error("UPDATE: 更新ファイルが変更されています");
      return savedPath;
    } catch (e) {
      this.downloadedPath = undefined;
      this.status.downloaded = false;
      throw e;
    } finally {
      await file?.close();
    }
  }
}
