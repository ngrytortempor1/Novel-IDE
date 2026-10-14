import { expect, type Page } from "@playwright/test";

// Fresh fixtures must let the renderer persist its initial settings before
// seeding different settings directly through Core. Visibility alone does not
// establish that asynchronous startup or its first save has completed.
export async function waitForStartupSettings(page: Page) {
  await expect(page.getByRole("button", { name: "新しい作品をはじめる" })).toBeEnabled();
  await expect.poll(() => page.evaluate(async () => {
    const saved = await (window as any).novel.call("settings.get");
    return Array.isArray(saved.tabs);
  })).toBe(true);
}
