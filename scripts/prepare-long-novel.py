"""Reproducible public-domain long-novel fixture; never imports private manuscripts."""
import argparse
import hashlib
from html.parser import HTMLParser
import json
from pathlib import Path
import re
import sys
from urllib.request import urlopen
import uuid

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'tests'))
from test_core import RPC

URL = 'https://www.aozora.gr.jp/cards/000148/files/789_14547.html'
DIGEST = '6d6f183529b1c4d87941e5d8c44a8d012beeedaba1cbe0fb5e586fcf38bd46df'
CACHE = ROOT / '.tool-cache' / 'v1.2.1-live'
REPORT = ROOT / 'docs' / 'quality' / 'v1.2.1'


class NovelParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.parts = []
        self.ruby = None
        self.ruby_field = 'base'
        self.heading = False
        self.gaiji = []

    def handle_starttag(self, tag, attrs):
        if tag == 'ruby': self.ruby = dict(base='', reading='')
        elif tag == 'rt': self.ruby_field = 'reading'
        elif tag == 'rp': self.ruby_field = 'ignore'
        elif tag == 'rb': self.ruby_field = 'base'
        elif tag == 'br': self.parts.append('\n\n')
        elif tag == 'h4': self.parts.append('\n\n# '); self.heading = True
        elif tag == 'img':
            alt = dict(attrs).get('alt', '')
            jis = re.search(r'第[34]水準([12])-(\d+)-(\d+)', alt)
            replacement = alt
            if jis:
                plane, row, cell = map(int, jis.groups())
                escape = b'\x1b$(Q' if plane == 1 else b'\x1b$(P'
                encoded = escape + bytes([row + 32, cell + 32]) + b'\x1b(B'
                replacement = encoded.decode('iso2022_jp_2004')
                if replacement.encode('iso2022_jp_2004') != encoded: raise RuntimeError('JIS gaiji did not round-trip')
            self.gaiji.append(dict(original=alt, replacement=replacement, method='Python ISO-2022-JP-2004 JIS X 0213 mapping' if jis else 'Original alternative text'))
            if self.ruby is not None: self.ruby['base'] += replacement
            else: self.parts.append(replacement)

    def handle_endtag(self, tag):
        if tag == 'ruby' and self.ruby is not None:
            self.parts.append('｜' + self.ruby['base'] + '《' + self.ruby['reading'] + '》')
            self.ruby = None
        elif tag in ('rt', 'rp'): self.ruby_field = 'base'
        elif tag == 'h4': self.parts.append('\n\n'); self.heading = False

    def handle_data(self, text):
        if self.ruby is not None:
            if self.ruby_field != 'ignore': self.ruby[self.ruby_field] += text
        elif text.strip() or '\u3000' in text or (text and '\n' not in text and '\r' not in text):
            self.parts.append(text.replace('\r', '').replace('\n', ''))


def prepare():
    CACHE.mkdir(parents=True, exist_ok=True)
    REPORT.mkdir(parents=True, exist_ok=True)
    source = CACHE / 'source.html'
    if not source.exists(): source.write_bytes(urlopen(URL, timeout=30).read())
    raw = source.read_bytes()
    if hashlib.sha256(raw).hexdigest() != DIGEST:
        raise RuntimeError('Source changed; review Aozora edition before updating the fixture pin')
    text = raw.decode('shift_jis')
    body = text.split('<div class="main_text">', 1)[1].split('<div class="bibliographical_information">', 1)[0]
    parser = NovelParser(); parser.feed(body)
    markdown = re.sub(r'\n{3,}', '\n\n', ''.join(parser.parts)).strip() + '\n'
    chapters = re.split(r'^# ([一二三四五六七八九十]+)\s*$', markdown, flags=re.M)
    if len(chapters) != 23: raise RuntimeError('Expected all 11 source chapters')
    (CACHE / 'novel.md').write_text(markdown, encoding='utf-8')
    manifest_path = CACHE / 'manifest.json'
    if manifest_path.exists() and json.loads(manifest_path.read_text(encoding='utf-8')).get('normalization_version') == 4:
        print('Existing isolated long-novel workspace retained'); return
    rpc = RPC(CACHE / 'workspace')
    try:
        pid = rpc.call('project.create', dict(name='検証用・吾輩は猫である（青空文庫）'))['id']
        scenes, chapter_nodes = [], []
        for number, prose in zip(chapters[1::2], chapters[2::2]):
            chapter = rpc.call('node.create', dict(project_id=pid, kind='chapter', title='第' + number + '章'))
            chapter_nodes.append(chapter)
            chunks, current = [], ''
            for paragraph in prose.strip('\r\n').split('\n\n'):
                if current and len(current) + len(paragraph) > 10000:
                    chunks.append(current); current = ''
                current += paragraph + '\n\n'
            if current: chunks.append(current)
            for index, content in enumerate(chunks, 1):
                node = rpc.call('node.create', dict(project_id=pid, kind='scene', parent=chapter['id'], title=f'第{number}章・区分{index:02d}', content=content))
                node['chapter_number'] = number
                scenes.append(node)
        data = rpc.call('research.get', dict(project_id=pid))
        for node in scenes:
            doc = rpc.call('document.read', dict(project_id=pid, node_id=node['id']))
            data['summaries'].append(dict(id=str(uuid.uuid4()), node_id=node['id'], revision=doc['revision'], text='機械的な冒頭抜粋（意味要約ではない）: ' + doc['content'][:120]))
        rpc.call('research.set', dict(project_id=pid, revision=data['_revision'], data=data))
        if len(scenes) > 128: raise RuntimeError('Scope exceeds the production grant cap')
        manifest = dict(project_id=pid, source_url=URL, source_sha256=DIGEST, normalization_version=4, encoding='shift_jis', source_chapters=11,
                        scenes=scenes, chapters=chapter_nodes, markdown_codepoints=len(markdown),
                        prose_codepoints=len(re.sub(r'｜([^《]+)《[^》]+》', r'\1', markdown)),
                        ruby_count=markdown.count('《'), gaiji_alternative_texts=parser.gaiji,
                        segmentation='Paragraph-preserving blocks up to approximately 10000 codepoints; these are measurement units, not inferred narrative scenes')
        manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
        public = {k: v for k, v in manifest.items() if k not in ('scenes', 'chapters', 'project_id')}
        public['scene_count'] = len(scenes)
        public['input_fixture'] = '.tool-cache/v1.2.1-live/manifest.json (local only)'
        (REPORT / 'corpus.json').write_text(json.dumps(public, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
        print(json.dumps(dict(chapters=11, scenes=len(scenes), prose_codepoints=manifest['prose_codepoints'], ruby_count=manifest['ruby_count']), ensure_ascii=False))
    finally: rpc.close()


if __name__ == '__main__': prepare()
