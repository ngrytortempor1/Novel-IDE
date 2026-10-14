import { z } from "zod";
import {
  digest,
  type HardwareSettings,
  HardwareProfileStore,
} from "./hardware-profile";
import { HardwareCalibration } from "./hardware-calibration";
export const hardwareActivitySchema = z
  .object({
    ready: z.boolean(),
    busy: z.boolean(),
    composing: z.boolean(),
    dirty: z.boolean(),
    input_recent: z.boolean(),
  })
  .strict();
export class HardwareRuntime {
  private activity = {
    ready: false,
    busy: false,
    composing: false,
    dirty: false,
    input_recent: false,
  };
  private lastInput = Date.now();
  private lastReport = 0;
  private battery = false;
  private powerKnown = false;
  private speedLimit = 100;
  private reduced = false;
  private badWindows = 0;
  private stableSince = 0;
  private changedAt = 0;
  private bootConfirmed = false;
  private availableBytes: number | null = null;
  private residentBytes: number | null = null;
  constructor(
    readonly store: HardwareProfileStore,
    readonly calibration: HardwareCalibration,
    private changed: () => void,
  ) {}
  activityFresh(now = Date.now()) {
    return (
      this.lastReport > 0 &&
      now >= this.lastReport &&
      now - this.lastReport <= 5000
    );
  }
  safe(now = Date.now()) {
    return (
      this.activityFresh(now) &&
      this.activity.ready &&
      !this.activity.busy &&
      !this.activity.composing &&
      !this.activity.dirty &&
      this.powerKnown &&
      !this.battery &&
      this.speedLimit >= 100 &&
      now - this.lastInput > 1500
    );
  }
  conditions() {
    return digest({
      fingerprint: this.store.get().fingerprint,
      display: this.store.machine.displayKey,
      battery: this.battery,
      power_known: this.powerKnown,
      speed_limit: this.speedLimit,
    });
  }
  report(value: unknown, now = Date.now()) {
    const next = hardwareActivitySchema.parse(value);
    this.activity = next;
    this.lastReport = now;
    if (next.input_recent) {
      this.lastInput = now;
      this.calibration.cancel("入力を再開したため調整を中止しました");
    }
    if (next.busy || next.composing || next.dirty)
      this.calibration.cancel("入力・保存・作業を優先して調整を中止しました");
    if (next.ready && !this.bootConfirmed) {
      this.bootConfirmed = true;
      try {
        this.store.completeBoot();
      } catch {
        this.store.notices.push("起動確認の保存に失敗しました");
      }
    }
  }
  power(battery: boolean | null, speedLimit = this.speedLimit) {
    const known = battery !== null;
    speedLimit =
      Number.isFinite(speedLimit) && speedLimit >= 0 && speedLimit <= 100
        ? speedLimit
        : 0;
    if (
      this.battery !== (battery === true) ||
      this.powerKnown !== known ||
      this.speedLimit !== speedLimit
    )
      this.calibration.cancel("電源条件が変わったため設定を保持しました");
    this.battery = battery === true;
    this.powerKnown = known;
    this.speedLimit = speedLimit;
    this.changed();
  }
  observe(
    residentBytes: number | null,
    availableBytes: number | null,
    now = Date.now(),
  ) {
    this.residentBytes = residentBytes;
    this.availableBytes = availableBytes;
    const target = this.store.effective().softTargetMiB * 1024 ** 2;
    const bad =
      !this.powerKnown ||
      this.battery ||
      this.speedLimit < 100 ||
      (residentBytes !== null && residentBytes > target) ||
      (availableBytes !== null && availableBytes < 512 * 1024 ** 2);
    if (bad) {
      this.badWindows++;
      this.stableSince = 0;
    } else {
      this.badWindows = 0;
      if (!this.stableSince) this.stableSince = now;
    }
    if (
      !this.reduced &&
      this.badWindows >= 3 &&
      now - this.changedAt >= 60000
    ) {
      this.reduced = true;
      this.changedAt = now;
      this.changed();
    } else if (
      this.reduced &&
      !bad &&
      now - this.stableSince >= 300000 &&
      now - this.changedAt >= 60000
    ) {
      this.reduced = false;
      this.changedAt = now;
      this.changed();
    }
  }
  effective(): HardwareSettings {
    return this.store.effective(
      this.reduced || this.battery || !this.powerKnown || this.speedLimit < 100,
    );
  }
  canBackground() {
    return this.safe() && !this.reduced;
  }
  status() {
    return {
      profile: this.store.get(),
      settings: this.effective(),
      calibration: this.calibration.status(),
      mode:
        this.reduced ||
        this.battery ||
        !this.powerKnown ||
        this.speedLimit < 100
          ? "reduced"
          : "normal",
      startup_overhead_ms: this.store.startupOverheadMs,
      notices: this.store.notices.slice(-8),
      observed: {
        resident_bytes: this.residentBytes,
        available_bytes: this.availableBytes,
        battery: this.powerKnown ? this.battery : null,
        speed_limit: this.speedLimit,
      },
      machine: {
        ram_bytes: this.store.machine.ramBytes,
        parallelism: this.store.machine.parallelism,
        graphics: this.store.machine.graphics,
      },
      safe_to_calibrate: this.calibration.canStart?.() ?? this.safe(),
    };
  }
}
