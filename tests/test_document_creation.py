"""A newly created document must remain readable by the same Core."""

import pathlib
import tempfile
import unittest

from test_core import RPC


class DocumentCreationTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory(prefix="novel-document-creation-")
        self.addCleanup(temporary.cleanup)
        self.root = pathlib.Path(temporary.name)
        self.rpc = RPC(self.root)
        self.addCleanup(self.rpc.close)
        self.pid = self.rpc.call("project.create", {"name": "新規原稿の容量検証"})["id"]

    def create(self, **params):
        return self.rpc.call("node.create", {
            "project_id": self.pid, "kind": "scene", "title": "新しい原稿", **params,
        })

    def test_invalid_or_oversized_content_leaves_structure_and_files_unchanged(self):
        project = self.root / "projects" / self.pid
        before = {path.relative_to(project): path.read_bytes() for path in project.rglob("*") if path.is_file()}
        for content, code in [(None, "SCHEMA"), ({}, "SCHEMA"), ("あ" * 6_666_667, "LIMIT")]:
            with self.subTest(code=code, kind=type(content).__name__):
                with self.assertRaisesRegex(RuntimeError, code):
                    self.create(content=content)
                after = {path.relative_to(project): path.read_bytes() for path in project.rglob("*") if path.is_file()}
                self.assertEqual(after, before)
                self.assertEqual(self.rpc.call("project.structure", {"project_id": self.pid})["nodes"], [])

    def test_utf8_boundary_and_omitted_content_are_readable(self):
        content = "あ" * 6_666_666 + "ab"
        self.assertEqual(len(content.encode()), 20_000_000)
        for params, expected in [({"content": content}, content), ({}, "")]:
            node = self.create(**params)
            result = self.rpc.call("document.read", {"project_id": self.pid, "node_id": node["id"]})
            self.assertEqual(result["content"], expected)


if __name__ == "__main__":
    unittest.main()
