import { _electron as electron } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const user = fs.mkdtempSync(path.join(os.tmpdir(), "novel-demo-capture-"));
const desktop = await electron.launch({
  executablePath:
    process.env.NOVEL_TEST_EXECUTABLE ||
    path.resolve("release/linux-unpacked/novel-ide"),
  args: ["--disable-gpu"],
  env: {
    ...process.env,
    DISPLAY: process.env.DISPLAY || ":99",
    NOVEL_WORKSPACE: path.resolve("demo-workspace"),
    NOVEL_USER_DATA: user,
  },
});
try {
  const page = await desktop.firstWindow();
  await page.locator(".editor-pane").first().waitFor();
  await page.waitForTimeout(1200);
  await page.screenshot({ path: "docs/workbench-demo.png" });
} finally {
  await desktop.close();
  fs.rmSync(user, { recursive: true, force: true });
}
