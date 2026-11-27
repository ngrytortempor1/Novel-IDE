import { test } from "node:test";
import assert from "node:assert/strict";
import { needsWrappedImeFallback } from "../dist/ime-layout.mjs";

test("needsWrappedImeFallback detects 1px clipped textarea and mismatched wrapped line top", () => {
  // 1px-tall clipped textarea from wrapped-line IME bug
  assert.equal(needsWrappedImeFallback(1, 0, 32, 32), true);
  assert.equal(needsWrappedImeFallback(0, 0, 0, 32), true);

  // Height is full line height, but top is stuck on an earlier wrapped line
  assert.equal(needsWrappedImeFallback(32, 0, 32, 32), true);

  // Normal single-line IME textarea aligned with cursor
  assert.equal(needsWrappedImeFallback(32, 32, 32, 32), false);
  assert.equal(needsWrappedImeFallback(32, 30, 32, 32), false);

  // Invalid lineHeight returns false safely
  assert.equal(needsWrappedImeFallback(1, 0, 0, 0), false);
  assert.equal(needsWrappedImeFallback(1, 0, 0, Number.NaN), false);
});
