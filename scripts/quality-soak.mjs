import { _electron as electron, expect } from "@playwright/test";
import { spawn, execFileSync } from "node:child_process";
import { createInterface } from "node:readline";
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Operates only on a new synthetic workspace. Never edits the application source.
// Snapshot dist so an agent can build the next iteration without breaking lazy imports.
const repo = path.resolve(".");
if (
  process.argv
    .slice(2)
    .some(
      (item) =>
        !item.startsWith("--deadline=") && !item.startsWith("--duration-ms="),
    )
)
  throw new Error("Use --deadline=ISO or --duration-ms=1000..86400000");
const argument = process.argv.find((item) => item.startsWith("--deadline="));
const durationArgument = process.argv.find((item) =>
  item.startsWith("--duration-ms="),
);
const duration = durationArgument ? Number(durationArgument.slice(14)) : 30_000;
if (
  !Number.isSafeInteger(duration) ||
  duration < 1000 ||
  duration > 86_400_000 ||
  (argument && durationArgument)
)
  throw new Error("Specify one valid deadline or duration");
const deadline = argument
  ? Date.parse(argument.slice(11))
  : Date.now() + duration;
if (!Number.isFinite(deadline) || deadline <= Date.now())
  throw new Error("A future --deadline=ISO timestamp is required");
const root = fs.mkdtempSync(path.join(os.tmpdir(), "novel-quality-soak-"));
const workspace = path.join(root, "workspace"),
  snapshot = path.join(root, "app");
const output = path.join(repo, ".quality-soak");
fs.mkdirSync(output, { recursive: true });
const status = {
  started_at: new Date().toISOString(),
  deadline: new Date(deadline).toISOString(),
  state: "starting",
  fixture_root: root,
  cycles: 0,
  errors: [],
  samples: [],
  versions: [],
  maximum_resident_bytes: 0,
  maximum_heap_bytes: 0,
};
const checkpoint = () => {
  fs.writeFileSync(
    path.join(output, "status.pending.json"),
    JSON.stringify(status, null, 2),
  );
  fs.renameSync(
    path.join(output, "status.pending.json"),
    path.join(output, "status.json"),
  );
};
const hash = (file) =>
  createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const revision = () =>
  execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: repo,
    encoding: "utf8",
  }).trim();
let desktop, page, project, scenes, currentVersion;
const call = (method, params = {}) =>
  page.evaluate(({ method, params }) => window.novel.call(method, params), {
    method,
    params,
  });
const system = (action, params = {}) =>
  page.evaluate(({ action, params }) => window.novel.system(action, params), {
    action,
    params,
  });
const editor = () =>
  page.locator(
    '.editor-pane[data-pane="main"] .monaco-editor textarea.inputarea',
  );

async function seed() {
  const core = spawn(
    path.join(
      repo,
      "target/release",
      process.platform === "win32" ? "novel-core.exe" : "novel-core",
    ),
    [
      workspace,
      path.join(
        repo,
        process.platform === "win32"
          ? "resources/platforms/win32-x64"
          : "resources",
      ),
    ],
    {
      stdio: ["pipe", "pipe", "ignore"],
      env: { ...process.env, NOVEL_RPC_TOKEN: "quality-soak" },
    },
  );
  const pending = new Map();
  createInterface({ input: core.stdout }).on("line", (line) => {
    const value = JSON.parse(line),
      entry = pending.get(value.id);
    if (!entry) return;
    pending.delete(value.id);
    clearTimeout(entry.timer);
    value.error
      ? entry.reject(new Error(value.error.message))
      : entry.resolve(value.result);
  });
  core.on("error", (error) => {
    for (const entry of pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(error);
    }
    pending.clear();
  });
  core.on("exit", () => {
    for (const entry of pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(new Error("Seed Core exited"));
    }
    pending.clear();
  });
  const rpc = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = randomUUID();
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`Seed timeout: ${method}`));
      }, 15_000);
      pending.set(id, { resolve, reject, timer });
      core.stdin.write(
        JSON.stringify({
          id,
          actor: "ui",
          token: "quality-soak",
          api_version: "1.0",
          method,
          params,
        }) + "\n",
      );
    });
  try {
    project = await rpc("project.create", { name: "長時間品質点検・一時作品" });
    scenes = [];
    for (let i = 0; i < 12; i++)
      scenes.push(
        await rpc("node.create", {
          project_id: project.id,
          kind: "scene",
          title: `点検原稿 ${String(i + 1).padStart(2, "0")}`,
          content: `# 場面 ${i + 1}\n\n　日本語と𠮷・é・😀を失わずに保存する。\n\n## 次の場面\n\n物語は続く。\n`,
        }),
      );
    const research = await rpc("research.get", { project_id: project.id });
    research.cards = Array.from({ length: 48 }, (_, i) => ({
      id: randomUUID(),
      kind: "note",
      title: `点検付箋 ${i + 1}`,
      text: "一時作品のメモ。".repeat(12),
      color: ["yellow", "pink", "blue", "green"][i % 4],
      node_id: scenes[i % 12].id,
      x: (i % 8) * 220,
      y: Math.floor(i / 8) * 185,
    }));
    research.events = scenes.map((scene, i) => ({
      id: randomUUID(),
      title: `点検出来事 ${i + 1}`,
      date: `${i + 1}日目`,
      order: String(i),
      lane: i % 2 ? "相手" : "主人公",
      memo: "一時作品の時系列",
      node_id: scene.id,
    }));
    await rpc("research.set", {
      project_id: project.id,
      revision: research._revision,
      data: research,
    });
    await rpc("settings.set", {
      active_project: project.id,
      sidebar: true,
      aiVisible: true,
      bottom: false,
      theme: "dark",
    });
  } finally {
    if (core.exitCode === null && core.signalCode === null) {
      await new Promise((resolve) => {
        const timer = setTimeout(() => {
          core.kill();
          resolve();
        }, 5000);
        core.once("exit", () => {
          clearTimeout(timer);
          resolve();
        });
        core.stdin.end();
      });
    }
  }
}

async function launch() {
  fs.mkdirSync(snapshot, { recursive: true });
  fs.rmSync(path.join(snapshot, "dist"), { force: true, recursive: true });
  fs.cpSync(path.join(repo, "dist"), path.join(snapshot, "dist"), {
    recursive: true,
  });
  fs.copyFileSync(
    path.join(repo, "package.json"),
    path.join(snapshot, "package.json"),
  );
  for (const directory of ["node_modules", "resources", "target", "services"])
    if (!fs.existsSync(path.join(snapshot, directory)))
      fs.symlinkSync(
        path.join(repo, directory),
        path.join(snapshot, directory),
        process.platform === "win32" ? "junction" : "dir",
      );
  currentVersion = revision();
  const version = {
    commit: currentVersion,
    source_state: execFileSync(
      "git",
      [
        "status",
        "--porcelain",
        "--",
        "apps",
        "crates",
        "services",
        "packages",
        "scripts",
        "package.json",
        "package-lock.json",
        "Cargo.lock",
      ],
      { cwd: repo, encoding: "utf8" },
    ).trim()
      ? "working tree; identified by build hashes"
      : "clean source commit",
    electron: JSON.parse(
      fs.readFileSync(path.join(repo, "node_modules/electron/package.json")),
    ).version,
    package_lock_sha256: hash(path.join(repo, "package-lock.json")),
    main_sha256: hash(path.join(snapshot, "dist/main.cjs")),
    ui_sha256: hash(path.join(snapshot, "dist/renderer/index.html")),
    started_at: new Date().toISOString(),
  };
  status.versions.push(version);
  desktop = await electron.launch({
    args: [snapshot, "--disable-gpu"],
    env: {
      ...process.env,
      DISPLAY: process.env.DISPLAY || ":102",
      NOVEL_WORKSPACE: workspace,
      NOVEL_USER_DATA: path.join(root, "user"),
    },
  });
  page = await desktop.firstWindow();
  page.on("pageerror", (error) => {
    status.errors.push(error.message.slice(0, 2000));
  });
  await expect(page.getByLabel("作品を切替")).toHaveValue(project.id);
  await page.getByRole("button", { name: "作品", exact: true }).click();
  // If explorer was active the click hides it; restore a stable initial layout.
  if (!(await page.locator(".sidebar").isVisible()))
    await page.getByRole("button", { name: "作品", exact: true }).click();
  status.state = "running";
  checkpoint();
}

async function quick(scene) {
  await page.keyboard.press("Control+p");
  await page
    .getByRole("textbox", { name: "コマンドパレット", exact: true })
    .fill(scene.title);
  await page.keyboard.press("Enter");
  await expect(
    page.locator('.editor-pane[data-pane="main"] .breadcrumbs'),
  ).toContainText(scene.title);
  await expect(editor()).toBeAttached();
}

try {
  checkpoint();
  await seed();
  await launch();
  while (Date.now() < deadline) {
    const scene = scenes[status.cycles % scenes.length];
    await quick(scene);
    let before = (
      await call("document.read", { project_id: project.id, node_id: scene.id })
    ).content;
    await editor().focus();
    if (before.length > 8000) {
      await page.keyboard.press("Control+a");
      await page.keyboard.insertText(
        `# ${scene.title}\n\n　点検用の原稿。𠮷・😀\n`,
      );
      before = `# ${scene.title}\n\n　点検用の原稿。𠮷・😀\n`;
    }
    if (status.cycles % 6 === 0) {
      await page.keyboard.press("Control+Alt+Enter");
      await expect(page.locator(".app")).toHaveClass(/is-focused/);
    }
    await page.keyboard.press("Control+End");
    const addition = `\n　点検 ${status.cycles + 1}：日本語・𠮷・😀。`;
    await page.keyboard.insertText(addition);
    await page.keyboard.press("Control+s");
    await expect
      .poll(
        async () =>
          (
            await call("document.read", {
              project_id: project.id,
              node_id: scene.id,
            })
          ).content,
      )
      .toBe(before + addition);
    if (status.cycles % 6 === 0) {
      await page.keyboard.press("Escape");
      await expect(page.locator(".app")).not.toHaveClass(/is-focused/);
    } else if (status.cycles % 6 === 1) {
      await page
        .getByRole("button", { name: "構成ボードを開く", exact: true })
        .click();
      await page
        .getByRole("button", { name: "付箋・ノード", exact: true })
        .click();
      await expect(page.locator(".planning-index button")).toHaveCount(48);
      await page
        .getByRole("button", { name: "時系列管理", exact: true })
        .click();
      await expect(page.locator(".timeline-event")).toHaveCount(12);
      await page
        .getByRole("button", { name: "原稿に戻る", exact: true })
        .click();
    } else if (status.cycles % 6 === 2) {
      await page
        .getByRole("button", { name: "プレビュー", exact: true })
        .click();
      await expect(page.locator(".markdown-preview")).toBeVisible();
      await page
        .getByRole("button", { name: "プレビュー", exact: true })
        .click();
    } else if (status.cycles % 6 === 3) {
      await page
        .getByRole("button", { name: "テーマを切替", exact: true })
        .click();
      await page.getByRole("button", { name: "使い方", exact: true }).click();
      await expect(
        page.getByRole("dialog", { name: "使い方・ショートカット" }),
      ).toBeVisible();
      await page.keyboard.press("Escape");
    } else if (status.cycles % 6 === 4) {
      await page
        .getByRole("separator", { name: "サイドバーの幅", exact: true })
        .focus();
      await page.keyboard.press(status.cycles % 12 < 6 ? "Home" : "End");
    } else {
      await page
        .getByRole("button", { name: `閉じる ${scene.title}`, exact: true })
        .click();
      await quick(scene);
      expect(
        (
          await call("document.read", {
            project_id: project.id,
            node_id: scene.id,
          })
        ).content,
      ).toBe(before + addition);
    }
    status.cycles++;
    if (status.cycles % 12 === 0) {
      await system("self-care.run");
      const cdp = await page.context().newCDPSession(page);
      await cdp.send("HeapProfiler.collectGarbage");
      await cdp.detach();
    }
    const memory = await system("memory.status");
    expect(memory.locked).toBe(false);
    if (memory.sample?.complete) {
      expect(memory.sample.totalBytes).toBeLessThan(4 * 1024 ** 3);
      const heap = await page.evaluate(
        () => performance.memory?.usedJSHeapSize || 0,
      );
      const sample = {
        time: new Date().toISOString(),
        cycle: status.cycles,
        resident_bytes: memory.sample.totalBytes,
        heap_bytes: heap,
        commit: currentVersion,
      };
      status.maximum_resident_bytes = Math.max(
        status.maximum_resident_bytes,
        sample.resident_bytes,
      );
      status.maximum_heap_bytes = Math.max(status.maximum_heap_bytes, heap);
      status.samples.push(sample);
      status.samples = status.samples.slice(-128);
    }
    expect(status.errors).toEqual([]);
    checkpoint();
    if (status.cycles % 12 === 0)
      console.log(
        JSON.stringify({
          cycles: status.cycles,
          resident_mib: Math.round(status.maximum_resident_bytes / 1024 ** 2),
          remaining_minutes: Math.ceil((deadline - Date.now()) / 60000),
        }),
      );
    if (revision() !== currentVersion) {
      await desktop.close();
      await launch();
    }
  }
  status.state = "completed";
} catch (error) {
  status.state = "failed";
  status.errors.push(String(error).slice(0, 4000));
  await page
    ?.screenshot({ path: path.join(output, "failure.png") })
    .catch(() => {});
  process.exitCode = 1;
} finally {
  status.finished_at = new Date().toISOString();
  checkpoint();
  await desktop?.close().catch(() => {});
  if (status.state === "completed")
    fs.rmSync(root, { recursive: true, force: true });
  console.log(
    JSON.stringify({
      state: status.state,
      cycles: status.cycles,
      errors: status.errors,
      status_file: path.join(output, "status.json"),
    }),
  );
}
