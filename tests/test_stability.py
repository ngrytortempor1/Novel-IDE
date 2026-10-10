import pathlib, tempfile, unittest, os, time
import test_core as fixture

class StabilityTests(unittest.TestCase):
 setUp=fixture.CoreTests.setUp
 tearDown=fixture.CoreTests.tearDown
 node=fixture.CoreTests.node
 read=fixture.CoreTests.read
 wait_job=fixture.CoreTests.wait_job

 def test_revision_check_returns_only_hash_and_rejects_oversized_external_file(self):
  node=self.node(content='日本語𠮷とCRLF。\r\n次の行。')
  args=dict(project_id=self.pid,node_id=node['id'])
  check=self.rpc.call('document.check',args)
  self.assertEqual(check,{'revision':self.read(node)['revision']})
  file=self.project/node['path'];file.write_text('外部の更新。',encoding='utf8')
  self.assertEqual(self.rpc.call('document.check',args)['revision'],self.read(node)['revision'])
  with file.open('wb') as stream:stream.truncate(20_000_001)
  for method in ['document.check','document.read']:
   with self.assertRaisesRegex(RuntimeError,'LIMIT:'):self.rpc.call(method,args)

 def test_pending_proposal_count_rejects_new_without_dropping_existing(self):
  node=self.node(content='承認前は変わらない本文。')
  self.rpc.call('ai.grant',dict(project_id=self.pid,node_ids=[node['id']]))
  args=dict(project_id=self.pid,node_id=node['id'],base_revision=self.read(node)['revision'],after='提案された本文。',reason='校正')
  ids=[self.rpc.call('ai.propose',args,actor='pi')['id'] for _ in range(32)]
  with self.assertRaisesRegex(RuntimeError,'LIMIT:'):self.rpc.call('ai.propose',args,actor='pi')
  self.assertEqual({p['id'] for p in self.rpc.call('ai.proposals')},set(ids))
  self.assertEqual(self.read(node)['content'],'承認前は変わらない本文。')
  self.rpc.call('ai.reject',{'proposal_id':ids[0]})
  self.rpc.call('ai.propose',args,actor='pi')
  self.assertEqual(len(self.rpc.call('ai.proposals')),32)

 def test_pending_proposal_byte_budget_and_release(self):
  node=self.node(content='あ'*4_000_000)
  self.rpc.call('ai.grant',dict(project_id=self.pid,node_ids=[node['id']]))
  args=dict(project_id=self.pid,node_id=node['id'],base_revision=self.read(node)['revision'],after='い'*4_000_000)
  first=self.rpc.call('ai.propose',args,actor='pi')['id']
  self.rpc.call('ai.propose',args,actor='pi')
  with self.assertRaisesRegex(RuntimeError,'LIMIT:'):self.rpc.call('ai.propose',args,actor='pi')
  self.rpc.call('ai.reject',{'proposal_id':first})
  self.rpc.call('ai.propose',args,actor='pi')
  self.assertEqual(self.read(node)['content'],'あ'*4_000_000)

 def test_io_error_has_stable_code_and_preserves_last_saved_file(self):
  node=self.node(content='保存済み。');args=dict(project_id=self.pid,node_id=node['id'])
  revision=self.read(node)['revision'];file=self.project/node['path'];backup=file.with_suffix('.backup')
  file.rename(backup);file.mkdir()
  try:
   with self.assertRaisesRegex(RuntimeError,'^IO:'):self.rpc.call('document.write',{**args,'revision':revision,'content':'未保存分。'})
   self.assertEqual(self.rpc.call('diagnostics.list')[-1]['code'],'IO')
   self.assertEqual(backup.read_text(encoding='utf8'),'保存済み。')
  finally:file.rmdir();backup.rename(file)
  self.assertEqual(self.read(node)['content'],'保存済み。')

 def test_converter_flood_is_stopped_and_parallelism_bounded(self):
  if os.name=='nt' or fixture.WINE:self.skipTest('Windows converter fixture covered by native Job Object suite')
  self.rpc.close()
  tools=pathlib.Path(self.tmp.name)/'tools';(tools/'bin').mkdir(parents=True)
  engine=tools/'bin/pandoc';engine.write_text('#!/usr/bin/env python3\nimport sys,time\nif "block" in sys.argv[0]:time.sleep(120)\nelse:\n while True:sys.stdout.buffer.write(b"x"*65536)\n',encoding='utf8');engine.chmod(0o755)
  self.rpc=fixture.RPC(self.tmp.name,tools)
  node=self.node(content='変換失敗でも保存版を保持。');before=self.read(node)['revision']
  started=time.monotonic();job=self.wait_job(self.rpc.call('export.submit',dict(project_id=self.pid,format='pdf',preset={}))['job_id'])
  self.assertLess(time.monotonic()-started,15)
  self.assertEqual(job['state'],'failed');self.assertTrue(any('LIMIT:' in d for d in job['diagnostics']))
  self.assertEqual(self.read(node)['revision'],before)
  engine.write_text('#!/usr/bin/env python3\nimport time\ntime.sleep(120)\n',encoding='utf8')
  jobs=[self.rpc.call('export.submit',dict(project_id=self.pid,format='pdf',preset={'output_name':f'blocked{i}'}))['job_id'] for i in range(4)]
  try:
   with self.assertRaisesRegex(RuntimeError,'BUSY:'):self.rpc.call('export.submit',dict(project_id=self.pid,format='pdf',preset={'output_name':'blocked5'}))
  finally:
   for job in jobs:self.rpc.call('export.cancel',{'job_id':job})
   for job in jobs:self.assertEqual(self.wait_job(job)['state'],'cancelled')
