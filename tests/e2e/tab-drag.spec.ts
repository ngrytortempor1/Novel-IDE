import { waitForFirstWindow } from "./first-window";
import { test, expect, _electron as electron } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { waitForStartupSettings } from "./startup-settings";

test("タブを並べ替え、自分自身へ戻し、別ペインへ移しても本文とUndo・再起動後の順序を保つ", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "novel-tab-drag-"));
  const launch = () =>
    electron.launch({
      executablePath: process.env.NOVEL_TEST_EXECUTABLE,
      args: process.env.NOVEL_TEST_EXECUTABLE
        ? ["--disable-gpu"]
        : [".", "--disable-gpu"],
      env: {
        ...process.env,
        NOVEL_USER_DATA: path.join(root, "user"),
        NOVEL_WORKSPACE: path.join(root, "workspace"),
      },
    });
  let desktop = await launch();
  let page = await waitForFirstWindow(desktop);
  const errors: string[] = [];
  const observe = () =>
    page.on("pageerror", (e) => errors.push(e.stack || e.message));
  const call = (method: string, params = {}) =>
    page.evaluate(
      ({ method, params }) => (window as any).novel.call(method, params),
      { method, params },
    );
  observe();
  try {
    await waitForStartupSettings(page);
    const project = await call("project.create", {
      name: "タブ移動の人工検査",
    });
    const nodes = [];
    for (const [title, kind, content] of [
      ["第一場面", "scene", "第一の人工原稿。\r\n"],
      ["第二場面", "scene", "第二の人工原稿。\r\n"],
      ["人物資料", "character", "人工の人物資料。\r\n"],
    ])
      nodes.push(
        await call("node.create", {
          project_id: project.id,
          title,
          kind,
          content,
        }),
      );
    await call("settings.set", {
      active_project: project.id,
      tabs: nodes.map((n) => ({ id: n.id, project_id: project.id })),
      active: nodes[0].id,
      secondary: nodes[1].id,
      reference: nodes[2].id,
      split: true,
      aiVisible: false,
      bottom: false,
    });
    await page.reload();
    await expect(page.locator(".editor-pane")).toHaveCount(3);
    const titles = () => page.getByRole("tab").allTextContents();
    await expect.poll(titles).toEqual(["第一場面", "第二場面", "人物資料"]);
    const main = page.locator(
      '.editor-pane[data-pane="main"] textarea.inputarea',
    );
    await main.focus();
    await page.keyboard.press("Control+End");
    await page.keyboard.insertText("追記𠮷と結合é・🐈");
    await page.keyboard.press("Control+s");
    const contentA = "第一の人工原稿。\r\n追記𠮷と結合é・🐈";
    await expect
      .poll(
        async () =>
          (
            await call("document.read", {
              project_id: project.id,
              node_id: nodes[0].id,
            })
          ).content,
      )
      .toBe(contentA);
    const tab = (title: string) =>
      page
        .locator(".tab")
        .filter({ has: page.getByRole("tab", { name: title, exact: true }) });
    await tab("人物資料").dragTo(tab("第一場面"));
    await expect.poll(titles).toEqual(["人物資料", "第一場面", "第二場面"]);
    // Drag to a different point inside the same first tab, not an event injection.
    const first = tab("人物資料"),
      bounds = await first.boundingBox();
    await first.dragTo(first, {
      sourcePosition: { x: 8, y: 8 },
      targetPosition: { x: bounds!.width - 10, y: 10 },
    });
    await expect.poll(titles).toEqual(["人物資料", "第一場面", "第二場面"]);
    await tab("第一場面").dragTo(
      page.locator('.editor-pane[data-pane="secondary"] .breadcrumbs'),
    );
    const right = page.locator('.editor-pane[data-pane="secondary"]');
    await expect(right.locator(".breadcrumbs")).toContainText("第一場面");
    await expect(right.locator(".view-lines")).toContainText(
      "追記𠮷と結合é・🐈",
    );
    await right.locator("textarea.inputarea").focus();
    await page.keyboard.press("Control+z");
    await page.keyboard.press("Control+s");
    await expect
      .poll(
        async () =>
          (
            await call("document.read", {
              project_id: project.id,
              node_id: nodes[0].id,
            })
          ).content,
      )
      .toBe("第一の人工原稿。\r\n");
    await page.keyboard.press("Control+y");
    await page.keyboard.press("Control+s");
    await expect
      .poll(
        async () =>
          (
            await call("document.read", {
              project_id: project.id,
              node_id: nodes[0].id,
            })
          ).content,
      )
      .toBe(contentA);
    await expect
      .poll(async () => (await call("settings.get")).tabs.map((t: any) => t.id))
      .toEqual([nodes[2].id, nodes[0].id, nodes[1].id]);
    await desktop.close();
    desktop = await launch();
    page = await waitForFirstWindow(desktop);
    observe();
    await expect(
      page.getByRole("tab", { name: "人物資料", exact: true }),
    ).toBeVisible();
    await expect.poll(titles).toEqual(["人物資料", "第一場面", "第二場面"]);
    await expect(
      page.locator('.editor-pane[data-pane="secondary"] .view-lines'),
    ).toContainText("追記𠮷と結合é・🐈");
    expect(errors).toEqual([]);
  } finally {
    await desktop.close();
    await fs.promises.rm(root, { recursive: true, force: true });
  }
});
