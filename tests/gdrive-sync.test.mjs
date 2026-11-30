import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  detectGoogleDriveFolders,
  planSyncActions,
  sanitizeFolderSegment,
  shouldSyncRelativePath,
  syncGoogleDriveApi,
  syncLocalGoogleDriveFolder,
} from "../dist/gdrive-sync.mjs";

test("shouldSyncRelativePath and sanitizeFolderSegment protect junk and oversized files", () => {
  assert.equal(sanitizeFolderSegment('小説:第1話/テスト*'), "小説_第1話_テスト_");
  assert.equal(shouldSyncRelativePath("scenes/01.md", { includeMakingLog: false }), true);
  assert.equal(shouldSyncRelativePath("project.toml", { includeMakingLog: false }), true);
  assert.equal(shouldSyncRelativePath(".git/HEAD", { includeMakingLog: true }), false);
  assert.equal(
    shouldSyncRelativePath(".novel/gdrive-sync-manifest.json", { includeMakingLog: true }),
    false,
  );
  assert.equal(
    shouldSyncRelativePath(".novel/making-log.jsonl", { includeMakingLog: false }),
    false,
  );
  assert.equal(
    shouldSyncRelativePath(".novel/making-log.jsonl", { includeMakingLog: true }),
    true,
  );
  assert.equal(
    shouldSyncRelativePath("scenes/01.tmp", { includeMakingLog: false }),
    false,
  );
  assert.equal(
    shouldSyncRelativePath("scenes/big.md", {
      includeMakingLog: false,
      sizeBytes: 20 * 1024 * 1024,
    }),
    false,
  );
});

test("detectGoogleDriveFolders finds Google Drive style directories", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "novel-gdrive-detect-"));
  try {
    const fakeHome = path.join(tmp, "home");
    const myDrive = path.join(fakeHome, "マイドライブ");
    fs.mkdirSync(myDrive, { recursive: true });
    const detected = detectGoogleDriveFolders({
      homeDir: fakeHome,
      platform: "linux",
    });
    assert.ok(detected.some((d) => d.path === path.resolve(myDrive)));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("syncLocalGoogleDriveFolder handles push, skip, bidirectional pull, conflict preservation, and nested path guard", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "novel-gdrive-sync-"));
  try {
    const projectRoot = path.join(tmp, "project");
    const driveRoot = path.join(tmp, "drive");
    fs.mkdirSync(path.join(projectRoot, "scenes"), { recursive: true });
    fs.mkdirSync(driveRoot, { recursive: true });
    fs.writeFileSync(path.join(projectRoot, "project.toml"), 'name = "Test"\n', "utf8");
    fs.writeFileSync(path.join(projectRoot, "scenes", "01.md"), "初稿テキスト\n", "utf8");

    // 1. Initial push
    const first = await syncLocalGoogleDriveFolder({
      projectRoot,
      projectName: "My Novel",
      targetRoot: driveRoot,
      remoteFolderName: "Novel-IDE",
      direction: "push",
    });
    assert.equal(first.ok, true);
    assert.equal(first.uploaded, 2);
    const remoteScene = path.join(driveRoot, "Novel-IDE", "My Novel", "scenes", "01.md");
    assert.equal(fs.readFileSync(remoteScene, "utf8"), "初稿テキスト\n");

    // 2. Unchanged second run skips all
    const second = await syncLocalGoogleDriveFolder({
      projectRoot,
      projectName: "My Novel",
      targetRoot: driveRoot,
      remoteFolderName: "Novel-IDE",
      direction: "bidirectional",
    });
    assert.equal(second.uploaded, 0);
    assert.equal(second.downloaded, 0);
    assert.equal(second.skipped, 2);

    // 3. Remote-only new file downloads cleanly in bidirectional mode
    fs.writeFileSync(
      path.join(driveRoot, "Novel-IDE", "My Novel", "scenes", "02.md"),
      "他端末から追加\n",
      "utf8",
    );
    const third = await syncLocalGoogleDriveFolder({
      projectRoot,
      projectName: "My Novel",
      targetRoot: driveRoot,
      remoteFolderName: "Novel-IDE",
      direction: "bidirectional",
    });
    assert.equal(third.downloaded, 1);
    assert.equal(
      fs.readFileSync(path.join(projectRoot, "scenes", "02.md"), "utf8"),
      "他端末から追加\n",
    );

    // 4. Both modified creates .conflict-* copy without overwriting local prose
    fs.writeFileSync(path.join(projectRoot, "scenes", "01.md"), "ローカル変更\n", "utf8");
    fs.writeFileSync(remoteScene, "リモート変更\n", "utf8");
    const fourth = await syncLocalGoogleDriveFolder({
      projectRoot,
      projectName: "My Novel",
      targetRoot: driveRoot,
      remoteFolderName: "Novel-IDE",
      direction: "bidirectional",
    });
    assert.equal(fourth.conflicts, 1);
    assert.equal(
      fs.readFileSync(path.join(projectRoot, "scenes", "01.md"), "utf8"),
      "ローカル変更\n",
    );
    const sceneFiles = fs.readdirSync(path.join(projectRoot, "scenes"));
    assert.ok(sceneFiles.some((name) => name.includes(".conflict-")));

    // 5. Rejects self-nested target inside project
    await assert.rejects(() =>
      syncLocalGoogleDriveFolder({
        projectRoot,
        projectName: "My Novel",
        targetRoot: projectRoot,
        direction: "push",
      }),
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("syncGoogleDriveApi creates folders, uploads files, and writes manifest with mocked Drive API v3", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "novel-gdrive-api-"));
  try {
    const projectRoot = path.join(tmp, "proj");
    fs.mkdirSync(path.join(projectRoot, "scenes"), { recursive: true });
    fs.writeFileSync(path.join(projectRoot, "scenes", "01.md"), "クラウド同期本文\n", "utf8");

    let seq = 1;
    const requests = [];
    const mockFetch = async (url, init = {}) => {
      requests.push({ url, method: init.method || "GET" });
      if (url.includes("/upload/drive/v3/files")) {
        return new Response(
          JSON.stringify({ id: `file_${seq++}`, modifiedTime: new Date().toISOString() }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if ((init.method || "GET") === "GET" && url.includes("mimeType%3D'application%2Fvnd.google-apps.folder'")) {
        return new Response(JSON.stringify({ files: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if ((init.method || "GET") === "POST" && url.includes("/drive/v3/files")) {
        return new Response(JSON.stringify({ id: `folder_${seq++}`, name: "created" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if ((init.method || "GET") === "GET" && url.includes("/drive/v3/files")) {
        return new Response(JSON.stringify({ files: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    };

    const res = await syncGoogleDriveApi({
      projectRoot,
      projectName: "CloudNovel",
      accessToken: "mock_access_token",
      remoteFolderName: "Novel-IDE",
      direction: "push",
      fetchImpl: mockFetch,
    });
    assert.equal(res.ok, true);
    assert.equal(res.uploaded, 1);
    assert.ok(requests.some((r) => r.url.includes("/upload/drive/v3/files")));
    assert.ok(fs.existsSync(path.join(projectRoot, ".novel", "gdrive-sync-manifest.json")));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("planSyncActions respects push deleteRemote vs bidirectional", () => {
  const local = new Map();
  const remote = new Map([
    [
      "scenes/old.md",
      { relPath: "scenes/old.md", sha256: "abc", size: 10, mtimeMs: 1000, remoteId: "r1" },
    ],
  ]);
  const manifest = {
    version: 1,
    lastSyncedAt: 500,
    files: {
      "scenes/old.md": { sha256: "abc", localMtimeMs: 500, remoteMtimeMs: 1000, remoteId: "r1" },
    },
  };
  const pushDelete = planSyncActions(local, remote, manifest, {
    direction: "push",
    deleteRemote: true,
  });
  assert.equal(pushDelete[0].action, "delete_remote");

  const biPull = planSyncActions(local, remote, manifest, {
    direction: "bidirectional",
    deleteRemote: true,
  });
  assert.equal(biPull[0].action, "download");
});
