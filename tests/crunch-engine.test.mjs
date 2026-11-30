import { test } from "node:test";
import assert from "node:assert/strict";
import {
  computeCrunchSnapshot,
  computeNextDeadlineMs,
  defaultCrunchSettings,
  defaultSprintState,
  formatClockMmSs,
  formatRemainingJa,
  localDateKey,
  normalizeCrunchSettings,
  pickPressureMessage,
  recordDailyClear,
} from "../dist/crunch-engine.mjs";

test("normalizeCrunchSettings clamps numeric fields and sanitizes invalid values", () => {
  const def = defaultCrunchSettings();
  const norm = normalizeCrunchSettings({
    deadline: {
      enabled: true,
      mode: "invalid_mode",
      dailyTime: "99:99",
      targetChars: 5,
      weekday: 99,
    },
    pressure: {
      persona: "unknown",
      idleWarningSec: 20,
      idleEscalationSec: 10,
    },
    xPost: {
      mode: "oauth1",
      cooldownSec: 1,
      maxPerDay: 999,
      milestoneStepChars: 10,
    },
    gdrive: {
      remoteFolderName: "Novel:IDE/Test*",
      autoSyncIntervalMin: 0,
    },
  });

  assert.equal(norm.deadline.enabled, true);
  assert.equal(norm.deadline.mode, def.deadline.mode);
  assert.equal(norm.deadline.dailyTime, def.deadline.dailyTime);
  assert.equal(norm.deadline.targetChars, 100);
  assert.equal(norm.deadline.weekday, 6);
  assert.equal(norm.pressure.persona, def.pressure.persona);
  assert.equal(norm.pressure.idleWarningSec, 20);
  assert.equal(norm.pressure.idleEscalationSec, 30);
  assert.equal(norm.xPost.mode, "oauth1");
  assert.equal(norm.xPost.cooldownSec, 60);
  assert.equal(norm.xPost.maxPerDay, 100);
  assert.equal(norm.xPost.milestoneStepChars, 100);
  assert.equal(norm.gdrive.remoteFolderName, "Novel_IDE_Test_");
  assert.equal(norm.gdrive.autoSyncIntervalMin, 1);
});

test("computeNextDeadlineMs handles daily upcoming, overdue, and already-cleared rollover", () => {
  const def = defaultCrunchSettings().deadline;
  def.enabled = true;
  def.mode = "daily";
  def.dailyTime = "22:00";

  const morning = new Date(2026, 10, 30, 10, 0, 0, 0).getTime();
  const eveningTarget = new Date(2026, 10, 30, 22, 0, 0, 0).getTime();
  assert.equal(computeNextDeadlineMs(def, morning), eveningTarget);

  const lateNight = new Date(2026, 10, 30, 23, 30, 0, 0).getTime();
  assert.equal(computeNextDeadlineMs(def, lateNight), eveningTarget);

  const clearedDef = { ...def, lastClearedDate: localDateKey(lateNight) };
  const tomorrowTarget = new Date(2026, 11, 1, 22, 0, 0, 0).getTime();
  assert.equal(computeNextDeadlineMs(clearedDef, lateNight), tomorrowTarget);
});

test("computeCrunchSnapshot evaluates pace, idle pressure escalation, and sprint states", () => {
  const settings = defaultCrunchSettings();
  settings.deadline.enabled = true;
  settings.deadline.mode = "daily";
  settings.deadline.dailyTime = "22:00";
  settings.deadline.targetChars = 3000;
  settings.deadline.countMode = "session_delta";

  const now = new Date(2026, 10, 30, 21, 50, 0, 0).getTime(); // 10 min left
  const samples = [
    { ts: now - 120_000, chars: 1800 },
    { ts: now, chars: 2000 },
  ];
  const snapIdle = computeCrunchSnapshot({
    settings,
    sprint: defaultSprintState(),
    nowMs: now,
    sessionChars: 2000,
    totalDocChars: 5000,
    lastActivityAtMs: now - 100_000,
    recentSamples: samples,
  });
  assert.equal(snapIdle.writtenChars, 2000);
  assert.equal(snapIdle.remainingChars, 1000);
  assert.equal(snapIdle.requiredCharsPerMin, 100);
  assert.equal(snapIdle.currentCharsPerMin, 100);
  assert.equal(snapIdle.pressureLevel, 4);
  assert.equal(snapIdle.paceStatus, "critical");

  const sprint = {
    ...defaultSprintState(),
    active: true,
    startedAt: now - 600_000,
    durationSec: 1500,
    targetDeltaChars: 1000,
    startChars: 0,
    trackSessionChars: true,
  };
  const snapSprintDone = computeCrunchSnapshot({
    settings,
    sprint,
    nowMs: now,
    sessionChars: 1050,
    totalDocChars: 5000,
    lastActivityAtMs: now - 1000,
    recentSamples: samples,
  });
  assert.equal(snapSprintDone.sprint.status, "succeeded");
  assert.equal(snapSprintDone.sprint.writtenChars, 1050);

  const snapSprintFail = computeCrunchSnapshot({
    settings,
    sprint: { ...sprint, startedAt: now - 1600_000 },
    nowMs: now,
    sessionChars: 400,
    totalDocChars: 5000,
    lastActivityAtMs: now - 1000,
    recentSamples: samples,
  });
  assert.equal(snapSprintFail.sprint.status, "failed");
});

test("recordDailyClear increments consecutive streak cleanly", () => {
  let d = defaultCrunchSettings().deadline;
  d = recordDailyClear(d, "2026-11-29", 3200);
  assert.equal(d.streakDays, 1);
  assert.equal(d.lastClearedDate, "2026-11-29");
  d = recordDailyClear(d, "2026-11-29", 3500);
  assert.equal(d.streakDays, 1);
  d = recordDailyClear(d, "2026-11-30", 3100);
  assert.equal(d.streakDays, 2);
  assert.equal(d.history.length, 2);
});

test("pickPressureMessage and formatters return non-empty localized copy", () => {
  const settings = defaultCrunchSettings();
  const snap = computeCrunchSnapshot({
    settings,
    sprint: defaultSprintState(),
    nowMs: 1_700_000_000_000,
    sessionChars: 100,
    totalDocChars: 100,
    lastActivityAtMs: 1_700_000_000_000 - 95_000,
    recentSamples: [],
  });
  for (const persona of [
    "strict_editor",
    "printing_press",
    "eager_reader",
    "gentle_coach",
  ]) {
    const msg = pickPressureMessage(persona, "idle_escalation", snap);
    assert.ok(msg.title.length > 0);
    assert.ok(msg.body.length > 0);
    assert.ok(msg.personaLabel.length > 0);
  }
  assert.equal(formatClockMmSs(125), "02:05");
  assert.ok(formatRemainingJa(-90_000).startsWith("超過"));
});
