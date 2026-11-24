import { waitForFirstWindow } from "./first-window";
import { test, expect, _electron as electron } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const baseline = "人工の原稿。本文だけの検索語を確認する。\r\n";
async function fixture(openDocument = true) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "novel-search-focus-"));
  const desktop = await electron.launch({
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
  try {
    const page = await waitForFirstWindow(desktop);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.stack || e.message));
    const call = (method: string, params = {}) =>
      page.evaluate(
        ({ method, params }) => (window as any).novel.call(method, params),
        {
          method,
          params,
        },
      );
    await expect(
      page.getByRole("button", { name: "新しい作品をはじめる" }),
    ).toBeVisible();
    // Create the project through the UI so its pending settings save cannot
    // overwrite out-of-band fixture tabs during startup or reload.
    await page.getByRole("button", { name: "新しい作品をはじめる" }).click();
    await page.getByLabel("作品名").fill("検索フォーカスの検査");
    await page.getByRole("button", { name: "作品を作成", exact: true }).click();
    await expect(page.getByLabel("作品を切替")).toHaveValue(/.+/);
    const project = (await call("workspace.list"))[0];
    await page
      .getByRole("button", { name: "シーンを追加", exact: true })
      .click();
    await page.getByLabel("タイトル", { exact: true }).fill("第一場面");
    await page.getByRole("button", { name: "追加", exact: true }).click();
    const node = (
      await call("project.structure", { project_id: project.id })
    ).nodes.find((item: any) => item.title === "第一場面");
    await expect(
      page.getByRole("tab", { name: "第一場面", exact: true }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "閉じる 第一場面", exact: true })
      .click();
    await expect(
      page.getByRole("tab", { name: "第一場面", exact: true }),
    ).toHaveCount(0);
    const saved = await call("document.read", {
      project_id: project.id,
      node_id: node.id,
    });
    await call("document.write", {
      project_id: project.id,
      node_id: node.id,
      revision: saved.revision,
      content: baseline,
    });
    const editor = page.locator(".editor-pane textarea.inputarea").first();
    if (openDocument) {
      await page.getByRole("button", { name: "第一場面", exact: true }).click();
      await expect(editor).toBeAttached();
      await editor.focus();
    }
    await expect
      .poll(async () => {
        const settings = await call("settings.get");
        const persisted = (settings.tabs || []).some(
          (tab: any) => tab.id === node.id,
        );
        return persisted === openDocument;
      })
      .toBe(true);
    return {
      desktop,
      page,
      root,
      editor,
      errors,
      read: () =>
        call("document.read", { project_id: project.id, node_id: node.id }),
    };
  } catch (error) {
    await desktop.close().catch(() => {});
    fs.rmSync(root, { recursive: true, force: true });
    throw error;
  }
}

test("Quick Openの本文検索へ移動したら元の原稿へフォーカスを戻さず検索欄で入力を続けられる", async () => {
  const f = await fixture();
  try {
    await f.page.keyboard.press("Control+p");
    await expect(
      f.page.getByRole("combobox", { name: "コマンドパレット" }),
    ).toBeFocused();
    await f.page.keyboard.insertText("本文だけの検索語");
    const action = f.page.getByRole("button", {
      name: "本文から「本文だけの検索語」を検索",
    });
    await f.page.keyboard.press("Tab");
    await expect(action).toBeFocused();
    await f.page.keyboard.press("Enter");
    const search = f.page.getByRole("textbox", { name: "全文検索" });
    await expect(search).toBeFocused();
    await expect(f.page.locator(".search-hit")).toHaveCount(1);
    await f.page.keyboard.press("Control+a");
    await f.page.keyboard.insertText("存在しない語");
    await expect(search).toHaveValue("存在しない語");
    await expect(f.page.locator(".search-hit")).toHaveCount(0);
    expect((await f.read()).content).toBe(baseline);
    expect(f.errors).toEqual([]);
  } finally {
    await f.desktop.close();
    await fs.promises.rm(f.root, { recursive: true, force: true });
  }
});

test("全文検索ショートカットとパレットの検索コマンドは検索欄へ移り原稿を保持する", async () => {
  const f = await fixture();
  try {
    await f.page.keyboard.press("Control+Shift+f");
    const search = f.page.getByRole("textbox", { name: "全文検索" });
    await expect(search).toBeFocused();
    await f.page.keyboard.insertText("本文だけの検索語");
    await expect(f.page.locator(".search-hit")).toHaveCount(1);
    await f.editor.focus();
    await f.page.keyboard.press("Control+Shift+p");
    await f.page.keyboard.insertText("全文検索");
    await f.page.keyboard.press("Enter");
    await expect(search).toBeFocused();
    expect((await f.read()).content).toBe(baseline);
    expect(f.errors).toEqual([]);
  } finally {
    await f.desktop.close();
    await fs.promises.rm(f.root, { recursive: true, force: true });
  }
});

test("変更した全文検索ショートカットを再起動後も使え、検索入力が原稿へ入らない", async () => {
  const f = await fixture();
  let restarted: typeof f.desktop | undefined;
  try {
    await f.page.getByRole("button", { name: "設定", exact: true }).click();
    await f.page.getByLabel("search", { exact: true }).fill("Ctrl+Alt+f");
    await expect
      .poll(() =>
        f.page.evaluate(
          async () =>
            (await (window as any).novel.call("settings.get")).keybindings
              ?.search,
        ),
      )
      .toBe("Ctrl+Alt+f");
    await f.desktop.close();
    restarted = await electron.launch({
      executablePath: process.env.NOVEL_TEST_EXECUTABLE,
      args: process.env.NOVEL_TEST_EXECUTABLE
        ? ["--disable-gpu"]
        : [".", "--disable-gpu"],
      env: {
        ...process.env,
        NOVEL_USER_DATA: path.join(f.root, "user"),
        NOVEL_WORKSPACE: path.join(f.root, "workspace"),
      },
    });
    const page = await waitForFirstWindow(restarted);
    page.on("pageerror", (e) => f.errors.push(e.stack || e.message));
    await expect(page.getByLabel("search", { exact: true })).toHaveValue(
      "Ctrl+Alt+f",
    );
    const editor = page.locator(".editor-pane textarea.inputarea").first();
    await expect(editor).toBeAttached();
    await editor.focus();
    await page.keyboard.press("Control+Alt+f");
    const search = page.getByRole("textbox", { name: "全文検索" });
    await expect(search).toBeFocused();
    await page.keyboard.insertText("本文だけの検索語");
    await expect(page.locator(".search-hit")).toHaveCount(1);
    const node = await page.evaluate(async () => {
      const project = (await (window as any).novel.call("workspace.list"))[0];
      const structure = await (window as any).novel.call("project.structure", {
        project_id: project.id,
      });
      return (window as any).novel.call("document.read", {
        project_id: project.id,
        node_id: structure.nodes.find((n: any) => n.title === "第一場面").id,
      });
    });
    expect(node.content).toBe(baseline);
    expect(f.errors).toEqual([]);
  } finally {
    await restarted?.close();
    await f.desktop.close();
    await fs.promises.rm(f.root, { recursive: true, force: true });
  }
});

for (const initiallyOpen of [true, false])
  test(`Quick Openで文書名を選ぶと呼出元のボタンへ戻らず対象の原稿を編集できる（初期エディタ${initiallyOpen ? "あり" : "なし"}）`, async () => {
    const f = await fixture(initiallyOpen);
    try {
      const targets = await f.page.evaluate(async () => {
        const api = (window as any).novel;
        const project = (await api.call("workspace.list"))[0];
        const original = (
          await api.call("project.structure", {
            project_id: project.id,
          })
        ).nodes.find((n: any) => n.title === "第一場面");
        const second = await api.call("node.create", {
          project_id: project.id,
          title: "選び直す第二場面",
          kind: "scene",
          content: "別の人工原稿。\r\n",
        });
        return { project_id: project.id, original, second };
      });
      await f.page.reload();
      if (initiallyOpen) await expect(f.editor).toBeAttached();
      const read = (node_id: string) =>
        f.page.evaluate(
          ({ project_id, node_id }) =>
            (window as any).novel.call("document.read", {
              project_id,
              node_id,
            }),
          { project_id: targets.project_id, node_id },
        );
      for (const [node, initial] of [
        [targets.original, baseline],
        [targets.second, "別の人工原稿。\r\n"],
      ] as const) {
        await f.page
          .getByRole("button", {
            name: /^コマンドを検索、文書を開く/,
          })
          .focus();
        await f.page.keyboard.press("Control+p");
        await expect(f.page.getByLabel("コマンドパレット")).toBeFocused();
        await f.page.keyboard.insertText(node.title);
        await f.page.keyboard.press("Enter");
        await expect(
          f.page.locator(".editor-pane .breadcrumbs").first(),
        ).toContainText(node.title);
        await expect(f.editor).toBeFocused();
        await f.page.keyboard.press("Control+End");
        await f.page.keyboard.insertText("選んだ原稿への追記。");
        await f.page.keyboard.press("Control+s");
        await expect
          .poll(async () => (await read(node.id)).content)
          .toBe(initial + "選んだ原稿への追記。");
        await f.page.keyboard.press("Control+z");
        await f.page.keyboard.press("Control+s");
        await expect
          .poll(async () => (await read(node.id)).content)
          .toBe(initial);
      }
      expect((await read(targets.original.id)).content).toBe(baseline);
      expect(f.errors).toEqual([]);
    } finally {
      await f.desktop.close();
      await fs.promises.rm(f.root, { recursive: true, force: true });
    }
  });
