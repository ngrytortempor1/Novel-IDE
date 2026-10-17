import { waitForFirstWindow } from "./first-window";
import { test, expect, _electron as electron } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

test("設定の影響確認と、知識の登録・開示順比較を原稿の画面から操作する", async () => {
  test.setTimeout(180000);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "novel-story-ui-"));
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
    const page = await waitForFirstWindow(app),
      errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const call = (method: string, params: any = {}) =>
      page.evaluate(
        ({ method, params }) => (window as any).novel.call(method, params),
        { method, params },
      );
    await page.getByRole("button", { name: "新しい作品をはじめる" }).click();
    await page.getByLabel("作品名").fill("人工の重点二機能");
    await page.getByRole("button", { name: "作品を作成", exact: true }).click();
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
      await expect(
        page.getByRole("tab", { name: title, exact: true }),
      ).toBeVisible();
      return (await call("project.structure", { project_id: pid })).nodes.find(
        (n: any) => n.title === title,
      );
    };
    const a = await add("人物甲", "character"),
      b = await add("人物乙", "character");
    const first = await add("習得の場面"),
      use = await add("使用の場面"),
      reveal = await add("開示の場面");
    const write = async (node: any, content: string) => {
      const d = await call("document.read", {
        project_id: pid,
        node_id: node.id,
      });
      await call("document.write", {
        project_id: pid,
        node_id: node.id,
        revision: d.revision,
        content,
      });
    };
    await write(a, "左利き");
    await write(first, "人物乙は秘密を知った。");
    await write(use, `𠮷😀が秘密を使う。[人物](novel:${a.id})`);
    await write(reveal, "人工の秘密を明かす。");
    // Reopen external fixture writes through the normal editor reload path.
    await page.reload();
    await page.getByRole("button", { name: "執筆管理", exact: true }).click();
    await page
      .getByRole("button", { name: "設定変更の影響", exact: true })
      .click();
    const impact = page.getByRole("region", { name: "設定変更の影響点検" });
    await impact.getByLabel("変更する設定").selectOption(a.id);
    await impact
      .getByRole("button", { name: "変更前を記録", exact: true })
      .click();
    await expect(impact.getByRole("list", { name: "影響先" })).toContainText(
      "使用の場面",
    );
    await impact
      .getByRole("button", { name: "元の設定を編集", exact: true })
      .click();
    const input = page.locator(".editor-pane textarea.inputarea").first();
    await input.focus();
    await page.keyboard.press("Control+a");
    await page.keyboard.insertText("右利き");
    await impact
      .getByRole("button", { name: "保存して影響先を再探索", exact: true })
      .click();
    await expect(impact).toContainText("変更前と現在の設定が異なります");
    await impact
      .getByRole("button", { name: "周辺原稿を再確認", exact: true })
      .click();
    await impact
      .getByLabel("確認結果", { exact: true })
      .fill("原文と設定・前後の場面を確認した");
    await impact
      .getByRole("button", { name: "この版の確認結果を保存", exact: true })
      .click();
    await expect(impact.getByRole("list", { name: "影響先" })).toContainText(
      "この版で著者確認済み",
    );
    const manuscriptBefore = await call("document.read", {
      project_id: pid,
      node_id: use.id,
    });
    // A confirmation changes the sidecar revision; the next operation in the
    // same panel must use that revision without requiring a manual reload.
    await impact.getByLabel("変更する設定").selectOption(b.id);
    await impact
      .getByRole("button", { name: "変更前を記録", exact: true })
      .click();
    await expect(
      impact
        .getByRole("list", { name: "保存した設定変更" })
        .getByRole("listitem"),
    ).toHaveCount(2);
    await impact
      .getByRole("button", { name: "人物乙の変更記録を削除", exact: true })
      .click();
    await expect(
      impact
        .getByRole("list", { name: "保存した設定変更" })
        .getByRole("listitem"),
    ).toHaveCount(1);
    await page
      .getByRole("button", { name: "知識と開示順", exact: true })
      .click();
    const knowledge = page.getByRole("region", { name: "知識と開示順の点検" });
    await knowledge
      .getByLabel("事実の説明", { exact: true })
      .fill("合言葉は海猫");
    await knowledge.getByLabel("読者への開示場面").selectOption(reveal.id);
    await knowledge
      .getByRole("button", { name: "人物の習得を追加", exact: true })
      .click();
    await knowledge
      .getByLabel("習得した人物", { exact: true })
      .selectOption(a.id);
    await knowledge
      .getByLabel("習得場面", { exact: true })
      .selectOption(reveal.id);
    await knowledge
      .getByRole("button", { name: "人物の習得を追加", exact: true })
      .click();
    await knowledge
      .getByLabel("習得した人物", { exact: true })
      .nth(1)
      .selectOption(b.id);
    await knowledge
      .getByLabel("習得場面", { exact: true })
      .nth(1)
      .selectOption(first.id);
    await page.locator(".tree-title").filter({ hasText: "使用の場面" }).click();
    await input.focus();
    await page.keyboard.press("Control+a");
    await knowledge.getByLabel("使用者", { exact: true }).selectOption(a.id);
    await knowledge
      .getByRole("button", { name: "選択範囲を使用箇所に追加", exact: true })
      .click();
    await knowledge.getByLabel("使用者", { exact: true }).selectOption(b.id);
    await knowledge
      .getByRole("button", { name: "選択範囲を使用箇所に追加", exact: true })
      .click();
    await knowledge
      .getByRole("button", { name: "事実と出典を保存", exact: true })
      .click();
    const checks = knowledge.getByRole("list", { name: "知識の順序点検" });
    await expect(checks).toContainText("習得・開示前に使用");
    await expect(checks).toContainText("順序は整合");
    await knowledge.getByLabel("点検時点").selectOption(use.id);
    await knowledge
      .getByLabel("使用者", { exact: true })
      .selectOption("reader");
    await knowledge
      .getByRole("button", { name: "選んだ使用者の知識を見る", exact: true })
      .click();
    await expect(
      knowledge
        .getByRole("list", { name: "この時点の知識" })
        .getByRole("listitem"),
    ).toHaveCount(0);
    await knowledge
      .getByRole("button", { name: "現在の順序を比較基準に保存", exact: true })
      .click();
    const structure = await call("project.structure", { project_id: pid });
    await call("node.reorder", {
      project_id: pid,
      revision: structure._revision,
      parent: "",
      node_ids: [a.id, b.id, first.id, reveal.id, use.id],
    });
    await knowledge
      .getByRole("button", { name: "保存して知識を再点検", exact: true })
      .click();
    await expect(
      knowledge.getByRole("list", { name: "開示位置の移動" }),
    ).toContainText("3番目 → 2番目");
    await expect(checks).toContainText(
      "基準時：習得・開示前に使用 → 現在：順序は整合",
    );
    expect(
      (await call("document.read", { project_id: pid, node_id: use.id }))
        .content,
    ).toBe(manuscriptBefore.content);
    expect(
      (await call("knowledge.get", { project_id: pid })).data.facts[0].uses[0]
        .quote,
    ).toContain("𠮷😀");
    await page
      .getByRole("button", { name: "設定変更の影響", exact: true })
      .click();
    await impact
      .getByRole("button", { name: "人物甲の変更を開く", exact: true })
      .click();
    await expect(impact.getByRole("list", { name: "影響先" })).toContainText(
      "未確認・再確認が必要",
    );
    expect(errors).toEqual([]);
  } finally {
    await app.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
