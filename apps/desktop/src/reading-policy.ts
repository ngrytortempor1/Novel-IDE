import type { HardwareSettings } from "./hardware-profile";
import type { MemoryState } from "./memory-guard";

/** Uses observed pressure only; it does not claim display/Reader calibration. */
export function readingPolicy(
  settings: HardwareSettings,
  memory: MemoryState | null,
  pixelsPerSecond: number,
  now = Date.now(),
) {
  const sample = memory?.sample;
  const fresh =
    !!sample?.complete && sample.time <= now && now - sample.time <= 5000;
  const headroom = fresh
    ? Math.max(0, memory!.limitBytes - sample!.totalBytes)
    : 0;
  const constrained =
    !fresh ||
    !!memory?.locked ||
    headroom < 512 * 1024 ** 2 ||
    sample!.totalBytes > settings.softTargetMiB * 1024 ** 2;
  const fast = !Number.isFinite(pixelsPerSecond) || pixelsPerSecond > 1600;
  return {
    overscan: constrained || fast ? 0 : settings.continuousOverscan,
    concurrency: constrained || fast ? 1 : 2,
    cacheChunks: constrained ? 0 : settings.continuousCacheChunks,
    cacheBytes: constrained
      ? 0
      : Math.min(1024 ** 2, settings.cacheMiB * 1024 ** 2),
    reason: constrained
      ? "メモリの余裕を優先"
      : fast
        ? "移動先の表示を優先"
        : "表示の前後を先読み",
  };
}
