"""Representative real-novel pages for native Word rendering (not full-book acceptance)."""
import json
from pathlib import Path
import shutil
import sys
import time
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'tests'))
from test_core import RPC
cache = ROOT / '.tool-cache/v1.2.1-live'
manifest = json.loads((cache / 'manifest.json').read_text(encoding='utf-8'))
rpc = RPC(cache / 'workspace')
try:
    original = rpc.call('document.read', dict(project_id=manifest['project_id'], node_id=manifest['scenes'][0]['id']))['content']
    sample = '\n\n'.join(original.split('\n\n')[:6]) + '\n'
    pid = rpc.call('project.create', dict(name='Word紙面検証・実作冒頭抜粋'))['id']
    scene = rpc.call('node.create', dict(project_id=pid, kind='scene', title='吾輩は猫である・第一章の冒頭抜粋', content=sample))
    jid = rpc.call('export.submit', dict(project_id=pid, format='docx', preset=dict(writing_mode='vertical', line_height=1.9, font_size=11)))['job_id']
    started = time.monotonic()
    while time.monotonic() - started < 60:
        job = rpc.call('export.status', dict(job_id=jid))
        if job['state'] not in ['queued', 'running']: break
        time.sleep(.1)
    if job['state'] != 'succeeded': raise RuntimeError('Sample export failed')
    output = ROOT / 'docs/quality/v1.2.1'
    shutil.copyfile(job['artifacts'][0], output / 'wagahai-word-sample.docx')
    (output / 'word-sample-source.json').write_text(json.dumps(dict(source_sha256=manifest['source_sha256'], original_scene=manifest['scenes'][0]['id'], scope='First six paragraphs, with original explicit ruby and indentation', codepoints=len(sample), ruby_count=sample.count('《')), ensure_ascii=False, indent=2)+'\n', encoding='utf-8')
    print('Word sample prepared:', len(sample), 'codepoints', sample.count('《'), 'ruby entries')
finally: rpc.close()
