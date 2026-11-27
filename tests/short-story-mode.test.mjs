import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeWorkbenchSettings } from "../dist/workbench-settings.mjs";
import { commandPhase } from "../dist/ui-phases.mjs";

test("normalizeWorkbenchSettings preserves and clamps shortStoryMode and shortStoryTargetChars", () => {
  const valid = normalizeWorkbenchSettings({
    shortStoryMode: true,
    shortStoryTargetChars: 12000,
  });
  assert.equal(valid.shortStoryMode, true);
  assert.equal(valid.shortStoryTargetChars, 12000);

  const clamped = normalizeWorkbenchSettings({
    shortStoryMode: "yes",
    shortStoryTargetChars: 999999999,
  });
  assert.equal(clamped.shortStoryMode, undefined);
  assert.equal(clamped.shortStoryTargetChars, 200_000);

  const low = normalizeWorkbenchSettings({
    shortStoryTargetChars: 5,
  });
  assert.equal(low.shortStoryTargetChars, 200);
});

test("commandPhase places shortStoryMode in Phase 1 and making tools in Phase 2", () => {
  assert.equal(commandPhase("shortStoryMode"), 1);
  assert.equal(commandPhase("makingStats"), 2);
  assert.equal(commandPhase("makingReplay"), 2);
});
