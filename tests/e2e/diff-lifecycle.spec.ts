import { waitForFirstWindow } from "./first-window";
import { test, expect, _electron as electron } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { observeInput } from "./failure-evidence";

test("履歴の比較を計算中に繰り返し閉じても例外や本文・Undoの消失がない", async () => {
  // Keep all 100 cycles and 4x CPU throttling. The overall workload allowance
  // includes slower hosted Windows runners; individual operations stay bounded.
  test.setTimeout(300_000);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "novel-diff-lifecycle-"));
  const desktop = await electron.launch({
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
  const errors: string[] = [];
  let succeeded = false;
  const page = await waitForFirstWindow(desktop);
  await observeInput(desktop, page);
  page.on("pageerror", (e) => errors.push(e.stack || e.message));
  const call = (method: string, params: object = {}) =>
    page.evaluate(
      ({ method, params }) => (window as any).novel.call(method, params),
      { method, params },
    );
  try {
    await page.evaluate(() => {
      const target = window as any;
      target.__saveFailureAlerts = [];
      new MutationObserver(() => {
        for (const node of document.querySelectorAll(".status-message[data-error='true'], .notification.error")) {
          const text = node.textContent?.slice(0, 2000);
          if (text && !target.__saveFailureAlerts.includes(text)) {
            target.__saveFailureAlerts.push(text);
            target.__saveFailureAlerts = target.__saveFailureAlerts.slice(-20);
          }
        }
      }).observe(document.documentElement, { subtree: true, childList: true, characterData: true });
    });
    await page.getByRole("button", { name: "新しい作品をはじめる" }).click();
    await page.getByLabel("作品名").fill("比較画面の寿命・人工検査");
    await page.getByRole("button", { name: "作品を作成", exact: true }).click();
    const project = (await call("workspace.list"))[0].id;
    await page
      .getByRole("button", { name: "シーンを追加", exact: true })
      .click();
    await page.getByLabel("タイトル", { exact: true }).fill("保持する本文");
    await page.getByRole("button", { name: "追加", exact: true }).click();
    const input = page.locator(
      '.editor-pane[data-pane="main"] textarea.inputarea',
    );
    await input.focus();
    const baseline = Array.from(
      { length: 1200 },
      (_, i) => `段落${i}　人工の文章。𠮷野とéと🐈を保持する。\n`,
    ).join("");
    await page.keyboard.insertText(baseline);
    await page.keyboard.press("Control+s");
    await expect(page.locator(".saved-state")).toHaveText("✓ 保存済み");
    const node = (await call("project.structure", { project_id: project }))
      .nodes[0];
    await page.keyboard.press("Control+End");
    const addition = "保持する追記。";
    await page.keyboard.insertText(addition);
    await page.keyboard.press("Control+s");
    await expect
      .poll(
        async () =>
          (
            await call("document.read", {
              project_id: project,
              node_id: node.id,
            })
          ).content,
      )
      .toBe(baseline + addition);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    for (let i = 0; i < 100; i++) {
      await page
        .getByRole("button", { name: "履歴", exact: true })
        .first()
        .click();
      await page
        .locator(".history-list button")
        .nth(i % 2)
        .click();
      await page.locator(".monaco-diff-editor").waitFor({ state: "attached" });
      // Close as soon as the widget mounts, without waiting for its worker result.
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);
      expect(errors).toEqual([]);
    }
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
    await input.focus();
    await page.keyboard.press("Control+z");
    await page.keyboard.press("Control+s");
    await expect
      .poll(
        async () =>
          (
            await call("document.read", {
              project_id: project,
              node_id: node.id,
            })
          ).content,
      )
      .toBe(baseline);
    await page.keyboard.press("Control+y");
    await page.keyboard.press("Control+s");
    await expect
      .poll(
        async () =>
          (
            await call("document.read", {
              project_id: project,
              node_id: node.id,
            })
          ).content,
      )
      .toBe(baseline + addition);
    await cdp.detach();
    expect(errors).toEqual([]);
    succeeded = true;
  } catch (error) {
    // Capture the cause, not just the saved-state label. Diagnostics omit
    // manuscript text; this fixture contains only the synthetic test document.
    const state = {
      saved: await page.locator(".saved-state").allTextContents().catch(() => []),
      alerts: await page.locator(".conflict[role='alert'], .status-message[data-error='true'], .notification.error").allTextContents().catch(() => []),
      recentErrors: await page.evaluate(() => (window as any).__saveFailureAlerts).catch(() => []),
      diagnostics: await call("diagnostics.list").catch((e) => String(e)),
      rendererErrors: errors,
    };
    await test.info().attach("save-failure-state", {
      body: JSON.stringify(state, null, 2), contentType: "application/json",
    });
    throw error;
  } finally {
    await desktop.close();
    // Keep failure fixtures; remove only this known temporary test root on success.
    if (
      succeeded &&
      path.dirname(path.resolve(root)) === path.resolve(os.tmpdir())
    ) {
      await fs.promises.rm(root, {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 50,
      });
    }
  }
});
