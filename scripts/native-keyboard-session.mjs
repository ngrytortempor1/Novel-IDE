import { _electron as electron, expect } from "@playwright/test";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Prepare only synthetic data. All task UI and keyboard input is native sky.
const args = process.argv.slice(2);
if (!args.includes("--run") || process.platform !== "win32")
  throw Error("Explicit --run on Windows required");
const output = path.resolve(
  args.find((a) => a.startsWith("--output="))?.slice(9) ||
    `.native-keyboard/report-${Date.now()}.json`,
);
if (fs.existsSync(output)) throw Error("Choose a fresh report");
const root = fs.mkdtempSync(path.join(os.tmpdir(), "novel-native-keyboard-"));
const control = path.join(root, "control.json");
const report = {
  status: "preparing",
  started_at: new Date().toISOString(),
  runner_pid: process.pid,
  fixture_root: root,
  control_file: control,
  methodology:
    "Synthetic fixture preparation via Core; subsequent task UI through native sky only. Read-only DOM/key/focus/manuscript checkpoints supplement actual Narrator speech recap. No screen-reader acceptance inferred by this script.",
  projects: [],
  checkpoints: [],
  renderer_errors: [],
};
const checkpoint = () => {
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output + ".pending", JSON.stringify(report, null, 2) + "\n");
  fs.renameSync(output + ".pending", output);
};
let desktop, page;
try {
  desktop = await electron.launch({
    executablePath: process.env.NOVEL_TEST_EXECUTABLE,
    args: process.env.NOVEL_TEST_EXECUTABLE
      ? ["--disable-gpu"]
      : [".", "--disable-gpu"],
    env: {
      ...process.env,
      NOVEL_WORKSPACE: path.join(root, "workspace"),
      NOVEL_USER_DATA: path.join(root, "user"),
    },
  });
  page = await desktop.firstWindow();
  page.on("pageerror", (e) =>
    report.renderer_errors.push(e.stack || e.message),
  );
  report.app_main_pid = await desktop.evaluate(() => process.pid);
  report.runtime_versions = await desktop.evaluate(() => process.versions);
  report.application_version = await desktop.evaluate(({ app }) =>
    app.getVersion(),
  );
  report.packaged = Boolean(process.env.NOVEL_TEST_EXECUTABLE);
  if (process.env.NOVEL_TEST_EXECUTABLE) {
    const dir = path.dirname(process.env.NOVEL_TEST_EXECUTABLE);
    report.app_asar_sha256 = createHash("sha256")
      .update(fs.readFileSync(path.join(dir, "resources/app.asar")))
      .digest("hex");
  }
  const call = (method, params = {}) =>
    page.evaluate(({ method, params }) => window.novel.call(method, params), {
      method,
      params,
    });
  await expect(
    page.getByRole("button", { name: "新しい作品をはじめる" }),
  ).toBeVisible();
  for (const title of ["読み上げ確認・朝の作品", "読み上げ確認・夜の作品"]) {
    const project = await call("project.create", { name: title });
    const node = await call("node.create", {
      project_id: project.id,
      title: "第一場面・検査用",
      kind: "scene",
      content: "# 読み上げの確認\r\n\r\n人工の原稿。夜空を見上げた。\r\n",
    });
    report.projects.push({ ...project, node });
  }
  await call("settings.set", {
    active_project: report.projects[0].id,
    tabs: [],
    active: "",
    aiVisible: false,
    bottom: false,
    theme: "dark",
    panel: "explorer",
  });
  await page.reload();
  await expect(page.getByLabel("作品を切替")).toHaveValue(
    report.projects[0].id,
  );
  await page.evaluate(() => {
    window.__nativeKeyboard = [];
    for (const type of ["keydown", "focusin", "click"])
      document.addEventListener(
        type,
        (e) => {
          window.__nativeKeyboard.push({
            type,
            trusted: e.isTrusted,
            time: performance.now(),
            key: e.key,
            code: e.code,
            keyCode: e.keyCode,
            ctrl: e.ctrlKey,
            alt: e.altKey,
            shift: e.shiftKey,
            detail: e.detail,
            target:
              e.target.getAttribute?.("aria-label") ||
              e.target.textContent?.slice(0, 100),
          });
          window.__nativeKeyboard = window.__nativeKeyboard.slice(-1000);
        },
        true,
      );
  });
  report.status = "waiting_for_native_keyboard_and_narrator";
  checkpoint();
  console.log(
    JSON.stringify({
      status: report.status,
      output,
      root,
      control,
      app_main_pid: report.app_main_pid,
    }),
  );
  let deadline = Date.now() + 60 * 60_000;
  const seen = new Set();
  while (!page.isClosed() && Date.now() < deadline) {
    let command;
    try {
      command = JSON.parse(fs.readFileSync(control, "utf8"));
    } catch {}
    if (command?.id && !seen.has(command.id)) {
      seen.add(command.id);
      if (command.command === "finish") break;
      if (command.command !== "snapshot") throw Error("Use snapshot or finish");
      const state = await page.evaluate(() => ({
        title: document.title,
        theme: document.documentElement.dataset.theme,
        viewport: { width: innerWidth, height: innerHeight },
        active_label: document.activeElement?.getAttribute("aria-label"),
        active_text: document.activeElement?.textContent?.slice(0, 120),
        dialog: document
          .querySelector('[role="dialog"]')
          ?.getAttribute("aria-label"),
        saved_state: document.querySelector(".saved-state")?.textContent,
        events: window.__nativeKeyboard,
      }));
      const manuscripts = [];
      for (const project of report.projects) {
        const p = path.join(
          root,
          "workspace/projects",
          project.id,
          project.node.path,
        );
        const content = fs.readFileSync(p);
        manuscripts.push({
          project_id: project.id,
          content: content.toString("utf8"),
          sha256: createHash("sha256").update(content).digest("hex"),
        });
      }
      report.checkpoints.push({
        label: String(command.label || "snapshot"),
        time: new Date().toISOString(),
        state,
        manuscripts,
      });
      checkpoint();
      deadline = Date.now() + 60 * 60_000;
      console.log(JSON.stringify({ snapshot: command.label }));
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  report.status = "recorded_pending_native_review; not_an_acceptance_claim";
} catch (e) {
  report.status = "failed";
  report.failure = e.stack || String(e);
  process.exitCode = 1;
} finally {
  await desktop?.close().catch(() => {});
  report.finished_at = new Date().toISOString();
  checkpoint();
  console.log(JSON.stringify({ status: report.status, output }));
}
