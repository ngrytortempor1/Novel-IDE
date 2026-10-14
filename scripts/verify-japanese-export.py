"""Create persistent visual QA evidence using the actual Core converters."""
import json
import pathlib
import shutil
import sys
import pymupdf

root = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root / 'tests'))
import test_core

output = root / 'docs' / 'quality' / 'v1.2'
output.mkdir(parents=True, exist_ok=True)
case = test_core.CoreTests()
case.setUp()
try:
    scene = case.node('夜の図書館', content='　夜の｜図書館《としょかん》で、｜𠮷野《よしの》は本を開いた。\n\n「待っていたよ……」\n\n　扉の向こうから声がした。\n\n'+ '　静かな夜、ページをめくる音だけが響いていた。\n\n' * 12)
    report = {}
    for fmt in ['pdf', 'docx', 'html', 'epub']:
        job = case.export(fmt, [scene['id']], dict(writing_mode='horizontal' if fmt=='pdf' else 'vertical', line_height=1.9))
        if job['state'] != 'succeeded':
            raise RuntimeError(json.dumps(job['diagnostics'], ensure_ascii=False))
        target = output / ('ruby-sample.' + fmt)
        shutil.copyfile(job['artifacts'][0], target)
        report[fmt] = dict(state='passed', output=target.relative_to(root).as_posix())
    pdf = pymupdf.open(output / 'ruby-sample.pdf')
    pdf[0].get_pixmap(matrix=pymupdf.Matrix(1.4,1.4)).save(output / 'ruby-pdf.png')
    report['pdf']['pages'] = len(pdf)
    report['pdf']['text_check'] = all(text in ''.join(p.get_text() for p in pdf) for text in ['としょかん','よしの','静かな夜'])
    pdf.close()
    (output / 'export-evidence.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    print(json.dumps(report,ensure_ascii=False))
finally:
    case.tearDown()
