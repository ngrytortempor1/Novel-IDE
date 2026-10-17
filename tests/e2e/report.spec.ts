import { waitForFirstWindow } from "./first-window";
import { test, expect, _electron as electron } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import http from "node:http";
test("執筆管理と内蔵資料：本文を保持し引用・Reader・権限・終了を確認する", async () => {
  test.setTimeout(120000);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "novel-report-"));
  const server = http.createServer((req, res) => {
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    if (req.url === "/redirect") {
      res.writeHead(302, { Location: "file:///C:/Windows/win.ini" });
      res.end();
      return;
    }
    res.end(
      `<html><head><title>出典を持つ資料</title></head><body><article><h1>公開小説の資料</h1><p id="quote">吾輩は猫である。名前はまだ無い。𠮷😀</p>${"<p>資料の本文を読み、根拠と原稿の位置を確認します。</p>".repeat(30)}<script>window.bad=typeof window.novel+':'+typeof require; window.spy='脚本を記事へ保存しない';</script><iframe src="file:///C:/Windows/win.ini"></iframe><input value="保存しないフォームの値"><a href="/two">次の資料</a></article></body></html>`,
    );
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as any,
    url = `http://127.0.0.1:${address.port}/one`;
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
  const errors: string[] = [];
  try {
    // Observe only this fixture's Reader child; retain timing/error metadata,
    // never the HTML or manuscript. The production five-second limit stays intact.
    await app.evaluate(() => {
      const cp = process.getBuiltinModule(
        "node:child_process",
      ) as typeof import("node:child_process");
      const original = cp.spawn;
      (globalThis as any).__readerProbe = [];
      cp.spawn = ((...args: any[]) => {
        const child = (original as any)(...args);
        if (
          args[1]?.some((arg: string) =>
            arg.endsWith("research-reader-worker.cjs"),
          )
        ) {
          const start = Date.now(),
            row: any = { pid: child.pid, stdout_bytes: 0, stderr: "" };
          (globalThis as any).__readerProbe.push(row);
          child.stdin.on("finish", () => {
            row.stdin_finished_ms = Date.now() - start;
          });
          child.stdout.on("data", (b: Buffer) => {
            row.first_stdout_ms ??= Date.now() - start;
            row.stdout_bytes += b.length;
          });
          child.stderr.on("data", (b: Buffer) => {
            row.stderr = (row.stderr + b.toString()).slice(0, 2000);
          });
          child.on("exit", (code: number) => {
            row.exit_code = code;
            row.exit_ms = Date.now() - start;
          });
          child.on("close", () => {
            row.close_ms = Date.now() - start;
          });
        }
        return child;
      }) as typeof cp.spawn;
    });
    const page = await waitForFirstWindow(app);
    page.on("pageerror", (e) => errors.push(e.message));
    const call = (method: string, params: any = {}) =>
      page.evaluate(
        ({ method, params }) => (window as any).novel.call(method, params),
        { method, params },
      );
    const system = (action: string, params: any = {}) =>
      page.evaluate(
        ({ action, params }) => (window as any).novel.system(action, params),
        { action, params },
      );
    await page.getByRole("button", { name: "新しい作品をはじめる" }).click();
    await page.getByLabel("作品名").fill("Ver1.3受入");
    await page.getByRole("button", { name: "作品を作成", exact: true }).click();
    const pid = (await call("workspace.list"))[0].id;
    await page
      .getByRole("button", { name: "シーンを追加", exact: true })
      .click();
    await page.getByLabel("タイトル", { exact: true }).fill("正本");
    await page.getByRole("button", { name: "追加", exact: true }).click();
    const nid = (await call("project.structure", { project_id: pid })).nodes[0]
      .id;
    await page.locator(".editor-pane textarea.inputarea").first().focus();
    await page.keyboard.insertText("正本の原稿𠮷😀");
    await page.keyboard.press("Control+s");
    await expect
      .poll(
        async () =>
          (await call("document.read", { project_id: pid, node_id: nid }))
            .content,
      )
      .toBe("正本の原稿𠮷😀");
    await page.getByRole("button", { name: "執筆管理", exact: true }).click();
    const panel = page.getByRole("complementary", { name: "執筆管理" });
    await panel.getByRole("button", { name: "固定版", exact: true }).click();
    await panel.getByLabel("版の名前").fill("初稿");
    await panel
      .getByRole("button", { name: "作品全体を固定", exact: true })
      .click();
    await expect(panel).toContainText("初稿");
    await panel.getByRole("button", { name: "この文書と比較" }).click();
    await expect(panel).toContainText("初稿と現在版");
    await page.locator(".editor-pane textarea.inputarea").first().focus();
    await page.keyboard.press("Control+a");
    await page.keyboard.insertText("改稿版の原稿𠮷😀");
    await page.keyboard.press("Control+s");
    await expect
      .poll(
        async () =>
          (await call("document.read", { project_id: pid, node_id: nid }))
            .content,
      )
      .toBe("改稿版の原稿𠮷😀");
    await panel
      .getByRole("button", { name: "保存して復元の影響を点検" })
      .click();
    await expect(panel).toContainText(/本文が変わる文書：\s*1\s*件/);
    await panel.getByRole("button", { name: "影響を確認して復元" }).click();
    await expect
      .poll(
        async () =>
          (await call("document.read", { project_id: pid, node_id: nid }))
            .content,
      )
      .toBe("正本の原稿𠮷😀");
    await expect(page.locator(".app")).not.toHaveAttribute("inert", "");
    await page.locator(".editor-pane textarea.inputarea").first().focus();
    await page.keyboard.press("Control+z");
    await page.keyboard.press("Control+s");
    await expect
      .poll(
        async () =>
          (await call("document.read", { project_id: pid, node_id: nid }))
            .content,
      )
      .toBe("改稿版の原稿𠮷😀");
    await page.keyboard.press("Control+y");
    await page.keyboard.press("Control+s");
    await expect
      .poll(
        async () =>
          (await call("document.read", { project_id: pid, node_id: nid }))
            .content,
      )
      .toBe("正本の原稿𠮷😀");
    for (const name of [
      "執筆記憶",
      "項目と絞り込み",
      "目標・進捗",
      "AI作業",
      "二軸の時系列",
      "逆リンクと別名",
      "日本語読み上げ",
      "シリーズ共通設定",
      "注釈",
    ]) {
      await panel.getByRole("button", { name, exact: true }).click();
      await expect(panel.locator("fieldset").first()).toBeEnabled();
    }
    await page.locator(".editor-pane textarea.inputarea").first().focus();
    await page.keyboard.press("Control+a");
    await panel.getByLabel("注釈", { exact: true }).fill("選択位置の確認");
    await panel.getByRole("button", { name: "選択範囲に注釈を追加" }).click();
    await expect(panel).toContainText("選択位置の確認");
    expect(
      (await call("annotations.list", { project_id: pid })).data.items[0].exact,
    ).toBe("正本の原稿𠮷😀");
    await page.locator(".editor-pane textarea.inputarea").first().focus();
    await page.keyboard.press("Control+Home");
    await page.keyboard.insertText("前置き");
    await page.keyboard.press("Control+s");
    await expect
      .poll(
        async () =>
          (await call("annotations.list", { project_id: pid })).data.items[0]
            .start,
      )
      .toBe(3);
    expect(
      (await call("annotations.list", { project_id: pid })).data.items[0].exact,
    ).toBe("正本の原稿𠮷😀");
    await page.keyboard.press("Control+z");
    await page.keyboard.press("Control+s");
    await expect
      .poll(
        async () =>
          (await call("annotations.list", { project_id: pid })).data.items[0]
            .start,
      )
      .toBe(0);
    expect(
      (await call("document.read", { project_id: pid, node_id: nid })).content,
    ).toBe("正本の原稿𠮷😀");
    await page.getByRole("button", { name: "執筆管理を閉じる" }).click();
    await page.getByRole("button", { name: "Web資料", exact: true }).click();
    const browser = page.getByRole("complementary", {
      name: "内蔵資料ブラウザー",
    });
    await browser.getByLabel("資料URL").fill(url);
    await browser.getByRole("button", { name: "開く", exact: true }).click();
    await expect(browser).toContainText("出典を持つ資料");
    let s: any;
    await expect
      .poll(async () => {
        s = (await system("research.browser.list", { project_id: pid }))[0];
        return s?.loading;
      })
      .toBe(false);
    expect(
      await app.evaluate(({ webContents }) =>
        webContents
          .getAllWebContents()
          .find((w) => w.getURL().includes("/one"))
          ?.executeJavaScript("window.bad"),
      ),
    ).toBe("undefined:undefined");
    await app.evaluate(({ webContents }) =>
      webContents
        .getAllWebContents()
        .find((w) => w.getURL().includes("/one"))
        ?.executeJavaScript(
          "getSelection().selectAllChildren(document.getElementById('quote'))",
        ),
    );
    await browser.getByRole("button", { name: "選択を引用" }).click();
    await expect(browser).toContainText("吾輩は猫である。名前はまだ無い。𠮷😀");
    await browser.getByRole("button", { name: "出典付きで資料に保存" }).click();
    await expect(
      browser.getByRole("button", { name: "出典付きで資料に保存" }),
    ).not.toBeVisible();
    let r = await call("research.get", { project_id: pid });
    expect(r.sources[0].quote).toBe("吾輩は猫である。名前はまだ無い。𠮷😀");
    expect(r.sources[0].url).toBe(url);
    await browser.getByRole("button", { name: "本文を読みやすく表示" }).click();
    await expect(browser.getByRole("heading", { name: "取り込みを確認" }))
      .toBeVisible({ timeout: 10000 })
      .catch(async () => {
        await test.info().attach("reader-process-metadata", {
          body: JSON.stringify(
            await app.evaluate(() => (globalThis as any).__readerProbe),
            null,
            2,
          ),
          contentType: "application/json",
        });
        throw new Error(await browser.innerText());
      });
    await expect(browser.getByRole("alert")).not.toBeVisible();
    await browser.getByRole("button", { name: "出典付きで資料に保存" }).click();
    await expect(
      browser.getByRole("button", { name: "出典付きで資料に保存" }),
    ).not.toBeVisible();
    r = await call("research.get", { project_id: pid });
    expect(r.sources).toHaveLength(2);
    const asset = fs.readFileSync(
      path.join(root, "workspace", "projects", pid, r.sources[1].asset),
      "utf8",
    );
    expect(asset).toContain("吾輩は猫である");
    expect(asset).not.toContain("保存しないフォーム");
    expect(asset).not.toContain("window.spy");
    for (const bad of [
      "file:///C:/Windows/win.ini",
      "novel-asset://example/secret",
      "javascript:alert(1)",
    ]) {
      await expect(
        system("research.browser.navigate", {
          project_id: pid,
          tab_id: s.id,
          generation: s.generation,
          url: bad,
        }),
      ).rejects.toThrow();
    }
    await page.keyboard.press("Control+Shift+p");
    await expect
      .poll(async () =>
        app.evaluate(
          ({ webContents }) =>
            webContents
              .getAllWebContents()
              .filter((w) => w.getURL().startsWith("http://127.0.0.1:")).length,
        ),
      )
      .toBe(1);
    await page.keyboard.press("Escape");
    fs.mkdirSync("docs/quality/v1.3.0", { recursive: true });
    await page.screenshot({ path: "docs/quality/v1.3.0/browser.png" });
    await browser
      .getByRole("button", { name: "資料ブラウザーを閉じる" })
      .click();
    await expect(browser).not.toBeVisible();
    await expect
      .poll(async () => (await system("research.browser.stats")).tabs)
      .toBe(0);
    expect(
      (await call("document.read", { project_id: pid, node_id: nid })).content,
    ).toBe("正本の原稿𠮷😀");
    expect(errors).toEqual([]);
  } finally {
    server.closeAllConnections();
    server.close();
    // Graceful close reaches the real Electron Main, rather than racing the
    // Windows cmd launcher PID after the app has already exited.
    await app.close().catch(() => {});
    const target = path.resolve(root);
    if (
      path.dirname(target) !== path.resolve(os.tmpdir()) ||
      !path.basename(target).startsWith("novel-report-")
    )
      throw new Error("Unexpected test cleanup path");
    fs.rmSync(target, {
      recursive: true,
      force: true,
      maxRetries: 8,
      retryDelay: 200,
    });
  }
});
