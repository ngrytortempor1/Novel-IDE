// Deferred acceptance: run after all Bridge implementation stages, per request.
import test from "node:test";
import assert from "node:assert/strict";
import { readingPolicy } from "../dist/reading-policy.mjs";

const settings = {
  softTargetMiB: 1024,
  continuousOverscan: 2,
  continuousCacheChunks: 16,
  cacheMiB: 8,
};
const memory = (bytes, overrides = {}) => ({
  locked: false,
  limitBytes: 4 * 1024 ** 3,
  sample: { complete: true, time: 10000, totalBytes: bytes },
  ...overrides,
});

test("fresh observations and slow movement permit the configured bounded prefetch", () => {
  const policy = readingPolicy(settings, memory(512 * 1024 ** 2), 100, 12000);
  assert.equal(policy.overscan, 2);
  assert.equal(policy.concurrency, 2);
  assert.equal(policy.cacheChunks, 16);
  assert.equal(policy.cacheBytes, 1024 ** 2);
});
test("stale, partial, future, absent and pressured samples disable speculative cache", () => {
  for (const sample of [
    null,
    memory(1024, { sample: null }),
    memory(1024, {
      sample: { complete: false, time: 10000, totalBytes: 1024 },
    }),
    memory(1024, { sample: { complete: true, time: 12001, totalBytes: 1024 } }),
    memory(3.6 * 1024 ** 3),
    memory(1024, { locked: true }),
  ]) {
    const policy = readingPolicy(settings, sample, 0, 12000);
    assert.equal(policy.overscan, 0);
    assert.equal(policy.concurrency, 1);
    assert.equal(policy.cacheChunks, 0);
  }
  assert.equal(readingPolicy(settings, memory(1024), 0, 16000).cacheBytes, 0);
});
test("fast movement prioritizes the current viewport and retains a bounded saved cache", () => {
  const policy = readingPolicy(settings, memory(512 * 1024 ** 2), 2000, 10000);
  assert.equal(policy.overscan, 0);
  assert.equal(policy.concurrency, 1);
  assert.equal(policy.cacheChunks, 16);
});
