import { waitForFirstWindow } from "./first-window";
// Deferred B001 acceptance: execute by CLI after B001-B065 implementation.
import {
  test,
  expect,
  _electron as electron,
  type ElectronApplication,
  type Page,
} from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";

test("今日の机は原稿・参照・作業・集中表示を開き、再起動と変更確認でも作業を勝手に進めない", async () => {
  test.setTimeout(180000);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "novel-today-desk-e2e-"));
  let app: ElectronApplication | undefined;
  let page!: Page;
  const errors: string[] = [];
  const launch = async () => {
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
    page = await waitForFirstWindow(app);
    page.on("pageerror", (error) => errors.push(error.stack || error.message));
  };
  const call = (method: string, params: any = {}) =>
    page.evaluate(
      ({ method, params }) => (window as any).novel.call(method, params),
      { method, params },
    );
  try {
    await launch();
    await page!.getByRole("button", { name: "新しい作品をはじめる" }).click();
    await page!.getByLabel("作品名").fill("人工の執筆机");
    await page!
      .getByRole("button", { name: "作品を作成", exact: true })
      .click();
    const pid = (await call("workspace.list"))[0].id;
    const add = async (title: string, kind = "scene") => {
      if (kind === "character")
        await page
          .locator(".sidebar-footer")
          .getByRole("button", { name: "人物", exact: true })
          .click();
      else
        await page
          .getByRole("button", { name: "シーンを追加", exact: true })
          .click();
      await page.getByLabel("タイトル", { exact: true }).fill(title);
      await page.getByRole("button", { name: "追加", exact: true }).click();
      await expect(page.getByRole("tab", { name: title })).toBeVisible();
      return (await call("project.structure", { project_id: pid })).nodes.find(
        (n: any) => n.title === title,
      );
    };
    const a = await add("場面甲"),
      b = await add("場面乙"),
      c = await add("人物甲", "character");
    for (const [node, content] of [
      [a, "𠮷と猫。\r\n"],
      [b, "人工の第二場面"],
      [c, "人工の人物設定"],
    ] as const) {
      const doc = await call("document.read", {
        project_id: pid,
        node_id: node.id,
      });
      await call("document.write", {
        project_id: pid,
        node_id: node.id,
        revision: doc.revision,
        content,
      });
    }
    const task = await call("writing_task.plan", {
      project_id: pid,
      task_id: randomUUID(),
      scope: [a.id, c.id],
      goal: "待機の人工作業",
      steps: ["著者が引用を確認"],
    });
    // Questions are a Host/Core operation, not a renderer IPC method. Seed the
    // isolated fixture through the real Core; do not widen production IPC for a test.
    const fixtureToken = randomUUID();
    const ask = spawnSync(
      process.env.NOVEL_TEST_CORE ||
        path.resolve(
          "target/release",
          process.platform === "win32" ? "novel-core.exe" : "novel-core",
        ),
      [
        path.join(root, "workspace"),
        path.resolve(
          process.platform === "win32"
            ? "resources/platforms/win32-x64"
            : "resources",
        ),
      ],
      {
        encoding: "utf8",
        timeout: 10000,
        windowsHide: true,
        env: { ...process.env, NOVEL_RPC_TOKEN: fixtureToken },
        input:
          JSON.stringify({
            id: "fixture",
            api_version: "1.0",
            actor: "ui",
            token: fixtureToken,
            method: "writing_task.ask",
            params: {
              project_id: pid,
              task_id: task.data.id,
              revision: task.revision,
              question: {
                id: randomUUID(),
                question: "人工の未回答",
                reason: "著者が決める",
                options: ["甲", "乙"],
              },
            },
          }) + "\n",
      },
    );
    expect(ask.status, ask.stderr).toBe(0);
    const asked = JSON.parse(ask.stdout.trim());
    expect(asked.error).toBeUndefined();
    const taskBefore = await call("writing_task.get", {
      project_id: pid,
      task_id: task.data.id,
    });
    const before = await call("document.read", {
      project_id: pid,
      node_id: a.id,
    });
    const goals = await call("writing.goals.get", { project_id: pid });
    await call("writing.goals.set", {
      project_id: pid,
      revision: goals.revision,
      data: { ...goals.data, deadline: "2000-01-01", daily_target: 1200 },
    });
    await page
      .getByRole("button", { name: "今日の執筆机を開く", exact: true })
      .click();
    let dialog = page.getByRole("dialog", { name: "今日の執筆机" });
    await expect(dialog.getByText(/一日の目標：1,200文字/)).toBeVisible();
    const row = dialog
      .getByRole("list", { name: "今日の場面候補" })
      .getByRole("listitem")
      .filter({ has: page.getByText("場面甲", { exact: true }) });
    await row.getByRole("button", { name: "この場面を選ぶ" }).click();
    await dialog
      .getByRole("checkbox", { name: "原稿と必要な参照に集中する" })
      .check();
    await dialog.getByLabel("テーマ").selectOption("light");
    await dialog.getByLabel("文字サイズ", { exact: true }).fill("22");
    await dialog
      .getByRole("button", { name: "この机を保存して執筆を始める" })
      .click();
    await expect(dialog).toBeHidden();
    await expect(page.locator(".app")).toHaveClass(
      /is-focused.*is-desk-focused/,
    );
    await expect(
      page.getByRole("tab", { name: "場面甲", exact: true }),
    ).toHaveAttribute("aria-selected", "true");
    await expect(page.locator(".reference-pane")).toBeVisible();
    await expect(
      page.locator('.reference-pane .editor-pane[data-pane="reference"]'),
    ).toBeVisible();
    await expect(page.locator(".reference-pane")).toContainText("人物甲");
    await expect(page.locator(".writing-panel")).toContainText("人工の未回答");
    expect(
      await call("writing_task.get", {
        project_id: pid,
        task_id: task.data.id,
      }),
    ).toEqual(taskBefore);
    expect(
      (await call("document.read", { project_id: pid, node_id: a.id })).content,
    ).toBe(before.content);
    const saved = await call("desk.saved", { project_id: pid });
    expect(saved.selection.profile).toMatchObject({
      node_id: a.id,
      reference_ids: [c.id],
      task_id: task.data.id,
      focus: true,
      theme: "light",
      font_size: 22,
    });
    await expect
      .poll(async () => (await call("settings.get")).deskFocus)
      .toBe(true);
    await app!.close();
    app = undefined;
    await launch();
    await page
      .locator('.editor-pane[data-pane="main"] textarea.inputarea')
      .focus();
    await expect(page.locator(".app")).toHaveClass(/is-desk-focused/);
    await page.keyboard.press("Escape");
    await expect(page.locator(".app")).not.toHaveClass(/is-focused/);
    await page
      .getByRole("button", { name: "今日の執筆机を開く", exact: true })
      .click();
    dialog = page.getByRole("dialog", { name: "今日の執筆机" });
    await dialog.locator("summary").filter({ hasText: "保存した机：" }).click();
    await dialog
      .getByRole("button", { name: "保存した机を開く", exact: true })
      .click();
    await expect(dialog).toBeHidden();
    await expect(page.locator(".writing-panel")).toContainText("人工の未回答");
    expect(
      await call("writing_task.get", {
        project_id: pid,
        task_id: task.data.id,
      }),
    ).toEqual(taskBefore);
    const ref = await call("document.read", { project_id: pid, node_id: c.id });
    await call("document.write", {
      project_id: pid,
      node_id: c.id,
      revision: ref.revision,
      content: "変更済みの人工設定",
    });
    await page.keyboard.press("Escape");
    await page
      .getByRole("button", { name: "今日の執筆机を開く", exact: true })
      .click();
    dialog = page.getByRole("dialog", { name: "今日の執筆机" });
    await dialog.locator("summary").filter({ hasText: "保存した机：" }).click();
    await expect(dialog.getByText(/本文が変更されています/)).toBeVisible();
    await expect(
      dialog.getByRole("button", { name: "保存した机を開く", exact: true }),
    ).toBeDisabled();
    await dialog
      .getByRole("checkbox", { name: "変更を確認し、現在版で開く" })
      .check();
    await dialog
      .getByRole("button", { name: "保存した机を開く", exact: true })
      .click();
    await expect(dialog).toBeHidden();
    await expect(page.locator(".reference-pane .view-lines")).toContainText(
      "変更済みの人工設定",
    );
    expect(
      await call("writing_task.get", {
        project_id: pid,
        task_id: task.data.id,
      }),
    ).toEqual(taskBefore);
    await page.keyboard.press("Control+s");
    await expect
      .poll(
        async () =>
          (await call("document.read", { project_id: pid, node_id: a.id }))
            .content,
      )
      .toBe(before.content);
    expect(errors).toEqual([]);
  } catch (error) {
    await page
      .screenshot({ path: test.info().outputPath("failure.png") })
      .catch(() => {});
    throw error;
  } finally {
    if (app) await app.close();
    const resolved = path.resolve(root);
    if (
      path.dirname(resolved) !== path.resolve(os.tmpdir()) ||
      !path.basename(resolved).startsWith("novel-today-desk-e2e-")
    )
      throw new Error("Unexpected desk fixture cleanup path");
    fs.rmSync(resolved, {
      recursive: true,
      force: true,
      maxRetries: 8,
      retryDelay: 200,
    });
  }
});
