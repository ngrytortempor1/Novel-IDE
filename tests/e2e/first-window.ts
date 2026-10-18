import type { ElectronApplication, Page } from "@playwright/test";
import { spawnSync, type ChildProcess } from "node:child_process";

// Playwright starts packaged Electron through cmd.exe on Windows. Killing only
// that launcher can leave its Electron descendants alive after a failed fixture.
export function terminateOwnedLauncher(
  child: ChildProcess,
  platform = process.platform,
  run = spawnSync,
) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  if (platform !== "win32") {
    child.kill();
    return;
  }
  if (!Number.isSafeInteger(child.pid) || child.pid! < 1)
    throw new Error("Owned launcher PID unavailable; no process was targeted");
  const result = run("taskkill.exe", ["/PID", String(child.pid), "/T", "/F"], {
    windowsHide: true,
    timeout: 5000,
    stdio: "ignore",
  });
  if (result.status !== 0)
    throw new Error(`Owned launcher tree cleanup failed: ${result.status}`);
}

// Wait for retained state instead of a one-shot event. Playwright's firstWindow
// checks its collection before entering an instrumented asynchronous event wait;
// a window arriving during that transition must still satisfy startup readiness.
export async function waitForFirstWindow(
  desktop: ElectronApplication,
  timeoutMs = 30_000,
  terminate = terminateOwnedLauncher,
): Promise<Page> {
  const deadline = Date.now() + timeoutMs;
  const child = desktop.process();
  let stderr = "";
  const capture = (chunk: Buffer) => {
    stderr = (stderr + chunk.toString()).slice(-4000);
  };
  child?.stderr?.on("data", capture);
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
        hasInstanceLock: app.hasSingleInstanceLock(),
        mainPid: process.pid,
        fixtureProfileMatches: app.getPath("userData") === process.env.NOVEL_USER_DATA,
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
    let cleanupError: string | undefined;
    try { if (child) terminate(child); }
    catch (error) { cleanupError = String(error); }
    throw new Error(`First window missing after ${timeoutMs}ms: ${JSON.stringify(diagnostic)}${cleanupError ? `; cleanup: ${cleanupError}` : ""}\n${stderr}`);
  } finally {
    child?.stderr?.removeListener("data", capture);
  }
}
