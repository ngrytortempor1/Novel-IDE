"""Workspace backups preserve usable storage, user folders and valid settings."""

import io
import json
import pathlib
import tempfile
import unittest
import zipfile

from test_core import RPC


class BackupIntegrityTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory(prefix="novel-backup-integrity-")
        self.addCleanup(temporary.cleanup)
        self.root = pathlib.Path(temporary.name)
        self.counter = 0

    def workspace(self, name="workspace"):
        self.counter += 1
        root = self.root / str(self.counter) / name
        rpc = RPC(root)
        self.addCleanup(rpc.close)
        return root, rpc

    def archive(self, rpc, settings=None, files_only=False):
        original = pathlib.Path(rpc.call("backup.create")["path"])
        result = io.BytesIO()
        with zipfile.ZipFile(original) as archive, zipfile.ZipFile(result, "w") as rewritten:
            for entry in archive.infolist():
                if files_only and entry.is_dir():
                    continue
                rewritten.writestr(
                    entry, settings if entry.filename == "settings.json" and settings is not None else archive.read(entry),
                )
        return result.getvalue()

    def restore(self, rpc, data):
        self.counter += 1
        archive = self.root / f"archive-{self.counter}.zip"
        archive.write_bytes(data)
        return rpc.call("backup.restore_file", {"file_path": str(archive)})

    def test_empty_settings_only_and_library_only_workspaces_roundtrip(self):
        for kind in ["empty", "settings", "library"]:
            for legacy in [False, True]:
                with self.subTest(kind=kind, legacy=legacy):
                    _, source = self.workspace()
                    _, target = self.workspace()
                    if kind == "settings":
                        source.call("settings.set", {"theme": "dark", "reasoningEffort": "high"})
                    if kind == "library":
                        library = source.call("library.create", {"name": "執筆前の資料庫", "theme": "調査"})
                    result = self.restore(target, self.archive(source, files_only=legacy))
                    self.assertEqual(result, {"restored": []})
                    self.assertEqual(target.call("workspace.list"), [])
                    self.assertEqual(target.call("settings.get"), source.call("settings.get"))
                    self.assertEqual(target.call("library.list"), source.call("library.list"))
                    if kind == "library":
                        self.assertEqual(target.call("library.inbox.list", {"library_id": library["id"]})["items"], [])

    def test_new_and_legacy_archives_restore_usable_empty_storage(self):
        source_root, source = self.workspace()
        project = source.call("project.create", {"name": "移行する作品"})["id"]
        library = source.call("library.create", {"name": "未投入の資料庫", "theme": "調査"})["id"]
        custom = pathlib.Path("projects") / project / "assets" / "空の資料フォルダー"
        (source_root / custom).mkdir()
        for legacy in [False, True]:
            with self.subTest(legacy=legacy):
                target_root, target = self.workspace()
                self.restore(target, self.archive(source, files_only=legacy))
                self.assertEqual(target.call("session.list", {"project_id": project}), [])
                self.assertEqual(target.call("library.inbox.list", {"library_id": library})["items"], [])
                if not legacy:
                    self.assertTrue((target_root / custom).is_dir())

    def test_only_generated_paths_are_excluded_not_user_folder_names(self):
        for workspace_name in ["workspace", "backups", ".world-forks", "export-jobs"]:
            with self.subTest(workspace_name=workspace_name):
                source_root, source = self.workspace(workspace_name)
                project = source.call("project.create", {"name": "保存対象の作品"})["id"]
                files = []
                for folder in ["backups", ".world-forks", "export-jobs"]:
                    relative = pathlib.Path("projects") / project / "assets" / folder / "資料.txt"
                    (source_root / relative).parent.mkdir()
                    (source_root / relative).write_bytes("省略してはいけない資料。𠮷\r\n".encode())
                    files.append(relative)
                generated = [
                    pathlib.Path("backups/previous.zip"),
                    pathlib.Path(".world-forks/pending/stage.txt"),
                    pathlib.Path("projects") / project / ".novel/export-jobs/old/output.txt",
                ]
                for relative in generated:
                    (source_root / relative).parent.mkdir(parents=True, exist_ok=True)
                    (source_root / relative).write_bytes(b"generated")
                data = self.archive(source)
                with zipfile.ZipFile(io.BytesIO(data)) as archive:
                    for relative in generated:
                        self.assertNotIn(relative.as_posix(), archive.namelist())
                target_root, target = self.workspace()
                self.restore(target, data)
                for relative in files:
                    self.assertEqual((target_root / relative).read_bytes(), (source_root / relative).read_bytes())

    def test_invalid_settings_type_or_size_never_commits_projects(self):
        _, source = self.workspace()
        source.call("project.create", {"name": "設定検証の作品"})
        source.call("settings.set", {"theme": "dark"})
        for settings in [b"[]", b"null", b'"text"', b"1", b"{}" + b" " * 1_048_576]:
            with self.subTest(size=len(settings), prefix=settings[:10]):
                target_root, target = self.workspace()
                with self.assertRaisesRegex(RuntimeError, "SETTINGS"):
                    self.restore(target, self.archive(source, settings=settings))
                self.assertEqual(target.call("workspace.list"), [])
                self.assertFalse((target_root / "settings.json").exists())
                self.assertFalse(list(target_root.glob(".restore-*")))

    def test_valid_compact_settings_keep_their_bytes_and_remain_readable(self):
        _, source = self.workspace()
        source.call("project.create", {"name": "設定を保持する作品"})
        source.call("settings.set", {"theme": "dark"})
        value = {"theme": "dark", "retained": ["x"] * 160000}
        compact = json.dumps(value, separators=(",", ":")).encode()
        self.assertLess(len(compact), 1_048_576)
        self.assertGreater(len(json.dumps(value, indent=2).encode()), 1_048_576)
        target_root, target = self.workspace()
        self.restore(target, self.archive(source, settings=compact))
        self.assertEqual((target_root / "settings.json").read_bytes(), compact)
        self.assertEqual(target.call("settings.get"), value)

    def test_directory_entries_cannot_escape_or_collide(self):
        for names in [["../escaped/"], ["projects/", "PROJECTS/"]]:
            with self.subTest(names=names):
                target_root, target = self.workspace()
                data = io.BytesIO()
                with zipfile.ZipFile(data, "w") as archive:
                    for name in names:
                        archive.writestr(name, b"")
                with self.assertRaisesRegex(RuntimeError, "PATH"):
                    self.restore(target, data.getvalue())
                self.assertFalse((target_root.parent / "escaped").exists())
                self.assertFalse(list(target_root.glob(".restore-*")))


if __name__ == "__main__":
    unittest.main()
