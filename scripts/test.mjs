import path from "node:path";
import os from "node:os";
import { spawnSync } from "node:child_process";
for (const [cmd, args] of [
  [
    process.env.CARGO ||
      path.join(
        os.homedir(),
        ".cargo",
        "bin",
        process.platform === "win32" ? "cargo.exe" : "cargo",
      ),
    ["test", "--workspace"],
  ],
  [
    process.platform === "win32" ? "python" : "python3",
    ["-m", "unittest", "discover", "-s", "tests", "-p", "test_*.py", "-v"],
  ],
]) {
  const r = spawnSync(cmd, args, {
    stdio: "inherit",
    env: { ...process.env, PYTHONUTF8: "1" },
  });
  if (r.status !== 0) process.exit(r.status || 1);
}
