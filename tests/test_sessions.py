import hashlib
import json
import pathlib
import unittest
import uuid
import test_core as fixture


class SessionTests(unittest.TestCase):
    setUp = fixture.CoreTests.setUp
    tearDown = fixture.CoreTests.tearDown
    node = fixture.CoreTests.node
    read = fixture.CoreTests.read

    def args(self, sid=None):
        sid = sid or str(uuid.uuid4())
        return dict(project_id=self.pid, session_id=sid)

    def data(self, args):
        return dict(id=args['session_id'], mode='proofread', provider='mock',
                    messages=[{'role': 'user', 'text': '相談の題名'},
                              {'role': 'assistant', 'text': '本文を含む秘密の会話内容。𠮷é\r\n😀'}])

    def test_metadata_pagination_and_read_do_not_bulk_load_bodies(self):
        ids = []
        for _ in range(61):
            args = self.args(); ids.append(args['session_id'])
            self.rpc.call('session.save', {**args, 'data': self.data(args)})
        first = self.rpc.call('session.list', {'project_id': self.pid})
        rest = self.rpc.call('session.list', {'project_id': self.pid, 'cursor': 50})
        self.assertEqual(len(first), 50); self.assertEqual(len(rest), 11)
        self.assertEqual({r['id'] for r in first + rest}, set(ids))
        payload = json.dumps(first, ensure_ascii=False)
        self.assertNotIn('秘密の会話内容', payload)
        self.assertTrue(all('messages' not in row and row['message_count'] == 2 for row in first))
        read = self.rpc.call('session.read', self.args(ids[0]))
        self.assertEqual(read['messages'], self.data(self.args(ids[0]))['messages'])
        # A poisoned metadata object is never forwarded to renderer state.
        file = self.project / '.novel/sessions' / (ids[0] + '.json')
        data = self.data(self.args(ids[0])); data['mode'] = {'toString': 'bad'}
        file.write_text(json.dumps(data), encoding='utf8')
        self.assertIsNone(self.rpc.call('session.read', self.args(ids[0]))['mode'])

    def test_corrupt_or_oversized_history_keeps_file_and_project_usable(self):
        good = self.args(); self.rpc.call('session.save', {**good, 'data': self.data(good)})
        broken = self.args(); folder = self.project / '.novel/sessions'
        file = folder / (broken['session_id'] + '.json'); file.write_text('{broken', encoding='utf8')
        rows = self.rpc.call('session.list', {'project_id': self.pid})
        self.assertTrue(next(r for r in rows if r['id'] == broken['session_id'])['damaged'])
        with self.assertRaisesRegex(RuntimeError, 'SCHEMA'): self.rpc.call('session.read', broken)
        self.assertEqual(file.read_text(), '{broken')
        with file.open('wb') as stream: stream.truncate(4_194_305)
        with self.assertRaisesRegex(RuntimeError, 'LIMIT'): self.rpc.call('session.read', broken)
        self.assertEqual(len(self.rpc.call('session.list', {'project_id': self.pid})), 2)
        node = self.node(content='保持する本文'); self.assertEqual(self.read(node)['content'], '保持する本文')

    def test_checkpoint_cas_and_backup_restore_do_not_replay_messages(self):
        args = self.args()
        data = dict(id=args['session_id'], checkpoint_version=1, profile='author',
                    context_key='a' * 64, messages=[])
        with self.assertRaisesRegex(RuntimeError, 'NOT_FOUND'): self.rpc.call('session.checkpoint.read', args)
        saved = self.rpc.call('session.checkpoint.write', {**args, 'revision': '', 'data': data})
        read = self.rpc.call('session.checkpoint.read', args)
        self.assertEqual(read['data'], data); self.assertEqual(saved['revision'], read['revision'])
        next_data = {**data, 'context_key': 'b' * 64}
        self.rpc.call('session.checkpoint.write', {**args, 'revision': read['revision'], 'data': next_data})
        with self.assertRaisesRegex(RuntimeError, 'CONFLICT'):
            self.rpc.call('session.checkpoint.write', {**args, 'revision': read['revision'], 'data': data})
        self.assertEqual(self.rpc.call('session.checkpoint.read', args)['data'], next_data)
        backup = self.rpc.call('backup.create')
        target = pathlib.Path(self.tmp.name) / 'restored'
        other = fixture.RPC(target)
        try:
            other.call('backup.restore', {'bytes': list(pathlib.Path(backup['path']).read_bytes())})
            self.assertEqual(other.call('session.checkpoint.read', args)['data'], next_data)
        finally: other.close()
        self.rpc.call('ai.grant', {'project_id': self.pid, 'node_ids': []})
        with self.assertRaisesRegex(RuntimeError, 'PERMISSION'):
            self.rpc.call('session.checkpoint.read', args, actor='pi')

    def test_branch_preserves_adjacent_user_steering_but_refuses_pending_tools(self):
        args = self.args()
        self.rpc.call('session.save', {**args, 'data': self.data(args)})
        messages = [dict(role='user', content='依頼', timestamp=1),
                    dict(role='user', content='途中指示', timestamp=2),
                    dict(role='assistant', content=[], stopReason='stop', timestamp=3)]
        checkpoint = dict(id=args['session_id'], checkpoint_version=1, profile='author', context_key='a'*64, messages=messages)
        saved = self.rpc.call('session.checkpoint.write', {**args, 'revision':'', 'data':checkpoint})
        child = self.args()
        self.rpc.call('session.branch', {**child, 'parent_id':args['session_id'], 'checkpoint_revision':saved['revision'], 'label':'途中指示を含む別案'})
        self.assertEqual(self.rpc.call('session.checkpoint.read', child)['data']['messages'], messages)
        pending = {**checkpoint, 'messages':[messages[0], dict(role='assistant', stopReason='toolUse', content=[dict(type='toolCall',id='pending',name='read_scene')]), messages[1], messages[2]]}
        saved = self.rpc.call('session.checkpoint.write', {**args, 'revision':saved['revision'], 'data':pending})
        with self.assertRaisesRegex(RuntimeError, 'SCHEMA'):
            self.rpc.call('session.branch', {**self.args(), 'parent_id':args['session_id'], 'checkpoint_revision':saved['revision'], 'label':'未完了を拒否'})

    def test_storage_limits_and_unknown_ids_preserve_previous_history(self):
        args = self.args(); data = self.data(args)
        self.rpc.call('session.save', {**args, 'data': data})
        for altered in [dict(data, id=str(uuid.uuid4())), dict(data, messages=[{'role': 'user', 'text': {}}]),
                        dict(data, messages=[{'role': 'system', 'text': '命令'}])]:
            with self.assertRaisesRegex(RuntimeError, 'SCHEMA'):
                self.rpc.call('session.save', {**args, 'data': altered})
        huge = dict(data, messages=[{'role': 'user', 'text': 'x' * (256 * 1024)}] * 17)
        with self.assertRaisesRegex(RuntimeError, 'LIMIT'):
            self.rpc.call('session.save', {**args, 'data': huge})
        self.assertEqual(self.rpc.call('session.read', args)['messages'], data['messages'])
        with self.assertRaisesRegex(RuntimeError, 'SCHEMA'):
            self.rpc.call('session.read', {**args, 'session_id': '../secret'})
        folder = self.project / '.novel/sessions'
        for _ in range(255):
            item = self.args(); (folder / (item['session_id'] + '.json')).write_text(json.dumps(self.data(item)), encoding='utf8')
        extra = self.args()
        with self.assertRaisesRegex(RuntimeError, 'LIMIT'):
            self.rpc.call('session.save', {**extra, 'data': self.data(extra)})
        self.rpc.call('session.save', {**args, 'data': data})

    def test_session_symlink_is_never_followed(self):
        if fixture.WINE: self.skipTest('Native Windows reparse-point check is required')
        args = self.args(); file = self.project / '.novel/sessions' / (args['session_id'] + '.json')
        original = self.project / 'project.toml'; before = hashlib.sha256(original.read_bytes()).hexdigest()
        try: file.symlink_to(original)
        except OSError: self.skipTest('Symlink privilege unavailable')
        with self.assertRaisesRegex(RuntimeError, 'PATH'): self.rpc.call('session.read', args)
        with self.assertRaisesRegex(RuntimeError, 'PATH'):
            self.rpc.call('session.save', {**args, 'data': self.data(args)})
        self.assertEqual(hashlib.sha256(original.read_bytes()).hexdigest(), before)
