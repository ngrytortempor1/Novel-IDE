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
        !item.startsWith("--deadline=") &&
        !item.startsWith("--duration-ms=") &&
        !item.startsWith("--dataset=") &&
        !item.startsWith("--min-cycles=") &&
        !item.startsWith("--output="),
    )
)
  throw new Error(
    "Use --deadline=ISO or --duration-ms=1000..86400000, --min-cycles=0..100000, --dataset=small|large, --output=directory",
  );
const argument = process.argv.find((item) => item.startsWith("--deadline="));
const durationArgument = process.argv.find((item) =>
  item.startsWith("--duration-ms="),
);
const duration = durationArgument ? Number(durationArgument.slice(14)) : 30_000;
const minimumCycles = Number(process.argv.find(item => item.startsWith("--min-cycles="))?.slice(13) || 0);
if (!Number.isSafeInteger(minimumCycles) || minimumCycles < 0 || minimumCycles > 100000)
  throw new Error("Specify a valid minimum cycle count");
const dataset =
  process.argv.find((item) => item.startsWith("--dataset="))?.slice(10) ||
  "small";
if (!["small", "large"].includes(dataset))
  throw new Error("Dataset must be small or large");
const sceneCount = dataset === "large" ? 500 : 12;
const cardCount = dataset === "large" ? 1000 : 48;
const eventCount = dataset === "large" ? 300 : 12;
if (
  !Number.isSafeInteger(duration) ||
  duration < 1000 ||
  duration > 86_400_000 ||
  (argument && durationArgument)
)
  throw new Error("Specify one valid deadline or duration");
let deadline = argument
  ? Date.parse(argument.slice(11))
  : Date.now() + duration;
if (!Number.isFinite(deadline) || deadline <= Date.now())
  throw new Error("A future --deadline=ISO timestamp is required");
const root = fs.mkdtempSync(path.join(os.tmpdir(), "novel-quality-soak-"));
const workspace = path.join(root, "workspace"),
  snapshot = path.join(root, "app");
const output = path.resolve(
  process.argv.find((item) => item.startsWith("--output="))?.slice(9) ||
    path.join(repo, ".quality-soak", `run-${Date.now()}`),
);
if (fs.existsSync(path.join(output, "status.json")))
  throw new Error(
    `Existing soak evidence would be overwritten: ${output}; choose a fresh directory`,
  );
fs.mkdirSync(output, { recursive: true });
const status = {
  started_at: new Date().toISOString(),
  deadline: new Date(deadline).toISOString(),
  state: "starting",
  fixture_root: root,
  cycles: 0,
  minimum_cycles: minimumCycles,
  errors: [],
  samples: [],
  versions: [],
  maximum_resident_bytes: 0,
  maximum_heap_bytes: 0,
  dataset: {
    size: dataset,
    scenes: sceneCount,
    cards: cardCount,
    events: eventCount,
    links: dataset === "large" ? 2000 : 0,
    initial_utf16_units: 0,
  },
  operation_counts: {
    edits: 0,
    undo_redo: 0,
    tab_switch_undo_redo: 0,
    board: 0,
    preview: 0,
    history_diff: 0,
    theme_dialog: 0,
    tab_reopen: 0,
  },
  memory_samples: 0,
  gc_checkpoints: [],
  undo_step_histogram: {},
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
const expectedContent = new Map();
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
  const coreClosed = new Promise((resolve) => core.once("close", resolve));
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
    for (let i = 0; i < sceneCount; i++) {
      const text = `# 場面 ${i + 1}\n\n　日本語と𠮷・é・😀を失わずに保存する。\n\n## 次の場面\n\n物語は続く。\n`;
      const content =
        dataset === "large"
          ? text + "あいうえおかきくけこ".repeat(200).slice(text.length)
          : text;
      const scene = await rpc("node.create", {
        project_id: project.id,
        kind: "scene",
        title: `点検原稿 ${String(i + 1).padStart(2, "0")}`,
        content,
      });
      scenes.push(scene);
      expectedContent.set(scene.id, content);
      status.dataset.initial_utf16_units += content.length;
    }
    const research = await rpc("research.get", { project_id: project.id });
    research.cards = Array.from({ length: cardCount }, (_, i) => ({
      id: randomUUID(),
      kind: "note",
      title: `点検付箋 ${i + 1}`,
      text: "一時作品のメモ。".repeat(12),
      color: ["yellow", "pink", "blue", "green"][i % 4],
      node_id: scenes[i % sceneCount].id,
      x: dataset === "large" ? (i % 20) * 190 : (i % 8) * 220,
      y:
        dataset === "large" ? Math.floor(i / 20) * 76 : Math.floor(i / 8) * 185,
    }));
    research.links =
      dataset === "large"
        ? Array.from({ length: 2000 }, (_, i) => ({
            id: randomUUID(),
            from: research.cards[i % cardCount].id,
            to: research.cards[
              (i + 1 + Math.floor(i / cardCount) * 7) % cardCount
            ].id,
            label: "点検接続",
          }))
        : [];
    research.events = scenes.slice(0, eventCount).map((scene, i) => ({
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
    await coreClosed;
  }
}

async function launch() {
  fs.mkdirSync(snapshot, { recursive: true });
  const snapshotDist = path.resolve(snapshot, "dist");
  if (
    path.relative(root, snapshotDist).startsWith("..") ||
    !path.relative(root, snapshotDist)
  )
    throw new Error(
      "Snapshot removal must stay inside the dedicated fixture root",
    );
  fs.rmSync(snapshotDist, { force: true, recursive: true });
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
    soak_script_sha256: hash(path.join(repo, "scripts/quality-soak.mjs")),
    started_at: new Date().toISOString(),
  };
  status.versions.push(version);
  desktop = await electron.launch({
    args: process.env.NOVEL_TEST_EXECUTABLE
      ? ["--disable-gpu"]
      : [snapshot, "--disable-gpu"],
    executablePath: process.env.NOVEL_TEST_EXECUTABLE,
    env: {
      ...process.env,
      DISPLAY: process.env.DISPLAY || ":102",
      NOVEL_WORKSPACE: workspace,
      NOVEL_USER_DATA: path.join(root, "user"),
    },
  });
  page = await desktop.firstWindow();
  page.on("pageerror", (error) => {
    status.errors.push((error.stack || error.message).slice(0, 4000));
  });
  await expect(page.getByLabel("作品を切替")).toHaveValue(project.id);
  await page.getByRole("button", { name: "作品", exact: true }).click();
  // If explorer was active the click hides it; restore a stable initial layout.
  if (!(await page.locator(".sidebar").isVisible()))
    await page.getByRole("button", { name: "作品", exact: true }).click();
  status.state = "running";
  version.packaged = Boolean(process.env.NOVEL_TEST_EXECUTABLE);
  if (process.env.NOVEL_TEST_EXECUTABLE) {
    version.app_asar_sha256 = hash(
      path.join(
        path.dirname(process.env.NOVEL_TEST_EXECUTABLE),
        "resources/app.asar",
      ),
    );
    version.core_sha256 = hash(
      path.join(
        path.dirname(process.env.NOVEL_TEST_EXECUTABLE),
        "resources/bin",
        process.platform === "win32" ? "novel-core.exe" : "novel-core",
      ),
    );
  } else {
    version.core_sha256 = hash(
      path.join(
        repo,
        "target/release",
        process.platform === "win32" ? "novel-core.exe" : "novel-core",
      ),
    );
  }
  version.environment = {
    os: os.type(),
    release: os.release(),
    arch: os.arch(),
    cpu: os.cpus()[0]?.model.trim(),
    total_ram_bytes: os.totalmem(),
    gpu_disabled: true,
    versions: await desktop.evaluate(() => ({
      electron: process.versions.electron,
      node: process.versions.node,
      chrome: process.versions.chrome,
    })),
  };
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

async function verifyUndoRedo(scene, before, after) {
  let steps = 0;
  let value = after;
  // CDP insertText with a newline can create several normal Monaco Undo groups.
  // Require all groups to remain usable, without assuming one key reverses the batch.
  while (value !== before && steps < 8) {
    await editor().focus();
    await page.keyboard.press("Control+z");
    await page.keyboard.press("Control+s");
    await expect(page.locator(".saved-state")).toHaveText("✓ 保存済み");
    value = (
      await call("document.read", { project_id: project.id, node_id: scene.id })
    ).content;
    expect(value.startsWith(before)).toBe(true);
    steps++;
  }
  expect(value).toBe(before);
  expect(steps).toBeGreaterThan(0);
  for (let i = 0; i < steps; i++) {
    await editor().focus();
    await page.keyboard.press("Control+y");
  }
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
    .toBe(after);
  status.undo_step_histogram[steps] =
    (status.undo_step_histogram[steps] || 0) + 1;
}

try {
  checkpoint();
  await seed();
  await launch();
  status.operation_started_at = new Date().toISOString();
  if (!argument) {
    deadline = Date.now() + duration;
    status.deadline = new Date(deadline).toISOString();
  }
  while (Date.now() < deadline || status.cycles < minimumCycles) {
    const scene = scenes[status.cycles % scenes.length];
    await quick(scene);
    let before = (
      await call("document.read", { project_id: project.id, node_id: scene.id })
    ).content;
    await editor().focus();
    expect(before).toBe(expectedContent.get(scene.id));
    if (dataset === "small" && before.length > 8000) {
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
    await verifyUndoRedo(scene, before, before + addition);
    expectedContent.set(scene.id, before + addition);
    status.operation_counts.edits++;
    status.operation_counts.undo_redo++;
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
      await expect(page.locator(".planning-index button")).toHaveCount(
        Math.min(50, cardCount),
      );
      await expect(page.locator(".planning-pagination")).toContainText(
        `${cardCount}枚・${status.dataset.links}接続`,
      );
      if (cardCount > 50) {
        await page
          .getByRole("button", { name: "次の50件", exact: true })
          .click();
        await expect(page.locator(".planning-index button").first()).toHaveText(
          "点検付箋 51",
        );
        await page
          .getByRole("button", { name: "前の50件", exact: true })
          .click();
      }
      await page
        .getByRole("button", { name: "時系列管理", exact: true })
        .click();
      await expect(page.locator(".timeline-event")).toHaveCount(
        Math.min(50, eventCount),
      );
      await expect(page.locator(".planning-pagination")).toContainText(
        `${eventCount}件`,
      );
      if (eventCount > 50) {
        await page
          .getByRole("button", { name: "次の50件", exact: true })
          .click();
        await expect(page.locator(".timeline-event strong").first()).toHaveText(
          "点検出来事 51",
        );
        await page
          .getByRole("button", { name: "前の50件", exact: true })
          .click();
      }
      await page
        .getByRole("button", { name: "原稿に戻る", exact: true })
        .click();
      status.operation_counts.board++;
    } else if (status.cycles % 6 === 2) {
      await page
        .getByRole("button", { name: "プレビュー", exact: true })
        .click();
      status.operation_counts.preview++;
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
      status.operation_counts.theme_dialog++;
    } else if (status.cycles % 6 === 4) {
      await page
        .getByRole("button", { name: "履歴", exact: true })
        .first()
        .click();
      await expect(
        page.getByRole("dialog", { name: "ローカル履歴", exact: true }),
      ).toBeVisible();
      await page.locator(".history-list button").first().click();
      await expect(
        page.getByRole("dialog", { name: "履歴の比較", exact: true }),
      ).toBeVisible();
      await expect(
        page.locator(".diff-container .monaco-diff-editor"),
      ).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);
      status.operation_counts.history_diff++;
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
      status.operation_counts.tab_reopen++;
    }
    if (status.cycles % 6 === 2) {
      await quick(scenes[(status.cycles + 1) % scenes.length]);
      await quick(scene);
      await verifyUndoRedo(scene, before, before + addition);
      status.operation_counts.tab_switch_undo_redo++;
    }
    const tabs = page.locator('.tabs [role="tab"]');
    while ((await tabs.count()) > 12) {
      const oldTitle = (await tabs.first().textContent()).trim();
      // Closing saved old tabs limits the user's active editing set without deleting manuscripts.
      await page
        .getByRole("button", { name: `閉じる ${oldTitle}`, exact: true })
        .click();
    }
    status.cycles++;
    if (status.cycles % 60 === 0) {
      await system("self-care.run");
      const cdp = await page.context().newCDPSession(page);
      await cdp.send("HeapProfiler.collectGarbage");
      await cdp.detach();
      status.gc_checkpoints.push({
        cycle: status.cycles,
        time: new Date().toISOString(),
      });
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
      status.memory_samples++;
      status.samples = status.samples.slice(-2000);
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
    if (!process.env.NOVEL_TEST_EXECUTABLE && revision() !== currentVersion) {
      await desktop.close();
      await launch();
    }
  }
  status.operation_finished_at = new Date().toISOString();
  status.operation_duration_ms =
    Date.parse(status.operation_finished_at) -
    Date.parse(status.operation_started_at);
  status.operation_coverage_complete = Object.values(
    status.operation_counts,
  ).every((n) => n > 0);
  if (dataset === "large") expect(status.memory_samples).toBeGreaterThan(0);
  status.final_manuscript_sha256 = {};
  for (const scene of scenes) {
    const saved = await call("document.read", {
      project_id: project.id,
      node_id: scene.id,
    });
    expect(saved.content).toBe(expectedContent.get(scene.id));
    status.final_manuscript_sha256[scene.id] = createHash("sha256")
      .update(saved.content)
      .digest("hex");
  }
  const finalResearch = await call("research.get", { project_id: project.id });
  expect(finalResearch.cards.length).toBe(cardCount);
  expect(finalResearch.events.length).toBe(eventCount);
  expect(finalResearch.links.length).toBe(status.dataset.links);
  await desktop.close();
  desktop = undefined;
  await launch();
  status.restart_checks = [];
  for (const scene of [
    scenes[0],
    scenes[(status.cycles - 1) % scenes.length],
    scenes.at(-1),
  ]) {
    await quick(scene);
    const restored = await call("document.read", {
      project_id: project.id,
      node_id: scene.id,
    });
    expect(restored.content).toBe(expectedContent.get(scene.id));
    status.restart_checks.push({
      node_id: scene.id,
      sha256: createHash("sha256").update(restored.content).digest("hex"),
    });
  }
  expect(status.errors).toEqual([]);
  await page.screenshot({ path: path.join(output, "completed.png") });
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
  // Preserve the isolated fixture for post-run hash checks and restart acceptance.
  console.log(
    JSON.stringify({
      state: status.state,
      cycles: status.cycles,
      errors: status.errors,
      status_file: path.join(output, "status.json"),
    }),
  );
}
