"""Keep an isolated optional-converter failure and compare its CLI invocation."""
import json
import os
import pathlib
import subprocess
import sys

root = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root / 'tests'))
from test_core import CoreTests

case = CoreTests()
case.setUp()
try:
    case.node(content='日本語本文。')
    submitted = case.rpc.call('export.submit', dict(project_id=case.pid, format='pdf', preset={'pdf_engine': 'libreoffice'}))
    import time, shutil
    work = case.project / '.novel/export-jobs' / submitted['job_id']
    retained = root / '.tool-cache/quality16-libreoffice/diagnostic'
    retained.mkdir(parents=True, exist_ok=True)
    deadline = time.monotonic() + 5
    while not (work / 'lo-input.docx').is_file() and time.monotonic() < deadline:
        time.sleep(.01)
    shutil.copyfile(work / 'lo-input.docx', retained / 'lo-input.docx')
    job = case.wait_job(submitted['job_id'])
    print(json.dumps(job, ensure_ascii=False), flush=True)
    work = retained
    print(json.dumps(dict(work=str(work), files=[dict(name=str(p.relative_to(work)), size=p.stat().st_size) for p in work.rglob('*') if p.is_file() and not p.is_symlink()]), ensure_ascii=False), flush=True)
    args = [os.environ['NOVEL_LIBREOFFICE'], '-env:UserInstallation=' + (work / 'manual-profile').as_uri(), '--headless', '--convert-to', 'pdf:writer_pdf_Export', '--outdir', str(work / 'manual-output'), str(work / 'lo-input.docx')]
    print(json.dumps(args), flush=True)
    result = subprocess.run(args, capture_output=True, timeout=60)
    print(json.dumps(dict(exit=result.returncode, stdout=result.stdout.decode('utf8', errors='replace'), stderr=result.stderr.decode('utf8', errors='replace'), files=[str(p.relative_to(work)) for p in work.rglob('*.pdf')]), ensure_ascii=False))
finally:
    case.tearDown()
