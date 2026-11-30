import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import http from "node:http";
import { createHash, randomBytes } from "node:crypto";
import type { GDriveSyncDirection } from "./crunch-engine";

export const GDRIVE_CREDENTIAL_REFS = [
  "GDRIVE_CLIENT_ID",
  "GDRIVE_CLIENT_SECRET",
  "GDRIVE_REFRESH_TOKEN",
  "GDRIVE_ACCESS_TOKEN",
] as const;

export const DEFAULT_MAX_SYNC_FILE_BYTES = 10 * 1024 * 1024; // 10 MiB

const ALLOWED_SYNC_EXTENSIONS = new Set([
  ".md",
  ".txt",
  ".toml",
  ".json",
  ".yaml",
  ".yml",
  ".csv",
  ".html",
  ".css",
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
]);

const IGNORED_BASENAMES = new Set([
  ".ds_store",
  "thumbs.db",
  "desktop.ini",
]);

export type DetectedDriveFolder = {
  path: string;
  label: string;
  kind: "drive_desktop" | "home_folder";
};

export type SyncFileEntry = {
  relPath: string;
  sha256: string;
  md5?: string;
  size: number;
  mtimeMs: number;
  remoteId?: string;
};

export type SyncManifest = {
  version: 1;
  lastSyncedAt: number;
  files: Record<
    string,
    {
      sha256: string;
      localMtimeMs: number;
      remoteMtimeMs: number;
      remoteId?: string;
    }
  >;
};

export type SyncActionKind =
  | "upload"
  | "download"
  | "conflict"
  | "delete_remote"
  | "skip";

export type SyncAction = {
  relPath: string;
  action: SyncActionKind;
  remoteId?: string;
};

export type GDriveSyncSummary = {
  ok: boolean;
  mode: "local_folder" | "google_api";
  targetPath: string;
  syncedAt: number;
  uploaded: number;
  downloaded: number;
  conflicts: number;
  deleted: number;
  skipped: number;
  filesTotal: number;
  details: string[];
  error?: string;
};

export function sanitizeFolderSegment(name: string): string {
  const cleaned = (name || "")
    .replace(/[\\/:*?"<>|]/g, "_")
    .replace(/[. ]+$/g, "")
    .trim();
  return cleaned || "Novel-Project";
}

export function detectGoogleDriveFolders(opts?: {
  extraRoots?: string[];
  homeDir?: string;
  platform?: string;
}): DetectedDriveFolder[] {
  const platform = opts?.platform || process.platform;
  const homeDir = opts?.homeDir || os.homedir();
  const seen = new Set<string>();
  const results: DetectedDriveFolder[] = [];

  const tryAdd = (
    dirPath: string,
    label: string,
    kind: DetectedDriveFolder["kind"],
  ) => {
    try {
      const resolved = path.resolve(dirPath);
      const key =
        platform === "win32" ? resolved.toLowerCase() : resolved;
      if (seen.has(key)) return;
      if (fs.existsSync(resolved) && fs.statSync(resolved).isDirectory()) {
        seen.add(key);
        results.push({ path: resolved, label, kind });
      }
    } catch {
      // Ignore unreadable or disconnected drives
    }
  };

  if (opts?.extraRoots) {
    for (const root of opts.extraRoots) {
      tryAdd(root, path.basename(root) || root, "drive_desktop");
    }
  }

  if (platform === "win32") {
    const letters = [
      "G",
      "D",
      "E",
      "F",
      "H",
      "I",
      "J",
      "K",
      "L",
      "M",
      "N",
      "O",
      "P",
      "Q",
      "R",
      "S",
      "T",
      "U",
      "V",
      "W",
      "X",
      "Y",
      "Z",
    ];
    for (const letter of letters) {
      const driveRoot = `${letter}:\\`;
      try {
        if (!fs.existsSync(driveRoot)) continue;
      } catch {
        continue;
      }
      for (const sub of ["マイドライブ", "My Drive", "共有ドライブ", "Shared drives"]) {
        tryAdd(
          path.join(driveRoot, sub),
          `Google Drive (${letter}:\\${sub})`,
          "drive_desktop",
        );
      }
    }
  }

  for (const sub of ["Google Drive", "Google ドライブ", "マイドライブ", "My Drive"]) {
    tryAdd(
      path.join(homeDir, sub),
      `ホームフォルダ (${sub})`,
      "home_folder",
    );
  }

  return results;
}

export function shouldSyncRelativePath(
  relPosixPath: string,
  opts: {
    includeMakingLog: boolean;
    sizeBytes?: number;
    maxFileBytes?: number;
  },
): boolean {
  const norm = relPosixPath.replace(/\\/g, "/").replace(/^\/+/, "");
  if (!norm) return false;
  const parts = norm.split("/");
  if (parts.some((p) => !p || p === "." || p === "..")) return false;
  if (
    parts[0] === ".git" ||
    parts[0] === "node_modules" ||
    parts[0] === ".trash"
  ) {
    return false;
  }

  const baseLower = parts[parts.length - 1].toLowerCase();
  if (IGNORED_BASENAMES.has(baseLower)) return false;
  if (
    baseLower.endsWith(".tmp") ||
    baseLower.endsWith(".lock") ||
    baseLower.endsWith(".bak")
  ) {
    return false;
  }
  if (norm.includes(".conflict-")) return false;

  if (
    norm === ".novel/gdrive-sync-manifest.json" ||
    norm === ".novel/crunch-automation.json"
  ) {
    return false;
  }
  if (norm === ".novel/making-log.jsonl") {
    if (!opts.includeMakingLog) return false;
    const maxBytes = opts.maxFileBytes ?? DEFAULT_MAX_SYNC_FILE_BYTES;
    return typeof opts.sizeBytes !== "number" || opts.sizeBytes <= maxBytes;
  }

  const maxBytes = opts.maxFileBytes ?? DEFAULT_MAX_SYNC_FILE_BYTES;
  if (typeof opts.sizeBytes === "number" && opts.sizeBytes > maxBytes) {
    return false;
  }

  const ext = path.posix.extname(baseLower);
  return ALLOWED_SYNC_EXTENSIONS.has(ext);
}

function sha256File(filePath: string): string {
  const buf = fs.readFileSync(filePath);
  return createHash("sha256").update(buf).digest("hex");
}

function collectFiles(
  rootDir: string,
  includeMakingLog: boolean,
): Map<string, SyncFileEntry> {
  const out = new Map<string, SyncFileEntry>();
  if (!fs.existsSync(rootDir)) return out;

  const walk = (dir: string, relBase: string) => {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const ent of entries) {
      const full = path.join(dir, ent.name);
      const relPosix = relBase ? `${relBase}/${ent.name}` : ent.name;
      if (ent.isDirectory()) {
        if (
          ent.name === ".git" ||
          ent.name === "node_modules" ||
          ent.name === ".trash"
        ) {
          continue;
        }
        walk(full, relPosix);
      } else if (ent.isFile()) {
        const stat = fs.statSync(full);
        if (
          !shouldSyncRelativePath(relPosix, {
            includeMakingLog,
            sizeBytes: stat.size,
          })
        ) {
          continue;
        }
        out.set(relPosix, {
          relPath: relPosix,
          sha256: sha256File(full),
          size: stat.size,
          mtimeMs: stat.mtimeMs,
        });
      }
    }
  };
  walk(rootDir, "");
  return out;
}

export function loadSyncManifest(projectRoot: string): SyncManifest {
  const manifestPath = path.join(
    projectRoot,
    ".novel",
    "gdrive-sync-manifest.json",
  );
  if (!fs.existsSync(manifestPath)) {
    return { version: 1, lastSyncedAt: 0, files: {} };
  }
  try {
    const raw = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    if (
      raw &&
      typeof raw === "object" &&
      raw.version === 1 &&
      raw.files &&
      typeof raw.files === "object"
    ) {
      return {
        version: 1,
        lastSyncedAt:
          typeof raw.lastSyncedAt === "number" ? raw.lastSyncedAt : 0,
        files: raw.files as SyncManifest["files"],
      };
    }
  } catch {
    // Fallback to clean manifest on corruption
  }
  return { version: 1, lastSyncedAt: 0, files: {} };
}

export function saveSyncManifest(projectRoot: string, manifest: SyncManifest) {
  const manifestPath = path.join(
    projectRoot,
    ".novel",
    "gdrive-sync-manifest.json",
  );
  fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
  const temp = `${manifestPath}.${randomBytes(6).toString("hex")}.tmp`;
  try {
    fs.writeFileSync(temp, JSON.stringify(manifest, null, 2), "utf8");
    fs.renameSync(temp, manifestPath);
  } finally {
    fs.rmSync(temp, { force: true });
  }
}

export function planSyncActions(
  localMap: ReadonlyMap<string, SyncFileEntry>,
  remoteMap: ReadonlyMap<string, SyncFileEntry>,
  manifest: SyncManifest,
  opts: { direction: GDriveSyncDirection; deleteRemote: boolean },
): SyncAction[] {
  const allPaths = new Set<string>([...localMap.keys(), ...remoteMap.keys()]);
  const actions: SyncAction[] = [];

  for (const relPath of [...allPaths].sort()) {
    const local = localMap.get(relPath);
    const remote = remoteMap.get(relPath);
    const prev = manifest.files[relPath];

    if (local && !remote) {
      actions.push({ relPath, action: "upload", remoteId: prev?.remoteId });
      continue;
    }

    if (!local && remote) {
      if (opts.direction === "bidirectional") {
        actions.push({
          relPath,
          action: "download",
          remoteId: remote.remoteId,
        });
      } else if (opts.deleteRemote && prev) {
        actions.push({
          relPath,
          action: "delete_remote",
          remoteId: remote.remoteId,
        });
      } else {
        actions.push({ relPath, action: "skip", remoteId: remote.remoteId });
      }
      continue;
    }

    if (local && remote) {
      const sameHash =
        local.sha256 === remote.sha256 ||
        (Boolean(local.md5 && remote.md5) && local.md5 === remote.md5);
      if (sameHash) {
        actions.push({ relPath, action: "skip", remoteId: remote.remoteId });
        continue;
      }

      if (opts.direction === "push") {
        actions.push({ relPath, action: "upload", remoteId: remote.remoteId });
        continue;
      }

      const localMatchesPrev = Boolean(prev && prev.sha256 === local.sha256);
      const remoteMatchesPrev = Boolean(
        prev &&
          (remote.sha256
            ? prev.sha256 === remote.sha256
            : Math.abs(prev.remoteMtimeMs - remote.mtimeMs) < 1500),
      );

      if (localMatchesPrev && !remoteMatchesPrev) {
        actions.push({
          relPath,
          action: "download",
          remoteId: remote.remoteId,
        });
      } else if (!localMatchesPrev && remoteMatchesPrev) {
        actions.push({
          relPath,
          action: "upload",
          remoteId: remote.remoteId,
        });
      } else {
        actions.push({
          relPath,
          action: "conflict",
          remoteId: remote.remoteId,
        });
      }
    }
  }

  return actions;
}

function copyAtomic(srcFile: string, destFile: string) {
  fs.mkdirSync(path.dirname(destFile), { recursive: true });
  const temp = `${destFile}.${randomBytes(6).toString("hex")}.tmp`;
  try {
    fs.copyFileSync(srcFile, temp);
    fs.renameSync(temp, destFile);
  } finally {
    fs.rmSync(temp, { force: true });
  }
}

function writeBufferAtomic(destFile: string, buf: Buffer) {
  fs.mkdirSync(path.dirname(destFile), { recursive: true });
  const temp = `${destFile}.${randomBytes(6).toString("hex")}.tmp`;
  try {
    fs.writeFileSync(temp, buf);
    fs.renameSync(temp, destFile);
  } finally {
    fs.rmSync(temp, { force: true });
  }
}

function conflictCopyPath(localFilePath: string, nowMs: number): string {
  const d = new Date(nowMs);
  const stamp = [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
    "-",
    String(d.getHours()).padStart(2, "0"),
    String(d.getMinutes()).padStart(2, "0"),
    String(d.getSeconds()).padStart(2, "0"),
  ].join("");
  const ext = path.extname(localFilePath);
  const stem = localFilePath.slice(0, localFilePath.length - ext.length);
  return `${stem}.conflict-${stamp}${ext}`;
}

function isNestedPath(parent: string, child: string): boolean {
  const p = path.resolve(parent);
  const c = path.resolve(child);
  const rel = path.relative(
    process.platform === "win32" ? p.toLowerCase() : p,
    process.platform === "win32" ? c.toLowerCase() : c,
  );
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

export async function syncLocalGoogleDriveFolder(params: {
  projectRoot: string;
  projectName: string;
  targetRoot: string;
  remoteFolderName?: string;
  direction: GDriveSyncDirection;
  deleteRemote?: boolean;
  includeMakingLog?: boolean;
}): Promise<GDriveSyncSummary> {
  const nowMs = Date.now();
  const projectRoot = path.resolve(params.projectRoot);
  if (!fs.existsSync(projectRoot) || !fs.statSync(projectRoot).isDirectory()) {
    throw new Error("NOT_FOUND: 作品ディレクトリが見つかりません");
  }
  const targetRootTrimmed = (params.targetRoot || "").trim();
  if (!targetRootTrimmed) {
    throw new Error("PATH: 同期先の Google Drive フォルダを指定してください");
  }
  const targetRoot = path.resolve(targetRootTrimmed);
  if (!fs.existsSync(targetRoot) || !fs.statSync(targetRoot).isDirectory()) {
    throw new Error(
      `NOT_FOUND: 同期先フォルダが見つかりません (${targetRoot})`,
    );
  }

  const remoteSub = sanitizeFolderSegment(
    params.remoteFolderName || "Novel-IDE",
  );
  const projectSub = sanitizeFolderSegment(params.projectName);
  const remoteProjectRoot = path.join(targetRoot, remoteSub, projectSub);

  if (
    isNestedPath(projectRoot, remoteProjectRoot) ||
    isNestedPath(remoteProjectRoot, projectRoot)
  ) {
    throw new Error(
      "PATH: 同期先フォルダが作品ディレクトリと重複または入れ子になっています",
    );
  }

  fs.mkdirSync(remoteProjectRoot, { recursive: true });
  const includeMaking = Boolean(params.includeMakingLog);
  const localMap = collectFiles(projectRoot, includeMaking);
  const remoteMap = collectFiles(remoteProjectRoot, includeMaking);
  const manifest = loadSyncManifest(projectRoot);
  const actions = planSyncActions(localMap, remoteMap, manifest, {
    direction: params.direction,
    deleteRemote: Boolean(params.deleteRemote),
  });

  let uploaded = 0;
  let downloaded = 0;
  let conflicts = 0;
  let deleted = 0;
  let skipped = 0;
  const details: string[] = [];

  for (const item of actions) {
    const relOs = item.relPath.split("/").join(path.sep);
    const localFile = path.join(projectRoot, relOs);
    const remoteFile = path.join(remoteProjectRoot, relOs);

    if (item.action === "upload") {
      copyAtomic(localFile, remoteFile);
      const localEntry = localMap.get(item.relPath)!;
      const remoteStat = fs.statSync(remoteFile);
      manifest.files[item.relPath] = {
        sha256: localEntry.sha256,
        localMtimeMs: localEntry.mtimeMs,
        remoteMtimeMs: remoteStat.mtimeMs,
      };
      uploaded++;
      details.push(`↑ ${item.relPath}`);
    } else if (item.action === "download") {
      copyAtomic(remoteFile, localFile);
      const remoteEntry = remoteMap.get(item.relPath)!;
      const localStat = fs.statSync(localFile);
      manifest.files[item.relPath] = {
        sha256: remoteEntry.sha256,
        localMtimeMs: localStat.mtimeMs,
        remoteMtimeMs: remoteEntry.mtimeMs,
      };
      downloaded++;
      details.push(`↓ ${item.relPath}`);
    } else if (item.action === "conflict") {
      const conflictDest = conflictCopyPath(localFile, nowMs);
      copyAtomic(remoteFile, conflictDest);
      conflicts++;
      details.push(`⚠ 競合退避: ${path.basename(conflictDest)}`);
    } else if (item.action === "delete_remote") {
      fs.rmSync(remoteFile, { force: true });
      delete manifest.files[item.relPath];
      deleted++;
      details.push(`✕ Drive側削除: ${item.relPath}`);
    } else {
      const localEntry = localMap.get(item.relPath);
      const remoteEntry = remoteMap.get(item.relPath);
      if (localEntry && remoteEntry) {
        manifest.files[item.relPath] = {
          sha256: localEntry.sha256,
          localMtimeMs: localEntry.mtimeMs,
          remoteMtimeMs: remoteEntry.mtimeMs,
        };
      }
      skipped++;
    }
  }

  manifest.lastSyncedAt = nowMs;
  saveSyncManifest(projectRoot, manifest);

  return {
    ok: true,
    mode: "local_folder",
    targetPath: remoteProjectRoot,
    syncedAt: nowMs,
    uploaded,
    downloaded,
    conflicts,
    deleted,
    skipped,
    filesTotal: actions.length,
    details: details.slice(0, 30),
  };
}

export function createPkcePair(): { verifier: string; challenge: string } {
  const verifier = randomBytes(32)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
  const challenge = createHash("sha256")
    .update(verifier)
    .digest("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
  return { verifier, challenge };
}

export async function startGoogleOAuthLoopback(params: {
  clientId: string;
  clientSecret?: string;
  openUrl: (url: string) => Promise<void> | void;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}): Promise<{
  accessToken: string;
  refreshToken?: string;
  expiresIn: number;
  scope: string;
}> {
  const clientId = params.clientId.trim();
  if (!clientId) {
    throw new Error("AUTH: GDRIVE_CLIENT_ID が設定されていません");
  }
  const fetchFn = params.fetchImpl || globalThis.fetch;
  const { verifier, challenge } = createPkcePair();
  const state = randomBytes(16).toString("hex");
  const timeoutMs = params.timeoutMs ?? 180_000;

  let resolveCode!: (code: string) => void;
  let rejectCode!: (err: Error) => void;
  const codePromise = new Promise<string>((resolve, reject) => {
    resolveCode = resolve;
    rejectCode = reject;
  });

  const server = http.createServer((req, res) => {
    try {
      const reqUrl = new URL(req.url || "/", "http://127.0.0.1");
      if (reqUrl.pathname !== "/oauth2callback") {
        res.writeHead(404);
        res.end("Not Found");
        return;
      }
      const errParam = reqUrl.searchParams.get("error");
      if (errParam) {
        res.writeHead(400, { "Content-Type": "text/html; charset=utf-8" });
        res.end(
          "<!doctype html><html lang='ja'><head><meta charset='UTF-8'><title>Google Drive 連携</title></head><body style='font-family:sans-serif;padding:24px'><h2>Google Drive 連携がキャンセルされました</h2><p>このタブを閉じて Novel IDE に戻ってください。</p></body></html>",
        );
        rejectCode(new Error(`AUTH: Google 認可エラー (${errParam})`));
        return;
      }
      const returnedState = reqUrl.searchParams.get("state");
      const code = reqUrl.searchParams.get("code");
      if (!code || returnedState !== state) {
        res.writeHead(400, { "Content-Type": "text/html; charset=utf-8" });
        res.end(
          "<!doctype html><html lang='ja'><head><meta charset='UTF-8'><title>Google Drive 連携</title></head><body style='font-family:sans-serif;padding:24px'><h2>認可コードの検証に失敗しました</h2><p>もう一度 Novel IDE からやり直してください。</p></body></html>",
        );
        rejectCode(new Error("AUTH: OAuth state または認可コードが不正です"));
        return;
      }
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(
        "<!doctype html><html lang='ja'><head><meta charset='UTF-8'><title>Google Drive 連携</title></head><body style='font-family:sans-serif;padding:24px'><h2>Google Drive との連携が完了しました</h2><p>このブラウザタブを閉じて Novel IDE に戻ってください。</p></body></html>",
      );
      resolveCode(code);
    } catch (err) {
      rejectCode(err instanceof Error ? err : new Error(String(err)));
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });

  const addr = server.address();
  if (!addr || typeof addr === "string") {
    server.close();
    throw new Error("AUTH: OAuth コールバック待機ポートを開けませんでした");
  }
  const redirectUri = `http://127.0.0.1:${addr.port}/oauth2callback`;

  const authUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  authUrl.searchParams.set("client_id", clientId);
  authUrl.searchParams.set("redirect_uri", redirectUri);
  authUrl.searchParams.set("response_type", "code");
  authUrl.searchParams.set("scope", "https://www.googleapis.com/auth/drive.file");
  authUrl.searchParams.set("access_type", "offline");
  authUrl.searchParams.set("prompt", "consent");
  authUrl.searchParams.set("code_challenge", challenge);
  authUrl.searchParams.set("code_challenge_method", "S256");
  authUrl.searchParams.set("state", state);

  const timer = setTimeout(() => {
    rejectCode(new Error("TIMEOUT: Google Drive 連携がタイムアウトしました"));
  }, timeoutMs);

  try {
    await params.openUrl(authUrl.toString());
    const code = await codePromise;

    const body = new URLSearchParams({
      client_id: clientId,
      code,
      code_verifier: verifier,
      grant_type: "authorization_code",
      redirect_uri: redirectUri,
    });
    if (params.clientSecret && params.clientSecret.trim()) {
      body.set("client_secret", params.clientSecret.trim());
    }

    const tokenResp = await fetchFn("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
      signal: AbortSignal.timeout(20_000),
    });
    const tokenJson: any = await tokenResp.json().catch(() => ({}));
    if (!tokenResp.ok || typeof tokenJson?.access_token !== "string") {
      const errDetail = tokenJson?.error ? ` ${tokenJson.error}` : "";
      throw new Error(
        `AUTH: トークン交換に失敗しました (${tokenResp.status}${errDetail})`,
      );
    }
    return {
      accessToken: tokenJson.access_token,
      refreshToken:
        typeof tokenJson.refresh_token === "string"
          ? tokenJson.refresh_token
          : undefined,
      expiresIn:
        typeof tokenJson.expires_in === "number" ? tokenJson.expires_in : 3600,
      scope: typeof tokenJson.scope === "string" ? tokenJson.scope : "",
    };
  } finally {
    clearTimeout(timer);
    server.close();
  }
}

export async function refreshGoogleAccessToken(params: {
  clientId: string;
  clientSecret?: string;
  refreshToken: string;
  fetchImpl?: typeof fetch;
}): Promise<{ accessToken: string; expiresIn: number }> {
  const fetchFn = params.fetchImpl || globalThis.fetch;
  const body = new URLSearchParams({
    client_id: params.clientId.trim(),
    refresh_token: params.refreshToken.trim(),
    grant_type: "refresh_token",
  });
  if (params.clientSecret && params.clientSecret.trim()) {
    body.set("client_secret", params.clientSecret.trim());
  }
  const resp = await fetchFn("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
    signal: AbortSignal.timeout(15_000),
  });
  const json: any = await resp.json().catch(() => ({}));
  if (!resp.ok || typeof json?.access_token !== "string") {
    throw new Error(
      `AUTH: Google アクセストークンの更新に失敗しました (${resp.status})`,
    );
  }
  return {
    accessToken: json.access_token,
    expiresIn: typeof json.expires_in === "number" ? json.expires_in : 3600,
  };
}

function escapeDriveQuery(val: string): string {
  return val.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

async function driveJson(
  fetchFn: typeof fetch,
  url: string,
  accessToken: string,
  init: RequestInit = {},
): Promise<any> {
  const resp = await fetchFn(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init.headers || {}),
    },
    signal: AbortSignal.timeout(25_000),
  });
  if (resp.status === 401) {
    throw new Error("AUTH_401: Google Drive 認証の有効期限が切れています");
  }
  const json: any = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(
      `GDRIVE: Drive API エラー (${resp.status}) ${String(json?.error?.message || resp.statusText).slice(0, 160)}`,
    );
  }
  return json;
}

async function ensureDriveFolder(
  fetchFn: typeof fetch,
  accessToken: string,
  folderName: string,
  parentId: string,
  folderCache: Map<string, string>,
): Promise<string> {
  const cacheKey = `${parentId}/${folderName}`;
  const cached = folderCache.get(cacheKey);
  if (cached) return cached;

  const q = `'${escapeDriveQuery(parentId)}' in parents and name='${escapeDriveQuery(folderName)}' and mimeType='application/vnd.google-apps.folder' and trashed=false`;
  const listUrl = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,name)&pageSize=1`;
  const listed = await driveJson(fetchFn, listUrl, accessToken);
  if (Array.isArray(listed?.files) && listed.files[0]?.id) {
    const id = String(listed.files[0].id);
    folderCache.set(cacheKey, id);
    return id;
  }

  const created = await driveJson(
    fetchFn,
    "https://www.googleapis.com/drive/v3/files?fields=id,name",
    accessToken,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: folderName,
        mimeType: "application/vnd.google-apps.folder",
        parents: [parentId],
      }),
    },
  );
  const createdId = String(created.id);
  folderCache.set(cacheKey, createdId);
  return createdId;
}

async function listDriveTree(
  fetchFn: typeof fetch,
  accessToken: string,
  rootFolderId: string,
  includeMakingLog: boolean,
): Promise<{
  files: Map<string, SyncFileEntry>;
  folders: Map<string, string>;
}> {
  const files = new Map<string, SyncFileEntry>();
  const folders = new Map<string, string>();

  const walk = async (folderId: string, relBase: string) => {
    let pageToken = "";
    do {
      const q = `'${escapeDriveQuery(folderId)}' in parents and trashed=false`;
      const url = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=nextPageToken,files(id,name,mimeType,md5Checksum,size,modifiedTime)${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""}&pageSize=200`;
      const data = await driveJson(fetchFn, url, accessToken);
      for (const item of data?.files || []) {
        const name = String(item.name || "");
        const relPosix = relBase ? `${relBase}/${name}` : name;
        if (item.mimeType === "application/vnd.google-apps.folder") {
          folders.set(relPosix, String(item.id));
          await walk(String(item.id), relPosix);
        } else {
          const size = Number(item.size || 0);
          if (
            !shouldSyncRelativePath(relPosix, {
              includeMakingLog,
              sizeBytes: size,
            })
          ) {
            continue;
          }
          const mtimeMs = item.modifiedTime
            ? Date.parse(String(item.modifiedTime)) || 0
            : 0;
          files.set(relPosix, {
            relPath: relPosix,
            sha256: "",
            md5: typeof item.md5Checksum === "string" ? item.md5Checksum : undefined,
            size,
            mtimeMs,
            remoteId: String(item.id),
          });
        }
      }
      pageToken = typeof data?.nextPageToken === "string" ? data.nextPageToken : "";
    } while (pageToken);
  };

  await walk(rootFolderId, "");
  return { files, folders };
}

function buildMultipartUpload(
  metadata: Record<string, unknown>,
  content: Buffer,
  boundary: string,
): Buffer {
  const metaPart = Buffer.from(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n--${boundary}\r\nContent-Type: application/octet-stream\r\n\r\n`,
    "utf8",
  );
  const endPart = Buffer.from(`\r\n--${boundary}--\r\n`, "utf8");
  return Buffer.concat([metaPart, content, endPart]);
}

export async function syncGoogleDriveApi(params: {
  projectRoot: string;
  projectName: string;
  accessToken: string;
  remoteFolderName?: string;
  direction: GDriveSyncDirection;
  deleteRemote?: boolean;
  includeMakingLog?: boolean;
  fetchImpl?: typeof fetch;
}): Promise<GDriveSyncSummary> {
  const nowMs = Date.now();
  const projectRoot = path.resolve(params.projectRoot);
  if (!fs.existsSync(projectRoot)) {
    throw new Error("NOT_FOUND: 作品ディレクトリが見つかりません");
  }
  const accessToken = (params.accessToken || "").trim();
  if (!accessToken) {
    throw new Error("AUTH: Google Drive アクセストークンがありません");
  }
  const fetchFn = params.fetchImpl || globalThis.fetch;
  const includeMaking = Boolean(params.includeMakingLog);
  const remoteSub = sanitizeFolderSegment(
    params.remoteFolderName || "Novel-IDE",
  );
  const projectSub = sanitizeFolderSegment(params.projectName);

  const folderCache = new Map<string, string>();
  const appRootId = await ensureDriveFolder(
    fetchFn,
    accessToken,
    remoteSub,
    "root",
    folderCache,
  );
  const projectFolderId = await ensureDriveFolder(
    fetchFn,
    accessToken,
    projectSub,
    appRootId,
    folderCache,
  );

  const localMap = collectFiles(projectRoot, includeMaking);
  for (const entry of localMap.values()) {
    const full = path.join(projectRoot, entry.relPath.split("/").join(path.sep));
    entry.md5 = createHash("md5").update(fs.readFileSync(full)).digest("hex");
  }

  const remoteTree = await listDriveTree(
    fetchFn,
    accessToken,
    projectFolderId,
    includeMaking,
  );
  for (const [relFolder, folderId] of remoteTree.folders.entries()) {
    const parts = relFolder.split("/");
    const parentRel = parts.slice(0, -1).join("/");
    const parentId = parentRel
      ? remoteTree.folders.get(parentRel) || projectFolderId
      : projectFolderId;
    folderCache.set(`${parentId}/${parts[parts.length - 1]}`, folderId);
  }

  const manifest = loadSyncManifest(projectRoot);
  const actions = planSyncActions(localMap, remoteTree.files, manifest, {
    direction: params.direction,
    deleteRemote: Boolean(params.deleteRemote),
  });

  let uploaded = 0;
  let downloaded = 0;
  let conflicts = 0;
  let deleted = 0;
  let skipped = 0;
  const details: string[] = [];

  const ensureRelParents = async (relPosix: string): Promise<string> => {
    const dirs = relPosix.split("/").slice(0, -1);
    let parentId = projectFolderId;
    for (const dir of dirs) {
      parentId = await ensureDriveFolder(
        fetchFn,
        accessToken,
        dir,
        parentId,
        folderCache,
      );
    }
    return parentId;
  };

  const downloadRemoteBytes = async (fileId: string): Promise<Buffer> => {
    const resp = await fetchFn(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(25_000),
      },
    );
    if (!resp.ok) {
      throw new Error(`GDRIVE: ダウンロードに失敗しました (${resp.status})`);
    }
    return Buffer.from(await resp.arrayBuffer());
  };

  for (const item of actions) {
    const relOs = item.relPath.split("/").join(path.sep);
    const localFile = path.join(projectRoot, relOs);

    if (item.action === "upload") {
      const content = fs.readFileSync(localFile);
      const localEntry = localMap.get(item.relPath)!;
      const boundary = `novel_ide_${randomBytes(8).toString("hex")}`;
      let result: any;
      if (item.remoteId) {
        const body = buildMultipartUpload(
          { name: path.posix.basename(item.relPath) },
          content,
          boundary,
        );
        result = await driveJson(
          fetchFn,
          `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(item.remoteId)}?uploadType=multipart&fields=id,modifiedTime`,
          accessToken,
          {
            method: "PATCH",
            headers: {
              "Content-Type": `multipart/related; boundary=${boundary}`,
            },
            body: body as unknown as BodyInit,
          },
        );
      } else {
        const parentId = await ensureRelParents(item.relPath);
        const body = buildMultipartUpload(
          { name: path.posix.basename(item.relPath), parents: [parentId] },
          content,
          boundary,
        );
        result = await driveJson(
          fetchFn,
          "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,modifiedTime",
          accessToken,
          {
            method: "POST",
            headers: {
              "Content-Type": `multipart/related; boundary=${boundary}`,
            },
            body: body as unknown as BodyInit,
          },
        );
      }
      manifest.files[item.relPath] = {
        sha256: localEntry.sha256,
        localMtimeMs: localEntry.mtimeMs,
        remoteMtimeMs: result?.modifiedTime
          ? Date.parse(String(result.modifiedTime)) || nowMs
          : nowMs,
        remoteId: String(result?.id || item.remoteId || ""),
      };
      uploaded++;
      details.push(`↑ ${item.relPath}`);
    } else if (item.action === "download" && item.remoteId) {
      const buf = await downloadRemoteBytes(item.remoteId);
      writeBufferAtomic(localFile, buf);
      const sha = createHash("sha256").update(buf).digest("hex");
      const localStat = fs.statSync(localFile);
      const remoteEntry = remoteTree.files.get(item.relPath);
      manifest.files[item.relPath] = {
        sha256: sha,
        localMtimeMs: localStat.mtimeMs,
        remoteMtimeMs: remoteEntry?.mtimeMs || nowMs,
        remoteId: item.remoteId,
      };
      downloaded++;
      details.push(`↓ ${item.relPath}`);
    } else if (item.action === "conflict" && item.remoteId) {
      const buf = await downloadRemoteBytes(item.remoteId);
      const conflictDest = conflictCopyPath(localFile, nowMs);
      writeBufferAtomic(conflictDest, buf);
      conflicts++;
      details.push(`⚠ 競合退避: ${path.basename(conflictDest)}`);
    } else if (item.action === "delete_remote" && item.remoteId) {
      await driveJson(
        fetchFn,
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(item.remoteId)}`,
        accessToken,
        { method: "DELETE" },
      );
      delete manifest.files[item.relPath];
      deleted++;
      details.push(`✕ Drive側削除: ${item.relPath}`);
    } else {
      const localEntry = localMap.get(item.relPath);
      const remoteEntry = remoteTree.files.get(item.relPath);
      if (localEntry && remoteEntry) {
        manifest.files[item.relPath] = {
          sha256: localEntry.sha256,
          localMtimeMs: localEntry.mtimeMs,
          remoteMtimeMs: remoteEntry.mtimeMs,
          remoteId: remoteEntry.remoteId,
        };
      }
      skipped++;
    }
  }

  manifest.lastSyncedAt = nowMs;
  saveSyncManifest(projectRoot, manifest);

  return {
    ok: true,
    mode: "google_api",
    targetPath: `Google Drive/${remoteSub}/${projectSub}`,
    syncedAt: nowMs,
    uploaded,
    downloaded,
    conflicts,
    deleted,
    skipped,
    filesTotal: actions.length,
    details: details.slice(0, 30),
  };
}
