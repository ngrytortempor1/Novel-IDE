"""Summarize every counterbalanced run; retain uncertainty and all samples."""
import hashlib
import json
import math
import pathlib
import random
import statistics
import sys

root = pathlib.Path(__file__).resolve().parents[1]
folder = root / (sys.argv[1] if len(sys.argv) > 1 else 'docs/quality/v1.6.0')
series = json.loads((folder / 'performance-series.json').read_text(encoding='utf8'))
assert series['complete'] and len(series['runs']) == 6
runs = [(row, json.loads((folder / row['report']).read_text(encoding='utf8'))) for row in series['runs']]
randomizer = random.Random(16002026)

def percentile(values, p=.95):
    return sorted(values)[max(0, min(len(values)-1, math.ceil(len(values)*p)-1))]

result = dict(protocol='performance-protocol.json', runs=6, all_runs_included=True, bootstrap='5000 resamples of each pooled distribution, seed 16002026. Exploratory interval: frames are correlated, only three launches per version, background activity and display scheduling limit causal claims.', metrics={})
for label, key in [('input', 'input_to_next_frame_ms'), ('core_search', 'search_ms'), ('search_input_to_render', 'search_input_to_render_ms')]:
    arrays = {side: [value for row, data in runs if row['name'].startswith(side) for value in data[key]] for side in ['baseline', 'candidate']}
    base, candidate = arrays['baseline'], arrays['candidate']
    deltas = []
    for _ in range(5000):
        deltas.append(percentile(randomizer.choices(candidate, k=len(candidate))) - percentile(randomizer.choices(base, k=len(base))))
    result['metrics'][label] = dict(samples_per_version=len(base), baseline_p50_ms=statistics.median(base), candidate_p50_ms=statistics.median(candidate), baseline_p95_ms=percentile(base), candidate_p95_ms=percentile(candidate), candidate_minus_baseline_p95_ms=percentile(candidate)-percentile(base), exploratory_delta_95_percent_interval_ms=[percentile(deltas, .025), percentile(deltas, .975)])
input_interval = result['metrics']['input']['exploratory_delta_95_percent_interval_ms']
input_observation = ('入力p95の差の区間は0を含む。' if input_interval[0] <= 0 <= input_interval[1] else '入力p95の差は保持した固定条件での観測値で、他環境への一般化はしない。')
result['observations'] = [
    input_observation + 'CDP往復と次の描画機会を含む値であり、物理的な描画やIME操作の遅延を直接測定したものではない。',
    '本文検索のCore IPCと入力から結果表示までの値は分けて読む。小さい差や区間が0を含む差を確実な高速化とはしない。',
    'ガイド検索の索引改善はalgorithm-comparison.jsonに別の同条件計測として記録する。',
]
(folder / 'performance-analysis.json').write_text(json.dumps(result, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps(result['metrics'], ensure_ascii=False))
