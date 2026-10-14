import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import os from "node:os";
import { _electron as electron } from "@playwright/test";
const output = path.resolve(process.env.NOVEL_TYPESET_OUTPUT || "docs/quality/v1.2.1");
const server = http.createServer((request, response) => {
  if (request.url !== "/novel.html") {
    response.writeHead(404).end();
    return;
  }
  response.setHeader("Content-Type", "text/html; charset=utf-8");
  response.end(fs.readFileSync(path.join(output, "wagahai-full.html")));
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "novel-typeset-"));
const app = await electron.launch({
  args: [".", "--disable-gpu"],
  env: {
    ...process.env,
    NOVEL_WORKSPACE: path.join(temporary, "workspace"),
    NOVEL_USER_DATA: path.join(temporary, "user"),
  },
});
try {
  const host = await app.firstWindow();
  await host.getByLabel("作品を切替").waitFor();
  const opened = app.waitForEvent("window");
  await host.evaluate(
    (url) => window.novel.system("research.browse", { url }),
    `http://127.0.0.1:${server.address().port}/novel.html`,
  );
  const page = await opened;
  await page.waitForLoadState("load");
  await app.evaluate(({ BrowserWindow }) => {
    for (const window of BrowserWindow.getAllWindows())
      if (window.webContents.getURL().includes("/novel.html"))
        window.setSize(1100, 850);
  });
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );
  await page.waitForTimeout(200);
  const metrics = await page.evaluate(() => ({
    writing_mode: getComputedStyle(document.body).writingMode,
    ruby_count: document.querySelectorAll("ruby").length,
    visible_readings: [...document.querySelectorAll("rt")]
      .slice(0, 10)
      .map((n) => ({
        text: n.textContent,
        width: n.getBoundingClientRect().width,
        height: n.getBoundingClientRect().height,
      })),
    text_length: document.body.textContent.length,
    node_access: typeof window.require,
    opening_visible: (() => {
      const rect = document.querySelector("ruby").getBoundingClientRect();
      return (
        rect.left >= 0 &&
        rect.right <= innerWidth &&
        rect.top >= 0 &&
        rect.bottom <= innerHeight
      );
    })(),
  }));
  if (
    metrics.writing_mode !== "vertical-rl" ||
    metrics.ruby_count !== 9214 ||
    metrics.node_access !== "undefined" ||
    !metrics.opening_visible
  )
    throw new Error("Rendered HTML contract failed");
  const opening = await app.evaluate(async ({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows().find((w) =>
      w.webContents.getURL().includes("/novel.html"),
    );
    const capture = await window.webContents.capturePage();
    return capture.toPNG().toString("base64");
  });
  fs.writeFileSync(
    path.join(output, "html-vertical-opening.png"),
    Buffer.from(opening, "base64"),
  );
  await page.evaluate(() =>
    document
      .querySelectorAll("ruby")
      [Math.floor(document.querySelectorAll("ruby").length / 2)].scrollIntoView(
        { block: "center", inline: "center" },
      ),
  );
  await page.screenshot({
    path: path.join(output, "html-vertical-middle.png"),
  });
  fs.writeFileSync(
    path.join(output, "html-render.json"),
    JSON.stringify(
      {
        state: "passed",
        renderer: "Production sandboxed Electron research browser",
        ...metrics,
        limitations: [
          "Browser vertical rendering is not Word, EPUB-reader, or printed-page acceptance",
        ],
      },
      null,
      2,
    ) + "\n",
  );
  console.log(JSON.stringify(metrics));
} finally {
  await app.close();
  server.close();
  fs.rmSync(temporary, { recursive: true, force: true });
}
