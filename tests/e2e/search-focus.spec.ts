import { test, expect, _electron as electron } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const baseline = "人工の原稿。本文だけの検索語を確認する。\r\n";
async function fixture() {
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
  const page = await desktop.firstWindow();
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
  const project = await call("project.create", {
    name: "検索フォーカスの検査",
  });
  const node = await call("node.create", {
    project_id: project.id,
    title: "第一場面",
    kind: "scene",
    content: baseline,
  });
  await call("settings.set", {
    active_project: project.id,
    tabs: [{ id: node.id, project_id: project.id }],
    active: node.id,
    panel: "explorer",
    aiVisible: false,
    bottom: false,
  });
  await page.reload();
  const editor = page.locator(".editor-pane textarea.inputarea").first();
  await expect(editor).toBeAttached();
  await editor.focus();
  return {
    desktop,
    page,
    root,
    editor,
    errors,
    read: () =>
      call("document.read", { project_id: project.id, node_id: node.id }),
  };
}

test("Quick Openの本文検索へ移動したら元の原稿へフォーカスを戻さず検索欄で入力を続けられる", async () => {
  const f = await fixture();
  try {
    await f.page.keyboard.press("Control+p");
    await expect(
      f.page.getByRole("textbox", { name: "コマンドパレット" }),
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
        f.page.evaluate(async () =>
          (await (window as any).novel.call("settings.get")).keybindings?.search,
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
    const page = await restarted.firstWindow();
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
