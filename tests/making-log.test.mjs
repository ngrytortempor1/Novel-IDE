import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  applyTextPatch,
  buildReplayIndex,
  computeMakingStats,
  computeReplayDelayMs,
  computeTextPatch,
  formatDurationJa,
  mergeMakingEvents,
  parseMakingImport,
  reconstructStateAt,
  serializeMakingArchive,
} from "../dist/making-log.mjs";
import {
  appendMakingEvents,
  makingLogPath,
  readMakingEvents,
  replaceMakingEvents,
} from "../dist/making-store.mjs";

const PROJECT_ID = "11111111-1111-4111-8111-111111111111";

test("computeTextPatch and applyTextPatch round-trip Japanese, ruby, and multiline edits", () => {
  assert.equal(computeTextPatch("同じ文章", "同じ文章"), null);

  const cases = [
    ["", "朝の光が差し込んだ。\n"],
    ["朝の光が差し込んだ。", "朝の光が|窓辺《まどべ》に差し込んだ。"],
    ["第一段落\n第二段落\n第三段落", "第一段落\n修正した段落\n第三段落"],
    ["削除テストの末尾を消す", "削除テスト"],
  ];
  for (const [before, after] of cases) {
    const patch = computeTextPatch(before, after);
    assert.ok(patch, `expected patch for ${before} -> ${after}`);
    assert.equal(applyTextPatch(before, patch), after);
  }
});

test("buildReplayIndex and reconstructStateAt accurately seek across multi-doc, plot, and typing steps", () => {
  const base = 1_700_000_000_000;
  const events = [
    {
      id: "e1",
      ts: base,
      projectId: PROJECT_ID,
      kind: "session_start",
      area: "manuscript",
      label: "執筆開始",
    },
    {
      id: "e2",
      ts: base + 5_000,
      projectId: PROJECT_ID,
      kind: "snapshot",
      area: "manuscript",
      label: "本文読込",
      nodeId: "n-scene",
      nodeTitle: "第一幕",
      nodeKind: "scene",
      content: "夜明け前の港。",
      charsAfter: 7,
    },
    {
      id: "e3",
      ts: base + 15_000,
      projectId: PROJECT_ID,
      kind: "text_edit",
      area: "manuscript",
      label: "第一幕: +6字",
      nodeId: "n-scene",
      nodeTitle: "第一幕",
      nodeKind: "scene",
      patch: computeTextPatch("夜明け前の港。", "夜明け前の港。霧が立ち込める。"),
      charsAfter: 15,
      charsDelta: 8,
    },
    {
      id: "e4",
      ts: base + 25_000,
      projectId: PROJECT_ID,
      kind: "view_switch",
      area: "planning",
      label: "構成ボードを開く",
      tabName: "構成ボード",
    },
    {
      id: "e5",
      ts: base + 40_000,
      projectId: PROJECT_ID,
      kind: "plot_action",
      area: "planning",
      label: "プロット・構成ボードを更新 (カード3 / 場面2)",
      detail: "時系列2 · 接続1",
    },
    {
      id: "e6",
      ts: base + 50_000,
      projectId: PROJECT_ID,
      kind: "document_open",
      area: "reference",
      label: "文書を開く: 港町資料",
      nodeId: "n-ref",
      nodeTitle: "港町資料",
      nodeKind: "reference",
      tabName: "港町資料",
    },
    {
      id: "e7",
      ts: base + 65_000,
      projectId: PROJECT_ID,
      kind: "text_edit",
      area: "manuscript",
      label: "第一幕: +4字",
      nodeId: "n-scene",
      nodeTitle: "第一幕",
      nodeKind: "scene",
      patch: computeTextPatch(
        "夜明け前の港。霧が立ち込める。",
        "夜明け前の港。霧が立ち込める。\n汽笛が鳴った。",
      ),
      charsAfter: 23,
      charsDelta: 8,
    },
  ];

  // Use small checkpoint interval to exercise checkpoint jumps
  const index = buildReplayIndex(events, 2);
  const frameAtEdit = reconstructStateAt(index, 2);
  assert.equal(frameAtEdit.activeContent, "夜明け前の港。霧が立ち込める。");
  assert.deepEqual(frameAtEdit.highlight, { start: 7, end: 15, deleted: false });

  const frameAtPlot = reconstructStateAt(index, 4);
  assert.equal(frameAtPlot.activeArea, "planning");
  assert.equal(frameAtPlot.recentPlotActions.length, 1);

  const frameAtEnd = reconstructStateAt(index, 6);
  assert.equal(frameAtEnd.activeDocTitle, "第一幕");
  assert.equal(frameAtEnd.activeContent, "夜明け前の港。霧が立ち込める。\n汽笛が鳴った。");

  // Seek backward
  const back = reconstructStateAt(index, 1);
  assert.equal(back.activeContent, "夜明け前の港。");
});

test("computeMakingStats excludes >5m idle gaps and computes area/document/tab breakdowns", () => {
  const base = Date.UTC(2026, 10, 26, 1, 0, 0);
  const events = [
    {
      id: "s1",
      ts: base,
      projectId: PROJECT_ID,
      kind: "view_switch",
      area: "short_story",
      label: "短編モード",
      tabName: "短編: 冒頭",
      nodeId: "n1",
      nodeTitle: "冒頭",
      nodeKind: "scene",
    },
    {
      id: "s2",
      ts: base + 60_000,
      projectId: PROJECT_ID,
      kind: "text_edit",
      area: "short_story",
      label: "入力",
      tabName: "短編: 冒頭",
      nodeId: "n1",
      nodeTitle: "冒頭",
      nodeKind: "scene",
      patch: { start: 0, deleteCount: 0, insert: "あ".repeat(120) },
      charsAfter: 120,
      charsDelta: 120,
    },
    // 20 minute break -> new session, should NOT add 20 minutes to activeMs
    {
      id: "s3",
      ts: base + 21 * 60_000,
      projectId: PROJECT_ID,
      kind: "plot_action",
      area: "planning",
      label: "プロット更新",
      tabName: "構成ボード",
    },
    {
      id: "s4",
      ts: base + 22 * 60_000,
      projectId: PROJECT_ID,
      kind: "document_save",
      area: "short_story",
      label: "保存",
      tabName: "短編: 冒頭",
      nodeId: "n1",
      nodeTitle: "冒頭",
      nodeKind: "scene",
      charsAfter: 120,
    },
  ];
  const stats = computeMakingStats(events);
  assert.equal(stats.sessionCount, 2);
  assert.equal(stats.totalActiveMs, 120_000);
  assert.equal(stats.charsInserted, 120);
  assert.equal(stats.plotActionCount, 1);
  assert.equal(stats.saveCount, 1);
  assert.equal(stats.timeByArea[0].area, "short_story");
  assert.equal(stats.timeByDocument[0].nodeId, "n1");
  assert.ok(formatDurationJa(stats.totalActiveMs).includes("2分"));
  assert.ok(computeReplayDelayMs(0, 60_000, 10, true) < computeReplayDelayMs(0, 60_000, 1, false));
});

test("serializeMakingArchive, parseMakingImport, and mergeMakingEvents support archive, JSONL, and external stats", () => {
  const archive = serializeMakingArchive(
    [
      {
        id: "ev-1",
        ts: 1_700_000_000_000,
        projectId: "other-project",
        kind: "text_edit",
        area: "manuscript",
        label: "テスト入力",
        nodeId: "n1",
        nodeTitle: "一話",
        patch: { start: 0, deleteCount: 0, insert: "テスト" },
        charsAfter: 3,
      },
    ],
    { projectId: "other-project", projectName: "テスト作品" },
  );

  const importedArchive = parseMakingImport(archive, PROJECT_ID);
  assert.equal(importedArchive.format, "archive");
  assert.equal(importedArchive.events[0].projectId, PROJECT_ID);

  const jsonl = importedArchive.events.map((e) => JSON.stringify(e)).join("\n");
  const importedJsonl = parseMakingImport(jsonl, PROJECT_ID);
  assert.equal(importedJsonl.format, "jsonl");
  assert.equal(importedJsonl.events.length, 1);

  const merged = mergeMakingEvents(importedArchive.events, importedJsonl.events);
  assert.equal(merged.length, 1);

  const ext = JSON.stringify({
    daily: [
      { date: "2026-11-24", activeMinutes: 45, charsInserted: 1800, charsDeleted: 120, saves: 3 },
      { date: "2026-11-25", activeMinutes: 30, charsInserted: 1200, plotActions: 2 },
    ],
  });
  const importedExt = parseMakingImport(ext, PROJECT_ID);
  assert.equal(importedExt.format, "external_stats");
  const extStats = computeMakingStats(importedExt.events);
  assert.equal(extStats.totalActiveMs, 75 * 60_000);
  assert.equal(extStats.charsInserted, 3000);
  assert.equal(extStats.dailyBreakdown.length, 2);

  assert.throws(() => parseMakingImport("not-valid-json", PROJECT_ID), /SCHEMA:/);
});

test("making-store validates project paths, appends, tolerates corrupt trailing lines, and replaces atomically", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "novel-making-store-"));
  try {
    const projectDir = path.join(tmp, "projects", PROJECT_ID);
    fs.mkdirSync(projectDir, { recursive: true });
    fs.writeFileSync(path.join(projectDir, "project.toml"), 'schema_version = 1\nname = "短編"\n');

    assert.throws(() => makingLogPath(tmp, "../bad"), /SCHEMA:/);

    const logFile = makingLogPath(tmp, PROJECT_ID);
    appendMakingEvents(tmp, PROJECT_ID, [
      {
        id: "a1",
        ts: 1_700_000_000_000,
        projectId: PROJECT_ID,
        kind: "mode_change",
        area: "short_story",
        label: "短編モード開始",
      },
    ]);
    // Simulate trailing partial line from crash
    fs.appendFileSync(logFile, '{"id":"broken"\n', "utf8");

    const readRes = readMakingEvents(tmp, PROJECT_ID);
    assert.equal(readRes.events.length, 1);
    assert.equal(readRes.events[0].id, "a1");

    replaceMakingEvents(tmp, PROJECT_ID, []);
    assert.equal(readMakingEvents(tmp, PROJECT_ID).events.length, 0);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
