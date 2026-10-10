import { spawn } from "node:child_process";
import path from "node:path";
import electron from "electron";
const child = spawn(electron, ["."], {
  stdio: "inherit",
  env: {
    ...process.env,
    NOVEL_WORKSPACE: path.resolve("demo-workspace"),
    NOVEL_USER_DATA: path.resolve(".demo-user-data"),
  },
});
child.on("exit", (code) => process.exit(code || 0));
