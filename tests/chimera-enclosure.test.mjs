import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  ChimeraConfigStore,
  ChimeraRunStore,
  classifyChimeraFailure,
  computeBackoffMs,
  computeChimeraMetrics,
  computeExecutionLevels,
  parseLandingVerdict,
  parsePlanReviewResponse,
  validateChimeraManifest,
} from "../dist/chimera-enclosure.mjs";
import { commandPhase } from "../dist/ui-phases.mjs";

test("validateChimeraManifest と computeExecutionLevels が DAG・owns重複・依存順序を検証する", () => {
  const validManifest = {
    schema_version: "1.0",
    goal: "第1話と第2話を並行推敲し、最後に第3話を整合",
    tasks: [
      {
        id: "t01",
        title: "第1話推敲",
        target_node_id: "node-1",
        depends_on: [],
        owns: ["node-1"],
        reads: ["char-1"],
        objective: "テンポ改善",
        requirements: [],
        constraints: [],
      },
      {
        id: "t02",
        title: "第2話推敲",
        target_node_id: "node-2",
        depends_on: [],
        owns: ["node-2"],
        reads: ["char-1"],
        objective: "伏線追加",
        requirements: [],
        constraints: [],
      },
      {
        id: "t03",
        title: "第3話整合",
        target_node_id: "node-3",
        depends_on: ["t01", "t02"],
        owns: ["node-3"],
        reads: ["node-1", "node-2"],
        objective: "結合",
        requirements: [],
        constraints: [],
      },
    ],
  };

  const v1 = validateChimeraManifest(
    validManifest,
    new Set(["node-1", "node-2", "node-3", "char-1"]),
  );
  assert.equal(v1.valid, true);
  assert.equal(v1.hardErrors.length, 0);

  const levels = computeExecutionLevels(validManifest);
  assert.equal(levels.length, 2);
  assert.deepEqual(
    levels[0].map((t) => t.id),
    ["t01", "t02"],
  );
  assert.deepEqual(
    levels[1].map((t) => t.id),
    ["t03"],
  );

  // Parallel owns overlap must fail
  const overlap = {
    schema_version: "1.0",
    goal: "overlap",
    tasks: [
      { ...validManifest.tasks[0], id: "a", depends_on: [], owns: ["node-1"] },
      { ...validManifest.tasks[1], id: "b", depends_on: [], owns: ["node-1"] },
    ],
  };
  const vOverlap = validateChimeraManifest(overlap);
  assert.equal(vOverlap.valid, false);
  assert.ok(vOverlap.hardErrors.some((e) => e.includes("PARALLEL_OWNS_OVERLAP")));

  // Dependent tasks CAN touch the same owns sequentially
  const sequential = {
    schema_version: "1.0",
    goal: "seq",
    tasks: [
      { ...validManifest.tasks[0], id: "a", depends_on: [], owns: ["node-1"] },
      { ...validManifest.tasks[1], id: "b", depends_on: ["a"], owns: ["node-1"] },
    ],
  };
  assert.equal(validateChimeraManifest(sequential).valid, true);

  // Cycle must fail
  const cyclic = {
    schema_version: "1.0",
    goal: "cycle",
    tasks: [
      { ...validManifest.tasks[0], id: "a", depends_on: ["b"], owns: ["n1"] },
      { ...validManifest.tasks[1], id: "b", depends_on: ["a"], owns: ["n2"] },
    ],
  };
  const vCycle = validateChimeraManifest(cyclic);
  assert.equal(vCycle.valid, false);
  assert.ok(vCycle.hardErrors.some((e) => e.includes("CYCLE_DETECTED")));
});

test("parsePlanReviewResponse と parseLandingVerdict が構造化JSON・テキスト形式・無効ID除外を処理する", () => {
  const review = parsePlanReviewResponse(`\`\`\`json
  {
    "decision": "APPROVE_WITH_EDITS",
    "summary": "要件を具体化",
    "edits_made": ["t01 を修正"]
  }
  \`\`\``);
  assert.equal(review.decision, "APPROVE_WITH_EDITS");
  assert.deepEqual(review.edits_made, ["t01 を修正"]);

  const jsonVerdict = parseLandingVerdict(
    JSON.stringify({
      verdict: "REJECT",
      summary: "t02 の口調を修正してください",
      reject_tasks: ["t02", "ghost-task"],
      rework_reasons: {
        t02: "一人称がブレています",
        "ghost-task": "ignored",
      },
    }),
    new Set(["t01", "t02"]),
  );
  assert.equal(jsonVerdict.verdict, "REJECT");
  assert.deepEqual(jsonVerdict.reject_tasks, ["t02"]);
  assert.deepEqual(jsonVerdict.invalid_task_ids, ["ghost-task"]);
  assert.equal(jsonVerdict.rework_reasons.t02, "一人称がブレています");
  assert.equal("ghost-task" in jsonVerdict.rework_reasons, false);

  const textVerdict = parseLandingVerdict(
    [
      "検品結果:",
      "VERDICT: REJECT",
      "REJECT_TASKS: t01, bogus",
      "REWORK_REASON t01: 描写を増やしてください",
    ].join("\n"),
    new Set(["t01", "t02"]),
  );
  assert.equal(textVerdict.verdict, "REJECT");
  assert.deepEqual(textVerdict.reject_tasks, ["t01"]);
  assert.deepEqual(textVerdict.invalid_task_ids, ["bogus"]);
  assert.equal(textVerdict.rework_reasons.t01, "描写を増やしてください");
});

test("classifyChimeraFailure が 429・タイムアウト・CLI未検出を判別し、通常本文の budget に誤反応しない", () => {
  assert.equal(classifyChimeraFailure("NETWORK: HTTP 429 Too Many Requests"), "RATE_LIMIT_429");
  assert.equal(classifyChimeraFailure("TIMEOUT: ワーカー期限切れ"), "TIMEOUT");
  assert.equal(classifyChimeraFailure("NOT_FOUND: CLIコマンド vibe が見つかりません"), "CLI_NOT_FOUND");
  assert.equal(
    classifyChimeraFailure("普通のエラー: story budget scene prose"),
    "HARNESS_ERROR",
  );
  const b0 = computeBackoffMs(0, 2000, 0, () => 0.5);
  const b1 = computeBackoffMs(1, 2000, 0, () => 0.5);
  assert.equal(b0, 2000);
  assert.equal(b1, 4000);
});

test("ChimeraConfigStore / ChimeraRunStore の直列永続化と Step 5 メトリクス集計が正しく動く", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dovel-chimera-"));
  try {
    const cfgStore = new ChimeraConfigStore(path.join(dir, "chimera-config.json"));
    const savedCfg = cfgStore.save({
      planner: { kind: "dsh_profile", profileId: "p-gemini" },
      supervisor: { kind: "dsh_profile", profileId: "p-deepseek" },
      worker: { kind: "harness", harnessId: "h-vibe" },
      guardrails: { maxConcurrency: 99, maxReworkRounds: 2 },
    });
    assert.equal(savedCfg.guardrails.maxConcurrency, 4);
    assert.equal(savedCfg.worker.kind, "harness");

    const runStore = new ChimeraRunStore(path.join(dir, "runs"));
    const emptyMetrics = computeChimeraMetrics(runStore.list());
    assert.equal(emptyMetrics.total_runs, 0);
    assert.equal(emptyMetrics.approval_rate, null);
    assert.equal(emptyMetrics.task_landing_rate, null);

    const run1 = {
      schema_version: 1,
      run_id: "run-001",
      project_id: "proj-1",
      goal: "テスト1",
      status: "APPROVED",
      phase: "done",
      created_at: 1000,
      updated_at: 2000,
      tasks: {
        t01: { id: "t01", title: "A", target_node_id: "n1", status: "LANDED", attempts: 1, rework_count: 1 },
        t02: { id: "t02", title: "B", target_node_id: "n2", status: "COMPLETED", attempts: 1, rework_count: 0 },
      },
      counters: { replan_count: 0, landing_reworks: 1, rate_limit_retries: 0, same_error_streak: 0 },
      board: [],
    };
    const run2 = {
      schema_version: 1,
      run_id: "run-002",
      project_id: "proj-1",
      goal: "テスト2",
      status: "FAILED",
      phase: "failed",
      created_at: 3000,
      updated_at: 4000,
      tasks: {
        t01: { id: "t01", title: "C", target_node_id: "n3", status: "FAILED", attempts: 2, rework_count: 0 },
      },
      counters: { replan_count: 0, landing_reworks: 0, rate_limit_retries: 1, same_error_streak: 1 },
      board: [],
      failure_class: "RATE_LIMIT_429",
    };

    // Concurrent parallel saves must serialize cleanly without ENOENT/race
    await Promise.all([runStore.save(run1), runStore.save(run2)]);
    const listed = runStore.list();
    assert.equal(listed.length, 2);

    const metrics = computeChimeraMetrics(listed);
    assert.equal(metrics.total_runs, 2);
    assert.equal(metrics.approved_runs, 1);
    assert.equal(metrics.approval_rate, 0.5);
    assert.equal(metrics.total_tasks, 3);
    assert.equal(metrics.landed_tasks, 2);
    assert.equal(metrics.failure_breakdown.RATE_LIMIT_429, 1);

    assert.equal(commandPhase("chimeraStudio"), 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
