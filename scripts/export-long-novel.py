"""Export the full prepared long novel through the production Core converters."""
import json
import os
from pathlib import Path
import shutil
import sys
import time
import zipfile
import pymupdf
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'tests'))
from test_core import RPC
cache = ROOT / '.tool-cache/v1.2.1-live'
output = Path(os.environ.get('NOVEL_TYPESET_OUTPUT',ROOT / 'docs/quality/v1.2.1'))
output.mkdir(parents=True,exist_ok=True)
manifest = json.loads((cache / 'manifest.json').read_text(encoding='utf-8'))
rpc = RPC(cache / 'workspace')
report = dict(version=os.environ.get('NOVEL_TYPESET_VERSION','1.2.1'),corpus_sha256=manifest['source_sha256'], full_novel=True, formats={}, gaiji_policy='JIS X 0213 image gaiji decoded using ISO-2022-JP-2004 with round-trip validation; unresolved alternative text recorded in corpus.json')
try:
    for fmt in ['pdf', 'docx', 'html', 'epub']:
        mode = 'horizontal' if fmt == 'pdf' else 'vertical'
        started = time.monotonic()
        jid = rpc.call('export.submit', dict(project_id=manifest['project_id'], format=fmt, preset=dict(paper='a4', margin_mm=25, font_size=11, font='Noto Serif CJK JP', chapter_break=True, page_numbers=True, writing_mode=mode, line_height=1.9, output_name='long-novel-' + fmt)))['job_id']
        while time.monotonic() - started < 125:
            job = rpc.call('export.status', dict(job_id=jid))
            if job['state'] not in ['queued', 'running']: break
            time.sleep(.1)
        if job['state'] != 'succeeded': raise RuntimeError(json.dumps(job, ensure_ascii=False))
        target = output / ('wagahai-full.' + fmt)
        shutil.copyfile(job['artifacts'][0], target)
        entry = dict(state='passed', writing_mode=mode, elapsed_seconds=round(time.monotonic()-started, 2), bytes=target.stat().st_size)
        if fmt == 'pdf':
            with pymupdf.open(target) as doc:
                all_text = ''.join(page.get_text() for page in doc)
                entry.update(pages=len(doc), extracted_codepoints=len(all_text), replacement_characters=all_text.count('\ufffd'))
                for index in sorted({0, 1, len(doc)//2, len(doc)-1}):
                    doc[index].get_pixmap(matrix=pymupdf.Matrix(1.25,1.25)).save(output / f'pdf-page-{index+1:03}.png')
                if len(all_text) < 300000 or '\ufffd' in all_text: raise RuntimeError('PDF lost corpus text or has replacement glyphs')
        elif fmt == 'docx':
            with zipfile.ZipFile(target) as archive:
                xml = archive.read('word/document.xml').decode('utf-8')
                entry.update(ruby_elements=xml.count('<w:ruby>'), vertical_section='tbRl' in xml)
        elif fmt == 'html':
            html = target.read_text(encoding='utf-8')
            entry.update(ruby_elements=html.count('<ruby>'), vertical_css='vertical-rl' in html)
        else:
            with zipfile.ZipFile(target) as archive:
                content = ''.join(archive.read(name).decode('utf-8') for name in archive.namelist() if name.endswith(('.xhtml', '.html')))
                entry.update(ruby_elements=content.count('<ruby>'))
        if fmt != 'pdf' and entry['ruby_elements'] != manifest['ruby_count']: raise RuntimeError('Ruby count mismatch: ' + fmt)
        report['formats'][fmt] = entry
        (output / 'typesetting.json').write_text(json.dumps(report, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')
        print(json.dumps({fmt: entry}, ensure_ascii=False), flush=True)
finally: rpc.close()
