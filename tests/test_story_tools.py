import json
import pathlib
import tempfile
import time
import unittest
import uuid
from test_core import RPC


class StoryToolsTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.rpc = RPC(self.temp.name)
        self.pid = self.rpc.call('project.create', {'name': '執筆補助'})['id']
        self.chapter = self.node('章', kind='chapter', parent='')

    def tearDown(self):
        self.rpc.close()
        self.temp.cleanup()

    def call(self, method, **params):
        return self.rpc.call(method, dict(project_id=self.pid, **params))

    def node(self, title='場面', content='', kind='scene', parent=None):
        return self.call('node.create', kind=kind, title=title, content=content,
                         parent=parent if parent is not None else self.chapter['id'])

    def read(self, node):
        return self.call('document.read', node_id=node['id'])

    def write(self, node, content):
        return self.call('document.write', node_id=node['id'], content=content,
                         revision=self.read(node)['revision'])

    def preview(self, node, kind='split', point=2):
        return self.call('scene.transform.preview', node_id=node['id'],
                         kind=kind, title='新場面', point=point)

    def apply(self, preview, operation=None):
        return self.call('scene.transform.apply', plan=preview['plan'],
                         token=preview['token'], operation_id=operation or str(uuid.uuid4()))

    def annotation(self, node, start, end):
        doc = self.read(node)
        state = self.call('annotations.list')
        return self.call('annotations.upsert', revision=state['revision'], annotation=dict(
            id=str(uuid.uuid4()), node_id=node['id'], body_revision=doc['revision'],
            range_unit='codepoint', start=start, end=end,
            exact=doc['content'][start:end], note='注釈'))

    def test_split_unicode_annotations_and_structural_undo_preserve_progress(self):
        node = self.node(content='前𠮷\r\n後🐈終')
        self.annotation(node, 5, 6)
        before = self.call('writing.progress.query')
        plan = self.preview(node, point=4)
        result = self.apply(plan)
        right = {'id': plan['plan']['new_id']}
        self.assertEqual(self.read(node)['content'], '前𠮷\r\n')
        self.assertEqual(self.read(right)['content'], '後🐈終')
        annotation = self.call('annotations.list')['data']['items'][0]
        self.assertEqual((annotation['node_id'], annotation['start'], annotation['end'], annotation['exact']),
                         (right['id'], 1, 2, '🐈'))
        self.assertEqual(annotation['body_revision'], self.read(right)['revision'])
        after = self.call('writing.progress.query')
        self.assertEqual(before['current_characters'], after['current_characters'])
        self.assertEqual(before.get('days'), after.get('days'))
        self.call('scene.transform.undo', operation_id=result['operation_id'])
        self.assertEqual(self.read(node)['content'], '前𠮷\r\n後🐈終')
        self.assertNotIn(right['id'], [n['id'] for n in self.call('project.structure')['nodes']])
        self.assertEqual(self.call('annotations.list')['data']['items'][0]['node_id'], node['id'])

    def test_crossing_annotation_and_crlf_boundary_stop_without_changes(self):
        node = self.node(content='前𠮷\r\n後🐈終')
        with self.assertRaisesRegex(RuntimeError, 'RANGE'):
            self.preview(node, point=3)
        self.annotation(node, 1, 6)
        with self.assertRaisesRegex(RuntimeError, 'DEPENDENCY'):
            self.preview(node, point=4)
        self.assertEqual(self.read(node)['content'], '前𠮷\r\n後🐈終')
        self.assertEqual(len(self.call('project.structure')['nodes']), 2)

    def test_merge_rewrites_formal_links_preserves_code_and_annotation_positions(self):
        left = self.node('前', '左𠮷')
        right = self.node('後', '右🐈')
        text = f'[後](novel:{right["id"]})\n`novel:{right["id"]}`'
        note = self.node('参照', text, kind='note', parent='')
        self.annotation(right, 1, 2)
        self.annotation(note, 0, text.index('\n'))
        aliases = self.call('aliases.get')
        self.call('aliases.update', node_id=right['id'], revision=aliases['revision'], names=['後の場面'])
        preview = self.preview(left, kind='merge')
        result = self.apply(preview)
        self.assertIn('後', preview['summary'])
        self.assertEqual(self.read(left)['content'], '左𠮷\n\n右🐈')
        updated = self.read(note)['content']
        self.assertIn(f'[後](novel:{left["id"]})', updated)
        self.assertIn(f'`novel:{right["id"]}`', updated)
        annotations = self.call('annotations.list')['data']['items']
        self.assertEqual(annotations[0]['start'], 5)
        self.assertEqual(annotations[0]['body_revision'], self.read(left)['revision'])
        self.assertEqual(annotations[1]['exact'], updated.split('\n')[0])
        self.assertEqual(annotations[1]['body_revision'], self.read(note)['revision'])
        self.assertEqual(self.call('aliases.get')['data']['items'][0]['node_id'], left['id'])
        self.call('scene.transform.undo', operation_id=result['operation_id'])
        self.assertEqual(self.read(note)['content'], text)
        self.assertEqual(self.read(right)['content'], '右🐈')

    def test_preview_is_bound_to_all_read_versions_and_operation_is_idempotent(self):
        node = self.node(content='あいうえ')
        preview = self.preview(node)
        self.write(node, '書き直した本文')
        with self.assertRaisesRegex(RuntimeError, 'CONFLICT'):
            self.apply(preview)
        preview = self.preview(node)
        op = str(uuid.uuid4())
        self.apply(preview, op)
        self.assertTrue(self.apply(preview, op)['replayed'])
        self.write(node, '追加編集')
        with self.assertRaisesRegex(RuntimeError, 'CONFLICT'):
            self.call('scene.transform.undo', operation_id=op)

    def test_conflicting_metadata_does_not_partially_merge(self):
        left, right = self.node(content='左'), self.node(content='右')
        field = str(uuid.uuid4())
        state = self.call('metadata.schema.get')
        state = self.call('metadata.schema.set', revision=state['revision'], fields=[dict(id=field, name='副筋', type='text')])
        state = self.call('metadata.update', revision=state['revision'], node_id=left['id'], values={field: 'A'})
        self.call('metadata.update', revision=state['revision'], node_id=right['id'], values={field: 'B'})
        with self.assertRaisesRegex(RuntimeError, 'DEPENDENCY'):
            self.preview(left, kind='merge')
        self.assertEqual(self.read(left)['content'], '左')
        self.assertEqual(self.read(right)['content'], '右')

    def test_merge_existing_cards_preserves_purpose_and_omitted_optional_fields(self):
        left, right = self.node('前', '左'), self.node('後', '右')
        state = self.call('research.get')
        revision = state.pop('_revision')
        state['scene_cards'] = [dict(id=str(uuid.uuid4()), node_id=n['id'], title=purpose,
                                     conflict='', turn='', consequence='', text='')
                                for n, purpose in [(left, '発見'), (right, '選択')]]
        self.call('research.set', revision=revision, data=state)
        result = self.apply(self.preview(left, kind='merge'))
        cards = self.call('research.get')['scene_cards']
        self.assertEqual(len(cards), 1)
        self.assertIn('発見', cards[0]['title'])
        self.assertIn('選択', cards[0]['title'])
        self.assertNotIn('world_id', cards[0])
        self.call('scene.transform.undo', operation_id=result['operation_id'])
        self.assertEqual(len(self.call('research.get')['scene_cards']), 2)

    def test_durable_rollforward_after_restart_and_corrupt_journal_rejected(self):
        node = self.node(content='甲乙丙丁')
        result = self.apply(self.preview(node))
        root = pathlib.Path(self.temp.name) / 'projects' / self.pid
        receipt = root / '.novel' / 'scene-transforms' / (result['operation_id'] + '.json')
        record = json.loads(receipt.read_text(encoding='utf8'))
        self.rpc.close()
        # Simulate interruption after a prefix of the exact journal was saved.
        for change in record['changes'][1:]:
            if change['before'] is not None:
                (root / change['path']).write_text(change['before'], encoding='utf8', newline='')
        pending = root / '.novel' / 'scene-transform-pending.json'
        pending.write_text(receipt.read_text(encoding='utf8'), encoding='utf8')
        self.rpc.start()
        self.call('project.structure')
        self.assertFalse(pending.exists())
        for change in record['changes']:
            self.assertEqual((root / change['path']).read_bytes().decode('utf8'), change['after'])
        self.rpc.close()
        record['changes'][0]['after'] = '改ざん'
        pending.write_text(json.dumps(record, ensure_ascii=False), encoding='utf8')
        self.rpc.start()
        with self.assertRaisesRegex(RuntimeError, 'HASH'):
            self.call('project.structure')
        self.assertTrue(pending.exists())

    def test_manual_origins_validate_quote_and_import_adoptions_survive_restart(self):
        node = self.node(content='引用🐈本文')
        doc = self.read(node)
        params = dict(node_id=node['id'], revision=doc['revision'], start=0, end=3, text='引用🐈', note='https://example.org/source')
        with self.assertRaisesRegex(RuntimeError, 'CONFLICT'):
            self.call('origins.record', **{**params, 'text': '別の文'})
        self.call('origins.record', **params)
        proposal = self.call('document.propose', node_id=node['id'], revision=doc['revision'], after='採用後🐈本文')
        self.rpc.call('ai.apply', dict(proposal_id=proposal['id'], proposal_digest=proposal['digest'], base_revision=proposal['revision'], approved=True))
        self.rpc.close()
        self.rpc.start()
        rows = self.call('origins.list')['items']
        self.assertEqual([r['kind'] for r in rows], ['manual', 'import'])
        self.assertTrue(rows[1]['adoption_confirmed'])
        self.assertEqual(rows[1]['before_excerpt'], '引用')
        self.assertEqual(rows[1]['after_excerpt'], '採用後')
        self.assertFalse(rows[0]['position_current'])
        self.write(node, 'さらに改稿')
        self.assertFalse(self.call('origins.list')['items'][1]['position_current'])

    def test_export_preview_and_actual_job_preserve_selection_order_and_versions(self):
        first, second = self.node('一', '一'), self.node('二', '二')
        selection = [second['id'], first['id']]
        preview = self.call('export.preview', node_ids=selection, selection_order=True)
        self.assertEqual([d['node_id'] for d in preview['documents']], selection)
        preset = self.call('presets.get')[0]
        job = self.call('export.submit', node_ids=selection, selection_order=True, preset=preset, format='md')
        for _ in range(100):
            status = self.rpc.call('export.status', dict(job_id=job['job_id']))
            if status['state'] in ['succeeded', 'failed']:
                break
            time.sleep(.05)
        self.assertEqual(status['state'], 'succeeded', status)
        self.assertEqual(status['node_ids'], selection)
        self.assertEqual(status['preset'], preset)
        self.assertEqual(status['source_revisions'][first['id']], self.read(first)['revision'])
        self.write(first, '更新')
        self.assertNotEqual(status['source_revisions'][first['id']], self.read(first)['revision'])

    def test_new_author_methods_are_not_exposed_to_pi(self):
        node = self.node(content='本文')
        for method in ['scene.transform.preview', 'scene.transform.apply', 'scene.transform.undo', 'origins.record', 'origins.list', 'export.preview']:
            with self.assertRaisesRegex(RuntimeError, 'PERMISSION'):
                self.rpc.call(method, dict(project_id=self.pid, node_id=node['id']), actor='pi')

    def test_knowledge_usage_moves_but_positionless_disclosure_requires_review(self):
        node = self.node(content='前半\n後半の事実')
        doc = self.read(node)
        fact = dict(id=str(uuid.uuid4()), text='事実', reveal=None, learns=[], uses=[dict(
            id=str(uuid.uuid4()), audience='reader', node_id=node['id'], revision=doc['revision'],
            start=3, end=5, quote='後半')])
        state = self.call('knowledge.get')
        self.call('knowledge.save', revision=state['revision'], fact=fact)
        preview = self.preview(node, point=3)
        operation = self.apply(preview)
        usage = self.call('knowledge.get')['data']['facts'][0]['uses'][0]
        self.assertEqual((usage['node_id'], usage['start'], usage['end'], usage['quote']),
                         (preview['plan']['new_id'], 0, 2, '後半'))
        self.call('scene.transform.undo', operation_id=operation['operation_id'])
        fact['reveal'] = dict(node_id=node['id'], revision=doc['revision'])
        state = self.call('knowledge.get')
        self.call('knowledge.save', revision=state['revision'], fact=fact)
        with self.assertRaisesRegex(RuntimeError, 'DEPENDENCY'):
            self.preview(node, point=3)


if __name__ == '__main__':
    unittest.main()
