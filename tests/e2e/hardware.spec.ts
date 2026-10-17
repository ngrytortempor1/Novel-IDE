import { waitForFirstWindow } from "./first-window";
import { test, expect, _electron as electron } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
test("端末校正の実処理・保存・取消・再起動と原稿／権限／出力枠の保持", async () => {
  test.setTimeout(90000);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "novel-hardware-e2e-"));
  let app: Awaited<ReturnType<typeof electron.launch>> | undefined;
  const launch = () =>
    electron.launch({
      executablePath: process.env.NOVEL_TEST_EXECUTABLE,
      args: process.env.NOVEL_TEST_EXECUTABLE ? [] : ["."],
      env: {
        ...process.env,
        NOVEL_WORKSPACE: path.join(root, "workspace"),
        NOVEL_USER_DATA: path.join(root, "user"),
      },
    });
  try {
    app = await launch();
    let page = await waitForFirstWindow(app);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const call = (method: string, params: object = {}) =>
      page.evaluate(
        ({ method, params }) => (window as any).novel.call(method, params),
        { method, params },
      );
    const system = (action: string, params: object = {}) =>
      page.evaluate(
        ({ action, params }) => (window as any).novel.system(action, params),
        { action, params },
      );
    await page.getByRole("button", { name: "新しい作品をはじめる" }).click();
    await page.getByLabel("作品名").fill("校正で変更しない原稿");
    await page.getByRole("button", { name: "作品を作成", exact: true }).click();
    const pid = (await call("workspace.list"))[0].id;
    await page
      .getByRole("button", { name: "シーンを追加", exact: true })
      .click();
    await page.getByLabel("タイトル", { exact: true }).fill("正本");
    await page.getByRole("button", { name: "追加", exact: true }).click();
    const nid = (await call("project.structure", { project_id: pid })).nodes[0]
      .id;
    const input = page.locator(
      '.editor-pane[data-pane="main"] textarea.inputarea',
    );
    await input.focus();
    const original =
      "　校正の対象にはしない本文。𠮷野と🐈とé。｜猫《ねこ》。\n";
    await page.keyboard.insertText(original);
    await page.keyboard.press("Control+s");
    await expect(page.locator(".saved-state")).toHaveText("✓ 保存済み");
    let status = await system("hardware.status");
    await system("hardware.override", {
      expected_profile_revision: status.profile.profile_revision,
      values: { searchDebounceMs: 150 },
      enabled: false,
    });
    await expect
      .poll(async () => (await system("hardware.status")).safe_to_calibrate)
      .toBe(true);
    const before = await call("document.read", {
      project_id: pid,
      node_id: nid,
    });
    const hash = createHash("sha256").update(before.content).digest("hex");
    const run = await system("hardware.calibrate", { mode: "quick" });
    expect(run.running).toBe(true);
    await expect
      .poll(async () => (await system("hardware.status")).calibration.running, {
        timeout: 20000,
      })
      .toBe(false);
    status = await system("hardware.status");
    expect(status.calibration.stage, status.calibration.message).toBe("done");
    expect(status.profile.groups.retrieval.state).toBe("calibrated");
    for (const key of ["display", "export", "reader", "storage"])
      expect(status.profile.groups[key].state).toBe("unmeasured");
    expect(status.settings.continuousCacheChunks).toBeLessThanOrEqual(16);
    expect(status.settings.softTargetMiB).toBeLessThanOrEqual(2048);
    const report = JSON.parse(
      fs.readFileSync(
        path.join(
          root,
          "user/hardware-reports",
          status.profile.evidence + ".json",
        ),
        "utf8",
      ),
    );
    fs.mkdirSync("docs/quality/v1.3.1", { recursive: true });
    fs.writeFileSync(
      "docs/quality/v1.3.1/hardware-calibration.json",
      JSON.stringify(
        {
          version: "1.3.1",
          platform: process.platform,
          graphics_test_mode:
            "No explicit --disable-gpu flag; detected backend may be software; retrieval excludes paint",
          machine: status.machine,
          startup_overhead_ms: status.startup_overhead_ms,
          profile: status.profile,
          report,
        },
        null,
        2,
      ) + "\n",
    );
    expect(report.result.rounds).toBe(3);
    expect(report.result.reads_per_sample).toBe(128);
    expect(report.result.metric).toContain("excludes DOM/paint");
    expect(JSON.stringify(report)).not.toContain("校正の対象にはしない本文");
    expect(fs.readdirSync(path.join(root, "user/hardware-scratch"))).toEqual(
      [],
    );
    const after = await call("document.read", {
      project_id: pid,
      node_id: nid,
    });
    expect(after.revision).toBe(before.revision);
    expect(createHash("sha256").update(after.content).digest("hex")).toBe(hash);
    const revision = status.profile.profile_revision;
    await expect
      .poll(async () => (await system("hardware.status")).safe_to_calibrate)
      .toBe(true);
    await system("hardware.calibrate", { mode: "quick" });
    await system("hardware.activity", {
      ready: true,
      busy: false,
      composing: false,
      dirty: false,
      input_recent: true,
    });
    await expect
      .poll(async () => (await system("hardware.status")).calibration.running, {
        timeout: 10000,
      })
      .toBe(false);
    status = await system("hardware.status");
    expect(status.calibration.stage).toBe("cancelled");
    expect(status.profile.profile_revision).toBe(revision);
    expect(fs.readdirSync(path.join(root, "user/hardware-scratch"))).toEqual(
      [],
    );
    await expect(
      system("hardware.override", {
        expected_profile_revision: revision - 1,
        values: { searchDebounceMs: 400 },
      }),
    ).rejects.toThrow(/CONFLICT/);
    await expect(
      system("hardware.override", {
        expected_profile_revision: revision,
        values: { guardEnabled: false },
      }),
    ).rejects.toThrow();
    await expect(call("runtime.configure", { export_jobs: 4 })).rejects.toThrow(
      /METHOD/,
    );
    const preset = {
      paper: "a4",
      margin_mm: 25,
      font_size: 11,
      chapter_break: true,
      page_numbers: true,
    };
    const job = await call("export.submit", {
      project_id: pid,
      node_ids: [nid],
      format: "html",
      preset,
    });
    await expect
      .poll(
        async () => (await call("export.status", { job_id: job.job_id })).state,
      )
      .toBe("succeeded");
    await expect
      .poll(async () => (await system("hardware.status")).admission.active, {
        timeout: 10000,
      })
      .toBe(0);
    expect(
      (await call("document.read", { project_id: pid, node_id: nid })).content,
    ).toBe(original);
    expect(errors).toEqual([]);
    await app.close();
    app = undefined;
    app = await launch();
    page = await waitForFirstWindow(app);
    await expect(
      page.locator('.editor-pane[data-pane="main"] textarea.inputarea'),
    ).toBeAttached();
    const restored = await system("hardware.status");
    expect(restored.profile.profile_revision).toBe(revision);
    expect(restored.settings.searchDebounceMs).toBe(150);
    expect(restored.profile.groups.retrieval.state).toBe("calibrated");
    expect(
      (await call("document.read", { project_id: pid, node_id: nid })).content,
    ).toBe(original);
  } finally {
    await app?.close();
    const resolved = path.resolve(root);
    if (
      path.dirname(resolved) !== path.resolve(os.tmpdir()) ||
      !path.basename(resolved).startsWith("novel-hardware-e2e-")
    )
      throw Error("Unexpected test cleanup");
    fs.rmSync(resolved, {
      recursive: true,
      force: true,
      maxRetries: 8,
      retryDelay: 200,
    });
  }
});
