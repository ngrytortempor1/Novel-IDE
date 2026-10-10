"""Author approval and read-version checks at the Core boundary."""
import unittest
import test_core as fixture


class AIHarnessTests(unittest.TestCase):
    setUp = fixture.CoreTests.setUp
    tearDown = fixture.CoreTests.tearDown
    node = fixture.CoreTests.node
    read = fixture.CoreTests.read
    write = fixture.CoreTests.write

    def test_read_then_external_change_rejects_proposal_before_registration(self):
        node = self.node(content='　𠮷とé。\r\n元の原稿。')
        scope = dict(project_id=self.pid, node_id=node['id'])
        self.rpc.call('ai.grant', dict(project_id=self.pid, node_ids=[node['id']]))
        read = self.rpc.call('document.read', scope, actor='pi')
        self.write(node, '外部で編集した原稿。')
        with self.assertRaisesRegex(RuntimeError, 'CONFLICT'):
            self.rpc.call('ai.propose', {**scope, 'base_revision': read['revision'],
                                        'after': '古い読取からの変更'}, actor='pi')
        self.assertEqual(self.rpc.call('ai.proposals'), [])
        self.assertEqual(self.read(node)['content'], '外部で編集した原稿。')
        latest = self.rpc.call('document.read', scope, actor='pi')
        proposal = self.rpc.call('ai.propose', {**scope, 'base_revision': latest['revision'],
                                              'after': latest['content'] + '追記'}, actor='pi')
        self.assertEqual(proposal['before'], latest['content'])

    def test_exact_review_digest_and_revision_required_to_apply(self):
        node = self.node(content='承認前の原稿。')
        scope = dict(project_id=self.pid, node_id=node['id'])
        self.rpc.call('ai.grant', dict(project_id=self.pid, node_ids=[node['id']]))
        read = self.rpc.call('document.read', scope, actor='pi')
        proposal = self.rpc.call('ai.propose', {**scope, 'base_revision': read['revision'],
                                              'after': '　承認後。\r\n😀'}, actor='pi')
        self.assertEqual(len(proposal['digest']), 64)
        approval = dict(proposal_id=proposal['id'], approved=True,
                        proposal_digest=proposal['digest'], base_revision=proposal['revision'])
        for tamper in [{'proposal_digest': '0' * 64}, {'base_revision': '0' * 64},
                       {'proposal_digest': None}, {'base_revision': None}]:
            with self.assertRaisesRegex(RuntimeError, 'CONFLICT'):
                self.rpc.call('ai.apply', {**approval, **tamper})
            self.assertEqual(self.read(node)['content'], '承認前の原稿。')
        with self.assertRaisesRegex(RuntimeError, 'PERMISSION'):
            self.rpc.call('ai.apply', {**approval, 'project_id': self.pid}, actor='pi')
        self.rpc.call('ai.apply', approval)
        self.assertEqual(self.read(node)['content'], '　承認後。\r\n😀')
        self.assertEqual(self.rpc.call('ai.proposals'), [])

    def test_missing_read_revision_rejected(self):
        node = self.node(content='保持する原稿')
        self.rpc.call('ai.grant', dict(project_id=self.pid, node_ids=[node['id']]))
        with self.assertRaisesRegex(RuntimeError, 'SCHEMA'):
            self.rpc.call('ai.propose', dict(project_id=self.pid, node_id=node['id'],
                                            after='版なしの変更'), actor='pi')
        self.assertEqual(self.rpc.call('ai.proposals'), [])
        self.assertEqual(self.read(node)['content'], '保持する原稿')
