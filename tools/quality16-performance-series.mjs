import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
const output = path.resolve('docs/quality/v1.6.0');
const order = ['baseline-1', 'candidate-1', 'candidate-2', 'baseline-2', 'baseline-3', 'candidate-3'];
const series = {started_at: new Date().toISOString(), protocol: 'performance-protocol.json', script_sha256: createHash('sha256').update(fs.readFileSync('scripts/benchmark-ui.mjs')).digest('hex'), runs: []};
for (const name of order) {
  const baseline = name.startsWith('baseline');
  const executable = path.resolve(`release/v${baseline ? '1.5.1' : '1.6.0'}/win-unpacked/Novel IDE.exe`);
  const report = path.join(output, `benchmark-${name}-final.json`);
  if (fs.existsSync(report)) throw Error(`Do not overwrite performance evidence: ${report}`);
  const modelCases = () => JSON.parse(fs.readFileSync(path.join(output, 'real-ai-validated.json'), 'utf8')).cases.length;
  const start = new Date().toISOString(), concurrentStart = modelCases();
  const result = spawnSync(process.execPath, ['scripts/benchmark-ui.mjs', report], {env: {...process.env, NOVEL_TEST_EXECUTABLE: executable, NOVEL_BENCHMARK_INPUT_SAMPLES: '200'}, windowsHide: true, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024, timeout: 300000});
  fs.writeFileSync(path.join(output, 'logs', `benchmark-${name}-final.txt`), (result.stdout || '') + (result.stderr || ''));
  if (result.status !== 0) throw Error(`${name} failed: ${result.status} ${result.error || ''}`);
  const data = JSON.parse(fs.readFileSync(report, 'utf8'));
  if (data.application_version !== (baseline ? '1.5.1' : '1.6.0') || !data.packaged || data.input_samples !== 200) throw Error('Unexpected measured application or sample count');
  const row = {name, started_at: start, finished_at: new Date().toISOString(), concurrent_real_model_cases_at_start: concurrentStart, concurrent_real_model_cases_at_end: modelCases(), input_p95_ms: data.input_to_next_frame_p95_ms, search_p95_ms: data.search_p95_ms, rendered_search_p95_ms: data.search_input_to_render_p95_ms, report: path.basename(report)};
  series.runs.push(row);
  fs.writeFileSync(path.join(output, 'performance-series.json'), JSON.stringify(series, null, 2) + '\n');
  console.log(JSON.stringify(row));
}
series.finished_at = new Date().toISOString();
series.complete = series.runs.length === 6;
fs.writeFileSync(path.join(output, 'performance-series.json'), JSON.stringify(series, null, 2) + '\n');
