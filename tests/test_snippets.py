import json
import tempfile
import pathlib
import unittest
from test_core import RPC


class SnippetTests(unittest.TestCase):
 def setUp(self):
  self.tmp=tempfile.TemporaryDirectory();self.rpc=RPC(self.tmp.name)
  self.pid=self.rpc.call('project.create',{'name':'定型文の作品'})['id']
  self.params={'project_id':self.pid}
 def tearDown(self):self.rpc.close();self.tmp.cleanup()
 def test_revision_roundtrip_legacy_arrays_and_permissions(self):
  data={'配列形式':{'prefix':['line','talk'],'body':['「${1:台詞}」','${0}'],'description':'日本語の説明','favorite':True,'custom':{'tag':'保持'}}}
  self.rpc.call('snippets.set',{**self.params,'data':data})
  old=self.rpc.call('snippets.read',self.params)
  self.assertEqual(old['data'],data);self.assertEqual(len(old['revision']),64)
  data['追加']={'prefix':'more','body':'続き'}
  new=self.rpc.call('snippets.write',{**self.params,'revision':old['revision'],'data':data})
  self.assertNotEqual(old['revision'],new['revision'])
  with self.assertRaisesRegex(RuntimeError,'CONFLICT'):self.rpc.call('snippets.write',{**self.params,'revision':old['revision'],'data':{}})
  for actor in ['pi','plugin']:
   for method in ['snippets.read','snippets.write','snippets.set']:
    with self.assertRaises(RuntimeError):self.rpc.call(method,{**self.params,'data':{}},actor=actor)
  self.rpc.close();self.rpc.start()
  self.assertEqual(self.rpc.call('snippets.get',self.params),data)
 def test_invalid_shape_and_budgets_preserve_stored_definitions(self):
  original=self.rpc.call('snippets.get',self.params)
  bad=[[],{'constructor':{'prefix':'x','body':'x'}},{'a':{'prefix':[],'body':'x'}},{'a':{'prefix':['x',1],'body':'x'}},{'a':{'prefix':'x','body':[1]}},{'a':{'prefix':'x','body':'x','favorite':'yes'}},{'😀'*65:{'prefix':'x','body':'x'}},{'a':{'prefix':'x','body':'文'*10667}},{str(i):{'prefix':'x','body':'x'} for i in range(257)},{'a':{'prefix':'x','body':'x','metadata':'x'*1_000_000}}]
  for value in bad:
   with self.subTest(value_type=type(value).__name__):
    with self.assertRaisesRegex(RuntimeError,'SCHEMA|LIMIT'):self.rpc.call('snippets.set',{**self.params,'data':value})
    self.assertEqual(self.rpc.call('snippets.get',self.params),original)
 def test_external_oversize_or_malformed_file_does_not_crash_core(self):
  p=pathlib.Path(self.tmp.name)/'projects'/self.pid/'snippets/user.json'
  old=p.read_bytes()
  try:
   for text in ['x'*1_000_001,'{ broken json']:
    p.write_text(text,encoding='utf8')
    with self.assertRaisesRegex(RuntimeError,'LIMIT|SCHEMA'):self.rpc.call('snippets.read',self.params)
    self.assertEqual(self.rpc.call('ping')['api_version'],'1.0.0')
  finally:p.write_bytes(old)
