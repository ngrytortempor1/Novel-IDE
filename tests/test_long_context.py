"""Long manuscript retrieval at the real Core permission boundary."""
import json
import unittest
import uuid
import test_core as fixture

class LongContextTests(unittest.TestCase):
    setUp = fixture.CoreTests.setUp
    tearDown = fixture.CoreTests.tearDown
    node = fixture.CoreTests.node
    read = fixture.CoreTests.read
    write = fixture.CoreTests.write

    def save_research(self, data):
        return self.rpc.call('research.set', dict(project_id=self.pid, revision=data['_revision'], data=data))

    def context(self, ids, focus=None):
        self.rpc.call('ai.grant', dict(project_id=self.pid, node_ids=[n['id'] for n in ids]))
        p = dict(project_id=self.pid)
        if focus: p['focus_node_id'] = focus['id']
        return self.rpc.call('research.context', p, actor='pi')

    def test_scope_cutoff_pov_and_freshness(self):
        early = self.node('第一場面', content='秘密を聞いた。')
        focus = self.node('第二場面', content='旅に出る。')
        future = self.node('第三場面', content='将来の秘密。')
        a = self.node('人物A', kind='character')
        b = self.node('人物B', kind='character')
        secret = self.node('許可範囲外', content='機密事項')
        data = self.rpc.call('research.get', dict(project_id=self.pid))
        data['scene_cards'] = [dict(id=str(uuid.uuid4()), node_id=focus['id'], pov_id=a['id'], title='旅の動機', consequence='新しい問題')]
        data['knowledge'] = [dict(id=str(uuid.uuid4()), node_id=n['id'], revision=self.read(n)['revision'],
                                  kind=kind, character_id=char, text=text)
                             for n,kind,char,text in [(early,'reader','','開示済み'), (early,'character',a['id'],'Aだけ知る'),
                                                     (early,'character',b['id'],'Bだけ知る'), (future,'reader','','未来の開示'),
                                                     (secret,'world','','範囲外機密')]]
        data['summaries'] = [dict(node_id=early['id'], revision=self.read(early)['revision'], text='現在版の要約')]
        data['relationships'] = [dict(id='edge', **{'from':a['id'], 'to':secret['id'], 'label':'漏洩関係'})]
        data['foreshadows'] = [dict(id='future', setup_id=early['id'], payoff_id=future['id'], title='未来回収ネタバレ')]
        data = self.save_research(data)
        packet = self.context([early,focus,future,a,b],focus)
        serialized = json.dumps(packet, ensure_ascii=False)
        self.assertIn('旅の動機',serialized)
        self.assertIn('Aだけ知る',serialized)
        self.assertNotIn('Bだけ知る',serialized)
        self.assertNotIn('未来の開示',serialized)
        self.assertNotIn('範囲外機密',serialized)
        self.assertNotIn('漏洩関係',serialized)
        self.assertNotIn('未来回収ネタバレ',serialized)
        data['scene_cards'][0]['pov_id'] = ''
        self.save_research(data)
        packet = self.context([early,focus,future,a,b],focus)
        self.assertIsNone(packet['pov_id'])
        self.assertIn('Bだけ知る',json.dumps(packet, ensure_ascii=False))
        self.write(early,'変更された原稿')
        packet = self.context([early,focus,a,b],focus)
        self.assertEqual(packet['summaries'],[])
        self.assertEqual(packet['knowledge'],[])
        self.assertTrue(packet['stale'])

    def test_packet_budget_and_board_links(self):
        scene = self.node(content='原稿')
        data = self.rpc.call('research.get',dict(project_id=self.pid))
        data['cards'] = [dict(id=str(uuid.uuid4()),kind='node',color='blue',node_id=scene['id'],title='構成の目的',text='重要な出来事。'*200,x=100,y=100) for i in range(100)]
        data['links'] = [dict(id=str(uuid.uuid4()), **{'from':data['cards'][0]['id'],'to':data['cards'][1]['id'],'label':'因果'})]
        self.save_research(data)
        packet = self.context([scene])
        self.assertLessEqual(len(json.dumps(packet, ensure_ascii=False, separators=(',',':')).encode()),8000)
        self.assertEqual(packet['catalog'][0]['id'],scene['id'])
        self.assertGreater(packet['omitted']['cards'],0)
        self.assertEqual(packet['links'][0]['label'],'因果')

    def test_focus_outside_grant_and_legacy_roundtrip(self):
        scene = self.node(content='対象')
        secret = self.node(content='範囲外')
        with self.assertRaisesRegex(RuntimeError,'PERMISSION'): self.context([scene],secret)
        data = self.rpc.call('research.get',dict(project_id=self.pid))
        data['scene_cards'] = [dict(id='card',node_id=scene['id'],title='残す計画')]
        data = self.save_research(data)
        del data['scene_cards']; del data['knowledge']
        saved = self.save_research(data)
        self.assertEqual(saved['scene_cards'][0]['title'],'残す計画')

class JapaneseExportTests(unittest.TestCase):
    setUp = fixture.CoreTests.setUp
    tearDown = fixture.CoreTests.tearDown
    node = fixture.CoreTests.node
    read = fixture.CoreTests.read
    wait_job = fixture.CoreTests.wait_job
    export = fixture.CoreTests.export

    def test_real_ruby_html_docx_pdf_and_vertical_settings(self):
        import pathlib
        import zipfile
        import xml.etree.ElementTree as ET
        scene = self.node(content='　夜の｜図書館《としょかん》で、｜𠮷野《よしの》は本を開いた。\n\n「待っていたよ……」\n\n`｜例《れい》`')
        for fmt in ['html','docx','pdf','epub']:
            with self.subTest(fmt=fmt):
                preset = dict(writing_mode='vertical' if fmt!='pdf' else 'horizontal',line_height=1.9)
                job = self.export(fmt,[scene['id']],preset)
                self.assertEqual(job['state'],'succeeded', job['diagnostics'])
                output = pathlib.Path(job['artifacts'][0])
                if fmt=='html':
                    text = output.read_text(encoding='utf8')
                    self.assertIn('<ruby>図書館<rt>としょかん</rt></ruby>',text)
                    self.assertIn('vertical-rl',text)
                    self.assertIn('｜例《れい》',text)
                elif fmt=='docx':
                    with zipfile.ZipFile(output) as archive:
                        doc = archive.read('word/document.xml').decode()
                        styles = archive.read('word/styles.xml').decode()
                    ET.fromstring(doc); ET.fromstring(styles)
                    self.assertIn('<w:ruby>',doc)
                    self.assertIn('tbRl',doc)
                    self.assertIn('w:kinsoku',styles)
                elif fmt=='epub':
                    with zipfile.ZipFile(output) as archive:
                        content = ''.join(archive.read(p).decode() for p in archive.namelist() if p.endswith(('.xhtml','.css')))
                        self.assertIn('<ruby>図書館',content)
                        self.assertIn('vertical-rl',content)
                else: self.assertTrue(output.read_bytes().startswith(b'%PDF'))

    def test_vertical_typst_pdf_and_invalid_preset_refused(self):
        self.node(content='保持する本文')
        for preset in [dict(writing_mode='vertical'),dict(writing_mode='unknown'),dict(line_height=999)]:
            with self.assertRaisesRegex(RuntimeError,'SCHEMA'):
                self.rpc.call('export.submit',dict(project_id=self.pid,format='pdf',preset=preset))
