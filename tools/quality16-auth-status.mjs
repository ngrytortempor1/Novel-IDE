// Inspect only the application's connection state. Never print credentials or
// account identifiers; keep the user's saved workspace pointer unchanged.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { _electron as electron } from "@playwright/test";
const profile = path.join(process.env.APPDATA, "novel-ide");
const pointer = path.join(profile, "workspace.json");
const previous = fs.existsSync(pointer) ? fs.readFileSync(pointer) : null;
const root = fs.mkdtempSync(path.join(os.tmpdir(), "novel-quality16-auth-"));
let app;
try {
  app = await electron.launch({
    args: [".", "--disable-gpu"],
    env: {
      ...process.env,
      NOVEL_USER_DATA: profile,
      NOVEL_WORKSPACE: path.join(root, "workspace"),
    },
  });
  const page = await app.firstWindow();
  await page.getByRole("button", { name: "新しい作品をはじめる" }).waitFor();
  const status = await page.evaluate(async () => {
    const state = await window.novel.system("auth.chatgpt.status");
    return {
      connected: state.connected,
      planUsageEnabled: state.planUsageEnabled,
      busy: state.busy,
    };
  });
  const result = {
    checked_at: new Date().toISOString(),
    ...status,
    synthetic_workspace: true,
    account_identifiers_recorded: false,
  };
  fs.writeFileSync(
    "docs/quality/v1.6.0/auth-status.json",
    JSON.stringify(result, null, 2) + "\n",
  );
  console.log(JSON.stringify(result));
} finally {
  await app?.close();
  if (previous) fs.writeFileSync(pointer, previous);
  else if (fs.existsSync(pointer)) fs.unlinkSync(pointer);
  const resolved = path.resolve(root);
  if (
    path.dirname(resolved) !== path.resolve(os.tmpdir()) ||
    !path.basename(resolved).startsWith("novel-quality16-auth-")
  )
    throw Error("Unsafe cleanup");
  await fs.promises.rm(resolved, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 100,
  });
}
