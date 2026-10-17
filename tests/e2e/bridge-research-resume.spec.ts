import { waitForFirstWindow } from "./first-window";
// Deferred CLI acceptance; uses an isolated app and loopback fixture only.
import {
  test,
  expect,
  _electron as electron,
  type ElectronApplication,
} from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";

test("引用と工程を保存して閉じ、再起動後も同じURLの取材へ戻れる", async () => {
  test.setTimeout(90000);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "novel-bridge-research-"));
  const server = http.createServer((_req, res) => {
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.end(
      '<!doctype html><meta charset="utf-8"><title>人工取材</title>' +
        '<article><h1>人工取材の記事</h1><p id="quote">引用は𠮷とéと🐈。</p>' +
        Array.from(
          { length: 30 },
          (_, i) =>
            `<p>人工資料の第${i + 1}段落です。Readerの終了と資料の再取得を照合するため、保存済み原稿とは別の十分な長さの記事を用意します。著者による引用の確認と次の工程への再開を検査します。</p>`,
        ).join("") +
        '</article><input id="draft" value="">',
    );
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${(server.address() as any).port}/research`;
  let app: ElectronApplication | undefined;
  const errors: string[] = [];
  async function launch() {
    const application = await electron.launch({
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
    const page = await waitForFirstWindow(application);
    page.on("pageerror", (e) => errors.push(e.message));
    return application;
  }
  try {
    app = await launch();
    let page = await waitForFirstWindow(app);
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
    await page.getByLabel("作品名").fill("人工取材の再開");
    await page.getByRole("button", { name: "作品を作成", exact: true }).click();
    const pid = (await call("workspace.list"))[0].id;
    const node = await call("node.create", {
      project_id: pid,
      kind: "scene",
      title: "人工場面",
      content: "保存済み原稿𠮷\r\n",
    });
    const task = await call("writing_task.plan", {
      project_id: pid,
      task_id: crypto.randomUUID(),
      scope: [node.id],
      goal: "人工取材を次の工程へ",
      steps: ["資料を確認", "著者比較"],
    });
    const before = await call("document.read", {
      project_id: pid,
      node_id: node.id,
    });
    const browser = () =>
      page.getByRole("complementary", { name: "内蔵資料ブラウザー" });
    async function openAndCapture() {
      await page.getByRole("button", { name: "Web資料", exact: true }).click();
      await browser().getByLabel("資料URL").fill(url);
      await browser()
        .getByRole("button", { name: "開く", exact: true })
        .click();
      await expect
        .poll(
          async () =>
            (await system("research.browser.list", { project_id: pid }))[0]
              ?.loading,
        )
        .toBe(false);
      await app!.evaluate(async ({ webContents }, url) => {
        await webContents
          .getAllWebContents()
          .find((wc) => wc.getURL() === url)!
          .executeJavaScript(
            "getSelection().selectAllChildren(document.getElementById('quote'))",
          );
      }, url);
      await browser()
        .getByRole("button", { name: "選択を引用", exact: true })
        .click();
      await expect(
        browser().getByText("引用は𠮷とéと🐈。", { exact: true }),
      ).toBeVisible();
    }
    await openAndCapture();
    await app.evaluate(async ({ webContents }, url) => {
      await webContents
        .getAllWebContents()
        .find((wc) => wc.getURL() === url)!
        .executeJavaScript(
          "document.getElementById('draft').value='人工の未保存フォーム';document.getElementById('draft').dispatchEvent(new Event('input',{bubbles:true}))",
        );
    }, url);
    await expect
      .poll(async () =>
        (
          await system("research.browser.list", { project_id: pid })
        )[0]?.pinned.includes("edited_form"),
      )
      .toBe(true);
    await browser()
      .getByRole("button", {
        name: "引用と再開先を保存して閉じる",
        exact: true,
      })
      .click();
    await expect(browser().getByRole("alert")).toContainText("BUSY");
    expect((await call("research.get", { project_id: pid })).sources).toEqual(
      [],
    );
    expect(
      (await call("research.resume.list", { project_id: pid })).items,
    ).toEqual([]);
    const originalTab = (
      await system("research.browser.list", { project_id: pid })
    )[0];
    // Explicitly discard this artificial form before starting a new capture.
    await system("research.browser.close", {
      project_id: pid,
      tab_id: originalTab.id,
      generation: originalTab.generation,
      discard_form: true,
    });
    await expect
      .poll(async () => (await system("research.browser.stats")).tabs)
      .toBe(0);
    await openAndCapture();
    await browser().getByLabel("次に使う工程").selectOption(task.data.id);
    await browser()
      .getByRole("button", {
        name: "引用と再開先を保存して閉じる",
        exact: true,
      })
      .click();
    await expect
      .poll(async () => (await system("research.browser.stats")).tabs)
      .toBe(0);
    const saved = await call("research.resume.list", { project_id: pid });
    expect(saved.items).toHaveLength(1);
    expect(saved.items[0].task_id).toBe(task.data.id);
    expect(
      (await call("research.get", { project_id: pid })).sources,
    ).toHaveLength(1);
    await app.close();
    app = undefined;
    app = await launch();
    page = await waitForFirstWindow(app);
    await expect(page.getByLabel("作品を切替")).toHaveValue(pid);
    for (let attempt = 0; attempt < 2; attempt++) {
      await page.getByRole("button", { name: "執筆管理", exact: true }).click();
      const writing = page.getByRole("complementary", { name: "執筆管理" });
      await writing
        .getByRole("button", { name: "AI作業", exact: true })
        .click();
      await writing
        .getByRole("button", { name: "保存した引用を確認", exact: true })
        .click();
      await expect(writing.locator("blockquote")).toHaveText(
        "引用は𠮷とéと🐈。",
      );
      await writing
        .getByRole("button", { name: "資料を開いて取材を再開", exact: true })
        .click();
      await expect(browser()).toBeVisible();
      await expect
        .poll(
          async () =>
            (await system("research.browser.list", { project_id: pid }))[0]
              ?.url,
        )
        .toBe(url);
      await expect
        .poll(
          async () =>
            (await system("research.browser.list", { project_id: pid }))[0]
              ?.loading,
        )
        .toBe(false);
      if (attempt === 1) {
        await browser()
          .getByRole("button", { name: "本文を読みやすく表示", exact: true })
          .click();
        await expect(browser().getByTitle("Reader本文")).toBeVisible();
        await browser()
          .getByRole("button", { name: "資料表示に戻る", exact: true })
          .click();
        await expect(browser().getByTitle("Reader本文")).toHaveCount(0);
      }
      await browser()
        .getByRole("button", { name: "資料ブラウザーを閉じる", exact: true })
        .click();
      await expect
        .poll(async () => (await system("research.browser.stats")).tabs)
        .toBe(0);
    }
    await expect
      .poll(async () => {
        const metrics = await system("resources.reclamation.status");
        return {
          browserClosed: metrics.operations.some(
            (row: any) => row.kind === "browser" && row.confirmed === 1,
          ),
          readerClosed: metrics.operations.some(
            (row: any) => row.kind === "reader" && row.confirmed === 1,
          ),
          browserReacquired: metrics.retrievals.some(
            (row: any) =>
              row.kind === "browser" &&
              row.reacquired &&
              row.outcome === "succeeded",
          ),
        };
      })
      .toEqual({
        browserClosed: true,
        readerClosed: true,
        browserReacquired: true,
      });
    const metricsJSON = JSON.stringify(
      await system("resources.reclamation.status"),
    );
    expect(metricsJSON).not.toContain(url);
    expect(metricsJSON).not.toContain("人工取材の記事");
    expect(metricsJSON).not.toContain("引用は𠮷とéと🐈。");
    expect(
      await call("writing_task.get", {
        project_id: pid,
        task_id: task.data.id,
      }),
    ).toEqual(task);
    expect(
      await call("document.read", { project_id: pid, node_id: node.id }),
    ).toEqual(before);
    expect(
      (await call("research.resume.list", { project_id: pid })).revision,
    ).toBe(saved.revision);
    expect(errors).toEqual([]);
  } finally {
    if (app) await app.close();
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    const resolved = path.resolve(root);
    if (
      path.dirname(resolved) !== path.resolve(os.tmpdir()) ||
      !path.basename(resolved).startsWith("novel-bridge-research-")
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
