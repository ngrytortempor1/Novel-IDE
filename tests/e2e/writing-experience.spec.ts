import { waitForFirstWindow } from "./first-window";
import { test, expect, _electron as electron } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { waitForStartupSettings } from "./startup-settings";

async function fixture() {
  const root = fs.mkdtempSync(
    path.join(os.tmpdir(), "novel-writing-experience-"),
  );
  const app = await electron.launch({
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
  let page;
  try {
    page = await waitForFirstWindow(app);
  } catch (error) {
    // A failed startup must not leave Electron alive for subsequent fixtures.
    await app.close();
    throw error;
  }
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (/same key|unique.*key/i.test(message.text())) errors.push(message.text());
  });
  try {
    await waitForStartupSettings(page);
    const call = (method: string, params: object = {}): Promise<any> =>
      page.evaluate(
        ({ method, params }) => (window as any).novel.call(method, params),
        { method, params },
      );
    const project = await call("project.create", { name: "執筆体験の検証" });
    const content =
      "本文を読む。次の文へ！\n\n" + "長い原稿の段落。\n".repeat(40) + "終点";
    const nodes = [];
    for (const title of ["場面A", "場面B", "場面C"])
      nodes.push(
        await call("node.create", {
          project_id: project.id,
          kind: "scene",
          title,
          content,
        }),
      );
    await call("settings.set", {
      active_project: project.id,
      active: nodes[0].id,
      tabs: nodes.map((node) => ({ id: node.id, project_id: project.id })),
      panel: "settings",
      bottom: false,
      aiVisible: false,
    });
    await page.reload();
    await expect(page.getByLabel("本文幅", { exact: true })).toBeVisible();
    await expect(
      page.locator(".editor-pane textarea.inputarea").first(),
    ).toBeAttached();
    return {
      app,
      page,
      call,
      project,
      nodes,
      content,
      errors,
      input: () => page.locator(".editor-pane textarea.inputarea").first(),
      read: (index = 0) =>
        call("document.read", {
          project_id: project.id,
          node_id: nodes[index].id,
        }),
      async close() {
        await app.close();
        const resolved = path.resolve(root);
        if (
          path.dirname(resolved) !== path.resolve(os.tmpdir()) ||
          !path.basename(resolved).startsWith("novel-writing-experience-")
        )
          throw Error("Unexpected cleanup path");
        await fs.promises.rm(resolved, {
          recursive: true,
          force: true,
          maxRetries: 5,
          retryDelay: 100,
        });
      },
    };
  } catch (error) {
    await app.close();
    throw error;
  }
}

test("本文幅・文フォーカス・追従の設定が未保存本文とUndoを維持する", async () => {
  const f = await fixture();
  try {
    await f.input().focus();
    await f.page.keyboard.press("Control+End");
    await f.page.keyboard.insertText("追記𠮷🐈。");
    await f.page.getByLabel("本文幅", { exact: true }).selectOption("32");
    await f.page.getByLabel("本文内のフォーカス").selectOption("sentence");
    await f.page.getByLabel("入力行を中央に保つ").check();
    await expect(f.page.locator(".prose-editor-host").first()).toHaveCSS(
      "max-width",
      "592px",
    );
    await expect(f.page.locator(".novel-unfocused").first()).toBeAttached();
    await f.input().focus();
    await f.page.keyboard.press("Control+z");
    await f.page.keyboard.press("Control+s");
    await expect.poll(async () => (await f.read()).content).toBe(f.content);
    await expect
      .poll(async () => (await f.call("settings.get")).ui?.textFocus)
      .toBe("sentence");
    await f.page.reload();
    await expect(f.page.getByLabel("本文幅", { exact: true })).toHaveValue(
      "32",
    );
    await expect(f.page.getByLabel("入力行を中央に保つ")).toBeChecked();
    expect(f.errors).toEqual([]);
  } finally {
    await f.close();
  }
});

test("タブで寄り道した後も戻る・進むで原稿と入力位置を復元する", async () => {
  const f = await fixture();
  try {
    await f.input().focus();
    await f.page.keyboard.press("Control+End");
    await f.page.keyboard.insertText("追記");
    await f.page.getByRole("tab", { name: "場面B", exact: true }).click();
    await f.page.getByRole("tab", { name: "場面C", exact: true }).click();
    await f.page
      .getByRole("button", { name: "原稿の前の位置へ戻る", exact: true })
      .click();
    await expect(
      f.page.getByRole("tab", { name: "場面B", exact: true }),
    ).toHaveAttribute("aria-selected", "true");
    await f.page
      .getByRole("button", { name: "原稿の前の位置へ戻る", exact: true })
      .click();
    await expect(
      f.page.getByRole("tab", { name: "場面A", exact: true }),
    ).toHaveAttribute("aria-selected", "true");
    await f.page.keyboard.insertText("復帰");
    await f.page.keyboard.press("Control+s");
    await expect
      .poll(async () => (await f.read()).content)
      .toBe(f.content + "追記復帰");
    await f.page
      .getByRole("button", { name: "原稿の次の位置へ進む", exact: true })
      .click();
    await expect(
      f.page.getByRole("tab", { name: "場面B", exact: true }),
    ).toHaveAttribute("aria-selected", "true");
    expect(f.errors).toEqual([]);
  } finally {
    await f.close();
  }
});

test("選んだツールバーからルビを付け、Undoできる", async () => {
  const f = await fixture();
  try {
    await f.page
      .getByText("執筆補助ツールバーの項目と順序", { exact: true })
      .click();
    await f.page.getByLabel("ルビ", { exact: true }).check();
    await f.input().focus();
    await f.page.keyboard.press("Control+Home");
    await f.page.keyboard.press("Shift+ArrowRight");
    await f.page.keyboard.press("Shift+ArrowRight");
    await f.page
      .getByRole("toolbar", { name: "執筆補助" })
      .getByRole("button", { name: "ルビ", exact: true })
      .click();
    await f.page.getByLabel("ルビの読み").fill("ほんぶん");
    await f.page
      .getByRole("button", { name: "ルビを付ける", exact: true })
      .click();
    await expect(f.page.getByRole("dialog")).toBeHidden();
    await f.input().focus();
    await f.page.keyboard.press("Control+s");
    await expect
      .poll(async () => (await f.read()).content)
      .toBe(f.content.replace("本文", "｜本文《ほんぶん》"));
    await f.page.keyboard.press("Control+z");
    await f.page.keyboard.press("Control+s");
    await expect.poll(async () => (await f.read()).content).toBe(f.content);
    expect(f.errors).toEqual([]);
  } finally {
    await f.close();
  }
});

test("工程ごとの手動配置を復元し、再読込後も現在の配置を保つ", async () => {
  const f = await fixture();
  try {
    const workflows = f.page.getByRole("group", { name: "作業に合わせた配置" });
    await workflows.getByRole("button", { name: "執筆", exact: true }).click();
    await expect(f.page.locator(".sidebar")).toBeHidden();
    await workflows
      .getByRole("button", { name: "元の配置", exact: true })
      .click();
    await expect(f.page.getByLabel("本文幅", { exact: true })).toBeVisible();
    await f.page.getByLabel("本文幅", { exact: true }).selectOption("40");
    await workflows.getByRole("button", { name: "執筆", exact: true }).click();
    await f.page.keyboard.press("Control+b");
    await expect(f.page.locator(".sidebar")).toBeVisible();
    await workflows
      .getByRole("button", { name: "資料参照", exact: true })
      .click();
    await workflows.getByRole("button", { name: "執筆", exact: true }).click();
    await expect(f.page.locator(".sidebar")).toBeVisible();
    await expect
      .poll(async () => (await f.call("settings.get")).workflow)
      .toBe("draft");
    await f.page.reload();
    await expect(
      f.page
        .getByRole("group", { name: "作業に合わせた配置" })
        .getByRole("button", { name: "執筆", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(f.page.locator(".sidebar")).toBeVisible();
    expect(f.errors).toEqual([]);
  } finally {
    await f.close();
  }
});

test("別名が重複する資料を選んで参照し、元の入力位置へ戻る", async () => {
  const f = await fixture();
  try {
    for (const title of ["人物甲", "人物乙"]) {
      const node = await f.call("node.create", {
        project_id: f.project.id,
        kind: "character",
        title,
        content: title + "の設定。",
      });
      const aliases = await f.call("aliases.get", { project_id: f.project.id });
      await f.call("aliases.update", {
        project_id: f.project.id,
        node_id: node.id,
        revision: aliases.revision,
        names: ["同じ別名"],
      });
    }
    await f.input().focus();
    await f.page.keyboard.press("Control+End");
    await f.page.keyboard.press("Control+Alt+r");
    const reference = f.page.getByRole("dialog", {
      name: "設定資料のクイック参照",
    });
    await reference.getByLabel("資料名・別名").fill("同じ別名");
    await expect(
      reference.getByRole("button", { name: "人物甲", exact: true }),
    ).toBeVisible();
    await expect(
      reference.getByRole("button", { name: "人物乙", exact: true }),
    ).toBeVisible();
    await reference
      .getByRole("button", { name: "人物乙", exact: true })
      .click();
    await expect(reference.locator(".reference-excerpt")).toHaveText(
      "人物乙の設定。",
    );
    await expect(reference).toContainText("未指定");
    await reference
      .getByRole("button", { name: "クイック参照を閉じる" })
      .click();
    await f.page.keyboard.insertText("参照後");
    await f.page.keyboard.press("Control+s");
    await expect
      .poll(async () => (await f.read()).content)
      .toBe(f.content + "参照後");
    expect(f.errors).toEqual([]);
  } finally {
    await f.close();
  }
});

test("縦書きでルビを確認し、段落から本文の対応位置を編集できる", async () => {
  const f = await fixture();
  try {
    const content =
      "# 見出し\n\n｜本文《ほんぶん》は12文字。𠮷🐈\n\n次の段落。";
    await f.input().focus();
    await f.page.keyboard.press("Control+a");
    await f.page.keyboard.insertText(content);
    await f.page
      .getByRole("button", { name: "プレビュー", exact: true })
      .click();
    const preview = f.page.getByRole("article", {
      name: "原稿の簡易プレビュー",
    });
    await preview.getByLabel("プレビューの書字方向").selectOption("vertical");
    await expect(preview.locator("ruby rt")).toHaveText("ほんぶん");
    await expect(preview.locator(".prose")).toHaveCSS(
      "writing-mode",
      "vertical-rl",
    );
    await expect(preview.locator(".novel-tcy")).toHaveText("12");
    await f.page.screenshot({
      path: test.info().outputPath("reading-vertical.png"),
    });
    await preview
      .getByRole("group", { name: "原稿3行目", exact: true })
      .click();
    await preview.getByRole("button", { name: "選択した段落を編集" }).click();
    await expect(f.input()).toBeFocused();
    await f.page.keyboard.insertText("編集：");
    await f.page.keyboard.press("Control+s");
    await expect
      .poll(async () => (await f.read()).content)
      .toBe(content.replace("｜本文", "編集：｜本文"));
    expect(f.errors).toEqual([]);
  } finally {
    await f.close();
  }
});

test("統合推敲で規則の候補を保留し、本文変更後は再点検を要求する", async () => {
  const f = await fixture();
  try {
    await f.input().focus();
    await f.page.keyboard.press("Control+Home");
    await f.page.keyboard.insertText("「");
    await f.page
      .getByRole("group", { name: "作業に合わせた配置" })
      .getByRole("button", { name: "推敲", exact: true })
      .click();
    const review = f.page.getByRole("complementary", {
      name: "統合推敲",
      exact: true,
    });
    await review
      .getByRole("button", { name: "日本語点検", exact: true })
      .click();
    await review
      .getByRole("button", { name: "開いている原稿を点検", exact: true })
      .click();
    await review.locator(".revision-candidate-list > button").first().click();
    await expect(
      review.getByRole("button", { name: "保留にする", exact: true }),
    ).toBeEnabled();
    await review
      .getByRole("button", { name: "保留にする", exact: true })
      .click();
    await review.getByLabel("推敲候補の状態").selectOption("held");
    await expect(
      review.locator(".revision-candidate-list > button"),
    ).toHaveCount(1);
    await f.input().focus();
    await f.page.keyboard.press("Control+End");
    await f.page.keyboard.insertText("変更");
    await expect(review).toContainText("本文が変わっています");
    await expect(
      review.getByRole("button", { name: "保留にする", exact: true }),
    ).toBeDisabled();
    await f.page.keyboard.press("Control+s");
    await expect
      .poll(
        async () =>
          (await f.call("revision.ui.get", { project_id: f.project.id })).data
            .items[0]?.state,
      )
      .toBe("held");
    expect(f.errors).toEqual([]);
  } finally {
    await f.close();
  }
});

test("統合推敲の注釈解決と既存差分の適用・Undoを確認する", async () => {
  const f = await fixture();
  try {
    const original = await f.read();
    await f.call("annotations.upsert", {
      project_id: f.project.id,
      revision: "",
      annotation: {
        id: crypto.randomUUID(),
        node_id: f.nodes[0].id,
        body_revision: original.revision,
        range_unit: "codepoint",
        start: 0,
        end: 4,
        exact: f.content.slice(0, 4),
        note: "表現を確認する",
      },
    });
    await f.call("document.propose", {
      project_id: f.project.id,
      node_id: f.nodes[0].id,
      revision: original.revision,
      after: "改稿。\n" + f.content,
    });
    await f.page
      .getByRole("group", { name: "作業に合わせた配置" })
      .getByRole("button", { name: "推敲", exact: true })
      .click();
    const review = f.page.getByRole("complementary", {
      name: "統合推敲",
      exact: true,
    });
    await review.locator(".revision-candidate-list > button").first().click();
    await review
      .getByRole("button", { name: "解決にする", exact: true })
      .click();
    await expect
      .poll(
        async () =>
          (await f.call("annotations.list", { project_id: f.project.id })).data
            .items[0]?.status,
      )
      .toBe("resolved");
    await review
      .getByRole("button", { name: "AI・取込差分", exact: true })
      .click();
    await review.locator(".revision-candidate-list > button").first().click();
    await review
      .getByRole("button", { name: "既存の差分画面で確認", exact: true })
      .click();
    await f.page
      .getByRole("button", { name: "承認して適用", exact: true })
      .click();
    await expect
      .poll(async () => (await f.read()).content)
      .toBe("改稿。\n" + f.content);
    // Core persistence precedes annotation relocation and releasing the modal
    // editor lock. Wait for the actual UI completion before sending Undo.
    await expect(
      f.page.getByRole("button", { name: "承認して適用", exact: true }),
    ).toHaveCount(0);
    await expect(f.input()).toBeEditable();
    await f.input().focus();
    await f.page.keyboard.press("Control+z");
    await f.page.keyboard.press("Control+s");
    await expect.poll(async () => (await f.read()).content).toBe(f.content);
    expect(f.errors).toEqual([]);
  } finally {
    await f.close();
  }
});

test("構成と本文を同時表示し、場面選択・順序・場面カード編集を共有する", async () => {
  const f = await fixture();
  try {
    await f.page.keyboard.press("Control+Shift+p");
    await f.page.getByLabel("コマンドパレット").fill("構成と本文を並べる");
    await f.page.keyboard.press("Enter");
    const outline = f.page.getByRole("complementary", {
      name: "構成と本文",
      exact: true,
    });
    await expect(outline).toBeVisible();
    await outline.getByRole("button", { name: "場面B", exact: true }).click();
    await expect(outline.locator('article[aria-current="true"]')).toContainText(
      "場面B",
    );
    await outline
      .getByRole("button", { name: "場面Bを上へ", exact: true })
      .click();
    await expect(
      outline.locator(".scene-outline-list article").first(),
    ).toContainText("場面B");
    await outline
      .locator('article[aria-current="true"]')
      .getByRole("button", { name: "場面カードを編集", exact: true })
      .click();
    await expect(
      f.page.getByRole("group", { name: "場面カードの編集", exact: true }),
    ).toBeVisible();
    await f.page.getByLabel("場面の目的", { exact: true }).fill("二人が出会う");
    await f.page
      .getByRole("button", { name: "変更を保存", exact: true })
      .click();
    await f.page
      .getByRole("button", { name: "原稿に戻る", exact: true })
      .click();
    await expect(outline).toContainText("二人が出会う");
    expect(f.errors).toEqual([]);
  } finally {
    await f.close();
  }
});

test("通し原稿の段落から編集し、読書位置へ戻れる", async () => {
  const f = await fixture();
  try {
    const paragraphs = Array.from({ length: 30 }, (_, i) => `第${i + 1}段落。${"段落の本文。".repeat(8)}`);
    const content = paragraphs.join("\n\n");
    await f.input().focus();
    await f.page.keyboard.press("Control+a");
    await f.page.keyboard.insertText(content);
    await f.page.keyboard.press("Control+s");
    await expect.poll(async () => (await f.read()).content).toBe(content);
    await f.page.getByRole("button", { name: "通し原稿", exact: true }).click();
    const reader = f.page.getByRole("region", {
      name: "通し原稿",
      exact: true,
    });
    await f.page.getByLabel("通し原稿の表示").selectOption("reading");
    const chunk = reader
      .locator(".continuous-chunk")
      .filter({
        has: f.page.getByRole("heading", { name: "場面A", exact: true }),
      });
    await chunk
      .getByRole("button", { name: "この段落を編集", exact: true })
      .nth(20)
      .click();
    await expect(reader).toBeHidden();
    await expect(f.input()).toBeFocused();
    await f.page.keyboard.insertText("挿入：");
    await f.page.keyboard.press("Control+s");
    await expect
      .poll(async () => (await f.read()).content)
      .toBe(content.replace(paragraphs[20], "挿入：" + paragraphs[20]));
    await f.page
      .getByRole("button", { name: "通読位置へ戻る", exact: true })
      .click();
    await expect(reader).toBeVisible();
    const resumed = reader.locator(".reading-paragraphs section").filter({ hasText: "挿入：第21段落。" });
    await expect(resumed).toBeInViewport();
    await expect.poll(async () => resumed.evaluate((element) => {
      const container = element.closest(".continuous-scroll")!;
      return Math.abs(element.getBoundingClientRect().top - container.getBoundingClientRect().top);
    })).toBeLessThan(40);
    expect(f.errors).toEqual([]);
  } finally {
    await f.close();
  }
});

test("小型進捗は保存後の純増減を表示し、既存の進捗へ接続する", async () => {
  const f = await fixture();
  try {
    await f.page
      .getByLabel("今日の進捗をステータスバーに表示", { exact: true })
      .check();
    await f.input().focus();
    await f.page.keyboard.press("Control+End");
    await f.page.keyboard.insertText("増加");
    await f.page.keyboard.press("Control+s");
    const progress = f.page.locator(".compact-progress");
    await expect(progress.locator("summary")).toContainText("+2");
    await progress.locator("summary").click();
    await expect(progress).toContainText("総打鍵数ではありません");
    await f.page.getByRole("group", { name: "作業に合わせた配置" })
      .getByRole("button", { name: "推敲", exact: true }).click();
    await expect(f.page.getByRole("complementary", { name: "統合推敲", exact: true })).toBeVisible();
    await progress
      .getByRole("button", { name: "目標と推敲の進捗を開く", exact: true })
      .click();
    await expect(
      f.page.getByRole("complementary", { name: "執筆管理", exact: true }),
    ).toBeVisible();
    expect(f.errors).toEqual([]);
  } finally {
    await f.close();
  }
});


test("本文幅を小画面・拡大表示で収め、変換中は工程切替を保留する", async () => {
  const f = await fixture();
  try {
    await f.page.getByLabel("本文幅", { exact: true }).selectOption("48");
    const workflows = f.page.getByRole("group", { name: "作業に合わせた配置" });
    await f.input().dispatchEvent("compositionstart");
    await workflows.getByRole("button", { name: "執筆", exact: true }).click();
    await expect(workflows.getByRole("button", { name: "元の配置", exact: true })).toHaveAttribute("aria-pressed", "true");
    await f.input().dispatchEvent("compositionend");
    await workflows.getByRole("button", { name: "執筆", exact: true }).click();
    for (const [width, height, zoom] of [[1024, 768, 1], [1440, 900, 1], [1440, 900, 1.5]]) {
      await f.page.setViewportSize({ width, height });
      await f.app.evaluate(({ BrowserWindow }, zoom) => {
        BrowserWindow.getAllWindows()[0].webContents.setZoomFactor(zoom);
      }, zoom);
      await expect.poll(async () => {
        return f.page.locator(".prose-editor-host").first().evaluate((e) => {
          const r = e.getBoundingClientRect();
          return r.width > 100 && r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
        });
      }).toBe(true);
      await expect(workflows.getByRole("button", { name: "推敲", exact: true })).toBeInViewport();
      await f.page.screenshot({ path: test.info().outputPath(`draft-${width}-${zoom}.png`) });
    }
    expect(f.errors).toEqual([]);
  } finally { await f.close(); }
});

test("別タブにある未保存本文でも古い推敲候補を適用しない", async () => {
  const f = await fixture();
  try {
    const original = await f.read();
    await f.call("annotations.upsert", {
      project_id: f.project.id, revision: "",
      annotation: { id: crypto.randomUUID(), node_id: f.nodes[0].id,
        body_revision: original.revision, range_unit: "codepoint", start: 0, end: 4,
        exact: f.content.slice(0, 4), note: "別タブの変更を確認" },
    });
    await f.input().focus();
    await f.page.keyboard.press("Control+Home");
    await f.page.keyboard.insertText("変更");
    await f.page.getByRole("tab", { name: "場面B", exact: true }).click();
    await f.page.getByRole("group", { name: "作業に合わせた配置" })
      .getByRole("button", { name: "推敲", exact: true }).click();
    const review = f.page.getByRole("complementary", { name: "統合推敲", exact: true });
    await review.locator(".revision-candidate-list > button").first().click();
    await expect(review.getByRole("status")).toContainText("本文が変わっています");
    await expect(review.getByRole("button", { name: "解決にする", exact: true })).toBeDisabled();
    await f.page.screenshot({ path: test.info().outputPath("revision-stale.png") });
    expect(f.errors).toEqual([]);
  } finally { await f.close(); }
});
