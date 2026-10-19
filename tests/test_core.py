import unittest, tempfile, subprocess, json, pathlib, os, time, zipfile, io, hashlib, statistics, xml.etree.ElementTree as ET
ROOT=pathlib.Path(__file__).resolve().parents[1]
CORE=pathlib.Path(os.environ.get("NOVEL_TEST_CORE",ROOT/"target/release"/("novel-core.exe" if os.name=="nt" else "novel-core")))
TOOLS=pathlib.Path(os.environ.get("NOVEL_TEST_TOOLS",ROOT/("resources/platforms/win32-x64" if os.name=="nt" else "resources")))
WINE=os.environ.get("NOVEL_TEST_WINE")
def wire_path(p):return "Z:"+str(pathlib.Path(p).resolve()).replace("/","\\") if WINE else str(p)
def host_path(p):return pathlib.Path(str(p).removeprefix("\\\\?\\").removeprefix("Z:").replace("\\","/")) if WINE else pathlib.Path(p)
class RPC:
 def __init__(self,root,tools=TOOLS):
  self.root=pathlib.Path(root);self.tools=tools;self.env={**os.environ,'NOVEL_RPC_TOKEN':'test-token'};self.start()
 def start(self):self.p=subprocess.Popen(([WINE] if WINE else [])+[str(CORE),wire_path(self.root),wire_path(self.tools)],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,text=True,encoding='utf8',env=self.env)
 def call(self,method,params=None,actor='ui',token='test-token',version='1.0'):
  params=dict(params or {})
  if 'file_path' in params:params['file_path']=wire_path(params['file_path'])
  self.p.stdin.write(json.dumps(dict(id='test',method=method,params=params or {},actor=actor,token=token,api_version=version),ensure_ascii=False)+'\n');self.p.stdin.flush();line=self.p.stdout.readline()
  if not line:raise RuntimeError('Core exited')
  r=json.loads(line)
  if 'error' in r:raise RuntimeError(r['error']['message'])
  result=r['result']
  def local(v):
   if isinstance(v,dict):return {k:local(x) for k,x in v.items()}
   if isinstance(v,list):return [local(x) for x in v]
   if WINE and isinstance(v,str) and (v.startswith('Z:') or v.startswith('\\\\?\\Z:')):return str(host_path(v))
   return v
  return local(result)
 def close(self):
  if self.p.poll() is None:self.p.terminate();self.p.wait()
  self.p.stdin.close();self.p.stdout.close()
class CoreTests(unittest.TestCase):
 def setUp(self):
  self.tmp=tempfile.TemporaryDirectory();self.rpc=RPC(self.tmp.name);self.pid=self.rpc.call('project.create',{'name':'日本語小説'})['id'];self.project=pathlib.Path(self.tmp.name)/'projects'/self.pid
 def tearDown(self):self.rpc.close();self.tmp.cleanup()
 def node(self,title='第一章',kind='scene',parent='',content=''):
  return self.rpc.call('node.create',dict(project_id=self.pid,title=title,kind=kind,parent=parent,content=content))
 def read(self,n):return self.rpc.call('document.read',dict(project_id=self.pid,node_id=n['id']))
 def write(self,n,c,revision=None):return self.rpc.call('document.write',dict(project_id=self.pid,node_id=n['id'],content=c,revision=revision or self.read(n)['revision']))
 def wait_job(self,jid):
  # Converter correctness checks have a 60s wall-clock budget. The production
  # engine watchdog remains 120s; UI/search performance is measured separately.
  deadline=time.monotonic()+60
  while time.monotonic()<deadline:
   j=self.rpc.call('export.status',{'job_id':jid})
   if j['state'] not in ['queued','running']:return j
   time.sleep(.05)
  self.fail('export timeout: '+json.dumps(j,ensure_ascii=False))
 def export(self,fmt='pdf',ids=None,preset=None):
  p=dict(project_id=self.pid,format=fmt,preset=preset or dict(paper='a4',margin_mm=25,font_size=11,chapter_break=True,page_numbers=True),node_ids=ids or [])
  return self.wait_job(self.rpc.call('export.submit',p)['job_id'])
 def test_runtime_memory_release_preserves_manuscript_and_disk_export_history(self):
  n=self.node(content='解放しない正本。')
  job=self.export('html',[n['id']]);self.assertEqual(job['state'],'succeeded')
  result=self.rpc.call('runtime.release_memory');self.assertGreaterEqual(result['released_records'],1)
  self.assertEqual(self.read(n)['content'],'解放しない正本。')
  records=self.rpc.call('export.list',{'project_id':self.pid});self.assertTrue(any(r['id']==job['id'] for r in records))
  self.rpc.call('ai.grant',{'project_id':self.pid,'node_ids':[n['id']]})
  with self.assertRaisesRegex(RuntimeError,'PERMISSION'):self.rpc.call('runtime.release_memory',{'project_id':self.pid},actor='pi')
 def test_AT01_reopen_three_chapters_five_scenes(self):
  chapters=[self.node(f'第{i}章','chapter') for i in range(1,4)]
  scenes=[self.node(f'場面{i}','scene',chapters[i%3]['id']) for i in range(5)]
  text='　「まだ、ここにいるの？」\r\n彼女は言った。――長い沈黙……。\r\n\r\n　éとé、ABC123。'
  for s in scenes:self.write(s,text)
  structure=self.rpc.call('project.structure',{'project_id':self.pid});self.rpc.close();self.rpc.start()
  self.assertEqual(structure,self.rpc.call('project.structure',{'project_id':self.pid}))
  for s in scenes:self.assertEqual(self.read(s)['content'],text)
 def test_external_conflict_preserves_both(self):
  n=self.node(content='旧版');revision=self.read(n)['revision'];(self.project/n['path']).write_text('外部の編集',encoding='utf8')
  with self.assertRaisesRegex(RuntimeError,'CONFLICT'):self.write(n,'未保存の本文',revision)
  self.assertEqual(self.read(n)['content'],'外部の編集')
 def test_history_restore(self):
  n=self.node(content='最初');self.write(n,'変更');files=self.rpc.call('history.list',dict(project_id=self.pid,node_id=n['id']));old=next(f for f in files if self.rpc.call('history.read',dict(project_id=self.pid,node_id=n['id'],snapshot=f))['content']=='最初');self.rpc.call('history.restore',dict(project_id=self.pid,node_id=n['id'],snapshot=old,revision=self.read(n)['revision']));self.assertEqual(self.read(n)['content'],'最初')
 def test_utf8_atomic_no_temp_files(self):
  n=self.node();self.write(n,'日本語'*50000);self.assertEqual(self.read(n)['content'],'日本語'*50000);self.assertFalse(list(self.project.rglob('*.tmp')))
 def test_forced_exit_keeps_saved_version(self):
  n=self.node();self.write(n,'保存成功済みの本文');self.rpc.p.kill();self.rpc.p.wait();self.rpc.close();self.rpc.start();self.assertEqual(self.read(n)['content'],'保存成功済みの本文')
 def test_paths_traversal_and_symlinks(self):
  n=self.node();s=json.loads((self.project/'.novel/structure.json').read_text());s['nodes'][0]['path']='../../../etc/passwd';(self.project/'.novel/structure.json').write_text(json.dumps(s))
  with self.assertRaisesRegex(RuntimeError,'PATH'):self.read(n)
  if WINE:self.skipTest('Wine maps host symlinks as files; native junction check is separate')
  s['nodes'][0]['path']='manuscript/link.md';(self.project/'.novel/structure.json').write_text(json.dumps(s));
  try:(self.project/'manuscript/link.md').symlink_to(self.project/'project.toml')
  except OSError:self.skipTest('Symlink privilege unavailable; traversal rejection checked')
  with self.assertRaisesRegex(RuntimeError,'PATH'):self.read(n)
 def test_ipc_auth_version_and_actor(self):
  for kwargs,error in [(dict(token='bad'),'AUTH'),(dict(version='2'),'VERSION'),(dict(actor='unknown'),'PERMISSION')]:
   with self.assertRaisesRegex(RuntimeError,error):self.rpc.call('workspace.list',**kwargs)
 def test_AI_unapproved_write_denied_and_stale_proposal(self):
  n=self.node(content='元の本文');other=self.node(content='機密')
  with self.assertRaisesRegex(RuntimeError,'PERMISSION'):self.rpc.call('document.read',dict(project_id=self.pid,node_id=n['id']),actor='pi')
  self.rpc.call('ai.grant',dict(project_id=self.pid,node_ids=[n['id']]))
  with self.assertRaisesRegex(RuntimeError,'PERMISSION'):self.rpc.call('document.read',dict(project_id=self.pid,node_id=other['id']),actor='pi')
  with self.assertRaisesRegex(RuntimeError,'PERMISSION'):self.rpc.call('document.write',dict(project_id=self.pid,node_id=n['id'],content='攻撃'),actor='pi')
  prop=self.rpc.call('ai.propose',dict(project_id=self.pid,node_id=n['id'],base_revision=self.read(n)['revision'],after='提案',reason='校正'),actor='pi');self.assertEqual(self.read(n)['content'],'元の本文')
  with self.assertRaisesRegex(RuntimeError,'APPROVAL'):self.rpc.call('ai.apply',dict(proposal_id=prop['id'],approved=False))
  self.write(n,'新しい本文')
  with self.assertRaisesRegex(RuntimeError,'CONFLICT'):self.rpc.call('ai.apply',dict(proposal_id=prop['id'],approved=True,proposal_digest=prop['digest'],base_revision=prop['revision']))
 def test_AI_apply_snapshot_revoke(self):
  n=self.node(content='元の本文');self.rpc.call('ai.grant',dict(project_id=self.pid,node_ids=[n['id']]))
  prop=self.rpc.call('ai.propose',dict(project_id=self.pid,node_id=n['id'],base_revision=self.read(n)['revision'],after='承認された修正',reason='校正'),actor='pi');self.rpc.call('ai.apply',dict(proposal_id=prop['id'],approved=True,proposal_digest=prop['digest'],base_revision=prop['revision']));self.assertEqual(self.read(n)['content'],'承認された修正');self.rpc.call('ai.revoke')
  with self.assertRaisesRegex(RuntimeError,'PERMISSION'):self.rpc.call('document.read',dict(project_id=self.pid,node_id=n['id']),actor='pi')
 def test_plugin_api_capabilities_scope(self):
  m=json.loads((ROOT/'plugins/novel.timeline/manifest.json').read_text());m['api_version']='2.0.0'
  with self.assertRaisesRegex(RuntimeError,'VERSION'):self.rpc.call('plugin.install',{'manifest':m})
  m['api_version']='1.0.0';self.rpc.call('plugin.install',{'manifest':m});n=self.node(content='秘密')
  with self.assertRaisesRegex(RuntimeError,'PERMISSION'):self.rpc.call('plugin.call',dict(plugin_id=m['plugin_id'],method='document.read',args=dict(project_id=self.pid,node_id=n['id']),approved_nodes=[n['id']]))
  m['capabilities']=['workspace.read'];self.rpc.call('plugin.install',{'manifest':m})
  with self.assertRaisesRegex(RuntimeError,'PERMISSION'):self.rpc.call('plugin.call',dict(plugin_id=m['plugin_id'],method='document.read',args=dict(project_id=self.pid,node_id=n['id']),approved_nodes=[]))
  with self.assertRaisesRegex(RuntimeError,'PERMISSION'):self.rpc.call('plugin.call',dict(plugin_id=m['plugin_id'],method='document.read',args=dict(project_id=self.pid,node_id=n['id']),approved_nodes=[n['id']]))
  self.rpc.call('plugin.install',{'manifest':m,'grant':dict(project_id=self.pid,node_ids=[n['id']])})
  self.assertEqual(self.rpc.call('plugin.call',dict(plugin_id=m['plugin_id'],method='document.read',args=dict(project_id=self.pid,node_id=n['id'])))['content'],'秘密')
 def test_plugin_uninstall_revokes_access_preserves_text_and_allows_reinstall(self):
  n=self.node(content='Plugin削除でも保持する原稿。𠮷・é。')
  manifest=json.loads((ROOT/'plugins/novel.timeline/manifest.json').read_text());manifest['capabilities']=['workspace.read']
  grant=dict(project_id=self.pid,node_ids=[n['id']]);request=dict(plugin_id=manifest['plugin_id'],method='document.read',args=dict(project_id=self.pid,node_id=n['id']))
  self.rpc.call('plugin.install',dict(manifest=manifest,grant=grant));self.assertEqual(self.rpc.call('plugin.call',request)['content'],self.read(n)['content'])
  self.rpc.call('plugin.uninstall',{'plugin_id':manifest['plugin_id']})
  with self.assertRaisesRegex(RuntimeError,'PERMISSION'):self.rpc.call('plugin.call',request)
  self.assertEqual(self.read(n)['content'],'Plugin削除でも保持する原稿。𠮷・é。')
  self.rpc.call('plugin.install',dict(manifest=manifest,grant=grant));self.assertEqual(self.rpc.call('plugin.call',request)['content'],self.read(n)['content'])
 def test_backup_restore_other_workspace(self):
  n=self.node(content='移行する日本語原稿');self.write(n,'移行する日本語原稿・履歴');(self.project/'assets/資料.txt').write_text('資料');backup=self.rpc.call('backup.create');data=pathlib.Path(backup['path']).read_bytes()
  with tempfile.TemporaryDirectory() as dest:
   other=RPC(dest)
   try:
    other.call('backup.restore',{'bytes':list(data)});self.assertEqual(other.call('document.read',dict(project_id=self.pid,node_id=n['id']))['content'],'移行する日本語原稿・履歴');self.assertEqual((pathlib.Path(dest)/'projects'/self.pid/'assets/資料.txt').read_text(),'資料')
   finally:other.close()
 def test_malicious_zip_rejected(self):
  data=io.BytesIO()
  with zipfile.ZipFile(data,'w') as z:z.writestr('../escaped.md','attack')
  with self.assertRaisesRegex(RuntimeError,'PATH'):self.rpc.call('backup.restore',{'bytes':list(data.getvalue())})
 def test_backup_rejects_case_collisions_and_windows_device_names(self):
  for names in [['assets/file.txt','assets/FILE.txt'],['assets/NUL.txt']]:
   buffer=io.BytesIO()
   with zipfile.ZipFile(buffer,'w') as archive:
    for name in names:archive.writestr(name,'移行する本文')
   with self.assertRaisesRegex(RuntimeError,'PATH'):self.rpc.call('backup.restore',{'bytes':list(buffer.getvalue())})
 def test_unknown_schema_rejected(self):
  f=self.project/'project.toml';f.write_text(f.read_text().replace('schema_version = 1','schema_version = 2'))
  with self.assertRaisesRegex(RuntimeError,'VERSION'):self.rpc.call('project.structure',{'project_id':self.pid})
 def test_reorder_delete_structure_restore_ids(self):
  a=self.node('第一章','chapter');b=self.node('第二章','chapter');s=self.node('場面','scene',a['id'],f'[参照](novel:{b["id"]})');self.rpc.call('node.update',dict(project_id=self.pid,node_id=b['id'],order=0));self.assertEqual(self.read(s)['node']['id'],s['id']);self.rpc.call('node.delete',dict(project_id=self.pid,node_id=a['id']));self.assertTrue((self.project/s['path']).exists());files=self.rpc.call('history.list',dict(project_id=self.pid,node_id='structure'));self.rpc.call('history.restore',dict(project_id=self.pid,node_id='structure',snapshot=files[0]));self.assertEqual(self.read(s)['node']['parent'],a['id'])
 def test_cycle_rejected(self):
  a=self.node('部','part');b=self.node('章','chapter',a['id'])
  with self.assertRaisesRegex(RuntimeError,'SCHEMA'):self.rpc.call('node.update',dict(project_id=self.pid,node_id=a['id'],parent=b['id']))
 def test_search_multiple_projects_and_line(self):
  n=self.node(content='冒頭\n特別な単語\n結末');p2=self.rpc.call('project.create',{'name':'別の作品'})['id'];self.rpc.call('node.create',dict(project_id=p2,title='他作品',kind='scene',content='特別な単語'));hits=self.rpc.call('search',{'query':'特別な単語'});self.assertEqual(len(hits),2);self.assertEqual(next(h for h in hits if h['node_id']==n['id'])['line'],2)
 def test_snippets_presets_roundtrip(self):
  data={'会話':{'prefix':'talk','body':'「${1:台詞}」\n${0}'}};self.rpc.call('snippets.set',dict(project_id=self.pid,data=data));self.assertEqual(self.rpc.call('snippets.get',{'project_id':self.pid}),data)
  preset=dict(id='test',name='A5投稿',paper='a5',margin_mm=18);self.rpc.call('presets.set',dict(project_id=self.pid,data=preset));self.assertIn(preset,self.rpc.call('presets.get',{'project_id':self.pid}))
 def test_DOCX_PDF_golden_reordered(self):
  a=self.node('第一章','chapter');b=self.node('第二章','chapter');c='　「まだ、ここにいるの？」\n彼女は言った。――長い沈黙……。\n\n　全角空白の字下げ、ABC123。\n\n---\n\n場面が変わる。\n次の行。\n\n## 小見出し\n\n脚注[^1]\n\n[^1]: 日本語の脚注。'
  s=self.node('場面一','scene',a['id'],c);self.node('場面二','scene',b['id'],'第二章の本文');self.rpc.call('node.update',dict(project_id=self.pid,node_id=b['id'],order=0));before=self.read(s)['revision']
  for fmt in ['docx','pdf']:
   j=self.export(fmt);self.assertEqual(j['state'],'succeeded',j['diagnostics']);file=pathlib.Path(j['artifacts'][0]);self.assertTrue(file.is_file())
   if fmt=='docx':
    with zipfile.ZipFile(file) as z:
     xml=z.read('word/document.xml').decode();text=''.join(ET.fromstring(xml).itertext());self.assertLess(text.index('第二章'),text.index('第一章'));self.assertIn('まだ、ここにいるの？',text);self.assertIn('Heading1',xml);self.assertIn('w:br',xml);self.assertIn('footnoteReference',xml);self.assertIn('11906',xml)
     settings=ET.fromstring(z.read('word/settings.xml'));ns={'w':'http://schemas.openxmlformats.org/wordprocessingml/2006/main'};mode=settings.find('.//w:compatSetting[@w:name="compatibilityMode"]',ns);self.assertIsNotNone(mode);self.assertEqual(mode.attrib['{'+ns['w']+'}val'],'15')
   else:
    import fitz
    with fitz.open(file) as pdf:
     text=''.join(p.get_text() for p in pdf);self.assertIn('まだ、ここにいるの？',text);self.assertLess(text.index('第二章'),text.index('第一章'));self.assertGreaterEqual(len(pdf),2);self.assertAlmostEqual(pdf[0].rect.width,595.28,places=1)
  self.assertEqual(self.read(s)['revision'],before)
 def test_export_scope_preset_and_markdown(self):
  a=self.node('第一章','chapter');s=self.node('一','scene',a['id'],'一章だけ出力');self.node('二','scene',content='含めない本文');j=self.export('md',[a['id']]);self.assertEqual(j['state'],'succeeded');text=pathlib.Path(j['artifacts'][0]).read_text();self.assertIn('一章だけ出力',text);self.assertNotIn('含めない本文',text)
  j=self.export('pdf',[s['id']],dict(paper='a5',margin_mm=18,font_size=12));self.assertEqual(j['state'],'succeeded',j['diagnostics']);import fitz
  with fitz.open(j['artifacts'][0]) as p:self.assertAlmostEqual(p[0].rect.width,419.53,places=1)
 def test_missing_image_font_fail_no_manuscript_change(self):
  n=self.node(content='![壊れた画像](../assets/no.png)');rev=self.read(n)['revision'];j=self.export('pdf');self.assertEqual(j['state'],'failed');self.assertEqual(self.read(n)['revision'],rev)
  self.write(n,'本文');j=self.export('pdf',preset=dict(font='Absolutely Missing Font'));self.assertEqual(j['state'],'failed');self.assertTrue(any('FONT' in d for d in j['diagnostics']))
 def test_export_cancel_source_unchanged(self):
  n=self.node(content='長い日本語の原稿。\n'*10000);rev=self.read(n)['revision'];jid=self.rpc.call('export.submit',dict(project_id=self.pid,format='pdf',preset={}))['job_id'];self.rpc.call('export.cancel',{'job_id':jid});self.assertEqual(self.wait_job(jid)['state'],'cancelled');self.assertEqual(self.read(n)['revision'],rev)
 def test_reference_docx_custom_style(self):
  self.node(content='参考スタイルの本文');ref=ROOT/'templates/export/reference.docx'
  dest=self.project/'assets/reference.docx'
  with zipfile.ZipFile(ref) as z,zipfile.ZipFile(dest,'w') as out:
   for entry in z.infolist():
    b=z.read(entry.filename)
    if entry.filename=='word/styles.xml':b=b.replace(b'</w:styles>',b'<w:style w:type="paragraph" w:styleId="SubmissionStyle"><w:name w:val="Novel Submission"/></w:style></w:styles>')
    if entry.filename=='word/settings.xml':b=b.replace(b'</w:settings>',b'<w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="14"/></w:compat></w:settings>')
    out.writestr(entry,b)
  j=self.export('docx',preset=dict(reference_doc='assets/reference.docx',paper='a5',margin_mm=18,page_numbers=True));self.assertEqual(j['state'],'succeeded',j['diagnostics'])
  with zipfile.ZipFile(j['artifacts'][0]) as z:self.assertIn(b'Novel Submission',z.read('word/styles.xml'));self.assertIn(b'PAGE',z.read('word/novel-footer.xml'));ET.fromstring(z.read('word/document.xml'));self.assertIn(b'w:val="14"',z.read('word/settings.xml'));self.assertNotIn(b'w:val="15"',z.read('word/settings.xml'))
 def test_pdf_template_and_image_relative_japanese_path(self):
  import fitz
  pix=fitz.Pixmap(fitz.csRGB,fitz.IRect(0,0,24,24),False);pix.clear_with(200);pix.save(str(self.project/'assets/参考画像.png'))
  self.node(content='画像と内部リンク。\n\n![参考](../assets/参考画像.png)')
  (self.project/'assets/template.typ').write_text('#set text(font: "Noto Serif CJK JP", lang:"ja", size:12pt)\n#set page(paper:"a5",margin:18mm)\n',encoding='utf8')
  for fmt in ['docx','pdf']:
   j=self.export(fmt,preset=dict(pdf_template='assets/template.typ'));self.assertEqual(j['state'],'succeeded',j['diagnostics'])
   if fmt=='pdf':
    with fitz.open(j['artifacts'][0]) as pdf:self.assertEqual(len(pdf[0].get_images()),1);self.assertIn('画像と内部リンク',pdf[0].get_text())
 def test_range_non_bmp_and_preset_target(self):
  n=self.node(content='前😀\n選択した日本語\n後');d=self.read(n);p=dict(project_id=self.pid,format='md',preset=dict(output_name='提出原稿'),range=dict(node_id=n['id'],revision=d['revision'],start=3,end=10));j=self.wait_job(self.rpc.call('export.submit',p)['job_id']);self.assertEqual(j['state'],'succeeded',j['diagnostics']);self.assertTrue(j['artifacts'][0].endswith('提出原稿.md'));self.assertIn('選択した日本語',pathlib.Path(j['artifacts'][0]).read_text());self.assertNotIn('前😀',pathlib.Path(j['artifacts'][0]).read_text())
 def test_malformed_metadata_no_core_crash(self):
  f=self.project/'.novel/structure.json';f.write_text('{"schema_version":1,"nodes":{}}')
  with self.assertRaisesRegex(RuntimeError,'SCHEMA'):self.rpc.call('project.structure',{'project_id':self.pid})
  self.assertEqual(self.rpc.call('ping')['api_version'],'1.0.0')
 def test_export_records_after_restart(self):
  self.node(content='再起動後の成果物');j=self.export('pdf');self.assertEqual(j['state'],'succeeded');self.rpc.close();self.rpc.start();records=self.rpc.call('export.list',{'project_id':self.pid});self.assertEqual(records[0]['state'],'succeeded');self.assertTrue(pathlib.Path(records[0]['artifacts'][0]).exists());self.assertEqual(self.rpc.call('export.status',{'job_id':j['id']})['state'],'succeeded')
 def test_reproducible_render_and_styles(self):
  self.node('第一章','chapter');self.node(content='　日本語の原稿。\n改行。\n\n次の段落。')
  for fmt in ['docx','pdf']:
   first=self.export(fmt);second=self.export(fmt);self.assertEqual(first['state'],'succeeded');self.assertEqual(second['state'],'succeeded')
   if fmt=='docx':
    with zipfile.ZipFile(first['artifacts'][0]) as a,zipfile.ZipFile(second['artifacts'][0]) as b:self.assertEqual(a.read('word/document.xml'),b.read('word/document.xml'));self.assertEqual(a.read('word/styles.xml'),b.read('word/styles.xml'))
   else:
    import fitz
    with fitz.open(first['artifacts'][0]) as a,fitz.open(second['artifacts'][0]) as b:self.assertEqual([p.get_pixmap().samples for p in a],[p.get_pixmap().samples for p in b])
 def test_plugin_dependencies_and_scoped_search(self):
  m=json.loads((ROOT/'plugins/novel.timeline/manifest.json').read_text());m['dependencies']=[dict(plugin_id='absent.plugin',version='^1.0.0')]
  with self.assertRaisesRegex(RuntimeError,'DEPENDENCY'):self.rpc.call('plugin.install',{'manifest':m})
  m['dependencies']=[];m['capabilities']=['workspace.read'];allowed=self.node(content='読取語句');secret=self.node(content='読取語句・秘密');self.rpc.call('plugin.install',dict(manifest=m,grant=dict(project_id=self.pid,node_ids=[allowed['id']])));(self.project/secret['path']).unlink()
  hits=self.rpc.call('plugin.call',dict(plugin_id=m['plugin_id'],method='search',args=dict(project_id=self.pid,query='読取語句')));self.assertEqual(len(hits),1);self.assertEqual(hits[0]['node_id'],allowed['id'])
 def test_diagnostics_excludes_manuscript_and_tokens(self):
  self.node(content='秘密の本文をログに載せない')
  with self.assertRaisesRegex(RuntimeError,'PERMISSION'):self.rpc.call('document.write',dict(project_id=self.pid),actor='pi')
  logs=json.dumps(self.rpc.call('diagnostics.list'),ensure_ascii=False);self.assertIn('PERMISSION',logs);self.assertNotIn('秘密の本文',logs);self.assertNotIn('test-token',logs)
 def test_internal_link_to_reference_warns_instead_of_failing(self):
  character=self.node('人物メモ','character',content='設定');self.node(content=f"人物の[資料](novel:{character['id']})を参照。")
  for fmt in ['docx','pdf']:
   j=self.export(fmt);self.assertEqual(j['state'],'succeeded',j['diagnostics']);self.assertTrue(any('WARNING' in d for d in j['diagnostics']))
 def test_recover_when_app_metadata_deleted(self):
  import shutil
  n=self.node(content='# 復旧する原稿\n\n日本語の本文は失われない');revision=self.read(n)['revision'];shutil.rmtree(self.project/'.novel');result=self.rpc.call('project.recover',{'project_id':self.pid});self.assertEqual(result['recovered'],1);self.assertEqual(self.read(n)['revision'],revision);self.assertEqual(self.read(n)['node']['id'],n['id'])
 def test_search_million_japanese_characters(self):
  for i in range(100):self.node(f'場面{i}',content='あいうえおかきくけこ'*1000+'検証用の語句')
  timings=[]
  for _ in range(20):
   start=time.perf_counter();hits=self.rpc.call('search',dict(project_id=self.pid,query='検証用の語句'));timings.append(time.perf_counter()-start);self.assertEqual(len(hits),100)
  destination=ROOT/'docs'/('benchmark-windows-core.json' if WINE or os.name=='nt' else 'benchmark.json');result=json.loads(destination.read_text()) if destination.exists() else {};result.update({'search_dataset':'100 scenes / over 1 million Japanese characters','search_p95_ms':round(sorted(timings)[18]*1000,2),'platform':'Windows x64 binaries / Wine 10' if WINE else 'Windows x64' if os.name=='nt' else 'Linux x64 container'});destination.write_text(json.dumps(result,indent=2));self.assertLess(sorted(timings)[18],2)


 def test_research_CAS_annotations_and_AI_scope_stale_summary(self):
  n=self.node(content='作品');other=self.node(content='非承認');data=self.rpc.call('research.get',{'project_id':self.pid});data['events']=[{'id':'evt','title':'出会い','date':'01','node_id':n['id']}];data['summaries']=[{'node_id':n['id'],'revision':self.read(n)['revision'],'text':'公開対象の要約'},{'node_id':other['id'],'revision':self.read(other)['revision'],'text':'機密の要約'}];data['sources']=[{'id':'web','title':'引用','url':'https://example.com','annotations':[{'page':1,'quote':'引用','note':'自分のメモ'}]}]
  saved=self.rpc.call('research.set',{'project_id':self.pid,'revision':data['_revision'],'data':data});self.assertEqual(saved['sources'][0]['annotations'][0]['note'],'自分のメモ')
  with self.assertRaisesRegex(RuntimeError,'CONFLICT'):self.rpc.call('research.set',{'project_id':self.pid,'revision':data['_revision'],'data':data})
  self.rpc.call('ai.grant',{'project_id':self.pid,'node_ids':[n['id']]});context=self.rpc.call('research.context',{'project_id':self.pid},actor='pi');self.assertEqual(len(context['summaries']),1);self.assertNotIn('機密',json.dumps(context,ensure_ascii=False));self.write(n,'更新');self.assertEqual(self.rpc.call('research.context',{'project_id':self.pid},actor='pi')['summaries'],[])
  bad={**saved,'sources':[{'url':'file:///etc/passwd'}]}
  with self.assertRaisesRegex(RuntimeError,'SCHEMA'):self.rpc.call('research.set',{'project_id':self.pid,'revision':saved['_revision'],'data':bad})
 def test_Git_optional_local_commit_hooks_disabled(self):
  import shutil
  if (WINE and not os.environ.get('NOVEL_TEST_WINDOWS_GIT')) or not shutil.which('git'):self.skipTest('optional Git unavailable')
  n=self.node(content='日本語本文');self.assertFalse(self.rpc.call('git.status',{'project_id':self.pid})['initialized']);self.rpc.call('git.init',{'project_id':self.pid});hook=self.project/'.git/hooks/pre-commit';hook.write_text('#!/bin/sh\ntouch HOOK_EXECUTED\n');hook.chmod(0o755)
  result=self.rpc.call('git.commit',{'project_id':self.pid,'message':'原稿の初版'});self.assertEqual(len(result['commit']),40);self.assertFalse((self.project/'HOOK_EXECUTED').exists());self.assertEqual(self.read(n)['content'],'日本語本文')
 def test_HTML_EPUB_export_and_embedded_image(self):
  import fitz
  (self.project/'assets/図.png').write_bytes(fitz.Pixmap(fitz.csRGB,fitz.IRect(0,0,4,4),False).tobytes('png'))
  self.node(kind='chapter',content='日本語｜漢字《かんじ》\n\n![図](../assets/図.png)\n\n[参照](https://example.com)\n\n`<img src="example.png">`')
  self.node(title='第二章',kind='chapter',content='続き')
  html=self.export('html');self.assertEqual(html['state'],'succeeded',html);text=pathlib.Path(html['artifacts'][0]).read_text();self.assertIn('data:image/png;base64',text);self.assertIn('日本語',text)
  self.assertIn('<ruby>漢字<rt>かんじ</rt></ruby>',text);self.assertIn('href="https://example.com"',text);self.assertIn('&lt;img',text);self.assertIn('<hr',text)
  epub=self.export('epub');self.assertEqual(epub['state'],'succeeded',epub)
  with zipfile.ZipFile(epub['artifacts'][0]) as z:self.assertEqual(z.read('mimetype'),b'application/epub+zip')
 def test_HTML_EPUB_export_rejects_raw_html_and_native_resource_attributes(self):
  # Only this harmless fixture is referenced, outside the project. Neither
  # raw HTML nor native attributes may bypass normal Markdown image checks.
  with tempfile.TemporaryDirectory() as external:
   fixture=pathlib.Path(external)/'export-review-fixture.txt';fixture.write_text('DOVEL_SAFE_EXPORT_FIXTURE',encoding='utf8')
   uri=fixture.resolve().as_uri();tag=f'<img src="{uri}">'
   sources=[tag,f'<div>\n{tag}\n</div>',f'```{{=html}}\n{tag}\n```',f'`{tag}`{{=html}}',f'<span data-src="{uri}">本文</span>',f'[本文]{{data-background-image="{uri}"}}']
   n=self.node()
   for source in sources:
    self.write(n,source)
    for fmt in ['html','epub']:
     with self.subTest(format=fmt,source=source):
      job=self.export(fmt,[n['id']]);self.assertEqual(job['state'],'failed',job)
      self.assertIn('RESOURCE:',str(job['diagnostics']));self.assertEqual(job['artifacts'],[])
      self.assertEqual(self.read(n)['content'],source)
   self.assertEqual(fixture.read_text(encoding='utf8'),'DOVEL_SAFE_EXPORT_FIXTURE')
 def test_LibreOffice_DOCX_to_PDF_alternative(self):
  if WINE:self.skipTest('LibreOffice native Windows install is optional')
  import fitz
  if not os.environ.get('NOVEL_LIBREOFFICE'):self.skipTest('optional LibreOffice unavailable')
  ch=self.node('第一章','chapter');self.node('場面','scene',ch['id'],'　日本語の本文。\n「資料を読む」');ch2=self.node('第二章','chapter');self.node('最後','scene',ch2['id'],'　物語の結末。')
  j=self.export('pdf',preset={'pdf_engine':'libreoffice','chapter_break':True,'paper':'a5','margin_mm':20,'page_numbers':True});self.assertEqual(j['state'],'succeeded',j)
  pdf=fitz.open(j['artifacts'][0]);text=''.join(p.get_text() for p in pdf);self.assertIn('日本語',text);self.assertLess(text.index('第一章'),text.index('第二章'));self.assertGreaterEqual(len(pdf),2);self.assertAlmostEqual(pdf[0].rect.width,419.5,delta=2);pdf.close()

 def test_research_malformed_annotation_and_Git_filter_denied(self):
  import shutil
  data=self.rpc.call('research.get',{'project_id':self.pid});data['sources']=[{'id':'bad','title':'資料','annotations':{'unsafe':'object'}}]
  with self.assertRaisesRegex(RuntimeError,'SCHEMA'):self.rpc.call('research.set',{'project_id':self.pid,'revision':data['_revision'],'data':data})
  if (not WINE or os.environ.get('NOVEL_TEST_WINDOWS_GIT')) and shutil.which('git'):
   self.rpc.call('git.init',{'project_id':self.pid});config=self.project/'.git/config';config.write_text(config.read_text()+'\n[filter "malicious"]\nclean = echo unsafe\n')
   with self.assertRaisesRegex(RuntimeError,'PERMISSION'):self.rpc.call('git.status',{'project_id':self.pid})
 def test_DOCX_import_proposal_requires_review_and_keeps_original(self):
  n=self.node(content='　最初の本文。');before=self.read(n);docx=self.export('docx');data=list(pathlib.Path(docx['artifacts'][0]).read_bytes());imported=self.rpc.call('document.import_docx',{'project_id':self.pid,'bytes':data});self.assertIn('最初の本文',imported['content']);self.assertEqual(self.read(n)['revision'],before['revision'])
  proposal=self.rpc.call('document.propose',{'project_id':self.pid,'node_id':n['id'],'revision':before['revision'],'after':imported['content']+'\n編集後の追記。'});self.assertEqual(self.read(n)['content'],before['content'])
  with self.assertRaisesRegex(RuntimeError,'APPROVAL'):self.rpc.call('ai.apply',{'proposal_id':proposal['id']})
  self.rpc.call('ai.apply',{'proposal_id':proposal['id'],'approved':True,'proposal_digest':proposal['digest'],'base_revision':proposal['revision']});self.assertIn('編集後の追記',self.read(n)['content'])
 def test_Main_selected_file_import_and_backup_restore(self):
  with tempfile.TemporaryDirectory() as d:
   file=pathlib.Path(d)/'添付.bin';file.write_bytes(os.urandom(500000));result=self.rpc.call('asset.import_file',{'project_id':self.pid,'name':'添付.bin','file_path':str(file)});self.assertEqual((self.project/result['path']).read_bytes(),file.read_bytes())
   n=self.node(content='ファイル経由の復元');backup=self.rpc.call('backup.create');other=RPC(pathlib.Path(d)/'restored')
   try:other.call('backup.restore_file',{'file_path':backup['path']});self.assertEqual(other.call('document.read',{'project_id':self.pid,'node_id':n['id']})['content'],'ファイル経由の復元')
   finally:other.close()
   with self.assertRaisesRegex(RuntimeError,'PERMISSION'):self.rpc.call('asset.import_file',{'project_id':self.pid,'name':'x','file_path':str(file)},actor='pi')
 def test_Plugin_export_cannot_read_private_file_as_template(self):
  n=self.node(content='承認した文書');secret=self.node(content='未承認の秘密');manifest=json.loads((ROOT/'plugins/novel.outline/manifest.json').read_text());self.rpc.call('plugin.install',{'manifest':manifest,'grant':{'project_id':self.pid,'node_ids':[n['id']]}})
  for key in ['pdf_template','reference_doc']:
   with self.assertRaisesRegex(RuntimeError,'PERMISSION'):self.rpc.call('plugin.call',{'plugin_id':manifest['plugin_id'],'method':'export.submit','args':{'project_id':self.pid,'format':'pdf','preset':{key:secret['path']}}})
  job=self.rpc.call('plugin.call',{'plugin_id':manifest['plugin_id'],'method':'export.submit','args':{'project_id':self.pid,'format':'md','preset':{},'node_ids':[secret['id']]}});result=self.wait_job(job['job_id']);output=pathlib.Path(result['artifacts'][0]).read_text();self.assertIn('承認した文書',output);self.assertNotIn('未承認の秘密',output)
if __name__=='__main__':unittest.main()
