"""Trusted device configuration must not become an executable path in a preset."""
import json
import os
import pathlib
import shutil
import tempfile
import time
import unittest

from test_core import RPC, ROOT, wire_path


class ExportToolsTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = pathlib.Path(temporary.name)
        self.rpc = RPC(self.root / "workspace")
        self.addCleanup(self.rpc.close)
        self.pid = self.rpc.call("project.create", {"name": "変換設定の試験"})["id"]
        self.node = self.rpc.call("node.create", {
            "project_id": self.pid, "kind": "scene", "title": "原稿", "content": "保存する本文。",
        })

    def configure(self, selected, actor="main"):
        return self.rpc.call("export.configure", {"libreoffice": selected}, actor=actor)

    def submit(self):
        return self.rpc.call("export.submit", {
            "project_id": self.pid, "node_ids": [self.node["id"]], "format": "pdf",
            "preset": {"pdf_engine": "libreoffice", "paper": "a4", "font_size": 11, "margin_mm": 20},
        })["job_id"]

    def wait(self, job):
        deadline = time.monotonic() + 30
        while time.monotonic() < deadline:
            result = self.rpc.call("export.status", {"job_id": job})
            if result["state"] not in ("queued", "running"):
                self.assertEqual(result["state"], "succeeded", result)
                return result
            time.sleep(0.03)
        self.fail("export timeout")

    def test_only_main_can_configure_and_invalid_values_do_not_change_manuscripts(self):
        for actor in ["ui", "pi", "plugin"]:
            with self.assertRaisesRegex(RuntimeError, "PERMISSION"):
                self.configure(None, actor)
        for selected in ["relative.exe", "", 12, {}, "bad\0path"]:
            with self.assertRaises(RuntimeError):
                self.configure(selected)
        with self.assertRaisesRegex(RuntimeError, "SCHEMA"):
            self.rpc.call("export.configure", {"libreoffice": None, "extra": True}, actor="main")
        self.configure(None)
        self.assertEqual(self.rpc.call("document.read", {
            "project_id": self.pid, "node_id": self.node["id"],
        })["content"], "保存する本文。")

    def test_ui_only_plugins_cannot_enter_native_execution_registry(self):
        with self.assertRaisesRegex(RuntimeError, "PERMISSION"):
            self.rpc.call("plugin.install", {"manifest": {
                "runtime": "ui", "plugin_id": "fixture.ui", "version": "1.0.0", "api_version": "1.0.0",
                "publisher": "fixture", "capabilities": [], "dependencies": [],
                "ui_profiles": [{"id": "paper", "title": "紙", "ui": {"density": "compact"}}],
            }})

    def test_job_snapshots_device_override_and_never_persists_it_in_project(self):
        directory = self.root / "日本語 空白 # 導入先"
        directory.mkdir()

        def engine(name):
            file = directory / (name + (".exe" if os.name == "nt" else ""))
            if os.name == "nt":
                fixture = pathlib.Path(os.environ.get("NOVEL_TEST_ENGINE", ROOT / "target/windows-converter.exe"))
                self.assertTrue(fixture.is_file(), "Compile tests/fixtures/windows-converter.c before Python tests")
                shutil.copyfile(fixture, file)
                return file
            file.write_text("#!/usr/bin/env python3\nimport pathlib,sys\n"
                            "out=pathlib.Path(sys.argv[sys.argv.index('--outdir')+1])\n"
                            f"(out/'lo-input.pdf').write_bytes({('%PDF-1.7 fixture ' + name).encode()!r})\n", encoding="utf8")
            file.chmod(0o700)
            return file
        first, second, fallback = engine("first"), engine("second"), engine("fallback")
        self.rpc.close()
        self.rpc.env["NOVEL_LIBREOFFICE"] = wire_path(fallback)
        self.rpc.start()
        self.configure(wire_path(first))
        job = self.submit()
        self.configure(wire_path(second))
        result = self.wait(job)
        self.assertEqual(pathlib.Path(result["artifacts"][0]).read_bytes(), b"%PDF-1.7 fixture first")
        next_result = self.wait(self.submit())
        self.assertEqual(pathlib.Path(next_result["artifacts"][0]).read_bytes(), b"%PDF-1.7 fixture second")
        self.configure(None)
        reset_result = self.wait(self.submit())
        self.assertEqual(pathlib.Path(reset_result["artifacts"][0]).read_bytes(), b"%PDF-1.7 fixture fallback")
        records = self.rpc.call("export.list", {"project_id": self.pid})
        saved = json.dumps(records, ensure_ascii=False)
        settings = json.dumps(self.rpc.call("settings.get"), ensure_ascii=False)
        self.assertNotIn(str(first), saved + settings)
        self.assertNotIn(str(second), saved + settings)

    def test_selected_real_libreoffice_generates_pdf_and_reset_restores_environment_fallback(self):
        executable = os.environ.get("NOVEL_LIBREOFFICE")
        if not executable or not pathlib.Path(executable).is_file():
            self.skipTest("optional LibreOffice unavailable")
        self.configure(wire_path(pathlib.Path(executable).resolve()))
        first = self.wait(self.submit())
        self.assertTrue(pathlib.Path(first["artifacts"][0]).read_bytes().startswith(b"%PDF"))
        self.configure(None)
        second = self.wait(self.submit())
        self.assertTrue(pathlib.Path(second["artifacts"][0]).read_bytes().startswith(b"%PDF"))


if __name__ == "__main__":
    unittest.main()
