import { waitForFirstWindow } from "./first-window";
// Deferred until all Bridge implementations are ready. No real AI connection.
import {
  test,
  expect,
  _electron as electron,
  type ElectronApplication,
} from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";

test("通常の削除で依存を点検し、本文と伏線を代替先へ移して引用を再確認にする", async () => {
  test.setTimeout(120000);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "novel-bridge-delete-"));
  let app: ElectronApplication | undefined;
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
    const call = (method: string, params: any = {}) =>
      page.evaluate(
        ({ method, params }) => (window as any).novel.call(method, params),
        { method, params },
      );
    await page.getByRole("button", { name: "新しい作品をはじめる" }).click();
    await page.getByLabel("作品名").fill("人工削除点検");
    await page.getByRole("button", { name: "作品を作成", exact: true }).click();
    const pid = (await call("workspace.list"))[0].id;
    async function add(title: string, content: string) {
      await page
        .getByRole("button", { name: "シーンを追加", exact: true })
        .click();
      await page.getByLabel("タイトル", { exact: true }).fill(title);
      await page.getByRole("button", { name: "追加", exact: true }).click();
      const node = (
        await call("project.structure", { project_id: pid })
      ).nodes.find((n: any) => n.title === title);
      // Node creation precedes document loading, refresh and modal closure.
      // Wait for the same editable scene a user can reach before typing.
      await expect(page.getByRole("dialog")).toHaveCount(0);
      const pane = page.locator('.editor-pane[data-pane="main"]');
      await expect(pane.locator(".breadcrumbs")).toContainText(title);
      const input = pane.locator("textarea.inputarea");
      await expect(input).toBeEditable();
      await input.focus();
      await page.keyboard.insertText(content);
      await page.keyboard.press("Control+s");
      await expect
        .poll(
          async () =>
            (await call("document.read", { project_id: pid, node_id: node.id }))
              .content,
        )
        .toBe(content);
      return node;
    }
    const original = await add("削除する場面", "𠮷と猫が会う。");
    const replacement = await add("代替場面", "𠮷と猫が会う。");
    const source = await add("参照する場面", `𠮷 [場面](novel:${original.id})`);
    const doc = await call("document.read", {
      project_id: pid,
      node_id: original.id,
    });
    let research = await call("research.get", { project_id: pid });
    research.foreshadows = [
      {
        id: randomUUID(),
        title: "猫の予告",
        setup_id: original.id,
        payoff_id: source.id,
      },
    ];
    research.knowledge = [
      {
        id: randomUUID(),
        node_id: original.id,
        kind: "reader",
        text: "猫と会った",
        revision: doc.revision,
      },
    ];
    await call("research.set", {
      project_id: pid,
      revision: research._revision,
      data: research,
    });
    const annotationId = randomUUID();
    await call("annotations.upsert", {
      project_id: pid,
      revision: "",
      annotation: {
        id: annotationId,
        node_id: original.id,
        body_revision: doc.revision,
        range_unit: "codepoint",
        start: 0,
        end: 1,
        exact: "𠮷",
        note: "人工の引用",
      },
    });
    await page.locator(".tree-row").filter({ hasText: "削除する場面" }).hover();
    await page
      .locator(".tree-row")
      .filter({ hasText: "削除する場面" })
      .getByTitle("詳細")
      .click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "削除", exact: true })
      .click();
    const panel = page.getByRole("region", { name: "削除する場面の依存確認" });
    await panel.getByRole("button", { name: "保存して依存を確認" }).click();
    await expect(panel).toContainText("参照するリンク・記録は4件");
    await expect(
      panel.getByRole("button", { name: "確認した内容で削除する" }),
    ).toHaveCount(0);
    await panel.getByLabel("削除する場面の代替先").selectOption(replacement.id);
    await panel
      .getByRole("button", { name: "代替先を反映して変更を確認" })
      .click();
    await panel
      .getByRole("button", { name: "参照する場面の変更を見る" })
      .click();
    await expect(panel).toContainText("参照する場面");
    await panel
      .getByRole("checkbox", {
        name: "削除範囲と代替先・変更内容を確認しました",
      })
      .check();
    await panel.getByRole("button", { name: "確認した内容で削除する" }).click();
    await expect(panel).toHaveCount(0);
    const structure = await call("project.structure", { project_id: pid });
    expect(structure.nodes.some((n: any) => n.id === original.id)).toBe(false);
    expect(
      (await call("document.read", { project_id: pid, node_id: source.id }))
        .content,
    ).toContain(`novel:${replacement.id}`);
    research = await call("research.get", { project_id: pid });
    expect(research.foreshadows[0].setup_id).toBe(replacement.id);
    expect(research.knowledge[0].review_status).toBe("needs_review");
    const annotations = await call("annotations.list", { project_id: pid });
    expect(
      annotations.data.items.find((a: any) => a.id === annotationId),
    ).toMatchObject({
      node_id: replacement.id,
      exact: "𠮷",
      status: "needs_review",
    });
    expect((await call("writing_task.list", { project_id: pid })).length).toBe(
      1,
    );
  } finally {
    if (app) await app.close();
    const resolved = path.resolve(root);
    if (
      path.dirname(resolved) !== path.resolve(os.tmpdir()) ||
      !path.basename(resolved).startsWith("novel-bridge-delete-")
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
