import copy, json, uuid
import test_core

# Reuse the fixture without discovering its inherited tests a second time.
import unittest
class PlanningTests(unittest.TestCase):
 setUp = test_core.CoreTests.setUp
 tearDown = test_core.CoreTests.tearDown
 node = test_core.CoreTests.node
 read = test_core.CoreTests.read

 def save(self, data):
  return self.rpc.call('research.set', {'project_id':self.pid,'revision':data['_revision'],'data':data})
 def card(self, **extra):
  return dict(id=str(uuid.uuid4()),kind='note',title='夜明けの付箋',text='記憶の断片。',color='yellow',node_id='',x=30,y=40,**extra)
 def test_board_legacy_migration_CAS_restart_and_scope(self):
  scene=self.node(content='本文');legacy=dict(events=[dict(id='e',title='以前の出来事',date='2日目',node_id=scene['id'])],relationships=[],foreshadows=[],sources=[],summaries=[])
  file=self.project/'.novel/research.json';file.write_text(json.dumps(legacy),encoding='utf8')
  data=self.rpc.call('research.get',{'project_id':self.pid});self.assertEqual(data['cards'],[])
  a=self.card();b=self.card();b.update(kind='node',title='人物',node_id=scene['id'],x=300)
  data['cards']=[a,b];data['links']=[dict(id=str(uuid.uuid4()),**{'from':a['id'],'to':b['id'],'label':'出会い'})]
  data['events'][0].update(order='10',lane='主人公',memo='章をまたぐ出来事')
  saved=self.save(data)
  with self.assertRaisesRegex(RuntimeError,'CONFLICT'): self.save(data)
  old_client={k:v for k,v in saved.items() if k not in ['cards','links']};old_client['events'][0]['title']='旧画面の編集'
  saved=self.save(old_client);self.assertEqual(saved['cards'],[a,b]);self.assertEqual(len(saved['links']),1)
  self.rpc.close();self.rpc.start();self.assertEqual(self.rpc.call('research.get',{'project_id':self.pid}),saved)
  self.rpc.call('ai.grant',{'project_id':self.pid,'node_ids':[scene['id']]})
  context=self.rpc.call('research.context',{'project_id':self.pid},actor='pi');self.assertEqual(context['cards'],[b]);self.assertEqual(context['links'],[]);self.assertNotIn(a['id'],json.dumps(context))
  with self.assertRaisesRegex(RuntimeError,'DEPENDENCIES'):
   self.rpc.call('node.delete',{'project_id':self.pid,'node_id':scene['id']})
  # Compatibility fixture: emulate a project already left with dangling cards
  # by the pre-Bridge unchecked delete. New ordinary deletes must not do this.
  structure=json.loads((self.project/'.novel/structure.json').read_text(encoding='utf8'))
  structure['nodes']=[n for n in structure['nodes'] if n['id']!=scene['id']]
  (self.project/'.novel/structure.json').write_text(json.dumps(structure),encoding='utf8')
  saved['cards'][0]['text']='参照削除後も編集可能';saved=self.save(saved)
  saved['cards'][1]['node_id']='';saved['events'][0]['node_id']='';self.save(saved)
 def test_board_rejects_bad_coordinates_ids_edges_size_and_foreign_refs(self):
  original=self.rpc.call('research.get',{'project_id':self.pid});valid=copy.deepcopy(original);valid['cards']=[self.card()];saved=self.save(valid)
  def reject(data, code='SCHEMA'):
   with self.assertRaisesRegex(RuntimeError,code):self.save(data)
   self.assertEqual(self.rpc.call('research.get',{'project_id':self.pid}),saved)
  for key,value in [('x',-1),('y',3801),('x',0.5),('id','bad'),('color','red'),('title',''),('text','x'*16001),('unknown','value')]:
   bad=copy.deepcopy(saved);bad['cards'][0][key]=value;reject(bad)
  bad=copy.deepcopy(saved);bad['cards']*=2;reject(bad)
  bad=copy.deepcopy(saved);bad['links']=[dict(id=str(uuid.uuid4()),**{'from':saved['cards'][0]['id'],'to':str(uuid.uuid4()),'label':'bad'})];reject(bad)
  bad['links'][0]['to']=saved['cards'][0]['id'];reject(bad)
  other=self.rpc.call('project.create',{'name':'別作品'})['id'];foreign=self.rpc.call('node.create',{'project_id':other,'title':'他作品','kind':'scene'})
  bad=copy.deepcopy(saved);bad['cards'][0]['node_id']=foreign['id'];reject(bad,'NOT_FOUND')
  bad=copy.deepcopy(saved);bad['cards']=[dict(self.card(),id=str(uuid.uuid4())) for _ in range(1001)];reject(bad,'LIMIT')
  bad=copy.deepcopy(saved);bad['cards']=[dict(self.card(),id=str(uuid.uuid4()),text='x'*16000) for _ in range(400)];reject(bad,'LIMIT')
  for order in ['NaN','inf','1000000001','abc']:
   bad=copy.deepcopy(saved);bad['events']=[dict(id='e',title='日付',date='',node_id='',order=order)];reject(bad)
  with self.assertRaisesRegex(RuntimeError,'PERMISSION'):self.rpc.call('research.set',{'project_id':self.pid,'revision':saved['_revision'],'data':saved},actor='pi')
