import type { ElectronApplication, Page, TestInfo } from "@playwright/test";

export async function observeInput(app: ElectronApplication, page: Page) {
  const size = process.env.NOVEL_TEST_WINDOW_SIZE?.match(/^(\d+)x(\d+)$/);
  if (size)
    await app.evaluate(
      ({ BrowserWindow }, dimensions) => {
        BrowserWindow.getAllWindows()[0].setSize(dimensions[0], dimensions[1]);
      },
      [Number(size[1]), Number(size[2])],
    );
  if (process.env.NOVEL_TEST_CPU_RATE) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", {
      rate: Number(process.env.NOVEL_TEST_CPU_RATE),
    });
  }
  const install = () => {
    const target = window as any;
    if (target.__novelInputEvents) return true;
    target.__novelInputEvents = [];
    for (const type of ["pointerdown", "click", "keydown", "keyup"]) {
      document.addEventListener(
        type,
        (event) => {
          const input = event as MouseEvent & KeyboardEvent;
          const button = (event.target as HTMLElement)?.closest?.("button");
          target.__novelInputEvents.push({
            type,
            button: button?.textContent?.trim().slice(0, 80),
            key: input.key,
            shift: input.shiftKey,
          });
          target.__novelInputEvents = target.__novelInputEvents.slice(-20);
        },
        true,
      );
    }
    return true;
  };
  await page.addInitScript(install);
  // firstWindow can still be navigating. The init script observes subsequent
  // documents; waitForFunction also survives an in-flight context replacement.
  await page.waitForFunction(install);
}

export async function captureFailure(page: Page, info: TestInfo) {
  if (info.status === info.expectedStatus || !page || page.isClosed()) return;
  await info.attach("electron-screen", {
    body: await page.screenshot(),
    contentType: "image/png",
  });
  const state = await page.evaluate(async () => {
    const target = window as any;
    const settings = await target.novel.call("settings.get").catch(() => ({}));
    const memory = await target.novel.system("memory.status").catch(() => ({}));
    return {
      viewport: {
        width: innerWidth,
        height: innerHeight,
        dpi: devicePixelRatio,
      },
      inputEvents: target.__novelInputEvents,
      memoryLocked: memory.locked,
      panes: {
        split: settings.split,
        secondary: settings.secondary,
        reference: settings.reference,
        active: settings.active,
      },
      planningStatus: document.querySelector(".planning-status")?.textContent,
      buttons: Array.from(document.querySelectorAll("button"))
        .filter((button) =>
          ["再試行", "人物設定", "再会の場面"].includes(
            button.textContent?.trim() || "",
          ),
        )
        .map((button) => {
          const rect = button.getBoundingClientRect();
          const hit = document.elementFromPoint(
            rect.x + rect.width / 2,
            rect.y + rect.height / 2,
          );
          return {
            name: button.textContent?.trim(),
            x: rect.x,
            y: rect.y,
            width: rect.width,
            height: rect.height,
            hitTag: hit?.tagName,
            hitClass: hit?.className,
          };
        }),
    };
  });
  await info.attach("electron-input-state", {
    body: JSON.stringify(state, null, 2),
    contentType: "application/json",
  });
}
