"""Record verified partial progress without marking unfinished gates passed."""
import hashlib
import json
import pathlib

root = pathlib.Path(__file__).resolve().parents[1]
quality = root / 'docs/quality/v1.6.0'
for name in ['real-ai-final.json', 'real-ai-final-memory.json']:
    target = quality / name
    if target.exists() and target.stat().st_size == 0:
        target.write_text(json.dumps(dict(status='interrupted', reason='ENOSPC during evidence persistence; prior non-atomic report was truncated', accepted=False, retry='real-ai-final-retry.json'), indent=2) + '\n', encoding='utf8')
path = quality / 'requirements.json'
data = json.loads(path.read_text(encoding='utf8'))
assert hashlib.sha256((root / '改善案.md').read_bytes()).hexdigest() == data['specification_sha256']
data['stage'] = 'Automatic acceptance in progress. Node 214 passed; 600-cycle large soak passed. Final UI, real-model 100 cases and Windows package/publication remain pending.'
item = next(i for i in data['items'] if i['id'] == 'I15')
change = 'Windowsのverbatimパス・UNCをLibreOffice用に正規化し、短い固有プロファイルを使用後に削除。縦書きDOCXの場面区切りをVMLから段落罫線へ置き換え、区切りだけの空白ページを防止。'
if change not in item['changes']:
    item['changes'].append(change)
for ident, evidence in {
    'I13': [('logs/node-all-final-retry.txt', '214 Node tests passed after nullable proposal schema fix; source UI and real-model evaluation still pending.')],
    'I15': [('logs/libreoffice-core-short-profile.txt', 'Actual optional DOCX to PDF conversion passed using isolated short profile.'), ('exports/evidence.json', 'Actual export routes, source revisions, structure and content; separate visual review follows.')],
    'I16': [('soak-large-600-retry/status.json', 'Completed 600 cycles, 500 manuscript hashes and three restart checks; no errors.')],
}.items():
    item = next(i for i in data['items'] if i['id'] == ident)
    for relative, scope in evidence:
        if not any(e['path'] == relative for e in item['evidence']):
            item['evidence'].append(dict(path=relative, scope=scope))
path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
