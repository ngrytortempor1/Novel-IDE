"""Verify original PNG icon payloads in packaged Windows PE resources."""
import json
from pathlib import Path
import struct
from datetime import datetime, timezone
ROOT = Path(__file__).resolve().parents[1]
VERSION = json.loads((ROOT/'package.json').read_text())['version']

def resources(file):
    data = file.read_bytes()
    pe = struct.unpack_from('<I',data,60)[0]
    assert data[pe:pe+4] == b'PE\0\0'
    sections, optional_size = struct.unpack_from('<H',data,pe+6)[0], struct.unpack_from('<H',data,pe+20)[0]
    optional = pe+24
    magic = struct.unpack_from('<H',data,optional)[0]
    directory = optional + (112 if magic == 0x20b else 96)
    rva = struct.unpack_from('<I',data,directory+16)[0]
    def offset(address):
        for i in range(sections):
            section = optional+optional_size+i*40
            size,virtual,raw_size,raw = struct.unpack_from('<IIII',data,section+8)
            if virtual <= address < virtual+max(size,raw_size): return raw+address-virtual
        raise AssertionError('Unknown resource RVA')
    base=offset(rva)
    found={}
    def walk(relative, keys=()):
        assert len(keys) <= 3
        start=base+relative
        named,ids=struct.unpack_from('<HH',data,start+12)
        for i in range(named+ids):
            name,target=struct.unpack_from('<II',data,start+16+8*i)
            if target & 0x80000000: walk(target & 0x7fffffff,keys+(name,))
            else:
                address,size=struct.unpack_from('<II',data,base+target)
                pos=offset(address)
                assert pos+size<=len(data)
                found[keys+(name,)]=data[pos:pos+size]
    walk(0)
    return found

ico=(ROOT/'build/icon.ico').read_bytes()
count=struct.unpack_from('<H',ico,4)[0]
icons=[]
for i in range(count):
    size,position=struct.unpack_from('<II',ico,6+16*i+8)
    payload=ico[position:position+size]
    assert payload.startswith(b'\x89PNG\r\n\x1a\n')
    icons.append(payload)
checks={}
for file in [ROOT/'release/win-unpacked/Novel IDE.exe',ROOT/f'release/Novel-IDE-{VERSION}-windows-x64-Setup.exe']:
    actual=resources(file)
    payloads=[v for keys,v in actual.items() if keys[0]==3]
    assert all(icon in payloads for icon in icons), f'Icon mismatch: {file}'
    assert any(keys[0]==14 for keys in actual), f'Group icon absent: {file}'
    checks[file.name]={'original_png_sizes_match':count,'group_icon_present':True}
report={'checked_at':datetime.now(timezone.utc).isoformat(),'version':VERSION,'checks':checks}
(ROOT/f'docs/quality/icons-{VERSION}.json').write_text(json.dumps(report,indent=2)+'\n')
print(json.dumps(report,indent=2))
