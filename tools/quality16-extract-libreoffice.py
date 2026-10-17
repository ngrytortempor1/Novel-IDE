"""Extract the verified optional test converter without installing an MSI."""
import ctypes
import hashlib
import json
import pathlib
import shutil
import subprocess

root = pathlib.Path(__file__).resolve().parents[1]
cache = root / '.tool-cache/quality16-libreoffice'
installer = cache / 'LibreOffice.msi'
expected = 'c6298b10cfa1748bcbedad94c62ce771e240e5021bfd6d7a967cd571b04b5312'
assert hashlib.sha256(installer.read_bytes()).hexdigest() == expected
msi = ctypes.WinDLL('msi')
handle = ctypes.c_uint
msi.MsiOpenDatabaseW.argtypes = [ctypes.c_wchar_p, ctypes.c_wchar_p, ctypes.POINTER(handle)]
msi.MsiDatabaseOpenViewW.argtypes = [handle, ctypes.c_wchar_p, ctypes.POINTER(handle)]
msi.MsiViewExecute.argtypes = [handle, handle]
msi.MsiViewFetch.argtypes = [handle, ctypes.POINTER(handle)]
msi.MsiRecordGetStringW.argtypes = [handle, ctypes.c_uint, ctypes.c_wchar_p, ctypes.POINTER(ctypes.c_uint)]
database = handle()
assert msi.MsiOpenDatabaseW(str(installer), None, ctypes.byref(database)) == 0

def rows(query, columns):
    view = handle()
    assert msi.MsiDatabaseOpenViewW(database, query, ctypes.byref(view)) == 0
    assert msi.MsiViewExecute(view, 0) == 0
    result = []
    while True:
        record = handle()
        status = msi.MsiViewFetch(view, ctypes.byref(record))
        if status == 259:
            break
        assert status == 0, status
        values = []
        for field in range(1, columns + 1):
            buffer = ctypes.create_unicode_buffer(32768)
            size = ctypes.c_uint(len(buffer))
            assert msi.MsiRecordGetStringW(record, field, buffer, ctypes.byref(size)) == 0
            values.append(buffer.value)
        result.append(values)
        msi.MsiCloseHandle(record)
    msi.MsiCloseHandle(view)
    return result

directories = {key: (parent, name) for key, parent, name in rows('SELECT `Directory`, `Directory_Parent`, `DefaultDir` FROM `Directory`', 3)}
components = dict(rows('SELECT `Component`, `Directory_` FROM `Component`', 2))
files = rows('SELECT `File`, `Component_`, `FileName` FROM `File`', 3)
msi.MsiCloseHandle(database)
flat = cache / 'cab-files'
subprocess.run([str(root / 'node_modules/electron-winstaller/vendor/7z-x64.exe'), 'x', '-y', '-o' + str(flat), str(installer)], check=True, stdout=subprocess.DEVNULL)
destination = cache / 'extracted'

def folder(key):
    parent, name = directories[key]
    if not parent or key in ('TARGETDIR', 'ProgramFilesFolder', 'ProgramFiles64Folder'):
        return pathlib.Path()
    part = name.split(':')[0].split('|')[-1]
    return folder(parent) / ('' if part == '.' else part)

count = 0
for key, component, name in files:
    target = destination / folder(components[component]) / name.split('|')[-1]
    assert target.resolve().is_relative_to(destination.resolve())
    target.parent.mkdir(parents=True, exist_ok=True)
    assert (flat / key).resolve().is_relative_to(flat.resolve())
    shutil.move(str(flat / key), str(target))
    count += 1
executables = list(destination.rglob('soffice.com'))
assert len(executables) == 1, executables
report = dict(source='https://download.documentfoundation.org/libreoffice/stable/26.8.1/win/x86_64/LibreOffice_26.8.1_Win_x86-64.msi', sha256=expected, verified=True, system_install=False, extracted_files=count, executable=str(executables[0].relative_to(root)))
(root / 'docs/quality/v1.6.0/libreoffice-provenance.json').write_text(json.dumps(report, indent=2) + '\n', encoding='utf8')
print(json.dumps(report))
