import type { ElectronApplication, Page } from "@playwright/test";

// Wait for retained state instead of a one-shot event. Playwright's firstWindow
// checks its collection before entering an instrumented asynchronous event wait;
// a window arriving during that transition must still satisfy startup readiness.
export async function waitForFirstWindow(
  desktop: ElectronApplication,
  timeoutMs = 30_000,
): Promise<Page> {
  const deadline = Date.now() + timeoutMs;
  const process = desktop.process();
  let stderr = "";
  const capture = (chunk: Buffer) => {
    stderr = (stderr + chunk.toString()).slice(-4000);
  };
  process?.stderr?.on("data", capture);
  try {
    while (Date.now() < deadline) {
      const page = desktop.windows().find(page => !page.isClosed());
      if (page) return page;
      await new Promise(resolve =>
        setTimeout(resolve, Math.min(50, Math.max(1, deadline - Date.now()))),
      );
    }
    const diagnostic = await Promise.race([
      desktop.evaluate(({ app, BrowserWindow }) => ({
        ready: app.isReady(),
        packaged: app.isPackaged,
        windows: BrowserWindow.getAllWindows().map(window => ({
          visible: window.isVisible(),
          loading: window.webContents.isLoading(),
          destroyed: window.isDestroyed(),
        })),
      })).catch(error => ({ unavailable: String(error) })),
      new Promise(resolve => setTimeout(() => resolve({ unavailable: "Main diagnostic timeout" }), 1000)),
    ]);
    await Promise.race([
      desktop.close().catch(() => {}),
      new Promise(resolve => setTimeout(resolve, 1000)),
    ]);
    if (process && process.exitCode === null && process.signalCode === null)
      process.kill();
    throw new Error(`First window missing after ${timeoutMs}ms: ${JSON.stringify(diagnostic)}\n${stderr}`);
  } finally {
    process?.stderr?.removeListener("data", capture);
  }
}
