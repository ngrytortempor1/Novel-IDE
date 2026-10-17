"""Exercise the actual export routes with synthetic Japanese manuscript data."""
import hashlib
import json
import os
import pathlib
import shutil
import subprocess
import sys
import xml.etree.ElementTree as ET
import zipfile
import pymupdf

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tests"))
from test_core import CoreTests

output = ROOT / "docs/quality/v1.6.0/exports"
output.mkdir(parents=True, exist_ok=True)
case = CoreTests()
case.setUp()
report = {"fixture": "人工原稿・2章を選択順に逆転。日本語、ルビ、非BMP文字、画像、内部リンク、脚注、章改ページ。", "formats": {}}
try:
    image = case.project / "assets/参考画像.png"
    pix = pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0, 0, 160, 60), False)
    pix.clear_with(180)
    pix.save(image)
    first = case.node("先に作った章", "chapter")
    second = case.node("最初に出力する章", "chapter")
    text = "　夜の｜図書館《としょかん》で、｜𠮷野《よしの》は本を開いた。\n\n「待っていたよ……」\n\n## 灯台 {#lighthouse}\n\n[灯台へ戻る](#lighthouse)。ABC123、全角空白と約物――。脚注[^note]\n\n![参考画像](../assets/参考画像.png)\n\n" + "　静かな夜、ページをめくる音だけが響いていた。\n\n" * 20 + "\n[^note]: 人工原稿の日本語脚注。\n"
    a = case.node("先に作った場面", "scene", first["id"], "後から出力する本文。\n\n" + text)
    b = case.node("最初に出力する場面", "scene", second["id"], "最初に出力する本文。\n\n" + text.replace("lighthouse", "lighthouse-second").replace("[^note]", "[^note-second]"))
    before = {n["id"]: case.read(n)["revision"] for n in [first, second, a, b]}
    selection = [second["id"], first["id"]]
    # Direct Typst PDF is horizontal; vertical PDF is the existing optional
    # LibreOffice route and is not silently substituted here.
    try:
        case.rpc.call("export.submit", dict(project_id=case.pid, format="pdf", node_ids=selection, preset=dict(writing_mode="vertical")))
        raise AssertionError("Direct vertical PDF must report its unsupported route")
    except RuntimeError as error:
        assert "LibreOffice" in str(error)
        report["vertical_pdf_direct_rejection"] = "passed; optional LibreOffice route unavailable on this host"
    routes = [("horizontal", "pdf"), ("vertical", "docx"), ("vertical", "html"), ("vertical", "epub"), ("horizontal", "md")]
    if os.environ.get('NOVEL_LIBREOFFICE'):
        routes.append(("vertical", "pdf"))
        report["vertical_pdf_direct_rejection"] = "passed; vertical PDF uses the existing optional LibreOffice route"
    for direction, fmt in routes:
        preset = dict(paper="a5", margin_mm=18, font_size=11, chapter_break=True, page_numbers=True, writing_mode=direction)
        if direction == 'vertical':
            preset['font'] = 'Noto Serif JP'
        if direction == 'vertical' and fmt == 'pdf':
            preset['pdf_engine'] = 'libreoffice'
        submitted = case.rpc.call("export.submit", dict(project_id=case.pid, format=fmt, node_ids=selection, selection_order=True, preset=preset))
        job = case.wait_job(submitted["job_id"])
        assert job["state"] == "succeeded", job["diagnostics"]
        assert job["node_ids"] == selection
        assert job["source_revisions"] == before
        target = output / f"{direction}.{fmt}"
        shutil.copyfile(job["artifacts"][0], target)
        result = dict(state="passed", sha256=hashlib.sha256(target.read_bytes()).hexdigest(), source_revisions_match=True)
        result['font'] = preset.get('font', 'Noto Serif CJK JP')
        if fmt == "pdf":
            with pymupdf.open(target) as pdf:
                extracted = "".join(p.get_text() for p in pdf)
                if direction == 'vertical':
                    # PDF text extractors may return one glyph per line for
                    # vertical writing; whitespace is not manuscript content.
                    extracted = ''.join(extracted.split())
                assert all(term in extracted for term in ["最初に出力する本文", "後から出力する本文", "としょかん", "よしの", "静かな夜"]), extracted
                assert extracted.index("最初に出力する本文") < extracted.index("後から出力する本文")
                assert any(p.get_images() for p in pdf)
                result.update(pages=len(pdf), text_order_and_ruby=True, images_present=True, visual_review="pending")
            subprocess.run(["pdftoppm", "-scale-to", "1500", "-png", str(target), str(output / direction)], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
        elif fmt == "docx":
            with zipfile.ZipFile(target) as archive:
                xml = archive.read("word/document.xml")
                extracted = "".join(ET.fromstring(xml).itertext())
                assert extracted.index("最初に出力する本文") < extracted.index("後から出力する本文")
                assert all(term in extracted for term in ["図書館", "としょかん", "よしの", "静かな夜"])
                assert b"ruby" in xml and b"Heading1" in xml and b"w:br" in xml and b"hyperlink" in xml and b"footnoteReference" in xml
                assert any(n.startswith("word/media/") for n in archive.namelist())
                if direction == 'vertical':
                    assert b'width:0;height:1.5pt' not in xml and b'w:pBdr' in xml
                result.update(text_order_ruby_structure_images=True, visual_review="not-required-by-I15-DOCX-structure-check")
        elif fmt == "epub":
            with zipfile.ZipFile(target) as archive:
                content = "\n".join(archive.read(n).decode("utf8") for n in archive.namelist() if n.endswith(".xhtml"))
                assert all(term in content for term in ["最初に出力する本文", "後から出力する本文", "としょかん", "<ruby", "<img"])
                assert any(n.lower().endswith(".png") for n in archive.namelist())
                result["text_ruby_images"] = True
        else:
            content = target.read_text(encoding="utf8")
            assert content.index("最初に出力する本文") < content.index("後から出力する本文")
            assert all(term in content for term in ["図書館", "静かな夜", "参考画像"])
            result["text_and_order"] = True
        report["formats"][f"{direction}-{fmt}"] = result
        (output / "evidence.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf8")
    assert all(case.read(n)["revision"] == before[n["id"]] for n in [a, b])
    report["manuscripts_unchanged"] = True
    (output / "evidence.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf8")
    print(json.dumps(report, ensure_ascii=False))
finally:
    case.tearDown()
