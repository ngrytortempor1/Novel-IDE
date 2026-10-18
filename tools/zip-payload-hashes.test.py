import hashlib,json,pathlib,subprocess,sys,tempfile,warnings,zipfile
passed=[]
def run(file):
 return subprocess.run([sys.executable,'tools/zip-payload-hashes.py',str(file)],capture_output=True,text=True)
with tempfile.TemporaryDirectory(prefix='novel-zip-stream-check-') as directory:
 root=pathlib.Path(directory); data=b'synthetic-payload-0123456789'
 valid=root/'valid.zip'
 with zipfile.ZipFile(valid,'w',compression=zipfile.ZIP_STORED) as archive:archive.writestr('payload.txt',data)
 result=run(valid);assert result.returncode==0,result.stderr
 assert json.loads(result.stdout)==[{'path':'payload.txt','bytes':len(data),'sha256':hashlib.sha256(data).hexdigest()}];passed.append('full member bytes hashed')
 corrupt=root/'corrupt.zip';raw=bytearray(valid.read_bytes());position=raw.index(data);raw[position]^=1;corrupt.write_bytes(raw)
 assert run(corrupt).returncode!=0;passed.append('CRC corruption rejected')
 traversal=root/'traversal.zip'
 with zipfile.ZipFile(traversal,'w') as archive:archive.writestr('../outside.txt',data)
 assert run(traversal).returncode!=0;passed.append('traversal rejected')
 duplicate=root/'duplicate.zip'
 with warnings.catch_warnings():
  warnings.simplefilter('ignore')
  with zipfile.ZipFile(duplicate,'w') as archive:archive.writestr('same.txt',data);archive.writestr('same.txt',data)
 assert run(duplicate).returncode!=0;passed.append('duplicate names rejected')
print(json.dumps({'passed':passed,'result':'4 passed'},ensure_ascii=False))
