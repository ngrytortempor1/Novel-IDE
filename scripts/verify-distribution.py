"""Compare final archives with the checked unpacked build; never run an installer."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import struct
import subprocess
import tarfile
import tempfile
import zipfile
from datetime import datetime, timezone

ROOT = Path(__file__).resolve().parents[1]
VERSION = json.loads((ROOT / "package.json").read_text(encoding="utf8"))["version"]


def digest(stream):
    result = hashlib.sha256()
    while block := stream.read(1024 * 1024):
        result.update(block)
    return result.hexdigest()


def sha(path):
    with path.open("rb") as stream:
        return digest(stream)


def files(directory):
    return {p.relative_to(directory).as_posix(): sha(p)
            for p in directory.rglob("*") if p.is_file()}


def same(expected, actual):
    missing = sorted(expected.keys() - actual.keys())
    extra = sorted(actual.keys() - expected.keys())
    changed = sorted(key for key in expected.keys() & actual.keys()
                     if expected[key] != actual[key])
    if missing or extra or changed:
        raise AssertionError(json.dumps({"missing": missing, "extra": extra,
                                         "changed": changed}, ensure_ascii=False))


parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("kind", choices=["linux", "windows", "installer"])
options = parser.parse_args()
release_root = ROOT / os.environ.get("NOVEL_PACKAGE_OUTPUT", "release")
stage = release_root / ("linux-unpacked" if options.kind == "linux" else "win-unpacked")
expected = files(stage)
assert expected, "The unpacked build is missing"
suffix = {"linux": "linux-x64.tar.gz", "windows": "windows-x64.zip",
          "installer": "windows-x64-Setup.exe"}[options.kind]
artifact = release_root / f"Novel-IDE-{VERSION}-{suffix}"
actual = {}
if options.kind == "linux":
    with tarfile.open(artifact, "r|gz") as archive:
        for entry in archive:
            if not entry.isfile():
                continue
            prefix = "linux-unpacked/"
            assert entry.name.startswith(prefix), f"Unexpected root: {entry.name}"
            relative = entry.name[len(prefix):]
            assert relative not in actual, f"Duplicate file: {relative}"
            with archive.extractfile(entry) as stream:
                actual[relative] = digest(stream)
            if relative == "novel-ide":
                assert entry.mode & 0o111, "The Linux entrypoint is not executable"
elif options.kind == "windows":
    with zipfile.ZipFile(artifact) as archive:
        for entry in archive.infolist():
            if entry.is_dir():
                continue
            assert entry.filename not in actual, f"Duplicate file: {entry.filename}"
            with archive.open(entry) as stream:
                actual[entry.filename] = digest(stream)
else:
    seven = os.environ.get("NOVEL_7ZA") or shutil.which("7za")
    if not seven:
        tool_output = subprocess.check_output([
            "node", "-e",
            "require('app-builder-lib/out/toolsets/7zip.js').getPath7za().then(p => console.log('NOVEL_7ZIP_PATH:' + JSON.stringify(p)))"
        ], cwd=ROOT, text=True, timeout=60).strip()
        paths = [line.removeprefix("NOVEL_7ZIP_PATH:") for line in tool_output.splitlines()
                 if line.startswith("NOVEL_7ZIP_PATH:")]
        assert len(paths) == 1, "The builder did not return one archive tool path"
        seven = json.loads(paths[0])
    assert Path(seven).is_file(), "The archive tool executable is missing"
    with tempfile.TemporaryDirectory(prefix="novel-payload-") as temporary:
        extracted = Path(temporary)
        subprocess.run([seven, "x", str(artifact), f"-o{extracted}", "-y"],
                       check=True, stdout=subprocess.DEVNULL)
        inner = list(extracted.rglob("app-64.7z"))
        if inner:
            assert len(inner) == 1, "Ambiguous app payload"
            payload = extracted / "payload"
            subprocess.run([seven, "x", str(inner[0]), f"-o{payload}", "-y"],
                           check=True, stdout=subprocess.DEVNULL)
        else:
            # 7-Zip can find and directly unpack the embedded 7z stream.
            payload = extracted
        actual = files(payload)
nsis_only_helpers = []
# electron-builder adds this helper to win-unpacked for NSIS *after* creating
# the portable ZIP. Accept that documented difference only; all application
# files must still match. Installer verification includes the helper.
if options.kind == "windows" and "resources/elevate.exe" not in actual:
    helper = "resources/elevate.exe"
    if helper in expected:
        with (stage / helper).open("rb") as stream:
            assert stream.read(2) == b"MZ", "Invalid NSIS elevation helper"
        del expected[helper]
        nsis_only_helpers.append(helper)
same(expected, actual)
report = {
    "checked_at": datetime.now(timezone.utc).isoformat(),
    "version": VERSION,
    "kind": options.kind,
    "artifact": artifact.name,
    "artifact_sha256": sha(artifact),
    "artifact_bytes": artifact.stat().st_size,
    "payload_files": len(expected),
    "all_payload_sha256_match_stage": True,
}
if nsis_only_helpers:
    report["nsis_only_stage_helpers_absent_from_portable_zip"] = nsis_only_helpers
if options.kind == "installer":
    with artifact.open("rb") as stream:
        assert stream.read(2) == b"MZ"
        stream.seek(0x3c)
        pe = struct.unpack("<I", stream.read(4))[0]
        stream.seek(pe)
        assert stream.read(4) == b"PE\0\0"
        optional = pe + 24
        stream.seek(optional)
        magic = struct.unpack("<H", stream.read(2))[0]
        assert magic in (0x10b, 0x20b)
        stream.seek(optional + (112 if magic == 0x20b else 96) + 4 * 8)
        signature_offset, signature_size = struct.unpack("<II", stream.read(8))
        report["authenticode_present"] = signature_offset != 0 and signature_size != 0
    report["native_windows_installer_lifecycle"] = "unverified; this check only unpacks the payload"
output = ROOT / "docs/quality" / f"distribution-{options.kind}-{VERSION}.json"
output.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf8")
print(json.dumps(report, ensure_ascii=False))
