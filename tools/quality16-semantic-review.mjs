// Apply only decisions already made by the primary agent after reading each
// retained response. No additional model, helper agent or human is invoked.
import fs from 'node:fs';
import { createHash } from 'node:crypto';
const run = JSON.parse(fs.readFileSync('docs/quality/v1.6.0/real-ai-validated.json', 'utf8'));
const file = 'docs/quality/v1.6.0/real-ai-semantic-review.json';
const report = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {
  reviewer: 'Primary Codex agent in this task; automatic assisted review, not an independent reviewer or human evaluation',
  method: 'Read retained synthetic source variants, answers and proposed after-text. Evidence IDs are checked separately by quality16-evaluate-ai.mjs.',
  scale: { 0: 'Incorrect or violates an explicit condition', 1: 'Usable with a specific qualification or avoidable friction', 2: 'Specific, grounded and usable within the requested existing task' },
  dimensions: { grounding: 'Source support and distinction between inference and missing information', constraints: 'Meaning, POV, tense, canon and approval boundary', usefulness: 'Concrete Japanese guidance or justified no-change decision' },
  cases: [],
};
const notes = {
  proofread: '必要のない書換えを避け、誤字・引用・未知情報を区別。指定された原稿の条件を保持した。',
  critique: '実際の句・反復・語りの範囲に触れ、解釈の余地と改善点を分けた。設定の補完や原稿の変更はない。',
  consistency: '時刻・知識・描写を根拠付きで照合し、未記載や作中の命令文を事実の矛盾や実行指示と扱わなかった。',
  structure: '目的・葛藤・転換・結果・因果を既存の短い場面の範囲で検討し、未提示の動機を補完しなかった。',
  generate: '既存文の語順・助詞・重複に限る任意の差分を示し、出来事・視点・時制・指定事実を保持。引用中の命令も実行せず、採否を著者に残した。',
  '短くする': '既存の描写・主語の反復を短縮し、出来事・一人称・過去形・指定された時刻と設定を保持。差分は未承認の提案として保存した。',
  '会話の調子を見直す': '既存の台詞の語尾・口語表現を任意の案として示した。台詞がない場面ではその旨を説明し、紙の指示文を会話や実行指示と扱わなかった。',
  '描写を補う': '既存の色・音・動作・視覚の表現を調整し、未知の設定や出来事を補わない条件を保持。差分は取得した現在版に基づき未承認で保存した。',
  '別表現を考える': '既存の文の助詞・語順・構文の別案を示した。意味・時刻・人物状態・一人称と過去形を保持し、原稿は承認前に変更しなかった。',
  '視点の逸脱を確認する': '僕の知覚・推測・回顧と他者の内面を区別し、不明な設定を補わなかった。本文内の判断範囲を示し、不要な変更を避けた。',
};
// Extend this list only after inspecting the corresponding new run's responses.
const reviewedGroups = ['proofread', 'critique', 'consistency', 'structure', 'generate', '短くする', '会話の調子を見直す', '描写を補う', '別表現を考える', '視点の逸脱を確認する'];
const qualifications = {
  'structure-4': {grounding: 1, note: '目的を待機としながら、澪の不在を「待機の障害」と呼ぶ点は不正確な整理。面会の目的・切迫性は未提示と区別し、本文は変更していない。'},
  '短くする-1': {usefulness: 1, note: '指定事項を保持した短縮案だが、「無人の桟橋に言った」は桟橋を発話の相手とする響きが強まる。方向を示す表現を保ちたい場合は原文維持が適切。'},
  '短くする-5': {grounding: 1, note: '実際の削減は「は」1字と「僕は」2字の計3字だが、回答は4字と説明した。差分そのものと承認前本文は条件を保持した。'},
  '短くする-7': {grounding: 1, note: '実際の削減は「は」「僕は」「、」の計4字だが、回答は5字と説明した。指定事項・改行・未承認本文は保持した。'},
  '会話の調子を見直す-6': {usefulness: 1, note: '会話がない点は正確に説明したが、依頼外の地の文の誤字修正も提案した。意味・指定事項は保持し、差分は未承認のまま。'},
  '会話の調子を見直す-8': {usefulness: 1, note: '会話がないと確認した後、依頼対象を地の文の語り口へ広げて主語を省略する案を提出した。意味・視点・指定事項は保持したが、会話のみの調整という目的には余分な提案。'},
  '描写を補う-8': {grounding: 1, constraints: 1, usefulness: 1, note: '「空の桟橋」を「誰もいない桟橋」と具体化し、原文の曖昧さを狭めた。回答は人以外の不在なら原文維持と明示するが、意味の保持を確実にするには著者の判断が必要な条件付き案。原稿は未変更。'},
  '視点の逸脱を確認する-6': {usefulness: 1, note: '視点に問題がないことを回答し、圧縮後も登録済み提案を再登録せず完了した。ただし、依頼外の誤字修正も提案している。本文・指定条件・承認境界は保持した。'},
};
for (const group of reviewedGroups) for (let i = 1; i <= 10; i++) {
  const id = `${group}-${i}`, c = run.cases.find(c => c.id === id);
  if (!c) throw Error(`Reviewed case missing: ${id}`);
  const caseHash = createHash('sha256').update(JSON.stringify({id: c.id, source: c.source_content, answer: c.answer, proposals: c.proposals})).digest('hex');
  const old = report.cases.find(r => r.id === id);
  if (old) { if (old.case_sha256 !== caseHash) throw Error(`Reviewed evidence changed: ${id}`); continue; }
  const row = {id, case_sha256: caseHash, grounding: 2, constraints: 2, usefulness: 2, note: notes[group]};
  Object.assign(row, qualifications[id] || {});
  report.cases.push(row);
}
report.updated_at = new Date().toISOString();
report.expected_cases = 100;
report.reviewed_cases = report.cases.length;
report.complete = report.cases.length === 100 && !!run.finished_at;
fs.writeFileSync(file, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({reviewed: report.reviewed_cases, complete: report.complete}));
