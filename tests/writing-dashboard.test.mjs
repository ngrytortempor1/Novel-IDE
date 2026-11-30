import { test } from "node:test";
import assert from "node:assert/strict";
import {
  computeDashboardMetrics,
  defaultLaunchStats,
  formatClockHms,
  formatCountdownHms,
  localDateKey,
  normalizeLaunchStats,
  recordAppLaunch,
  recordProjectOpen,
  recordWritingActivity,
} from "../dist/writing-dashboard.mjs";

test("recordAppLaunch / recordProjectOpen / recordWritingActivity が起動回数と未執筆起動を正確に追跡する", () => {
  const day1Morning = new Date(2026, 10, 30, 9, 0, 0).getTime();
  const day1Noon = new Date(2026, 10, 30, 12, 0, 0).getTime();
  const day2Morning = new Date(2026, 11, 1, 8, 30, 0).getTime();

  let stats = defaultLaunchStats(day1Morning);
  stats = recordAppLaunch(stats, day1Morning);
  assert.equal(stats.totalLaunches, 1);
  assert.equal(stats.todayLaunches, 1);
  assert.equal(stats.zeroWriteAppLaunches, 0);

  // 未執筆のまま2回目の起動 → zeroWriteAppLaunches が増える
  stats = recordAppLaunch(stats, day1Noon);
  assert.equal(stats.totalLaunches, 2);
  assert.equal(stats.todayLaunches, 2);
  assert.equal(stats.zeroWriteAppLaunches, 1);

  // 作品を開く → 書く → 翌日起動（未執筆カウントは増えない）
  stats = recordProjectOpen(stats, "proj-a", day1Noon);
  stats = recordWritingActivity(stats, "proj-a", day1Noon + 60_000);
  stats = recordAppLaunch(stats, day2Morning);
  assert.equal(stats.totalLaunches, 3);
  assert.equal(stats.todayLaunches, 1);
  assert.equal(stats.zeroWriteAppLaunches, 1);
  assert.equal(stats.lastWrittenAt, day1Noon + 60_000);

  // 作品Aを再度開く（前回書いたので zeroWriteLaunches は 0）→ 書かずに3回目を開く → 1になる
  stats = recordProjectOpen(stats, "proj-a", day2Morning + 10_000);
  assert.equal(stats.projectLaunches["proj-a"].total, 2);
  assert.equal(stats.projectLaunches["proj-a"].zeroWriteLaunches, 0);

  stats = recordProjectOpen(stats, "proj-a", day2Morning + 20_000);
  assert.equal(stats.projectLaunches["proj-a"].total, 3);
  assert.equal(stats.projectLaunches["proj-a"].zeroWriteLaunches, 1);

  const normalized = normalizeLaunchStats(stats, day2Morning);
  assert.equal(normalized.totalLaunches, 3);
  assert.equal(normalized.projectLaunches["proj-a"].total, 3);
});

test("computeDashboardMetrics が進捗率・時計・締切・連続危機・14日実績を計算する", () => {
  const nowMs = new Date(2026, 10, 30, 22, 30, 0).getTime(); // 22:30:00 → 残り 01:30:00
  const todayKey = localDateKey(nowMs);
  assert.equal(formatClockHms(nowMs), "22:30:00");
  assert.equal(formatCountdownHms(90 * 60_000), "01:30:00");

  let stats = defaultLaunchStats(nowMs);
  stats = recordAppLaunch(stats, nowMs);
  stats = recordAppLaunch(stats, nowMs + 1000);
  stats = recordAppLaunch(stats, nowMs + 2000);

  // 本日3回起動して0字・残り1時間30分 → 警告 (level 3)
  const warnMetrics = computeDashboardMetrics({
    nowMs,
    sessionStartedAtMs: nowMs - 10 * 60_000,
    lastActivityAtMs: nowMs - 6 * 60_000,
    dailyTarget: 2000,
    todayNetChars: 0,
    sessionChars: 0,
    projectTarget: 100000,
    projectCurrentChars: 25000,
    deadlineDate: "2026-12-05",
    days: [
      { local_date: "2026-11-28", net_delta: 2100, saved_operations: 2 },
      { local_date: "2026-11-29", net_delta: 1800, saved_operations: 1 },
    ],
    launchStats: stats,
    projectId: "proj-1",
  });

  assert.equal(warnMetrics.clockText, "22:30:00");
  assert.equal(warnMetrics.remainingTodayText, "01:30:00");
  assert.equal(warnMetrics.dailyPercent, 0);
  assert.equal(warnMetrics.projectPercent, 25);
  assert.equal(warnMetrics.manuscriptPages400, 63);
  assert.equal(warnMetrics.deadlineDaysRemaining, 5);
  assert.equal(warnMetrics.isOverdue, false);
  assert.equal(warnMetrics.streakDays, 2);
  assert.equal(warnMetrics.streakAtRisk, true);
  assert.equal(warnMetrics.appTodayLaunches, 3);
  assert.equal(warnMetrics.pressureLevel, 3);
  assert.equal(warnMetrics.last14Days.length, 14);
  assert.equal(warnMetrics.last14Days[13].date, todayKey);

  // 締切超過 → 限界 (level 4)
  const overdueMetrics = computeDashboardMetrics({
    nowMs,
    sessionStartedAtMs: nowMs,
    lastActivityAtMs: nowMs,
    dailyTarget: 2000,
    todayNetChars: 500,
    sessionChars: 500,
    projectTarget: 100000,
    projectCurrentChars: 80000,
    deadlineDate: "2026-11-29",
    days: [{ local_date: todayKey, net_delta: 500, saved_operations: 1 }],
    launchStats: stats,
  });
  assert.equal(overdueMetrics.isOverdue, true);
  assert.equal(overdueMetrics.pressureLevel, 4);

  // 本日目標達成 & 締切余裕 → 達成 (level 0)
  const clearedMetrics = computeDashboardMetrics({
    nowMs,
    sessionStartedAtMs: nowMs,
    lastActivityAtMs: nowMs,
    dailyTarget: 2000,
    todayNetChars: 2400,
    sessionChars: 2400,
    projectTarget: 10000,
    projectCurrentChars: 4500,
    deadlineDate: "2026-12-20",
    days: [{ local_date: todayKey, net_delta: 2400, saved_operations: 3 }],
    launchStats: stats,
  });
  assert.equal(clearedMetrics.dailyPercent, 120);
  assert.equal(clearedMetrics.projectPercent, 45);
  assert.equal(clearedMetrics.pressureLevel, 0);
});
