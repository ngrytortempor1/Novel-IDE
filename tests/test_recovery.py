import hashlib
import json
import pathlib
import tempfile
import unittest

from test_core import RPC, WINE


class RecoveryTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = pathlib.Path(self.tmp.name)
        self.rpc = RPC(self.root)
        self.pid = self.rpc.call('project.create', {'name': '復旧の物語'})['id']
        self.node = self.rpc.call('node.create', {'project_id': self.pid, 'kind': 'scene', 'title': '元の原稿', 'content': '保存済み。'})
        self.args = {'project_id': self.pid, 'node_id': self.node['id']}
        self.base = self.rpc.call('document.read', self.args)['revision']

    def tearDown(self):
        self.rpc.close()
        self.tmp.cleanup()

    def draft(self, content='未保存。', revision=''):
        return self.rpc.call('recovery.write', {**self.args, 'base_revision': self.base, 'revision': revision, 'content': content})

    def test_crash_roundtrip_preserves_original_unicode_and_cas(self):
        content = '　復旧する原稿。\r\n𠮷・é・😀\r\n\r\n続き。'
        first = self.draft(content)
        self.rpc.p.kill()
        self.rpc.p.wait()
        self.rpc.close()
        self.rpc.start()
        self.assertEqual(self.rpc.call('document.read', self.args)['content'], '保存済み。')
        read = self.rpc.call('recovery.read', self.args)
        self.assertEqual(read['content'], content)
        self.assertEqual(read['base_revision'], self.base)
        self.assertEqual(read['revision'], first['revision'])
        listing = self.rpc.call('recovery.list')
        self.assertEqual(listing['issues'], 0)
        self.assertNotIn('content', listing['entries'][0])
        self.assertEqual(listing['entries'][0]['bytes'], len(content.encode('utf8')))
        with self.assertRaisesRegex(RuntimeError, 'CONFLICT'):
            self.draft('古い呼出元から上書き')
        second = self.draft('さらに新しい未保存分。', first['revision'])
        with self.assertRaisesRegex(RuntimeError, 'CONFLICT'):
            self.rpc.call('recovery.remove', {**self.args, 'revision': first['revision']})
        self.assertEqual(self.rpc.call('recovery.read', self.args)['content'], 'さらに新しい未保存分。')
        self.rpc.call('recovery.remove', {**self.args, 'revision': second['revision']})
        self.assertEqual(self.rpc.call('recovery.list')['entries'], [])

    def test_deleted_original_and_external_change_do_not_delete_draft(self):
        self.draft()
        self.rpc.call('document.write', {**self.args, 'revision': self.base, 'content': '外部の新版。'})
        self.assertEqual(self.rpc.call('recovery.read', self.args)['content'], '未保存。')
        self.rpc.call('node.delete', self.args)
        self.assertEqual(len(self.rpc.call('recovery.list')['entries']), 1)
        record = self.rpc.call('recovery.read', self.args)
        copied = self.rpc.call('node.create', {'project_id': self.pid, 'kind': 'scene', 'title': '復旧コピー', 'content': record['content']})
        self.assertEqual(self.rpc.call('document.read', {'project_id': self.pid, 'node_id': copied['id']})['content'], '未保存。')

    def test_record_and_total_capacity_are_bounded(self):
        self.draft()
        for index in range(31):
            node = self.rpc.call('node.create', {'project_id': self.pid, 'kind': 'scene', 'title': str(index)})
            self.rpc.call('recovery.write', {'project_id': self.pid, 'node_id': node['id'], 'base_revision': hashlib.sha256(b'').hexdigest(), 'revision': '', 'content': '本文。'})
        extra = self.rpc.call('node.create', {'project_id': self.pid, 'kind': 'scene', 'title': '上限'})
        with self.assertRaisesRegex(RuntimeError, 'LIMIT'):
            self.rpc.call('recovery.write', {'project_id': self.pid, 'node_id': extra['id'], 'base_revision': self.base, 'revision': '', 'content': '追加。'})
        self.assertEqual(len(self.rpc.call('recovery.list')['entries']), 32)
        current = self.rpc.call('recovery.read', self.args)
        self.draft('32件でも既存の更新は可能。', current['revision'])
        for entry in self.rpc.call('recovery.list')['entries']:
            self.rpc.call('recovery.remove', {**entry})
        folder = self.root / 'projects' / self.pid / '.novel/recovery'
        with (folder / 'unknown.bin').open('wb') as out:
            out.truncate(64 * 1024 * 1024)
        with self.assertRaisesRegex(RuntimeError, 'LIMIT'):
            self.draft()
        self.assertTrue((folder / 'unknown.bin').exists())

    def test_corrupt_oversized_and_unknown_metadata_are_not_silently_lost(self):
        self.draft()
        file = self.root / 'projects' / self.pid / '.novel/recovery' / f"{self.node['id']}.json"
        record = json.loads(file.read_text())
        record['untrusted_extra'] = '一覧には出さない本文。'
        file.write_text(json.dumps(record), encoding='utf8')
        self.assertNotIn('untrusted_extra', self.rpc.call('recovery.list')['entries'][0])
        file.write_text('{壊れたJSON', encoding='utf8')
        self.assertEqual(self.rpc.call('recovery.list')['issues'], 1)
        with self.assertRaisesRegex(RuntimeError, 'SCHEMA'):
            self.draft()
        self.assertEqual(file.read_text(), '{壊れたJSON')
        with file.open('wb') as out:
            out.truncate(24 * 1024 * 1024 + 1)
        with self.assertRaisesRegex(RuntimeError, 'LIMIT'):
            self.rpc.call('recovery.read', self.args)

    def test_ai_and_path_scope_cannot_read_crash_drafts(self):
        self.draft()
        self.rpc.call('ai.grant', {'project_id': self.pid, 'node_ids': [self.node['id']]})
        for method in ['recovery.list', 'recovery.read', 'recovery.write', 'recovery.remove', 'settings.recover']:
            with self.assertRaisesRegex(RuntimeError, 'PERMISSION'):
                self.rpc.call(method, self.args, actor='pi')
        with self.assertRaisesRegex(RuntimeError, 'SCHEMA|PATH'):
            self.rpc.call('recovery.read', {**self.args, 'node_id': '../../outside'})

    def test_settings_repair_retains_original_and_rejects_valid_reset(self):
        file = self.root / 'settings.json'
        file.write_text('{破損した設定', encoding='utf8')
        with self.assertRaisesRegex(RuntimeError, 'SETTINGS'):
            self.rpc.call('settings.get')
        repaired = self.rpc.call('settings.recover')
        self.assertEqual((self.root / repaired['backup']).read_text(), '{破損した設定')
        self.assertEqual(self.rpc.call('settings.get'), {})
        self.assertEqual(self.rpc.call('document.read', self.args)['content'], '保存済み。')
        with self.assertRaisesRegex(RuntimeError, 'CONFLICT'):
            self.rpc.call('settings.recover')
        with self.assertRaisesRegex(RuntimeError, 'LIMIT'):
            self.rpc.call('settings.set', {'unknown': 'x' * 1_048_576})
        self.assertEqual(self.rpc.call('settings.get'), {})

    def test_backup_roundtrip_includes_drafts(self):
        self.draft('バックアップでも保持。')
        backup = self.rpc.call('backup.create')
        with tempfile.TemporaryDirectory() as destination:
            other = RPC(destination)
            try:
                other.call('backup.restore', {'bytes': list(pathlib.Path(backup['path']).read_bytes())})
                self.assertEqual(other.call('recovery.read', self.args)['content'], 'バックアップでも保持。')
            finally:
                other.close()

    def test_recovery_symlink_is_rejected(self):
        if WINE:
            self.skipTest('Wine maps host symlinks as normal files; native reparse-point check remains required')
        self.draft()
        file = self.root / 'projects' / self.pid / '.novel/recovery' / f"{self.node['id']}.json"
        external = self.root / 'outside.json'
        file.rename(external)
        try:
            file.symlink_to(external)
        except OSError:
            self.skipTest('Symlink privilege unavailable')
        with self.assertRaisesRegex(RuntimeError, 'PATH'):
            self.rpc.call('recovery.read', self.args)
        self.assertEqual(self.rpc.call('recovery.list')['issues'], 1)


if __name__ == '__main__':
    unittest.main()
