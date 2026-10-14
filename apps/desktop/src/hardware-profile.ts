import fs from "node:fs";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import { z } from "zod";

const MiB = 1024 ** 2;
export const hardwareSettingsSchema = z
  .object({
    softTargetMiB: z.number().int().min(1).max(2048),
    cacheMiB: z.number().int().min(0).max(256),
    reclaimIdleMs: z.union([
      z.literal(15000),
      z.literal(30000),
      z.literal(60000),
    ]),
    exportJobs: z.union([z.literal(1), z.literal(2), z.literal(4)]),
    searchDebounceMs: z.union([z.literal(150), z.literal(250), z.literal(400)]),
    previewDebounceMs: z.union([
      z.literal(100),
      z.literal(200),
      z.literal(350),
    ]),
    continuousOverscan: z.union([z.literal(0), z.literal(1), z.literal(2)]),
    continuousCacheChunks: z.union([z.literal(0), z.literal(8), z.literal(16)]),
    piIdleMs: z.union([z.literal(5000), z.literal(15000), z.literal(30000)]),
  })
  .strict();
export type HardwareSettings = z.infer<typeof hardwareSettingsSchema>;
export const overrideSchema = hardwareSettingsSchema
  .partial()
  .strict()
  .transform((values) => {
    const copy = { ...values };
    for (const key of Object.keys(copy) as (keyof typeof copy)[])
      if (copy[key] === undefined) delete copy[key];
    return copy;
  });
export const machineSchema = z
  .object({
    platform: z.string().max(32),
    arch: z.string().max(32),
    cpu: z.string().max(160),
    parallelism: z.number().int().min(1).max(1024),
    ramBytes: z.number().int().positive().nullable(),
    availableBytes: z.number().int().nonnegative().nullable(),
    processConstraintBytes: z.number().int().positive().nullable(),
    graphics: z.string().max(256),
    displayKey: z.string().max(256),
  })
  .strict();
export type Machine = z.infer<typeof machineSchema>;
const groupSchema = z
  .object({
    state: z.enum(["provisional", "calibrated", "stale", "unmeasured"]),
    reason: z.string().max(512),
  })
  .strict();
const profileSchema = z
  .object({
    schema_version: z.literal(1),
    selector_version: z.literal(1),
    profile_revision: z
      .number()
      .int()
      .nonnegative()
      .max(Number.MAX_SAFE_INTEGER - 1),
    fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
    compatibility: z
      .object({
        app: z.string().max(32),
        electron: z.string().max(32),
        fixture: z.literal("ja-retrieval-v1"),
      })
      .strict(),
    enabled: z.boolean(),
    state: z.enum(["provisional", "calibrated", "stale", "failed"]),
    settings: hardwareSettingsSchema,
    overrides: overrideSchema,
    groups: z
      .object({
        retrieval: groupSchema,
        display: groupSchema,
        export: groupSchema,
        reader: groupSchema,
        storage: groupSchema,
      })
      .strict(),
    displayKey: z.string().max(256),
    evidence: z.string().uuid().nullable(),
  })
  .strict();
export type HardwareProfile = z.infer<typeof profileSchema>;
export function canonical(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  return `{${Object.keys(value)
    .sort()
    .map(
      (k) =>
        `${JSON.stringify(k)}:${canonical((value as Record<string, unknown>)[k])}`,
    )
    .join(",")}}`;
}
export const digest = (value: unknown) =>
  createHash("sha256").update(canonical(value)).digest("hex");
export function fingerprint(
  machine: Machine,
  compatibility: HardwareProfile["compatibility"],
) {
  // Current free memory, host/serial identifiers and display IDs are deliberately absent.
  return digest({
    platform: machine.platform,
    arch: machine.arch,
    cpu: machine.cpu,
    parallelism: machine.parallelism,
    ramBand:
      machine.ramBytes === null
        ? null
        : Math.round(machine.ramBytes / (4 * 1024 ** 3)),
    compatibility,
  });
}
export function memoryTarget(machine: Machine) {
  const terms = [2048 * MiB];
  if (machine.ramBytes !== null) terms.push(machine.ramBytes * 0.15);
  if (machine.availableBytes !== null) terms.push(machine.availableBytes * 0.5);
  // A Main-only constrainedMemory value is not an application-group limit.
  if (terms.length === 1) return 256;
  return Math.max(1, Math.floor(Math.min(...terms) / MiB));
}
export function seedProfile(
  machine: Machine,
  compatibility: HardwareProfile["compatibility"],
): HardwareProfile {
  const softTargetMiB = memoryTarget(machine);
  const settings: HardwareSettings = {
    softTargetMiB,
    cacheMiB: softTargetMiB < 768 ? 0 : 16,
    reclaimIdleMs: 60000,
    exportJobs:
      machine.parallelism >= 4 &&
      (machine.ramBytes ?? 0) >= 8 * 1024 ** 3 &&
      (machine.availableBytes ?? 0) >= 4 * 1024 ** 3
        ? 2
        : 1,
    searchDebounceMs: 250,
    previewDebounceMs: 200,
    continuousOverscan: 1,
    continuousCacheChunks: softTargetMiB < 768 ? 0 : 8,
    piIdleMs: 15000,
  };
  const unmeasured = {
    state: "unmeasured" as const,
    reason: "この機能の速度はまだ計測していません",
  };
  return {
    schema_version: 1,
    selector_version: 1,
    profile_revision: 0,
    fingerprint: fingerprint(machine, compatibility),
    compatibility,
    enabled: true,
    state: "provisional",
    settings,
    overrides: {},
    displayKey: machine.displayKey,
    evidence: null,
    groups: {
      retrieval: { state: "provisional", reason: "保守的な初期設定" },
      display: { ...unmeasured },
      export: { ...unmeasured },
      reader: { ...unmeasured },
      storage: { ...unmeasured },
    },
  };
}
function readEnvelope(file: string): HardwareProfile | null {
  try {
    if (!fs.lstatSync(file).isFile() || fs.statSync(file).size > 65536)
      return null;
    const envelope = JSON.parse(fs.readFileSync(file, "utf8"));
    if (
      Object.keys(envelope).sort().join(",") !== "body,checksum" ||
      digest(envelope.body) !== envelope.checksum
    )
      return null;
    return profileSchema.parse(envelope.body);
  } catch {
    return null;
  }
}
function stamp(file: string): string {
  try {
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.size > 65536)
      return `invalid:${stat.size}:${stat.mtimeMs}`;
    return createHash("sha256").update(fs.readFileSync(file)).digest("hex");
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "ENOENT"
      ? "absent"
      : "unreadable";
  }
}
export function atomicProfileFile(file: string, bytes: string) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.${randomUUID()}.tmp`;
  let fd: number | undefined;
  try {
    fd = fs.openSync(temporary, "wx", 0o600);
    fs.writeFileSync(fd, bytes);
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = undefined;
    fs.renameSync(temporary, file);
    if (process.platform !== "win32") {
      const dir = fs.openSync(path.dirname(file), "r");
      try {
        fs.fsyncSync(dir);
      } finally {
        fs.closeSync(dir);
      }
    }
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
    if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
  }
}
export class HardwareProfileStore {
  private profile: HardwareProfile;
  private diskStamp: string;
  readonly file: string;
  readonly previousFile: string;
  readonly startupOverheadMs: number;
  readonly notices: string[] = [];
  constructor(
    readonly directory: string,
    readonly machine: Machine,
    readonly compatibility: HardwareProfile["compatibility"],
  ) {
    const start = performance.now();
    machineSchema.parse(machine);
    this.file = path.join(directory, "hardware-profile-v1.json");
    this.previousFile = path.join(
      directory,
      "hardware-profile-v1.previous.json",
    );
    this.diskStamp = stamp(this.file);
    const active = readEnvelope(this.file),
      previous = readEnvelope(this.previousFile);
    const seed = seedProfile(machine, compatibility);
    this.profile = active || previous || seed;
    if (!active && this.diskStamp !== "absent")
      this.notices.push(
        previous
          ? "設定の破損を検出し、直前の正常な設定を読みました"
          : "設定を読めないため保守的な初期値を使います",
      );
    if (this.profile.fingerprint !== seed.fingerprint) {
      this.profile = {
        ...seed,
        profile_revision: this.profile.profile_revision,
        enabled: this.profile.enabled,
        state: "stale",
        overrides: this.profile.overrides,
      };
      this.profile.groups.retrieval = {
        state: "stale",
        reason: "機種または処理の版が変わりました",
      };
    } else if (this.profile.displayKey !== machine.displayKey) {
      this.profile = {
        ...this.profile,
        displayKey: machine.displayKey,
        settings: { ...this.profile.settings, continuousOverscan: 1 },
        groups: {
          ...this.profile.groups,
          display: { state: "stale", reason: "表示環境が変わりました" },
        },
      };
    }
    this.startupOverheadMs = performance.now() - start;
  }
  get() {
    return structuredClone(this.profile);
  }
  beginBoot() {
    const file = path.join(this.directory, "hardware-boot-v1.json");
    try {
      if (fs.lstatSync(file).isFile() && fs.statSync(file).size < 8192) {
        const marker = JSON.parse(fs.readFileSync(file, "utf8"));
        if (
          marker.pending === true &&
          marker.revision === this.profile.profile_revision &&
          this.profile.state === "calibrated"
        ) {
          const previous = readEnvelope(this.previousFile);
          const fallback =
            previous?.fingerprint === this.profile.fingerprint
              ? previous
              : seedProfile(this.machine, this.compatibility);
          this.commit(
            {
              ...fallback,
              state: "failed",
              evidence: null,
              groups: {
                ...fallback.groups,
                retrieval: {
                  state: "provisional",
                  reason:
                    "前回の起動確認が終わらなかったため、正常な設定へ戻しました",
                },
              },
            },
            this.profile.profile_revision,
          );
          this.notices.push(
            "起動確認が終わらなかった設定を戻しました。自動の再調整は行いません",
          );
        }
      }
    } catch {
      /* A boot marker never prevents the editor from starting. */
    }
    atomicProfileFile(
      file,
      canonical({ pending: true, revision: this.profile.profile_revision }),
    );
  }
  completeBoot() {
    atomicProfileFile(
      path.join(this.directory, "hardware-boot-v1.json"),
      canonical({ pending: false, revision: this.profile.profile_revision }),
    );
  }
  effective(reduced = false): HardwareSettings {
    const settings = hardwareSettingsSchema.parse({
      ...this.profile.settings,
      ...this.profile.overrides,
    });
    settings.softTargetMiB = Math.min(
      settings.softTargetMiB,
      memoryTarget(this.machine),
    );
    const parallelCap =
      this.machine.parallelism >= 8 ? 4 : this.machine.parallelism >= 4 ? 2 : 1;
    settings.exportJobs = Math.min(settings.exportJobs, parallelCap) as
      1 | 2 | 4;
    if (settings.cacheMiB === 0) settings.continuousCacheChunks = 0;
    if (reduced) {
      settings.exportJobs = 1;
      settings.continuousCacheChunks = Math.min(
        8,
        settings.continuousCacheChunks,
      ) as 0 | 8;
    }
    return settings;
  }
  commit(next: HardwareProfile, expected: number, replaceInvalid = false) {
    if (
      this.profile.profile_revision !== expected ||
      stamp(this.file) !== this.diskStamp
    )
      throw Error("CONFLICT: 端末設定が更新されています。再読込してください");
    if (
      this.diskStamp !== "absent" &&
      !readEnvelope(this.file) &&
      !replaceInvalid
    )
      throw Error(
        "RECOVERY: 読めない端末設定を保持しています。明示して初期値に戻してください",
      );
    const valid = profileSchema.parse({
      ...next,
      profile_revision: expected + 1,
    });
    const envelope = canonical({ body: valid, checksum: digest(valid) });
    if (Buffer.byteLength(envelope) > 65536)
      throw Error("LIMIT: 端末設定の容量");
    const old = readEnvelope(this.file);
    if (old)
      atomicProfileFile(
        this.previousFile,
        canonical({ body: old, checksum: digest(old) }),
      );
    atomicProfileFile(this.file, envelope);
    this.diskStamp = stamp(this.file);
    this.profile = valid;
    return this.get();
  }
  override(values: unknown, expected: number, enabled?: boolean) {
    const overrides = overrideSchema.parse(values);
    return this.commit(
      { ...this.profile, overrides, enabled: enabled ?? this.profile.enabled },
      expected,
    );
  }
  reset(expected: number) {
    return this.commit(
      {
        ...seedProfile(this.machine, this.compatibility),
        enabled: this.profile.enabled,
      },
      expected,
      true,
    );
  }
  saveReport(id: string, report: unknown) {
    z.string().uuid().parse(id);
    const bytes = canonical(report);
    if (Buffer.byteLength(bytes) > 1024 ** 2)
      throw Error("LIMIT: 校正記録の容量");
    const folder = path.join(this.directory, "hardware-reports");
    fs.mkdirSync(folder, { recursive: true });
    if (fs.lstatSync(folder).isSymbolicLink())
      throw Error("PATH: 校正記録フォルダー");
    atomicProfileFile(path.join(folder, `${id}.json`), bytes);
    const files = fs
      .readdirSync(folder)
      .filter(
        (n) =>
          n.endsWith(".json") &&
          z.string().uuid().safeParse(n.slice(0, -5)).success,
      )
      .map((n) => ({ n, time: fs.lstatSync(path.join(folder, n)).mtimeMs }))
      .sort((a, b) => b.time - a.time);
    for (const { n } of files.slice(5)) {
      const p = path.join(folder, n);
      if (fs.lstatSync(p).isFile()) fs.unlinkSync(p);
    }
  }
}
export function summarize(samples: number[]) {
  if (samples.length < 3 || samples.some((n) => !Number.isFinite(n) || n <= 0))
    throw Error("SCHEMA: 計測値が不足または不正です");
  const sorted = [...samples].sort((a, b) => a - b),
    median = sorted[Math.floor(sorted.length / 2)];
  const deviations = sorted
    .map((n) => Math.abs(n - median))
    .sort((a, b) => a - b);
  return {
    n: samples.length,
    median_ms: median,
    mad_ms: deviations[Math.floor(deviations.length / 2)],
    p95_ms: sorted[Math.ceil(sorted.length * 0.95) - 1],
    max_ms: sorted.at(-1)!,
  };
}
export function selectCandidate(
  baseline: number[],
  candidate: number[],
  correct: boolean,
  sameConditions: boolean,
) {
  const base = summarize(baseline),
    next = summarize(candidate);
  const threshold = Math.max(
    base.median_ms * 0.05,
    2,
    2 * Math.max(base.mad_ms, next.mad_ms),
  );
  const accepted =
    correct &&
    sameConditions &&
    base.median_ms - next.median_ms > threshold &&
    next.p95_ms - base.p95_ms <= Math.max(2, base.p95_ms * 0.05);
  return {
    accepted,
    baseline: base,
    candidate: next,
    threshold_ms: threshold,
    reason: !correct
      ? "結果が一致しません"
      : !sameConditions
        ? "計測条件が変わりました"
        : accepted
          ? "反復比較で改善を確認しました"
          : "差が小さい、またはばらつきがあるため基準を保持します",
  };
}
