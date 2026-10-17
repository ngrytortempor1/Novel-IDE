import { waitForFirstWindow } from "./first-window";
// Deferred CLI acceptance. Fault injection tests the protocol, not real RSS.
import {
  test,
  expect,
  _electron as electron,
  type ElectronApplication,
} from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { randomUUID } from "node:crypto";

test("保護停止で原稿を退避し、期限切れ要求を拒否して確認票を手動で閉じる", async () => {
  test.setTimeout(60000);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "novel-bridge-memory-"));
  let app: ElectronApplication | undefined;
  async function pressure(high: boolean) {
    await app!.evaluate(({ app }, high) => {
      const guard = process
        .getBuiltinModule("module")
        .createRequire(app.getAppPath() + "/package.json")(
        app.getAppPath() + "/dist/main.cjs",
      ).memoryGuard;
      const state = ((globalThis as any).__bridgeMemory ||= {
        original: guard.accept.bind(guard),
      });
      if (!high) {
        guard.accept = state.original;
        return;
      }
      guard.accept = (frame: any) => {
        const sample = structuredClone(frame),
          bytes = 4 * 1024 ** 3 + 64 * 1024 ** 2;
        sample.processes[0].residentBytes += bytes - sample.totalBytes;
        sample.totalBytes = bytes;
        state.original(sample);
      };
      const latest = guard.getState().sample;
      guard.accept({ ...latest, time: Math.max(Date.now(), latest.time + 1) });
    }, high);
  }
  try {
    app = await electron.launch({
      args: process.env.NOVEL_TEST_EXECUTABLE
        ? ["--disable-gpu"]
        : [".", "--disable-gpu"],
      executablePath: process.env.NOVEL_TEST_EXECUTABLE,
      env: {
        ...process.env,
        NOVEL_WORKSPACE: path.join(root, "workspace"),
        NOVEL_USER_DATA: path.join(root, "user"),
      },
    });
    const page = await waitForFirstWindow(app);
    const call = (method: string, params: object = {}) =>
      page.evaluate(({ method, params }) => window.novel.call(method, params), {
        method,
        params,
      });
    const system = (action: string, params: object = {}) =>
      page.evaluate(
        ({ action, params }) => window.novel.system(action, params),
        { action, params },
      );
    await page.getByRole("button", { name: "新しい作品をはじめる" }).click();
    await page.getByLabel("作品名").fill("人工の保護停止");
    await page.getByRole("button", { name: "作品を作成", exact: true }).click();
    const pid = (await call("workspace.list"))[0].id;
    await page
      .getByRole("button", { name: "シーンを追加", exact: true })
      .click();
    await page.getByLabel("タイトル", { exact: true }).fill("人工退避");
    await page.getByRole("button", { name: "追加", exact: true }).click();
    const node = (
      await call("project.structure", { project_id: pid })
    ).nodes.find((n: any) => n.kind === "scene");
    await page.locator(".editor-pane textarea.inputarea").first().focus();
    await page.keyboard.insertText("人工の保存済み正本。");
    await page.keyboard.press("Control+s");
    await expect(page.locator(".saved-state")).toHaveText("✓ 保存済み");
    const saved = await call("document.read", {
      project_id: pid,
      node_id: node.id,
    });
    await expect
      .poll(async () => (await system("memory.status")).monitorAvailable)
      .toBe(true);
    await page.keyboard.insertText("退避する人工本文𠮷é🐈。");
    await pressure(true);
    await expect
      .poll(async () => (await system("memory.status")).phase, {
        timeout: 15000,
      })
      .toBe("blocked");
    const snapshot = await system("memory.resume.status");
    expect(snapshot.failed).toBe(false);
    const incident = snapshot.items.at(-1),
      draft = incident.drafts.find((d: any) => d.node_id === node.id);
    expect(draft.verified).toBe(true);
    const recovery = JSON.parse(
      fs.readFileSync(
        path.join(
          root,
          "workspace/projects",
          pid,
          ".novel/recovery",
          node.id + ".json",
        ),
        "utf8",
      ),
    );
    expect(recovery.content).toContain("退避する人工本文𠮷é🐈。");
    expect(
      fs.readFileSync(
        path.join(root, "workspace/projects", pid, node.path),
        "utf8",
      ),
    ).toBe(saved.content);
    const metadata = fs.readFileSync(
      path.join(root, "workspace/runtime-resume.json"),
      "utf8",
    );
    expect(metadata).not.toContain("退避する人工本文");
    await expect(
      system("memory.capture.draft", {
        request_id: randomUUID(),
        project_id: pid,
        node_id: node.id,
        base_revision: saved.revision,
        revision: "",
        content: "拒否する人工の偽要求",
      }),
    ).rejects.toThrow(/STALE/);
    await expect(
      system("memory.capture.complete", {
        request_id: randomUUID(),
        drafts: [],
        composing: false,
        omitted: 0,
        partial: false,
      }),
    ).rejects.toThrow(/STALE/);
    await expect(
      call("recovery.write", {
        project_id: pid,
        node_id: node.id,
        base_revision: saved.revision,
        revision: "",
        content: "通常経路の拒否確認",
      }),
    ).rejects.toThrow(/MEMORY_LIMIT/);
    await pressure(false);
    await expect
      .poll(async () => (await system("memory.status")).locked, {
        timeout: 10000,
      })
      .toBe(false);
    const panel = page.getByRole("region", {
      name: "メモリ保護からの作業再開",
    });
    await panel.getByRole("button", { name: /の中断を照合/ }).click();
    const close = panel.getByRole("button", {
      name: "4項目を確認して再開票を閉じる",
    });
    await expect(close).toBeDisabled();
    for (const label of [
      "未保存原稿を確認した",
      "保存済み版の違いを確認した",
      "工程と質問を確認した",
      "未適用提案を確認した",
    ])
      await panel.getByLabel(label, { exact: true }).check();
    await close.click();
    await expect
      .poll(
        async () =>
          (await system("memory.resume.status")).items.find(
            (r: any) => r.id === incident.id,
          )?.acknowledged,
      )
      .toBe(true);
    await page.locator(".editor-pane textarea.inputarea").first().focus();
    await page.keyboard.press("Control+z");
    await expect(page.locator(".view-lines").first()).not.toContainText(
      "退避する人工本文",
    );
  } finally {
    if (app) {
      await pressure(false).catch(() => {});
      await app.close();
    }
    const resolved = path.resolve(root);
    if (
      path.dirname(resolved) !== path.resolve(os.tmpdir()) ||
      !path.basename(resolved).startsWith("novel-bridge-memory-")
    )
      throw Error("Unexpected fixture cleanup path");
    fs.rmSync(resolved, {
      recursive: true,
      force: true,
      maxRetries: 8,
      retryDelay: 200,
    });
  }
});
