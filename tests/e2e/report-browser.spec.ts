import { waitForFirstWindow } from "./first-window";
import { test, expect, _electron as electron } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import http from "node:http";
test("内蔵資料の世代・権限・表示倍率・入力保護・停止期限をWindowsで確認", async () => {
  test.setTimeout(45000);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "novel-browser-state-"));
  const server = http.createServer((req, res) => {
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    if (req.url === "/redirect") {
      res.writeHead(302, { Location: "file:///C:/Windows/win.ini" }).end();
      return;
    }
    res.end(
      `<title>資料の状態</title><p id="quote">吾輩は猫である。𠮷😀</p><form><input id="draft" value="未送信"></form>${req.url === "/busy" ? "<script>setTimeout(()=>{while(true){}},100)</script>" : ""}`,
    );
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(server.address() as any).port}`;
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
      call = (m: string, p: any = {}) =>
        page.evaluate(({ m, p }) => (window as any).novel.call(m, p), { m, p }),
      system = (m: string, p: any = {}) =>
        page.evaluate(({ m, p }) => (window as any).novel.system(m, p), {
          m,
          p,
        });
    await page.getByRole("button", { name: "新しい作品をはじめる" }).click();
    await page.getByLabel("作品名").fill("資料の保護");
    await page.getByRole("button", { name: "作品を作成", exact: true }).click();
    const pid = (await call("workspace.list"))[0].id;
    let tab = await system("research.browser.open", {
      project_id: pid,
      url: base + "/page",
    });
    await expect
      .poll(async () => {
        tab = (await system("research.browser.list", { project_id: pid }))[0];
        return tab.loading;
      })
      .toBe(false);
    const params = () => ({
      project_id: pid,
      tab_id: tab.id,
      generation: tab.generation,
    });
    await app.evaluate(async ({ webContents }, url) => {
      const wc = webContents
        .getAllWebContents()
        .find((w) => w.getURL() === url)!;
      await wc.executeJavaScript(
        "getSelection().selectAllChildren(document.getElementById('quote'))",
      );
    }, base + "/page");
    const capture = await system("research.browser.capture", params());
    expect(capture.capture.quote).toBe("吾輩は猫である。𠮷😀");
    await app.evaluate(async ({ webContents }, url) => {
      const wc = webContents
        .getAllWebContents()
        .find((w) => w.getURL() === url)!;
      await wc.executeJavaScript("history.pushState({},'', '#changed')");
    }, base + "/page");
    const previous = tab.generation;
    await expect
      .poll(async () => {
        tab = (await system("research.browser.list", { project_id: pid }))[0];
        return tab.generation;
      })
      .toBeGreaterThan(previous);
    await expect(
      system("research.browser.clip", {
        ...params(),
        capture_id: capture.capture.id,
        research_revision: (await call("research.get", { project_id: pid }))
          ._revision,
      }),
    ).rejects.toThrow(/NOT_FOUND|STALE/);
    const capability = await app.evaluate(async ({ webContents }, url) => {
      const wc = webContents
        .getAllWebContents()
        .find((w) => w.getURL().startsWith(url))!;
      return await wc.executeJavaScript(
        "new Promise(resolve=>navigator.geolocation.getCurrentPosition(()=>resolve('allowed'),e=>resolve(e.code)))",
      );
    }, base + "/page");
    expect(capability).toBe(1);
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()
        .find((w) => w.webContents.getURL().startsWith("file:"))!
        .webContents.setZoomFactor(1.25),
    );
    await system("research.browser.bounds", {
      ...params(),
      bounds: { x: 50, y: 60, width: 500, height: 300 },
      visible: true,
    });
    const bounds = await app.evaluate(({ BrowserWindow }, url) => {
      const win = BrowserWindow.getAllWindows().find((w) =>
        w.webContents.getURL().startsWith("file:"),
      )!;
      return (
        win.contentView.children.find((v: any) =>
          v.webContents?.getURL().startsWith(url),
        ) as any
      ).getBounds();
    }, base + "/page");
    expect(bounds).toEqual({ x: 63, y: 75, width: 625, height: 375 });
    await app.evaluate(async ({ webContents }, url) => {
      const wc = webContents
        .getAllWebContents()
        .find((w) => w.getURL().startsWith(url))!;
      await wc.executeJavaScript(
        "document.getElementById('draft').value='保存前の入力';document.getElementById('draft').dispatchEvent(new Event('input',{bubbles:true}));window.open('https://example.com')",
      );
    }, base + "/page");
    await expect
      .poll(async () => {
        tab = (await system("research.browser.list", { project_id: pid }))[0];
        return tab.pinned.includes("edited_form");
      })
      .toBe(true);
    await system("core.restart");
    expect(
      await system("research.browser.list", { project_id: pid }),
    ).toHaveLength(1);
    const value = await app.evaluate(
      async ({ webContents }, url) =>
        await webContents
          .getAllWebContents()
          .find((w) => w.getURL().startsWith(url))!
          .executeJavaScript("document.getElementById('draft').value"),
      base + "/page",
    );
    expect(value).toBe("保存前の入力");
    const others = [];
    for (let i = 0; i < 2; i++)
      others.push(
        await system("research.browser.open", {
          project_id: pid,
          url: base + "/other" + i,
        }),
      );
    await expect(
      system("research.browser.open", {
        project_id: pid,
        url: base + "/fourth",
      }),
    ).rejects.toThrow(/LIMIT/);
    await system("research.browser.close", { ...params(), discard_form: true });
    await expect
      .poll(async () => (await system("research.browser.stats")).tabs)
      .toBe(2);
    expect((await system("research.browser.close", params())).closed).toBe(
      true,
    );
    for (const old of others) {
      const current = (
        await system("research.browser.list", { project_id: pid })
      ).find((s: any) => s.id === old.id);
      await system("research.browser.close", {
        project_id: pid,
        tab_id: current.id,
        generation: current.generation,
        discard_form: true,
      });
    }
    await expect
      .poll(async () => (await system("research.browser.stats")).tabs)
      .toBe(0);
    let busy = await system("research.browser.open", {
      project_id: pid,
      url: base + "/busy",
    });
    await expect
      .poll(async () => {
        busy = (await system("research.browser.list", { project_id: pid }))[0];
        return busy.loading;
      })
      .toBe(false);
    await page.waitForTimeout(200);
    const begun = Date.now();
    await expect(
      system("research.browser.reader", {
        project_id: pid,
        tab_id: busy.id,
        generation: busy.generation,
      }),
    ).rejects.toThrow(/TIMEOUT/);
    expect(Date.now() - begun).toBeLessThan(6000);
    await system("research.browser.close", {
      project_id: pid,
      tab_id: busy.id,
      generation: busy.generation,
      discard_form: true,
    });
    await expect
      .poll(async () => (await system("research.browser.stats")).tabs)
      .toBe(0);
    expect((await call("research.get", { project_id: pid })).sources).toEqual(
      [],
    );
  } finally {
    server.closeAllConnections();
    server.close();
    await app.close();
    const resolved = path.resolve(root);
    if (
      path.dirname(resolved) !== path.resolve(os.tmpdir()) ||
      !path.basename(resolved).startsWith("novel-browser-state-")
    )
      throw Error("Unexpected cleanup path");
    fs.rmSync(resolved, {
      recursive: true,
      force: true,
      maxRetries: 8,
      retryDelay: 200,
    });
  }
});
