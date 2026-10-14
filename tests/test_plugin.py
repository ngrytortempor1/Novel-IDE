import unittest,tempfile,subprocess,time,pathlib,json
ROOT=pathlib.Path(__file__).resolve().parents[1]
HEADER='0061736d01000000';TYPE='0105016000017f';FUNC='03020100';EXPORT='0707010372756e0000'
class SandboxTests(unittest.TestCase):
 def run_module(self,data):
  with tempfile.TemporaryDirectory() as directory:
   file=pathlib.Path(directory)/'plugin.wasm';file.write_bytes(bytes.fromhex(data));start=time.monotonic();r=subprocess.run(['node',str(ROOT/'dist/plugin-host.cjs'),str(file)],capture_output=True,text=True,timeout=4);return r,time.monotonic()-start
 def test_valid_module(self):
  r,_=self.run_module(HEADER+TYPE+FUNC+EXPORT+'0a06010400412a0b');self.assertEqual(r.returncode,0,r.stderr);self.assertEqual(json.loads(r.stdout)['value'],42)
 def test_infinite_loop_self_watchdog(self):
  r,elapsed=self.run_module(HEADER+TYPE+FUNC+EXPORT+'0a0b01090003400c000b41000b');self.assertEqual(r.returncode,2);self.assertLess(elapsed,3)
 def test_unbounded_memory_rejected(self):
  r,_=self.run_module(HEADER+TYPE+FUNC+'0503010001'+EXPORT+'0a06010400412a0b');self.assertNotEqual(r.returncode,0)
 def test_over_64mb_memory_rejected(self):
  r,_=self.run_module(HEADER+TYPE+FUNC+'05050101018108'+EXPORT+'0a06010400412a0b');self.assertNotEqual(r.returncode,0)
 def test_host_file_import_denied(self):
  r,_=self.run_module(HEADER+TYPE+'020c0103656e7604726561640000'+EXPORT);self.assertNotEqual(r.returncode,0)

 def test_unbounded_table_rejected(self):
  r,_=self.run_module(HEADER+TYPE+FUNC+'040401700001'+EXPORT+'0a06010400412a0b');self.assertNotEqual(r.returncode,0)
 def test_manifest_rejects_malformed_contributions(self):
  manifest=json.loads((ROOT/'plugins/novel.timeline/manifest.json').read_text());manifest['commands']='malformed'
  with tempfile.TemporaryDirectory() as d:
   pathlib.Path(d,'manifest.json').write_text(json.dumps(manifest));r=subprocess.run(['node',str(ROOT/'scripts/plugin-sdk.mjs'),d],capture_output=True,text=True,cwd=ROOT);self.assertNotEqual(r.returncode,0)
 def test_sdk_harness(self):
  r=subprocess.run(['node','scripts/plugin-sdk.mjs','plugins/novel.timeline','--test'],capture_output=True,text=True,cwd=ROOT);self.assertEqual(r.returncode,0,r.stderr)

 def test_JSON_ABI_roundtrip(self):
  context={'context':{'content':'　日本語、引用。\n次の行','node_id':'出典'},'settings':{'compact':True}}
  # This outer deadline includes cold Node/process startup on hosted Windows.
  # The production worker watchdog remains 1800 ms and is tested separately.
  r=subprocess.run(['node',str(ROOT/'dist/plugin-host.cjs'),str(ROOT/'plugins/novel.outline/plugin.wasm'),'--input'],input=json.dumps(context),capture_output=True,text=True,timeout=15)
  self.assertEqual(r.returncode,0,r.stderr);self.assertEqual(json.loads(r.stdout)['value'],context)
