import tempfile
import unittest
from test_core import RPC


class HardwareRuntimeTests(unittest.TestCase):
    def test_runtime_config_is_main_only_and_cannot_change_guards(self):
        with tempfile.TemporaryDirectory() as root:
            rpc = RPC(root)
            try:
                for actor in ['ui', 'pi', 'plugin']:
                    with self.assertRaisesRegex(RuntimeError, 'PERMISSION'):
                        rpc.call('runtime.configure', {'export_jobs': 1}, actor=actor)
                for value in [0, 3, 5, 100, None, '4']:
                    with self.assertRaisesRegex(RuntimeError, 'SCHEMA'):
                        rpc.call('runtime.configure', {'export_jobs': value}, actor='main')
                with self.assertRaisesRegex(RuntimeError, 'SCHEMA'):
                    rpc.call('runtime.configure', {'export_jobs': 1, 'guard_bytes': 8 * 1024**3}, actor='main')
                for value in [1, 2, 4, 1]:
                    result = rpc.call('runtime.configure', {'export_jobs': value}, actor='main')
                    self.assertEqual(result['export_jobs'], value)
                    self.assertEqual(result['active_exports'], 0)
                with self.assertRaisesRegex(RuntimeError, 'PERMISSION'):
                    rpc.call('project.create', {'name': 'actorの変更を許可しない'}, actor='main')
            finally:
                rpc.close()
