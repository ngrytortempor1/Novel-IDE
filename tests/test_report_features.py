import hashlib
import json
import pathlib
import tempfile
import unittest
import uuid
from test_core import RPC


class ReportFeatures(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.rpc = RPC(self.tmp.name)
        self.pid = self.call('project.create', name='Report受入')['id']
        self.root = pathlib.Path(self.tmp.name) / 'projects' / self.pid

    def tearDown(self):
        self.rpc.close()
        self.tmp.cleanup()

    def call(self, method, **p):
        return self.rpc.call(method, {'project_id': getattr(self, 'pid', None), **p})

    def node(self, content='猫'):
        return self.call('node.create', kind='scene', title='場面', content=content)['id']

    def test_annotation_surrogate_units_and_external_conflict(self):
        nid = self.node('𠮷é\r\n猫')
        d = self.call('document.read', node_id=nid)
        a = dict(id=str(uuid.uuid4()), node_id=nid, body_revision=d['revision'], range_unit='utf16', start=0, end=2, exact='𠮷', note='姓を確認')
        saved = self.call('annotations.upsert', revision='', annotation=a)
        self.assertEqual(saved['data']['items'][0]['end'], 1)
        with self.assertRaisesRegex(RuntimeError, 'CONFLICT'):
            self.call('annotations.resolve', revision='', annotation_id=a['id'], resolved=True)
        a.update(id=str(uuid.uuid4()), start=1)
        with self.assertRaisesRegex(RuntimeError, 'RANGE'):
            self.call('annotations.upsert', revision=saved['revision'], annotation=a)

    def test_typed_collections_not_uses_current_nodes_and_invalid_condition_is_rejected(self):
        first, second, third = self.node(), self.node(), self.node()
        field = str(uuid.uuid4())
        state = self.call('metadata.schema.set', revision='', fields=[dict(id=field, name='POV', type='text')])
        state = self.call('metadata.update', node_id=first, revision=state['revision'], values={field: '猫'})
        state = self.call('metadata.update', node_id=second, revision=state['revision'], values={field: '人'})
        query = dict(op='not', arg=dict(op='eq', field=field, value='猫'))
        self.assertEqual(set(self.call('collections.query', predicate=query)['node_ids']), {second, third})
        self.call('node.delete', node_id=second)
        self.assertEqual(self.call('collections.query', predicate=query)['node_ids'], [third])
        with self.assertRaisesRegex(RuntimeError, 'SCHEMA'):
            self.call('collections.query', predicate=dict(op='eval', expression='globalThis'))

    def test_memory_application_scope_does_not_expand_source_permission_and_stale_preflight_blocks(self):
        first,second=self.node('猫'),self.node('別場面')
        revision=self.call('document.read',node_id=first)['revision']
        mid=str(uuid.uuid4())
        state=self.call('writing.memory.propose',revision='',entry=dict(id=mid,kind='style',value='一人称を守る',scope=[first,second],source_refs=[dict(node_id=first,revision=revision)]))
        state=self.call('writing.memory.decide',revision=state['revision'],memory_id=mid,decision='accepted')
        self.assertEqual(len(self.call('writing.memory.preflight',node_ids=[first],focus_node_id=first)['accepted']),1)
        with self.assertRaisesRegex(RuntimeError,'MEMORY_PERMISSION'):
            self.call('writing.memory.preflight',node_ids=[second],focus_node_id=second)
        self.call('document.write',node_id=first,revision=revision,content='変更した猫')
        with self.assertRaisesRegex(RuntimeError,'MEMORY_STALE'):
            self.call('writing.memory.preflight',node_ids=[first],focus_node_id=first)
        current=self.call('document.read',node_id=first)['revision']
        replacement=str(uuid.uuid4())
        state=self.call('writing.memory.propose',revision=state['revision'],entry=dict(id=replacement,kind='style',value='一人称を維持する',scope=[first,second],source_refs=[dict(node_id=first,revision=current)],supersedes=mid))
        state=self.call('writing.memory.decide',revision=state['revision'],memory_id=replacement,decision='accepted')
        self.assertEqual([m['status'] for m in state['data']['items']],['superseded','accepted'])
        self.assertEqual(self.call('writing.memory.preflight',node_ids=[first],focus_node_id=first)['accepted'][0]['value'],'一人称を維持する')

    def test_metadata_cache_updates_only_changed_rows_and_canonical_dates(self):
        a,b=self.node(),self.node()
        fid,did=str(uuid.uuid4()),str(uuid.uuid4())
        state=self.call('metadata.schema.set',revision='',fields=[dict(id=fid,name='進捗',type='number'),dict(id=did,name='予定日',type='date')])
        for nid,value in [(a,1),(b,2)]:
            state=self.call('metadata.update',node_id=nid,revision=state['revision'],values={fid:value,did:'2026-10-14'})
        query=dict(op='and',args=[dict(op='range',field=fid,min=1,max=2),dict(op='not',arg=dict(op='eq',field=fid,value=2))])
        self.assertEqual(self.call('collections.query',predicate=query)['node_ids'],[a])
        first=self.call('metadata.index.stats')['changed_rows']
        self.call('collections.query',predicate=query)
        self.assertEqual(self.call('metadata.index.stats')['changed_rows'],first)
        state=self.call('metadata.update',node_id=a,revision=state['revision'],values={fid:3,did:'2026-10-14'})
        self.assertEqual(self.call('collections.query',predicate=query)['node_ids'],[])
        self.assertEqual(self.call('metadata.index.stats')['changed_rows'],first+1)
        with self.assertRaisesRegex(RuntimeError,'SCHEMA'):
            self.call('metadata.update',node_id=a,revision=state['revision'],values={did:'2026-1-2'})

    def test_save_replay_and_three_repeated_revision_pairs(self):
        nid = self.node('A')
        def write(content, operation_id):
            d = self.call('document.read', node_id=nid)
            p = dict(node_id=nid, revision=d['revision'], content=content, operation_id=operation_id)
            result = self.call('document.write', **p)
            return result, p
        result, request = write('BB', str(uuid.uuid4()))
        self.assertTrue(self.call('document.write', **request)['replayed'])
        write('A', str(uuid.uuid4()))
        write('BB', str(uuid.uuid4()))
        progress = self.call('writing.progress.query')
        self.assertEqual(progress['recorded_operations'], 3)
        self.assertEqual(sum(day['net_delta'] for day in progress['days']), 1)
        self.assertEqual(self.call('document.read', node_id=nid)['content'], 'BB')
        self.rpc.close()
        self.rpc.start()
        self.assertEqual(self.call('writing.progress.query')['recorded_operations'], 3)

    def test_pending_proposals_survive_restart_and_retry_without_duplication(self):
        nid = self.node('猫は眠る。')
        doc = self.call('document.read', node_id=nid)
        task_id = str(uuid.uuid4())
        request = dict(project_id=self.pid, node_id=nid, base_revision=doc['revision'], after='猫は静かに眠る。', reason='比較', session_id=str(uuid.uuid4()), task_id=task_id, operation_key='a'*64)
        self.call('ai.grant', node_ids=[nid])
        prop = self.rpc.call('ai.propose', request, actor='pi')
        self.rpc.close()
        self.rpc.start()
        restored = self.call('ai.proposals')
        self.assertEqual(restored, [prop])
        self.call('ai.grant', node_ids=[nid])
        replay = self.rpc.call('ai.propose', request, actor='pi')
        self.assertEqual(replay['id'], prop['id'])
        self.assertEqual(self.call('document.read', node_id=nid)['content'], '猫は眠る。')
        self.call('ai.apply', proposal_id=prop['id'], approved=True, proposal_digest=prop['digest'], base_revision=prop['revision'])
        self.rpc.close()
        self.rpc.start()
        self.assertEqual(self.call('ai.proposals'), [])
        self.assertEqual(self.call('document.read', node_id=nid)['content'], '猫は静かに眠る。')

    def test_crashed_task_lease_stays_charged_and_settlement_is_idempotent(self):
        nid = self.node()
        tid, run = str(uuid.uuid4()), str(uuid.uuid4())
        task = self.call('writing_task.plan', task_id=tid, scope=[nid], goal='検証', steps=['取得', '著者が確認'])
        caps = dict(turns=10, tools=32, wall_ms=120000)
        task = self.call('writing_task.reserve', task_id=tid, revision=task['revision'], run_id=run, limits=caps)
        self.rpc.close()
        self.rpc.start()
        task = self.call('writing_task.get', task_id=tid)
        self.assertEqual(task['data']['budget'], caps)
        with self.assertRaisesRegex(RuntimeError, 'BUDGET'):
            self.call('writing_task.resume', task_id=tid, revision=task['revision'])
        request = dict(task_id=tid, revision=task['revision'], run_id=run, actual=dict(turns=2, tools=3, wall_ms=500))
        task = self.call('writing_task.settle', **request)
        self.assertEqual(self.call('writing_task.settle', **request)['data']['budget'], request['actual'])
        with self.assertRaisesRegex(RuntimeError, 'CONFLICT'):
            self.call('writing_task.settle', **{**request, 'actual':dict(turns=1,tools=1,wall_ms=1)})

    def test_artifact_pages_bound_reads_and_refuse_corruption_stale_and_scope(self):
        first, second = self.node(), self.node()
        tid = str(uuid.uuid4())
        self.call('writing_task.plan', task_id=tid, scope=[first, second], goal='成果物', steps=['取得', '比較'])
        rev = self.call('document.read', node_id=first)['revision']
        scope = dict(task_id=tid, node_ids=[first, second])
        artifact = self.call('artifact.create', **scope, source_revisions={first:rev}, kind='findings', items=[dict(claim='猫'*800, index=i) for i in range(20)])
        self.assertEqual(artifact['page_count'], 20)
        page = self.call('artifact.read_page', **scope, artifact_id=artifact['artifact_id'], page=19)
        self.assertLessEqual(len(json.dumps(page,ensure_ascii=False).encode()), 4096)
        with self.assertRaisesRegex(RuntimeError, 'PERMISSION'):
            self.call('artifact.read_page', task_id=tid, node_ids=[first], artifact_id=artifact['artifact_id'], page=0)
        page_file = self.root / '.novel' / 'task-artifacts' / artifact['artifact_id'] / 'pages' / '0000.json'
        page_file.write_text('[{"claim":"改変"}]', encoding='utf-8')
        with self.assertRaisesRegex(RuntimeError, 'HASH'):
            self.call('artifact.read_page', **scope, artifact_id=artifact['artifact_id'], page=0)
        self.call('document.write', node_id=first, revision=rev, content='外部変更')
        with self.assertRaisesRegex(RuntimeError, 'STALE'):
            self.call('artifact.describe', **scope, artifact_id=artifact['artifact_id'])
        with self.assertRaisesRegex(RuntimeError, 'LIMIT'):
            self.call('artifact.create', **scope, source_revisions={}, kind='findings', items=[dict(claim='猫'*2000)])

    def test_continuous_selected_ancestor_includes_nested_descendants(self):
        parent = self.call('node.create', kind='part', title='第一部', content='')
        chapter = self.call('node.create', kind='chapter', title='章', parent=parent['id'], content='章の原稿')
        scene = self.call('node.create', kind='scene', title='場面', parent=chapter['id'], content='猫')
        self.node('別の部')
        self.assertEqual([d['node_id'] for d in self.call('manuscript.index', node_ids=[parent['id']])['documents']], [parent['id'],chapter['id'],scene['id']])

    def test_actor_pi_cannot_accept_memory_or_restore_milestones(self):
        for method in ['writing.memory.decide', 'milestone.restore', 'writing_task.answer', 'metadata.update', 'sources.clip.create']:
            with self.assertRaisesRegex(RuntimeError, 'PERMISSION'):
                self.rpc.call(method, {'project_id': self.pid}, actor='pi')

    def test_clip_hash_and_research_revision_are_bound(self):
        quote = '猫は吾輩である。𠮷'
        source = dict(id=str(uuid.uuid4()), url='https://www.aozora.gr.jp/', title='資料', retrieved_at=1791974965000, quote=quote, selector={'type': 'TextQuoteSelector', 'exact': quote}, content_hash=hashlib.sha256(quote.encode()).hexdigest(), source_type='web_quote')
        data = self.call('research.get')
        saved = self.call('sources.clip.create', revision=data['_revision'], source=source)
        self.assertEqual(saved['sources'][0]['quote'], quote)
        self.assertEqual(self.call('project.structure')['nodes'], [])
        with self.assertRaisesRegex(RuntimeError, 'CONFLICT'):
            self.call('sources.clip.create', revision=data['_revision'], source=source)
        source.update(id=str(uuid.uuid4()), content_hash='0'*64)
        with self.assertRaisesRegex(RuntimeError, 'HASH'):
            self.call('sources.clip.create', revision=saved['_revision'], source=source)

    def test_links_keep_ids_and_mentions_keep_ambiguous_candidates(self):
        first, second = self.node('人物一'), self.node('人物二')
        scene = self.node(f'[猫](novel:{first})\n`[猫](novel:{first})`\n猫猫。')
        s = self.call('aliases.update', revision='', node_id=first, names=['猫'])
        self.call('aliases.update', revision=s['revision'], node_id=second, names=['猫'])
        links = self.call('links.backlinks', target_id=first)
        self.assertEqual(len(links['items']), 1)
        self.call('node.update', node_id=first, title='名前を変更')
        self.assertEqual(self.call('links.backlinks', target_id=first)['items'], links['items'])
        mentions = self.call('mentions.query')
        scene_mentions = [m for m in mentions['items'] if m['node_id'] == scene]
        self.assertEqual(len(scene_mentions), 2)
        self.assertTrue(all(m['ambiguous'] and set(m['candidate_ids']) == {first, second} for m in scene_mentions))
        scoped = self.call('mentions.query', node_ids=[first, scene])
        self.assertTrue(all(second not in m['candidate_ids'] for m in scoped['items']))
        d = self.call('document.read', node_id=scene)
        self.call('document.write', node_id=scene, revision=d['revision'], content='変更後の本文')
        self.assertEqual(self.call('links.backlinks', target_id=first)['items'], [])

    def test_continuous_chunks_use_codepoints_and_reject_stale_content(self):
        content = 'あ'*4095 + '𠮷😀\r\n後半'
        nid = self.node(content)
        index = self.call('manuscript.index')
        self.assertEqual(index['documents'][0]['chunks'], 2)
        rev = index['documents'][0]['revision']
        a = self.call('document.read_range', node_id=nid, revision=rev, start=0, end=4096)
        b = self.call('document.read_range', node_id=nid, revision=rev, start=4096, end=len(content))
        self.assertEqual(a['content'] + b['content'], content)
        self.call('document.write', node_id=nid, revision=rev, content='外部編集')
        with self.assertRaisesRegex(RuntimeError, 'CONFLICT'):
            self.call('document.read_range', node_id=nid, revision=rev, start=0, end=4096)

    def test_timeline_axis_does_not_change_manuscript_order(self):
        nid = self.node()
        original = self.call('project.structure')
        data = self.call('research.get')
        eid = str(uuid.uuid4())
        data['events'].append(dict(id=eid, title='回想', date='十年前', node_id=nid))
        saved = self.call('research.set', revision=data['_revision'], data=data)
        layout = self.call('timeline.layout')
        self.assertEqual(len(layout['unknown']), 1)
        self.call('timeline.update', revision=saved['_revision'], event_id=eid, change=dict(timeline_calendar='gregorian', timeline_precision='day', timeline_start='2020-04-03', timeline_end='', timeline_after='[]'))
        self.assertEqual(self.call('project.structure'), original)
        self.assertEqual(self.call('timeline.layout')['chronological'][0]['event']['date'], '十年前')

    def test_series_pins_overrides_three_way_adoption_and_portable_backup(self):
        created = self.call('series.create', name='連作')
        sid, eid = created['data']['id'], str(uuid.uuid4())
        entity = self.call('series.entity.update', series_id=sid, entity_id=eid, series_revision=created['revision'], revision='', name='吾輩', kind='character', fields={'呼称': '猫', '毛色': '黒'})
        other = self.call('project.create', name='第二巻')['id']
        for pid in [self.pid, other]:
            self.rpc.call('series.attach', dict(project_id=pid, series_id=sid, entity_id=eid, entity_revision=entity['revision'], revision='', overrides={'毛色': {'action': 'set', 'value': '白'}} if pid == self.pid else {}))
        catalog = self.call('series.read', series_id=sid)
        updated = self.call('series.entity.update', series_id=sid, entity_id=eid, series_revision=catalog['revision'], revision=entity['revision'], name='吾輩', kind='character', fields={'呼称': '猫', '毛色': '灰'})
        current = self.call('series.view', series_id=sid, entity_id=eid)
        second = self.rpc.call('series.view', dict(project_id=other, series_id=sid, entity_id=eid))
        self.assertEqual(current['effective_fields']['毛色'], '白')
        self.assertEqual(second['effective_fields']['毛色'], '黒')
        comparison = self.call('series.compare', series_id=sid, entity_id=eid, new_revision=updated['revision'])
        self.assertTrue(comparison['changes'][0]['conflict'])
        with self.assertRaisesRegex(RuntimeError, 'CONFLICT'):
            self.call('series.adopt', series_id=sid, entity_id=eid, new_revision=updated['revision'], revision=current['revision'], resolutions={})
        self.call('series.adopt', series_id=sid, entity_id=eid, new_revision=updated['revision'], revision=current['revision'], resolutions={'毛色': 'use_new_base'})
        self.assertEqual(self.call('series.view', series_id=sid, entity_id=eid)['effective_fields']['毛色'], '灰')
        self.assertEqual(self.rpc.call('series.view', dict(project_id=other, series_id=sid, entity_id=eid))['effective_fields']['毛色'], '黒')
        backup = self.call('backup.create')
        # The project's pinned object is included even when global series are absent.
        import zipfile
        with zipfile.ZipFile(backup['path']) as archive:
            self.assertTrue(any('.novel/series-cache/' in item for item in archive.namelist()))
        with tempfile.TemporaryDirectory() as destination:
            restored = RPC(destination)
            try:
                restored.call('backup.restore_file', {'file_path':backup['path']})
                self.assertEqual(restored.call('series.list', {}), [])
                view = restored.call('series.view', dict(project_id=self.pid,series_id=sid,entity_id=eid))
                self.assertEqual(view['effective_fields']['毛色'], '灰')
            finally:
                restored.close()
        with self.assertRaisesRegex(RuntimeError, 'PERMISSION'):
            self.rpc.call('series.entity.get', dict(project_id=self.pid, series_id=sid, entity_id=eid), actor='pi')


if __name__ == '__main__':
    unittest.main()
