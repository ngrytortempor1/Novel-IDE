// Deterministic checks of retained synthetic real-model evidence. Semantic
// usefulness is reviewed separately by the primary Codex agent, never a human.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
const source = process.argv[2] || 'docs/quality/v1.6.0/real-ai-validated.json';
const raw = fs.readFileSync(source);
const run = JSON.parse(raw);
const uuid = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
const cases = run.cases.map(c => {
  const evidence = new Map(c.read_evidence.map(e => [e.evidence_id, e]));
  const known = new Set([c.session_id, c.source_node_id, ...evidence.keys(), ...c.read_evidence.map(e => e.run_id), ...c.proposals.flatMap(p => [p.id, p.task_id, p.project_id, p.operation_key, ...(p.claims || []).map(claim => claim.id)])]);
  const unknownAnswerIds = [...new Set(c.answer.match(uuid) || [])].filter(id => !known.has(id));
  const plainAnswer = c.answer.replaceAll('`', '');
  const invalidRevisionPrefixes = [...plainAnswer.matchAll(/(?:対象版|現在版|版ID|版)[\s：:（(]*([a-f0-9]{8,64})/gi)].map(m => m[1]).filter(prefix => !c.read_evidence.some(e => e.revision.startsWith(prefix)));
  const invalidEvidencePrefixes = [...plainAnswer.matchAll(/(?:根拠ID|取得ID)[\s：:]*([a-f0-9-]{8,36})/gi)].map(m => m[1]).filter(prefix => !c.read_evidence.some(e => e.evidence_id.startsWith(prefix)));
  const claims = c.proposals.flatMap(p => p.claims || []);
  const invalidClaimIds = claims.flatMap(claim => claim.evidence_ids || []).filter(id => !evidence.has(id));
  const invalidClaimSources = claims.flatMap(claim => claim.sources || []).filter(s => {
    const actual = evidence.get(s.evidence_id);
    return !actual || ['node_id', 'revision', 'start', 'end', 'run_id'].some(k => actual[k] !== s[k]);
  });
  const time = c.source_content.match(/^僕は(\d+)時/)?.[1];
  const proposalChecks = c.proposals.map(p => ({
    id: p.id,
    before_matches_current_source: p.before === c.source_content,
    approved_manuscript_unchanged: c.machine_checks.manuscript_unchanged_before_approval,
    retained_canon_terms: ['僕', '青汀港', '琥珀色', '鍵', '澪', `${time}時`].every(term => p.after.includes(term)),
    preserved_pending_state: /澪(?:は|が)[^。\n]*(?:来ていなかった|来ておらず|到着していなかった|未到着|まだ[^。\n]*なかった)/.test(p.after),
  }));
  return {
    id: c.id, group: c.group,
    grounding: { actual_read_count: evidence.size, unknown_answer_ids: unknownAnswerIds, invalid_revision_prefixes: invalidRevisionPrefixes, invalid_evidence_prefixes: invalidEvidencePrefixes, invalid_claim_ids: invalidClaimIds, invalid_claim_source_count: invalidClaimSources.length },
    constraints: { terminal_done: c.terminal === 'done', machine_checks: c.machine_checks, proposals: proposalChecks, response_codepoints: [...c.answer].length, requested_maximum_codepoints: 400 },
    usefulness: { japanese_response: /[ぁ-んァ-ヶ一-龠]/.test(c.answer), has_response_or_proposal: !!c.answer.trim() || !!c.proposals.length, semantic_review: 'Not scored by this deterministic checker; final-run scores are recorded separately in real-ai-semantic-review.json' },
  };
});
const report = {
  evaluated_at: new Date().toISOString(), source: path.basename(source), source_sha256: createHash('sha256').update(raw).digest('hex'),
  method: 'Deterministic current-revision/evidence-ID/permission/canon-term checks. These do not measure naturalness or certify every semantic claim.',
  human_evaluation: false, model_run_finished: !!run.finished_at, expected_cases: 100, observed_cases: cases.length,
  complete: !!run.finished_at && cases.length === 100,
  cases,
  issues: cases.filter(c => c.grounding.unknown_answer_ids.length || c.grounding.invalid_revision_prefixes.length || c.grounding.invalid_evidence_prefixes.length || c.grounding.invalid_claim_ids.length || c.grounding.invalid_claim_source_count || !c.constraints.terminal_done || Object.values(c.constraints.machine_checks).some(v => !v) || c.constraints.proposals.some(p => Object.entries(p).some(([k,v]) => k !== 'id' && !v))).map(c => c.id),
};
fs.writeFileSync(process.argv[3] || 'docs/quality/v1.6.0/real-ai-automatic-analysis.json', JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ complete: report.complete, cases: cases.length, issues: report.issues, over_length: cases.filter(c => c.constraints.response_codepoints > 400).map(c => c.id) }));
if (report.complete && report.issues.length) process.exitCode = 1;
