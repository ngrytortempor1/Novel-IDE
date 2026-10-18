"""Read every ZIP payload and validate CRCs without writing an extracted copy."""
import hashlib
import json
import pathlib
import sys
import zipfile

rows = []
seen = set()
with zipfile.ZipFile(sys.argv[1]) as archive:
    for entry in archive.infolist():
        if entry.is_dir():
            continue
        name = entry.filename.replace('\\', '/')
        parts = pathlib.PurePosixPath(name)
        if parts.is_absolute() or '..' in parts.parts or ':' in name or name in seen:
            raise ValueError('Unsafe or duplicate ZIP member')
        seen.add(name)
        digest = hashlib.sha256()
        size = 0
        with archive.open(entry) as source:
            while chunk := source.read(1024 * 1024):
                digest.update(chunk)
                size += len(chunk)
        if size != entry.file_size:
            raise ValueError('ZIP member length mismatch')
        rows.append(dict(path=name, bytes=size, sha256=digest.hexdigest()))
print(json.dumps(rows))
