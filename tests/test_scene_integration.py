import copy
import json
import unittest
import uuid
import test_core as fixture


class SceneIntegrationTests(unittest.TestCase):
    setUp = fixture.CoreTests.setUp
    tearDown = fixture.CoreTests.tearDown
    node = fixture.CoreTests.node
    read = fixture.CoreTests.read

    def test_deep_search_offsets_are_codepoints_with_CRLF_and_case_expansion(self):
        text = '最初😀\r\n' + 'İ前置き' + '長い段落' * 300 + 'Needle日本語'
        scene = self.node('長い文書', content=text)
        hit = self.rpc.call('search', dict(project_id=self.pid, query='needle'))[0]
        self.assertEqual(hit['start'], text.index('Needle'))
        self.assertIn('Needle日本語', hit['preview'])
        self.rpc.call('ai.grant', dict(project_id=self.pid, node_ids=[scene['id']]))
        ai_hit = self.rpc.call('search', dict(project_id=self.pid, query='Needle', node_id=scene['id']), actor='pi')[0]
        self.assertEqual(ai_hit['context_start'], hit['context_start'])
        self.assertIn('Needle日本語', ai_hit['preview'])
        hidden = self.node('未承認の文書', content='Needle')
        with self.assertRaisesRegex(RuntimeError, 'PERMISSION'):
            self.rpc.call('search', dict(project_id=self.pid, query='Needle', node_id=hidden['id']), actor='pi')
        excerpt = self.rpc.call('document.read', dict(project_id=self.pid, node_id=scene['id'], start=hit['context_start']), actor='pi')
        self.assertIn('Needle日本語', excerpt['content'])

    def test_reorder_is_atomic_CAS_and_changes_AI_cutoff_without_detaching_cards(self):
        chapter = self.node('一章', 'chapter')
        a = self.node('前の場面', parent=chapter['id'], content='先に知った事実')
        b = self.node('焦点場面', parent=chapter['id'], content='現在の場面')
        foreign = self.node('別章の場面')
        data = self.rpc.call('research.get', dict(project_id=self.pid))
        data['scene_cards'] = [dict(id=str(uuid.uuid4()), node_id=b['id'], title='選択の場面')]
        data['knowledge'] = [dict(id=str(uuid.uuid4()), node_id=a['id'], kind='reader', text='開示済みの事実', revision=self.read(a)['revision'])]
        data = self.rpc.call('research.set', dict(project_id=self.pid, revision=data['_revision'], data=data))
        self.rpc.call('ai.grant', dict(project_id=self.pid, node_ids=[a['id'], b['id']]))
        def context():
            return self.rpc.call('research.context', dict(project_id=self.pid, focus_node_id=b['id']), actor='pi')
        self.assertEqual(len(context()['knowledge']), 1)
        before = self.rpc.call('project.structure', dict(project_id=self.pid))
        request = dict(project_id=self.pid, parent=chapter['id'], revision=before['_revision'], node_ids=[b['id'], a['id']])
        for ids in [[b['id']], [b['id'], b['id']], [b['id'], foreign['id']]]:
            with self.assertRaisesRegex(RuntimeError, 'SCHEMA'):
                self.rpc.call('node.reorder', dict(request, node_ids=ids))
            self.assertEqual(before, self.rpc.call('project.structure', dict(project_id=self.pid)))
        self.rpc.call('node.reorder', request)
        with self.assertRaisesRegex(RuntimeError, 'CONFLICT'):
            self.rpc.call('node.reorder', request)
        self.assertEqual(context()['knowledge'], [])
        self.assertEqual(context()['scene_cards'][0]['node_id'], b['id'])
        self.assertEqual(data, self.rpc.call('research.get', dict(project_id=self.pid)))
        self.rpc.close(); self.rpc.start()
        self.assertLess(self.read(b)['node']['order'], self.read(a)['node']['order'])

    def test_duplicate_scene_cards_and_non_scene_refs_do_not_replace_existing_board(self):
        scene = self.node('シーン')
        chapter = self.node('章', 'chapter')
        data = self.rpc.call('research.get', dict(project_id=self.pid))
        data['scene_cards'] = [dict(id=str(uuid.uuid4()), node_id=scene['id'], title='場面')]
        saved = self.rpc.call('research.set', dict(project_id=self.pid, revision=data['_revision'], data=data))
        for node_ids in [[scene['id'], scene['id']], [chapter['id']]]:
            bad = copy.deepcopy(saved)
            bad['scene_cards'] = [dict(id=str(uuid.uuid4()), node_id=nid, title='場面') for nid in node_ids]
            with self.assertRaisesRegex(RuntimeError, 'SCHEMA'):
                self.rpc.call('research.set', dict(project_id=self.pid, revision=bad['_revision'], data=bad))
            self.assertEqual(saved, self.rpc.call('research.get', dict(project_id=self.pid)))
        with self.assertRaisesRegex(RuntimeError, 'DEPENDENCIES'):
            self.rpc.call('node.delete', dict(project_id=self.pid, node_id=scene['id']))
        # Preserve legacy dangling-reference compatibility without making a new
        # ordinary delete bypass Bridge's mandatory dependency check.
        path = self.project / '.novel/structure.json'
        structure = json.loads(path.read_text(encoding='utf8'))
        structure['nodes'] = [n for n in structure['nodes'] if n['id'] != scene['id']]
        path.write_text(json.dumps(structure), encoding='utf8')
        saved['scene_cards'][0]['title'] = '削除された文書の計画も保持'
        retained = self.rpc.call('research.set', dict(project_id=self.pid, revision=saved['_revision'], data=saved))
        self.assertEqual(retained['scene_cards'][0]['title'], '削除された文書の計画も保持')
