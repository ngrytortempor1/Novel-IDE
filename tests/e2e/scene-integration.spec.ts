import { waitForFirstWindow } from "./first-window";
import { test, expect, _electron as electron } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

test("ボードと資料で場面カードを共有し、原稿順の変更後も参照と未保存本文を保持する", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "novel-scenes-"));
  const app = await electron.launch({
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
  try {
    const page = await waitForFirstWindow(app);
    const call = (method: string, params = {}) =>
      page.evaluate(
        ({ method, params }) => (window as any).novel.call(method, params),
        { method, params },
      );
    await page.getByRole("button", { name: "新しい作品をはじめる" }).click();
    await page.getByLabel("作品名").fill("連携するシーン");
    await page.getByRole("button", { name: "作品を作成", exact: true }).click();
    const pid = (await call("workspace.list"))[0].id;
    await page
      .getByRole("button", { name: "シーンを追加", exact: true })
      .click();
    await page.getByLabel("タイトル", { exact: true }).fill("最初の場面");
    await page.getByRole("button", { name: "追加", exact: true }).click();
    const first = (await call("project.structure", { project_id: pid }))
      .nodes[0];
    await page
      .getByRole("button", { name: "シーンを追加", exact: true })
      .click();
    await page.getByLabel("タイトル", { exact: true }).fill("次の場面");
    await page.getByRole("button", { name: "追加", exact: true }).click();
    const second = (
      await call("project.structure", { project_id: pid })
    ).nodes.find((n: any) => n.title === "次の場面");
    await page.getByRole("tab", { name: /最初の場面/ }).click();
    await page.locator(".editor-pane textarea.inputarea").first().focus();
    await page.keyboard.insertText("未保存の正本𠮷😀");
    await page.getByRole("button", { name: "構成ボードを開く" }).click();
    await page
      .getByRole("button", { name: "シーン順・場面カード", exact: true })
      .click();
    const row = page.locator(`[data-scene-id="${first.id}"]`);
    await row.getByRole("button", { name: "場面カードを編集" }).click();
    await page
      .getByLabel("場面の目的", { exact: true })
      .fill("旅に出る理由を示す");
    await page.getByRole("button", { name: "変更を保存", exact: true }).click();
    await expect(row).toContainText("旅に出る理由を示す");
    await row.getByRole("button", { name: "ボードに配置" }).click();
    await expect(page.locator(".planning-card")).toContainText(
      "旅に出る理由を示す",
    );
    await page
      .locator(".planning-card")
      .getByRole("button", { name: "場面カードを編集" })
      .click();
    await page
      .getByLabel("場面の目的", { exact: true })
      .fill("ボードから共有の目的を更新");
    await page.getByRole("button", { name: "変更を保存", exact: true }).click();
    await page.getByLabel("構成を検索").fill("");
    await page
      .getByRole("button", { name: "シーン順・場面カード", exact: true })
      .click();
    await page
      .getByRole("button", { name: "下へ 最初の場面", exact: true })
      .click();
    await expect(
      page.locator(".planning-sequence article").first(),
    ).toHaveAttribute("data-scene-id", second.id);
    const data = await call("research.get", { project_id: pid });
    expect(data.scene_cards).toHaveLength(1);
    expect(data.scene_cards[0].title).toBe("ボードから共有の目的を更新");
    expect(data.cards[0].node_id).toBe(first.id);
    fs.mkdirSync("docs/quality/v1.2.1", { recursive: true });
    await page.screenshot({ path: "docs/quality/v1.2.1/scene-sequence.png" });
    await page.getByRole("button", { name: "原稿に戻る", exact: true }).click();
    // Monaco's accessible textarea does not contain the full model; save the
    // still-dirty editor and verify its original node through the real Core.
    await page.keyboard.press("Control+s");
    await expect
      .poll(
        async () =>
          (await call("document.read", { project_id: pid, node_id: first.id }))
            .content,
      )
      .toBe("未保存の正本𠮷😀");
  } finally {
    await app.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
