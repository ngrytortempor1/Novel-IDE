"""Independently count retained text in the actual PDF artifacts."""
import hashlib
import json
import pathlib
import re
import pymupdf

root = pathlib.Path(__file__).resolve().parents[1]
output = root / 'docs/quality/v1.6.0/exports'
report = {}
for direction in ['horizontal', 'vertical']:
    path = output / (direction + '.pdf')
    with pymupdf.open(path) as pdf:
        text = ''.join(''.join(page.get_text().split()) for page in pdf)
        counts = {term: text.count(term) for term in ['𠮷', '静かな夜', 'としょかん', 'よしの', '最初に出力する本文', '後から出力する本文']}
        assert counts == {'𠮷': 2, '静かな夜': 40, 'としょかん': 2, 'よしの': 2, '最初に出力する本文': 1, '後から出力する本文': 1}, counts
        substantive_pages = [len(re.sub(r'[\s0-9]', '', page.get_text())) for page in pdf]
        assert all(count > 1 for count in substantive_pages)
        report[direction] = dict(pages=len(pdf), sha256=hashlib.sha256(path.read_bytes()).hexdigest(), expected_counts_match=True, counts=counts, page_text_lengths=substantive_pages, fonts=sorted({font[3] for page in pdf for font in page.get_fonts()}))
(output / 'independent-text-counts.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(report, ensure_ascii=False))
