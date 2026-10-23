"""Backup restore must validate settings before committing manuscript data."""

import io
import json
import pathlib
import tempfile
import unittest
import zipfile

from test_core import RPC


class BackupAtomicityTests(unittest.TestCase):
    def setUp(self):
        source = tempfile.TemporaryDirectory()
        target = tempfile.TemporaryDirectory()
        self.addCleanup(source.cleanup)
        self.addCleanup(target.cleanup)
        self.source_root = pathlib.Path(source.name)
        self.target_root = pathlib.Path(target.name)
        self.source = RPC(source.name)
        self.addCleanup(self.source.close)
        self.target = RPC(target.name)
        self.addCleanup(self.target.close)
        self.pid = self.source.call("project.create", {"name": "復元する作品"})["id"]
        self.node = self.source.call("node.create", {
            "project_id": self.pid, "title": "保存済み原稿", "kind": "scene",
            "content": "復元後も残る日本語の本文。",
        })
        self.lid = self.source.call("library.create", {
            "name": "復元する資料庫", "theme": "保存と復元",
        })["id"]
        self.settings = {"theme": "dark", "custom": {"font_size": 19}}
        (self.source_root / "settings.json").write_text(
            json.dumps(self.settings), encoding="utf8",
        )
        backup = self.source.call("backup.create")
        self.valid_archive = pathlib.Path(backup["path"]).read_bytes()
        malformed = io.BytesIO()
        with zipfile.ZipFile(io.BytesIO(self.valid_archive)) as archive:
            with zipfile.ZipFile(malformed, "w") as rewritten:
                for name in archive.namelist():
                    rewritten.writestr(
                        name, b"{invalid JSON" if name == "settings.json" else archive.read(name),
                    )
        self.invalid_archive = malformed.getvalue()

    def snapshot(self):
        # Failed RPCs append diagnostics; compare all saved workspace data.
        return {
            path.relative_to(self.target_root).as_posix(): path.read_bytes()
            for path in self.target_root.rglob("*")
            if path.is_file() and path != self.target_root / "diagnostics.json"
        }

    def assert_restored(self, result):
        self.assertEqual(result["restored"], [self.pid])
        restored = self.target.call("document.read", {
            "project_id": self.pid, "node_id": self.node["id"],
        })
        self.assertEqual(restored["content"], "復元後も残る日本語の本文。")
        self.assertIn(self.lid, [item["id"] for item in self.target.call("library.list")])
        self.assertFalse(list(self.target_root.glob(".restore-*")))

    def test_invalid_settings_leaves_workspace_unchanged_and_retry_succeeds(self):
        existing = self.target.call("project.create", {"name": "既存の作品"})["id"]
        self.target.call("node.create", {
            "project_id": existing, "title": "変更してはいけない原稿", "kind": "scene",
            "content": "この本文を保護する。",
        })
        before = self.snapshot()
        with self.assertRaises(RuntimeError):
            self.target.call("backup.restore", {"bytes": list(self.invalid_archive)})
        self.assertEqual(self.snapshot(), before)
        self.assertEqual([item["id"] for item in self.target.call("workspace.list")], [existing])
        self.assertEqual(self.target.call("library.list"), [])
        self.assertFalse(list(self.target_root.glob(".restore-*")))

        result = self.target.call("backup.restore", {"bytes": list(self.valid_archive)})
        self.assert_restored(result)
        for path, content in before.items():
            self.assertEqual((self.target_root / path).read_bytes(), content)
        self.assertEqual(
            json.loads((self.target_root / "settings.json").read_text(encoding="utf8")),
            self.settings,
        )

    def test_existing_settings_are_retained_even_if_archive_settings_are_invalid(self):
        settings = b'{"theme":"light","custom":{"font_size":24}}\n'
        (self.target_root / "settings.json").write_bytes(settings)
        result = self.target.call("backup.restore", {"bytes": list(self.invalid_archive)})
        self.assert_restored(result)
        self.assertEqual((self.target_root / "settings.json").read_bytes(), settings)


if __name__ == "__main__":
    unittest.main()
