import tempfile
import unittest
from test_core import RPC


class WritingExperienceTests(unittest.TestCase):
    def test_review_decisions_are_versioned_and_do_not_change_manuscript(self):
        with tempfile.TemporaryDirectory(prefix="novel-review-ui-") as root:
            rpc = RPC(root)
            try:
                pid = rpc.call("project.create", {"name": "推敲表示"})["id"]
                node = rpc.call("node.create", dict(project_id=pid, kind="scene", title="原稿", content="本文"))
                doc = rpc.call("document.read", dict(project_id=pid, node_id=node["id"]))
                data = dict(schema_version=1, items=[dict(key="japanese:rule", basis="source-hash", state="held")])
                saved = rpc.call("revision.ui.set", dict(project_id=pid, revision="", data=data,
                    source_revisions={node["id"]: doc["revision"]}))
                self.assertEqual(rpc.call("revision.ui.get", dict(project_id=pid)), saved)
                self.assertEqual(rpc.call("document.read", dict(project_id=pid, node_id=node["id"]))["content"], "本文")
                with self.assertRaisesRegex(RuntimeError, "CONFLICT"):
                    rpc.call("revision.ui.set", dict(project_id=pid, revision="", data=data, source_revisions={}))
                invalid = dict(schema_version=1, items=[dict(key="a", basis="b", state="invalid")])
                with self.assertRaisesRegex(RuntimeError, "SCHEMA"):
                    rpc.call("revision.ui.set", dict(project_id=pid, revision=saved["revision"], data=invalid, source_revisions={}))
                self.assertEqual(rpc.call("revision.ui.get", dict(project_id=pid)), saved)
            finally:
                rpc.close()

    def test_excerpt_is_bounded_unicode_and_revisioned(self):
        with tempfile.TemporaryDirectory(prefix="novel-excerpt-") as root:
            rpc = RPC(root)
            try:
                pid = rpc.call("project.create", {"name": "抜粋の検証"})["id"]
                content = "𠮷🐈" * 1500
                node = rpc.call("node.create", dict(project_id=pid, kind="character", title="人物", content=content))
                params = dict(project_id=pid, node_id=node["id"])
                doc = rpc.call("document.read", params)
                excerpt = rpc.call("document.excerpt", params)
                self.assertEqual(len(excerpt["content"]), 2048)
                self.assertEqual(excerpt["content"], content[:2048])
                self.assertEqual(excerpt["total"], 3000)
                self.assertTrue(excerpt["truncated"])
                self.assertEqual(excerpt["revision"], doc["revision"])
                self.assertEqual(excerpt["title"], "人物")
                rpc.call("node.delete", params)
                with self.assertRaises(RuntimeError):
                    rpc.call("document.excerpt", params)
            finally:
                rpc.close()
