// Assemble local acceptance only after every referenced gate has finished.
// Publication is recorded separately after the user-selected local gate and asset re-download.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
const root = path.resolve('docs/quality/v1.6.0');
const read = name => JSON.parse(fs.readFileSync(path.join(root, name), 'utf8'));
const write = (name, data) => fs.writeFileSync(path.join(root, name), JSON.stringify(data, null, 2) + '\n');
const sha = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const log = (name, expected) => {
  const text = fs.readFileSync(path.join(root, 'logs', name), 'utf8');
  assert.match(text, expected, name);
  return `logs/${name}`;
};
const ledger = read('requirements.json');
assert.equal(sha('改善案.md'), ledger.specification_sha256, 'Original specification changed');
const ai = read('real-ai-validated.json');
const automatic = read('real-ai-automatic-analysis.json');
const semantic = read('real-ai-semantic-review.json');
const aiMemory = read('real-ai-validated-memory.json');
assert.equal(ai.cases.length, 100);
assert.ok(ai.finished_at && ai.machine_acceptance);
assert.ok(automatic.complete && automatic.issues.length === 0);
assert.equal(automatic.source_sha256, sha(path.join(root, 'real-ai-validated.json')));
assert.ok(semantic.complete && semantic.cases.length === 100);
assert.equal(new Set(semantic.cases.map(c => c.id)).size, 100);
for (const c of ai.cases) {
  const row = semantic.cases.find(r => r.id === c.id);
  const caseHash = createHash('sha256').update(JSON.stringify({id:c.id,source:c.source_content,answer:c.answer,proposals:c.proposals})).digest('hex');
  assert.equal(row?.case_sha256, caseHash, c.id);
}
assert.equal(aiMemory.termination_check, 'passed');
assert.equal(aiMemory.remaining_known_processes.length, 0);
const pointer = read('workspace-restoration.json');
assert.equal(pointer.original_pointer_restored, true);
assert.ok(Date.parse(pointer.checked_at) >= Date.parse(ai.finished_at), 'Workspace restoration record predates the final model run');
const soak = read('soak-large-600-preview/status.json');
assert.equal(soak.state, 'completed');
assert.ok(soak.cycles >= 600 && soak.operation_coverage_complete);
assert.equal(soak.errors.length, 0);
assert.equal(Object.keys(soak.final_manuscript_sha256).length, 500);
assert.equal(soak.restart_checks.length, 3);
const editorMemory = read('memory-editor-packaged-preview.json');
assert.equal(editorMemory.renderer_errors.length, 0);
const exports = read('exports/evidence.json');
assert.ok(exports.manuscripts_unchanged);
assert.equal(Object.keys(exports.formats).length, 6);
for (const f of Object.values(exports.formats)) assert.equal(f.state, 'passed');
const independent = read('exports/independent-text-counts.json');
assert.ok(independent.horizontal.expected_counts_match && independent.vertical.expected_counts_match);
const speech = read('speech/evidence.json');
assert.equal(speech.runs.length, 2);
assert.ok(speech.runs.every(r => r.range_bounds_match_raw_codepoints));
assert.match(speech.human_listening, /not performed/);
const performance = read('performance-preview-layout/performance-analysis.json');
assert.equal(performance.runs, 6);
assert.ok(performance.all_runs_included);
const policy = read('acceptance-policy.json');
assert.equal(policy.publication_gate?.selected, 'local-automatic-verification');
const cleanup = read('native-startup-cleanup.json');
assert.ok(cleanup.root_identity_verified && cleanup.root_terminated && cleanup.descendant_terminated);
const probe = read('startup-probe-local.json');
assert.equal(probe.runs.length, 40);
assert.ok(probe.runs.every(c => c.first_window_observed && c.welcome_visible && c.close === 'completed' && !c.error && !c.cleanup_error));
assert.ok(probe.runs.every(c => c.snapshots.some(s => s.preloaded && s.has_instance_lock && s.profile_matches && s.probe?.phase === 'window-created')));
const readerProbe = read('local-reader-failure/worker-probe.json');
assert.equal(readerProbe.rows.length, 6);
assert.ok(readerProbe.rows.every(r => r.exit_code === 0 && r.stdout_bytes > 0 && !r.events.some(e => e.name === 'timeout-5000')));
const readerFollowup = read('local-reader-failure/followup.json');
assert.equal(readerFollowup.rows.length, 2);
assert.deepEqual(readerFollowup.rows.map(r => r.mode), ['source','packaged']);
assert.ok(readerFollowup.rows.every(r => r.exit_code === 0));
const distribution = JSON.parse(fs.readFileSync('release/v1.6.0/distribution-checks.json', 'utf8'));
assert.equal(distribution.version, '1.6.0');
for (const c of Object.values(distribution.checks)) assert.ok(c.all_payload_sha256_match_stage);
write('distribution-checks.json', distribution);
const integrity = JSON.parse(fs.readFileSync('docs/quality/package-win32-1.6.0.json', 'utf8'));
assert.equal(integrity.version, '1.6.0');
assert.ok(Object.keys(integrity.checks).length >= 106);
assert.ok(Object.values(integrity.checks).every(v => v === true));
assert.equal(integrity.hashes.core, ai.runtime.core);
assert.equal(integrity.hashes['main.cjs'], ai.runtime.main);
assert.equal(integrity.hashes['pi-host.mjs'], ai.runtime.host);
assert.equal(integrity.hashes['renderer\\index.html'], soak.versions[0].ui_sha256);
assert.equal(soak.versions[0].main_sha256, ai.runtime.main);
assert.equal(soak.versions[0].core_sha256, ai.runtime.core);
assert.equal(editorMemory.source_main_sha256, ai.runtime.main);
assert.equal(editorMemory.ui_html_sha256, integrity.hashes['renderer\\index.html']);
for (let i = 1; i <= 3; i++) {
  const measured = read(`performance-preview-layout/benchmark-candidate-${i}-final.json`);
  assert.equal(measured.running_core_sha256, ai.runtime.core);
  assert.equal(measured.packaged_app_asar_sha256, editorMemory.packaged_app_asar_sha256);
}
const checks = {
  build: log('package-distribution-preview-layout.txt', /Finished.*release/),
  typecheck: log('typecheck-preview-layout.txt', /tsc --noEmit/),
  final_typecheck: {application:log('typecheck-tree-cleanup.txt',/exit code 0/),startup_helper:log('typecheck-startup-helper.txt',/exit code 0/)},
  rust: {passed:67, log:log('patch-before-rust.txt', /67 passed; 0 failed/)},
  clippy: log('clippy-patch-before.txt', /Finished.*release/),
  node: {passed:216, skipped:0, log:log('node-budget-fix.txt', /# pass 216/)},
  core_source: {total:242, passed:232, skipped:10, log:log('python-patch-before.txt', /OK \(skipped=10\)/)},
  core_packaged: {total:242, passed:232, skipped:10, log:log('python-packaged-patch-before.txt', /OK \(skipped=10\)/)},
  ui_source: {passed:152, log:log('ui-source-tree-cleanup.txt', /152 passed/)},
  ui_packaged: {passed:152, log:log('ui-packaged-tree-cleanup.txt', /152 passed/)},
  compression_budget_regressions: {passed:11,log:log('compaction-budget-fix.txt',/# pass 11/)},
  chatgpt_sdk: {passed:66, skipped:1, log:log('chatgpt-sdk.txt', /# pass 66/)},
  real_model: {cases:100, model:ai.model, provider:ai.provider, machine_acceptance:true, collection:ai.collection, batches:ai.batches, report:'real-ai-validated.json', deterministic:'real-ai-automatic-analysis.json', semantic:'real-ai-semantic-review.json', memory:'real-ai-validated-memory.json'},
  evidence_persistence: {passed:2, log:log('evidence-io.txt', /# pass 2/)},
  soak: {cycles:soak.cycles, scope:'Final renderer, Main and Core match this fresh post-layout-fix 600-cycle run.', report:'soak-large-600-preview/status.json'},
  editor_memory: {report:'memory-editor-packaged-preview.json', renderer_errors:0, scope:'Fresh post-layout-fix renderer and Main match final runtime; actual-model memory separately covers the same unchanged Host.'},
  exports: {report:'exports/evidence.json', independent:'exports/independent-text-counts.json', pdf_pages:14},
  speech: {report:'speech/evidence.json', human_listening:false, speaker_playback:false},
  performance: {report:'performance-preview-layout/performance-analysis.json', protocol:'performance-preview-layout/performance-protocol.json', algorithm:'algorithm-comparison.json',scope:'Fresh six-run comparison after the preview layout fix; final packaged application hashes match the editor memory run. No actual-model run was active.'},
  package: {report:'../package-win32-1.6.0.json', integrity_checks:Object.keys(integrity.checks).length, distribution:'distribution-checks.json', runtime_hashes_match_actual_model_test:true},
  zip_stream_guards: {passed:4, log:log('zip-stream-guard-tests.txt', /4 passed/)},
  node_creation_readiness: {report:'node-creation-readiness.json',source:{passed:20,log:log('ui-node-deletion-ready-source.txt',/20 passed/)},packaged:{passed:20,log:log('ui-node-deletion-ready-packaged.txt',/20 passed/)},scope:'Test fixture waits for modal closure, requested scene and editability before typing once; app runtime and all existing save/deletion assertions unchanged.'},
  first_window_state_wait: {passed:6,log:log('first-window-tree-cleanup.txt',/# pass 6/),related_ui_repetitions:{passed:40,log:log('ui-care-window-wait.txt',/40 passed/)}},
  native_startup_cleanup: {passed:1,report:'native-startup-cleanup.json',scope:'A synthetic owned Windows Node process tree only; root and descendant termination verified.'},
  startup_diagnostics: {report:'startup-diagnosis.json',diagnostic_only:true,local_comparisons:40,scope:'No startup failure reproduced locally. The standard Playwright coordination variant is not established as a fix; diagnostic ASAR is excluded from release.'},
  latest_ci_failure: {id:39075604439,report:'startup-ci-failure.json',source_ui_passed:152,packaged_ui_passed:127,packaged_ui_failed:13,packaged_ui_not_run:12,accepted_as_success:false},
  reader_timeout_followup: {report:'local-reader-failure/diagnosis.json',direct_worker_passed:6,targeted_source:{passed:2,log:log('ui-reader-followup-source.txt',/2 passed/)},targeted_packaged:{passed:2,log:log('ui-reader-followup-packaged.txt',/2 passed/)},original_source_suite:{passed:150,failed:2,accepted_as_success:false},cause:'Unresolved; unchanged five-second deadline and no test retry.'},
  preview_layout: {report:'preview-layout/evidence.json', regression:log('preview-layout-repeat.txt',/20 passed/), scope:'At small Windows desktop sizes, bound resume-notice layout and retain a nonzero preview viewport; fresh full suites, 600-cycle soak, memory and performance follow.'},
};
const evidence = {
  I01:['logs/node-budget-fix.txt','logs/ui-packaged-tree-cleanup.txt','algorithm-comparison.json'],
  I02:['logs/python-packaged-patch-before.txt','logs/ui-packaged-tree-cleanup.txt','soak-large-600-preview/status.json'],
  I03:['logs/ui-packaged-tree-cleanup.txt','performance-preview-layout/performance-analysis.json','performance-preview-layout/performance-protocol.json'],
  I04:['logs/python-packaged-patch-before.txt','logs/ui-packaged-tree-cleanup.txt'],
  I05:['logs/patch-before-rust.txt','logs/python-packaged-patch-before.txt'],
  I06:['logs/node-budget-fix.txt','logs/python-packaged-patch-before.txt','logs/ui-packaged-tree-cleanup.txt'],
  I07:['logs/python-packaged-patch-before.txt','logs/ui-packaged-tree-cleanup.txt'],
  I08:['logs/node-budget-fix.txt','logs/ui-packaged-tree-cleanup.txt'],
  I09:['logs/python-packaged-patch-before.txt','logs/ui-packaged-tree-cleanup.txt','logs/inspection-repeated.txt'],
  I10:['logs/node-budget-fix.txt','algorithm-comparison.json'],
  I11:['logs/node-budget-fix.txt','logs/python-packaged-patch-before.txt','logs/ui-packaged-tree-cleanup.txt'],
  I12:['logs/python-packaged-patch-before.txt','logs/ui-packaged-tree-cleanup.txt'],
  I13:['real-ai-validated.json','real-ai-automatic-analysis.json','real-ai-semantic-review.json','logs/patch-before-ui.txt','logs/chatgpt-sdk.txt'],
  I14:['speech/evidence.json','logs/node-budget-fix.txt','logs/ui-packaged-tree-cleanup.txt'],
  I15:['exports/evidence.json','exports/independent-text-counts.json','logs/python-packaged-patch-before.txt','logs/ui-packaged-tree-cleanup.txt'],
  I16:['logs/node-budget-fix.txt','logs/ui-packaged-tree-cleanup.txt','soak-large-600-preview/status.json','memory-editor-packaged-preview.json','real-ai-validated-memory.json','distribution-checks.json'],
};
const qualification = {
  I01:'初見の人による操作評価は利用者の指定で実施しない。ガイド・作成・保存・出力の自動画面経路で確認した。',
  I03:`入力p95は${performance.metrics.input.baseline_p95_ms.toFixed(4)}→${performance.metrics.input.candidate_p95_ms.toFixed(4)}ms、検索表示は${performance.metrics.search_input_to_render.baseline_p95_ms.toFixed(1)}→${performance.metrics.search_input_to_render.candidate_p95_ms.toFixed(1)}ms。測定のばらつきも記録し、小差を確実な高速化とは断定しない。`,
  I06:'途中の全画面試験ではReaderの5秒制限で2件が失敗し、原因は未確定。未変更の直接起動6回・関連試験の両版各2件と、最終の全画面試験を区別して記録する。期限切れが全環境で解消したとは扱わない。',
  I09:'期待値は固定フィクスチャで定義。独立した人による判定評価は実施しない。',
  I10:'固定300例で精度を比較。人による正解付けや、全ての日本語文章への一般化は行わない。',
  I13:'人工100例の重大な権限・根拠ID・承認前変更の検査を通過。同じ実行コードで67例と33例の二つの起動に分けて評価し、収集が中断した最初の記録と保存内容の別照合も保持する。自然さ・説明の正確さは自動補助採点の個別留保も併記し、全回答が満点とは扱わない。競合製品に対する品質優位を実証する比較試験ではない。',
  I14:'実Windows音声をWAVへ生成し語位置を照合。利用者指定により人の聴き取りは実施せず、聞こえ方は評価しない。',
  I15:'全PDFページをCodexが画像で点検し独立抽出で文字数も照合。LibreOffice縦書きは導入済みNoto Serif JPを指定した結果。',
  I16:'600回反復の版範囲と、最終配布版の精密メモリ・実モデル終了後のプロセス確認を分けた。無期限のメモリ安定性やインストーラの導入・削除操作は未評価。最新CIの配布版起動失敗は原因未確定で、同じアプリ実装の直前CI成功・ローカル検証と区別して記録する。',
};
for (const item of ledger.items) {
  assert.ok(evidence[item.id], item.id);
  item.implementation = 'implemented';
  item.verification = 'automatic acceptance completed; see evidence and qualifications';
  item.final_evidence = evidence[item.id].map(p => {
    assert.ok(fs.existsSync(path.join(root,p)), p);
    return {path:p, sha256:sha(path.join(root,p))};
  });
  item.qualification = qualification[item.id] || '固定された既存機能の自動回帰条件で確認。全入力・全環境への保証ではない。';
}
ledger.stage = 'All 16 improvements implemented and local automatic acceptance completed. GitHub CI, publication and asset re-download are recorded separately in publication.json.';
ledger.final_verification = 'verification.json';
write('requirements.json',ledger);
const scores = {};
for (const c of ai.cases) {
  const group = scores[c.group] ||= {cases:0, grounding:[0,0,0],constraints:[0,0,0],usefulness:[0,0,0]};
  const row = semantic.cases.find(r=>r.id===c.id);
  group.cases++;
  for (const dim of ['grounding','constraints','usefulness']) group[dim][row[dim]]++;
}
const rejectedToolRequests = ai.cases.flatMap(c => c.tool_trace.filter(t => t.phase === 'reply' && t.error).map(t => ({case:c.id,method:t.method,error:t.error})));
write('verification.json', {
  version:'1.6.0', assembled_at:new Date().toISOString(), local_automatic_acceptance:'passed-with-documented-qualifications',
  record_scope:'This final source/release attachment includes post-packaging payload hashes. Documentation embedded in ZIP/Setup is the packaging-time snapshot and cannot contain its own final artifact hash.',
  publication:'pending; see publication.json after publication and actual re-download',
  publication_gate:{selected:policy.publication_gate.selected,user_request:policy.publication_gate.request,policy:'acceptance-policy.json',status:'passed-with-documented-qualifications'},
  specification:{path:'../../../改善案.md',sha256:ledger.specification_sha256,unchanged:true},
  acceptance_policy:'acceptance-policy.json', checks, tested_runtime:ai.runtime,
  semantic_score_counts_0_1_2:scores,
  rejected_tool_requests:{count:rejectedToolRequests.length,records:rejectedToolRequests,scope:'Rejected before persistence; retained separately from successful tool calls. Terminal failures must still be zero. This does not claim the model never attempted an invalid request.'},
  semantic_qualifications:semantic.cases.filter(c=>c.grounding<2||c.constraints<2||c.usefulness<2),
  limits:[
    'No human usability or listening evaluation, per user instruction. Codex semantic/visual review is automatic assisted review by the implementing agent, not independent human evidence.',
    'Windows 11 x64 only. Python excludes six Linux supervisor cases, one Linux converter fixture and three symlink-privilege cases. SDK excludes one owner-only/symlink platform case.',
    'Installer payload verified against tested stage; installer install/uninstall lifecycle and code signing were not performed. Distribution is unsigned.',
    'Observed performance differences and model outputs apply to retained fixtures and environment. No universal superiority over competing applications is claimed.',
    'Earlier failed/interrupted runs remain in logs and reports. A count of individually passing cases in a failed run is not whole-suite acceptance.',
    'Latest CI at 18c41fc failed mainly on packaged startup; exact cause is unresolved. Same-application prior CI at 7d499fb passed both full suites. The diagnostic hosted job was unavailable before execution. Local startup comparisons do not prove the CI failure is fixed.',
    'A local full source run had two Reader timeouts (150 passed, 2 failed). Six direct worker checks and both affected tests in source and packaged modes subsequently passed without changes or deadline increases. The exact cause remains unresolved; local-reader-failure/diagnosis.json preserves failure evidence separately from the final full revalidation.'
  ]
});
console.log(JSON.stringify({local_acceptance:true,items:ledger.items.length,real_model_cases:ai.cases.length,semantic_qualifications:semantic.cases.filter(c=>c.grounding<2||c.constraints<2||c.usefulness<2).length}));
