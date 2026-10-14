import fs from "node:fs";
import path from "node:path";
import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { HardwareProfileStore, selectCandidate } from "./hardware-profile";
function processAlive(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code !== "ESRCH";
  }
}
function prepareScratch(parent: string) {
  fs.mkdirSync(parent, { recursive: true });
  if (fs.lstatSync(parent).isSymbolicLink())
    throw Error("PATH: 校正フォルダー");
  const names = fs
    .readdirSync(parent)
    .filter((name) => z.string().uuid().safeParse(name).success);
  for (const name of names) {
    const folder = path.join(parent, name),
      marker = path.join(folder, "hardware-owner.json");
    try {
      if (
        !fs.lstatSync(folder).isDirectory() ||
        fs.lstatSync(folder).isSymbolicLink() ||
        fs.realpathSync(folder) !== folder
      )
        continue;
      if (!fs.lstatSync(marker).isFile() || fs.lstatSync(marker).size > 8192)
        continue;
      const owner = z
        .object({
          id: z.string().uuid(),
          owner_pid: z.number().int().positive(),
          worker_pid: z.number().int().positive().nullable(),
          created_at: z.number().int().positive(),
        })
        .strict()
        .parse(JSON.parse(fs.readFileSync(marker, "utf8")));
      if (
        owner.id !== name ||
        Date.now() - owner.created_at < 3600000 ||
        processAlive(owner.owner_pid) ||
        (owner.worker_pid !== null && processAlive(owner.worker_pid))
      )
        continue;
      if (path.dirname(folder) !== path.resolve(parent))
        throw Error("PATH: 一時データの整理先");
      fs.rmSync(folder, { recursive: true, force: true });
    } catch {
      /* Unowned or live data is retained, never guessed away. */
    }
  }
  if (
    fs
      .readdirSync(parent)
      .filter((name) => z.string().uuid().safeParse(name).success).length >= 8
  )
    throw Error(
      "LIMIT: 校正の一時データが8件残っています。今回の設定を保持します",
    );
}
const sampleSchema = z
  .object({
    ms: z.number().finite().positive().max(10000),
    correctness_hash: z.string().regex(/^[a-f0-9]{64}$/),
    retained_text_estimate_bytes: z
      .number()
      .int()
      .nonnegative()
      .max(1024 ** 2),
    remaining_cache_entries: z.literal(0),
  })
  .strict();
const measurements = z
  .object({
    fixture: z.literal("ja-retrieval-v1"),
    fixture_hash: z.string().regex(/^[a-f0-9]{64}$/),
    baseline: z.union([z.literal(0), z.literal(8), z.literal(16)]),
    fixture_setup_ms: z.number().finite().positive().max(10000),
    warmup_sample: sampleSchema,
    warmup: z.literal(1),
    rounds: z.literal(3),
    reads_per_sample: z.literal(128),
    metric: z.string().max(256),
    values: z
      .object({
        "0": z.array(sampleSchema).length(3),
        "8": z.array(sampleSchema).length(3),
        "16": z.array(sampleSchema).length(3),
      })
      .strict(),
    validation: z
      .object({ "0": sampleSchema, "8": sampleSchema, "16": sampleSchema })
      .strict(),
  })
  .strict();
type Ports = {
  changed: () => void;
  safe: () => boolean;
  activityFresh?: () => boolean;
  conditions: () => string;
  executable: string;
  worker: string;
  core: string;
  tools: string;
};
export class HardwareCalibration {
  private child?: ChildProcess;
  private task?: Promise<void>;
  private generation = 0;
  private residentPeak: number | null = null;
  private residentSamples = 0;
  private state = {
    id: "",
    stage: "idle",
    message: "",
    started_at: 0,
    finished_at: 0,
  };
  constructor(
    readonly store: HardwareProfileStore,
    private ports: Ports,
  ) {}
  status() {
    return { ...this.state, running: !!this.task };
  }
  canStart() {
    return this.ports.safe();
  }
  observeResident(bytes: number) {
    if (this.task && Number.isSafeInteger(bytes) && bytes >= 0) {
      this.residentPeak = Math.max(this.residentPeak ?? 0, bytes);
      this.residentSamples++;
    }
  }
  start() {
    if (this.task) throw Error("BUSY: 校正は既に実行中です");
    if (!this.ports.safe())
      throw Error("BUSY: 保存・入力・処理の完了後に調整してください");
    const id = randomUUID(),
      generation = ++this.generation,
      expected = this.store.get().profile_revision,
      conditions = this.ports.conditions();
    this.residentPeak = null;
    this.residentSamples = 0;
    this.state = {
      id,
      stage: "measuring",
      message: "合成原稿で読み込んだ原稿の保持量を比較しています",
      started_at: Date.now(),
      finished_at: 0,
    };
    this.task = this.run(id, generation, expected, conditions)
      .catch((error) => {
        if (generation !== this.generation) return;
        this.state.stage = "failed";
        this.state.message = String(error).slice(0, 1000);
      })
      .finally(() => {
        this.child = undefined;
        this.task = undefined;
        this.state.finished_at = Date.now();
        this.ports.changed();
      });
    this.ports.changed();
    return this.status();
  }
  cancel(reason = "調整を中止しました") {
    if (!this.task) return this.status();
    this.generation++;
    this.state.stage = "cancelled";
    this.state.message = reason;
    this.child?.stdin?.write("cancel\n");
    const child = this.child;
    setTimeout(() => {
      if (this.child === child && child?.exitCode === null) child.kill();
    }, 1500).unref();
    this.ports.changed();
    return this.status();
  }
  async settled() {
    await this.task;
  }
  private async run(
    id: string,
    generation: number,
    expected: number,
    conditions: string,
  ) {
    const parent = path.join(this.store.directory, "hardware-scratch");
    prepareScratch(parent);
    const folder = path.join(parent, id);
    fs.mkdirSync(folder);
    const owner = {
      id,
      owner_pid: process.pid,
      worker_pid: null as number | null,
      created_at: Date.now(),
    };
    fs.writeFileSync(
      path.join(folder, "hardware-owner.json"),
      JSON.stringify(owner),
      { flag: "wx" },
    );
    const baseline = this.store.effective().continuousCacheChunks;
    let bytes = "",
      deadline: ReturnType<typeof setTimeout> | undefined,
      activityWatch: ReturnType<typeof setInterval> | undefined;
    try {
      const child = spawn(
        this.ports.executable,
        [
          this.ports.worker,
          this.ports.core,
          this.ports.tools,
          path.join(folder, "workspace"),
          String(baseline),
        ],
        {
          windowsHide: true,
          stdio: ["pipe", "pipe", "ignore"],
          env: {
            ELECTRON_RUN_AS_NODE: "1",
            NOVEL_PARENT_PID: String(process.pid),
            ...(process.env.SystemRoot
              ? { SystemRoot: process.env.SystemRoot }
              : {}),
            ...(process.env.TEMP ? { TEMP: process.env.TEMP } : {}),
            ...(process.env.TMP ? { TMP: process.env.TMP } : {}),
          },
        },
      );
      this.child = child;
      if (child.pid) {
        owner.worker_pid = child.pid;
        fs.writeFileSync(
          path.join(folder, "hardware-owner.json"),
          JSON.stringify(owner),
        );
      }
      child.stdin!.on("error", () => {});
      deadline = setTimeout(
        () => this.cancel("10秒の期限に達したため、設定を保持しました"),
        10000,
      );
      activityWatch = setInterval(() => {
        if (
          generation === this.generation &&
          this.ports.activityFresh?.() === false
        )
          this.cancel(
            "画面の応答を確認できないため、入力と保存を優先して調整を中止しました",
          );
      }, 500);
      await new Promise<void>((resolve, reject) => {
        child.on("error", reject);
        child.stdout!.setEncoding("utf8");
        child.stdout!.on("data", (chunk) => {
          if (Buffer.byteLength(bytes) + Buffer.byteLength(chunk) > 1024 ** 2) {
            this.cancel("校正応答が容量を超えました");
            return;
          }
          bytes += chunk;
        });
        child.once("close", (code) =>
          code === 0 || generation !== this.generation
            ? resolve()
            : reject(Error("PROCESS: 校正処理が終了しました")),
        );
      });
      clearTimeout(deadline);
      if (generation !== this.generation) return;
      if (!this.ports.safe() || conditions !== this.ports.conditions())
        throw Error(
          "STALE: 電源・表示・入力条件が変わったため設定を保持しました",
        );
      const frame = JSON.parse(bytes);
      if (frame.error) throw Error(frame.error);
      const result = measurements.parse(frame.result);
      if (result.baseline !== baseline) throw Error("STALE: 比較の基準設定");
      const base = result.values[String(baseline) as "0" | "8" | "16"];
      const expectedHash = base[0].correctness_hash;
      let winner = baseline,
        best = Infinity;
      const decisions = [];
      for (const choice of [0, 8, 16] as const) {
        const values = result.values[String(choice) as "0" | "8" | "16"],
          validation = result.validation[String(choice) as "0" | "8" | "16"];
        const correct =
          [...base, ...values].every(
            (s) => s.correctness_hash === expectedHash,
          ) &&
          validation.correctness_hash ===
            result.validation[String(baseline) as "0" | "8" | "16"]
              .correctness_hash;
        const decision = selectCandidate(
          base.map((s) => s.ms),
          values.map((s) => s.ms),
          correct,
          true,
        );
        const combinedSafe =
          validation.ms <=
          result.validation[String(baseline) as "0" | "8" | "16"].ms +
            Math.max(
              2,
              result.validation[String(baseline) as "0" | "8" | "16"].ms * 0.05,
            );
        const budget = values.every(
          (s) =>
            s.retained_text_estimate_bytes <=
            this.store.effective().cacheMiB * 1024 ** 2,
        );
        decisions.push({
          chunks: choice,
          ...decision,
          combined_safe: combinedSafe,
          within_cache_budget: budget,
        });
        if (
          decision.accepted &&
          combinedSafe &&
          budget &&
          decision.candidate.median_ms < best
        ) {
          winner = choice;
          best = decision.candidate.median_ms;
        }
      }
      this.state.stage = "committing";
      const report = {
        schema_version: 1,
        id,
        condition_key: conditions,
        expected_profile_revision: expected,
        result,
        decisions,
        winner,
        observed_app_tree_resident: {
          peak_bytes: this.residentPeak,
          samples: this.residentSamples,
          metric:
            "one-second app-tree resident samples; shared pages can be counted twice and transient peaks can be missed",
        },
        exclusions: [
          "DOM/paint, input p95 and IME",
          "GPU switching",
          "Reader, export and storage calibration",
        ],
        recorded_at: Date.now(),
      };
      this.store.saveReport(id, report);
      const old = this.store.get();
      this.store.commit(
        {
          ...old,
          state: "calibrated",
          settings: { ...old.settings, continuousCacheChunks: winner },
          evidence: id,
          groups: {
            ...old.groups,
            retrieval: {
              state: "calibrated",
              reason:
                winner === baseline
                  ? "反復比較で基準を保持しました"
                  : "反復比較で読み込んだ原稿の保持量を調整しました",
            },
          },
        },
        expected,
      );
      this.state.stage = "done";
      this.state.message =
        winner === baseline
          ? "計測が完了しました。差を慎重に判定し、基準設定を保持しました"
          : "計測が完了し、保存済み原稿の読み込んだ原稿の保持量を調整しました";
    } finally {
      if (deadline) clearTimeout(deadline);
      if (activityWatch) clearInterval(activityWatch);
      // Only this UUID directory is owned by this run. Never follow a substituted link.
      if (
        path.dirname(folder) !== path.resolve(parent) ||
        path.basename(folder) !== id
      )
        throw Error("PATH: 校正の片付け先");
      if (
        fs.existsSync(folder) &&
        !fs.lstatSync(folder).isSymbolicLink() &&
        fs.realpathSync(folder) === folder
      )
        await fs.promises.rm(folder, {
          recursive: true,
          force: true,
          maxRetries: 5,
          retryDelay: 100,
        });
    }
  }
}
