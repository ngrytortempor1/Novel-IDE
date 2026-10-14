import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { createHash, randomBytes } from "node:crypto";
import { performance } from "node:perf_hooks";
import { TextCache } from "./text-cache";

// Arguments are Main-owned paths. This worker has neither the author's workspace nor credentials.
const [corePath, tools, scratch, baselineText] = process.argv.slice(2);
const baseline = Number(baselineText);
if (![0, 8, 16].includes(baseline)) throw Error("SCHEMA: 校正設定");
const token = randomBytes(32).toString("hex");
const core = spawn(corePath, [scratch, tools], {
  windowsHide: true,
  stdio: ["pipe", "pipe", "ignore"],
  env: {
    ...process.env,
    NOVEL_RPC_TOKEN: token,
    NOVEL_PARENT_PID: String(process.pid),
  },
});
const closed = new Promise<void>((resolve) =>
  core.once("close", () => resolve()),
);
const waiting = new Map<
  string,
  {
    resolve: (value: any) => void;
    reject: (e: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  }
>();
let count = 0;
function fail(error: Error) {
  for (const p of waiting.values()) {
    clearTimeout(p.timer);
    p.reject(error);
  }
  waiting.clear();
}
process.stdin.once("data", () => {
  fail(Error("CANCELLED: 校正を中止しました"));
  core.kill();
});
core.on("error", fail);
core.on("exit", () => fail(Error("CORE_STOPPED: 校正Coreが終了しました")));
createInterface({ input: core.stdout }).on("line", (line) => {
  if (Buffer.byteLength(line) > 1024 ** 2) {
    fail(Error("LIMIT: 校正応答"));
    core.kill();
    return;
  }
  try {
    const frame = JSON.parse(line),
      p = waiting.get(frame.id);
    if (!p) return;
    waiting.delete(frame.id);
    clearTimeout(p.timer);
    frame.error
      ? p.reject(Error(frame.error.message))
      : p.resolve(frame.result);
  } catch {
    fail(Error("SCHEMA: 校正応答"));
    core.kill();
  }
});
function rpc(method: string, params: object = {}) {
  return new Promise<any>((resolve, reject) => {
    const id = String(count++);
    const timer = setTimeout(() => {
      waiting.delete(id);
      reject(Error("TIMEOUT: 校正Core"));
    }, 1500);
    waiting.set(id, { resolve, reject, timer });
    core.stdin.write(
      JSON.stringify({
        id,
        api_version: "1.0",
        actor: "ui",
        token,
        method,
        params,
      }) + "\n",
    );
  });
}
type Range = { key: string; request: object; expected: string };
async function run(ranges: Range[], chunks: number) {
  const cache = new TextCache(chunks),
    hash = createHash("sha256");
  let retained = 0;
  const start = performance.now();
  for (let i = 0; i < 128; i++) {
    const range = ranges[i % ranges.length];
    let text = cache.get(range.key);
    if (text === undefined) {
      text = (await rpc("document.read_range", range.request)).content;
      cache.set(range.key, text!);
    }
    if (text !== range.expected) throw Error("CONTENT: 校正本文が一致しません");
    hash.update(text!);
    retained = Math.max(retained, cache.stats().retainedTextEstimateBytes);
  }
  const ms = performance.now() - start;
  cache.clear();
  if (cache.stats().entries !== 0) throw Error("STATE: 校正資源が残りました");
  return {
    ms,
    correctness_hash: hash.digest("hex"),
    retained_text_estimate_bytes: retained,
    remaining_cache_entries: 0,
  };
}
async function measure() {
  const setupStart = performance.now();
  const p = await rpc("project.create", { name: "端末校正専用の合成原稿" });
  const ranges: Range[] = [];
  for (let i = 0; i < 8; i++) {
    const content = Array.from(
      { length: 160 },
      (_, j) =>
        `場面${i}段落${j}｜猫《ねこ》と𠮷野、é、🐈。検索確認。${"あいうえお".repeat(12)}\r\n`,
    ).join("");
    const n = await rpc("node.create", {
      project_id: p.id,
      title: `合成場面${i}`,
      kind: "scene",
      content,
    });
    const d = await rpc("document.read", { project_id: p.id, node_id: n.id });
    const cp = Array.from(d.content as string);
    for (let start = 0; start < 8192; start += 4096)
      ranges.push({
        key: `${n.id}:${d.revision}:${start}`,
        request: {
          project_id: p.id,
          node_id: n.id,
          revision: d.revision,
          start,
          end: start + 4096,
        },
        expected: cp.slice(start, start + 4096).join(""),
      });
  }
  const fixtureHash = createHash("sha256")
    .update(ranges.map((r) => r.expected).join(""))
    .digest("hex");
  const fixture_setup_ms = performance.now() - setupStart;
  const warmup_sample = await run(ranges, baseline); // Not treated as a candidate sample.
  const values: Record<string, Awaited<ReturnType<typeof run>>[]> = {};
  const choices = [...new Set([baseline, 0, 8, 16])];
  for (let round = 0; round < 3; round++)
    for (const choice of round % 2 ? [...choices].reverse() : choices) {
      (values[String(choice)] ||= []).push(await run(ranges, choice));
    }
  // A second working-set order checks the combined cache policy rather than only hot repeats.
  const validation: Record<string, Awaited<ReturnType<typeof run>>> = {};
  for (const choice of choices)
    validation[String(choice)] = await run([...ranges].reverse(), choice);
  return {
    fixture: "ja-retrieval-v1",
    fixture_hash: fixtureHash,
    baseline,
    fixture_setup_ms,
    warmup_sample,
    warmup: 1,
    rounds: 3,
    reads_per_sample: 128,
    metric:
      "saved-range retrieval including Core IPC; excludes DOM/paint and IME",
    values,
    validation,
  };
}
let output: unknown;
try {
  output = { result: await measure() };
} catch (e) {
  output = { error: String(e).slice(0, 1000) };
} finally {
  core.stdin.end();
  const timer = setTimeout(() => core.kill(), 1000);
  await closed;
  clearTimeout(timer);
}
process.stdout.write(JSON.stringify(output) + "\n", () =>
  process.stdin.destroy(),
);
