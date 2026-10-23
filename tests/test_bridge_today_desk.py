"""B001 deferred CLI acceptance. Run after B001-B065 implementation is complete."""
import json
import pathlib
import tempfile
import unittest
import uuid
from test_core import RPC


class TodayDeskTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix="novel-today-desk-")
        self.rpc = RPC(self.tmp.name)
        self.pid = self.rpc.call("project.create", {"name": "人工の今日の机"})["id"]
        self.root = pathlib.Path(self.tmp.name) / "projects" / self.pid
        self.a = self.call("node.create", kind="scene", title="冒頭", content="𠮷と猫。\r\n")
        self.b = self.call("node.create", kind="scene", title="続き", content="人工の第二場面")
        self.c = self.call("node.create", kind="character", title="人物甲", content="人工設定")
        self.task = self.plan([self.a["id"], self.c["id"]], "設定を参照して推敲")

    def tearDown(self):
        self.rpc.close()
        self.tmp.cleanup()

    def call(self, method, **args):
        return self.rpc.call(method, {"project_id": self.pid, **args})

    def plan(self, ids, goal):
        return self.call("writing_task.plan", task_id=str(uuid.uuid4()), scope=ids, goal=goal, steps=["確認"])

    def goals(self, deadline):
        value = self.call("writing.goals.get")
        value["data"]["deadline"] = deadline
        return self.call("writing.goals.set", revision=value["revision"], data=value["data"])

    def profile(self, **changes):
        return {**dict(node_id=self.a["id"], reference_ids=[self.c["id"]], task_id=self.task["data"]["id"], focus=True, show_task=True,
                       theme="light", font_size=22, wrap=True, line_numbers=False), **changes}

    def params(self, profile=None):
        candidates = self.call("desk.candidates")
        saved = self.call("desk.saved")
        return dict(revision=saved["revision"], operation_id=str(uuid.uuid4()), data_revision=candidates["data_revision"], profile=profile or self.profile())

    def test_workbench_layout_roundtrip_and_validation(self):
        layout = dict(panel="research", referenceVisible=True, sidebar=True, bottom=False, aiVisible=False,
                      split=False, preview=False, writingOpen=False, focusMode=False, deskFocus=False,
                      sidebarWidth=275, assistantWidth=310, ui=dict(accent="violet", density="comfortable",
                      editorFont="serif", lineHeight=2, assistantPosition="right", toolbar=True,
                      proseWidth="40", textFocus="paragraph", typewriter=True, toolbarItems=["ruby", "dialogue"]))
        profile = self.profile(workbench=dict(workflow="reference", layout=layout))
        self.call("desk.save", **self.params(profile))
        self.assertEqual(self.call("desk.saved")["selection"]["profile"]["workbench"], profile["workbench"])
        bad = json.loads(json.dumps(profile))
        bad["workbench"]["layout"]["ui"]["proseWidth"] = "arbitrary"
        with self.assertRaisesRegex(RuntimeError, "SCHEMA"):
            self.call("desk.save", **self.params(bad))
        self.assertEqual(self.call("desk.saved")["selection"]["profile"]["workbench"], profile["workbench"])

    def test_custom_ui_roundtrip_and_invalid_settings_preserve_saved_desk(self):
        # Use the same normalized shape the renderer includes in every saved desk.
        layout = dict(panel="settings", referenceVisible=True, sidebar=True, bottom=False,
                      aiVisible=False, split=False, preview=False, writingOpen=False,
                      focusMode=False, deskFocus=False, sidebarWidth=275, assistantWidth=310,
                      ui=dict(accent="violet", density="comfortable", editorFont="serif",
                              lineHeight=2, assistantPosition="right", toolbar=True,
                              proseWidth="40", textFocus="none", typewriter=False,
                              navigationLabels=True, commandHints=True, reduceMotion=True,
                              toolbarItems=["ruby"], custom=dict(
                                  enabled=True, colors=dict(dark={"surface": "#123456"}, light={"bg": "#fff"}),
                                  fontFamily='"Yu Gothic", sans-serif', editorFontFamily="serif",
                                  fontSize=14, radius=8, sidebarPosition="right",
                                  navigation=[dict(id="explorer", label="私の原稿𠮷", visible=True)],
                                  css='[data-ui-region="titlebar"] { height: 60px; }')))
        profile = self.profile(workbench=dict(workflow="draft", layout=layout))
        saved = self.call("desk.save", **self.params(profile))
        self.rpc.close()
        self.rpc = RPC(self.tmp.name)
        self.assertEqual(self.call("desk.saved")["selection"]["profile"], profile)
        invalid = [
            dict(enabled="yes"), dict(fontSize=21), dict(radius=-1),
            dict(sidebarPosition="top"), dict(fontFamily="serif; color:red"),
            dict(colors=dict(dark={"surface": "url(file:///private)"}, light={})),
            dict(colors=dict(dark={"unknown": "#123456"}, light={})),
            dict(navigation=[dict(id="settings", label="隠す", visible=False)]),
            dict(navigation=[dict(id="explorer", label="原稿", visible=True)] * 2),
            dict(navigation=[dict(id="explorer", label="𠮷" * 21, visible=True)]),
            dict(css="𠮷" * 16385), dict(unknown="unvalidated setting"),
        ]
        for changes in invalid:
            with self.subTest(changes=list(changes)):
                bad = json.loads(json.dumps(profile))
                bad["workbench"]["layout"]["ui"]["custom"].update(changes)
                with self.assertRaisesRegex(RuntimeError, "SCHEMA"):
                    self.call("desk.save", **self.params(bad))
                current = self.call("desk.saved")
                self.assertEqual(current["selection"]["profile"], profile)
                self.assertEqual(current["revision"], saved["revision"])

        for key in ["navigationLabels", "commandHints", "reduceMotion"]:
            with self.subTest(key=key):
                bad = json.loads(json.dumps(profile))
                bad["workbench"]["layout"]["ui"][key] = "yes"
                with self.assertRaisesRegex(RuntimeError, "SCHEMA"):
                    self.call("desk.save", **self.params(bad))
                self.assertEqual(self.call("desk.saved")["revision"], saved["revision"])

    def test_deadline_changes_candidate_priority_without_resuming_waiting_work(self):
        running = self.call("writing_task.get", task_id=self.task["data"]["id"])
        self.call("writing_task.update", task_id=running["data"]["id"], revision=running["revision"], change=dict(
            step_id=running["data"]["steps"][0]["id"], state="running", evidence_refs=[], operation_id=str(uuid.uuid4()), budget_delta=dict(turns=0, tools=0, wall_ms=0)))
        waiting = self.plan([self.b["id"]], "先に著者へ確認")
        self.call("writing_task.ask", task_id=waiting["data"]["id"], revision=waiting["revision"], question=dict(id=str(uuid.uuid4()), question="人工の質問", reason="著者の判断が必要", options=["甲", "乙"]))
        self.goals("2999-01-01")
        ordinary = self.call("desk.candidates")
        self.assertFalse(ordinary["urgent"])
        self.assertEqual(ordinary["items"][0]["node_id"], self.a["id"])
        before = self.call("writing_task.get", task_id=waiting["data"]["id"])
        self.goals("2000-01-01")
        urgent = self.call("desk.candidates")
        self.assertTrue(urgent["urgent"])
        self.assertLess(urgent["days_remaining"], 0)
        self.assertEqual(urgent["items"][0]["node_id"], self.b["id"])
        self.assertEqual(urgent["items"][0]["tasks"][0]["state"], "waiting")
        self.assertEqual(before, self.call("writing_task.get", task_id=waiting["data"]["id"]))

    def test_paging_pins_tasks_goals_structure_and_query(self):
        first = self.call("desk.candidates", limit=1)
        with self.assertRaisesRegex(RuntimeError, "STALE"):
            self.call("desk.candidates", offset=1, limit=1)
        second = self.call("desk.candidates", offset=1, limit=1, revision=first["revision"])
        self.assertNotEqual(first["items"][0]["node_id"], second["items"][0]["node_id"])
        with self.assertRaisesRegex(RuntimeError, "STALE"):
            self.call("desk.candidates", offset=1, limit=1, revision=first["revision"], query="続き")
        self.goals("2000-01-01")
        with self.assertRaisesRegex(RuntimeError, "STALE"):
            self.call("desk.candidates", offset=1, limit=1, revision=first["revision"])
        for change in [lambda: self.plan([self.b["id"]], "追加の未完了作業"),
                       lambda: self.call("node.create", kind="scene", title="新しい構成", content="人工追記")]:
            baseline = self.call("desk.candidates", limit=1)
            change()
            with self.assertRaisesRegex(RuntimeError, "STALE"):
                self.call("desk.candidates", offset=1, limit=1, revision=baseline["revision"])

    def test_save_restart_and_replay_preserve_documents_tasks_and_sources(self):
        document = self.call("document.read", node_id=self.a["id"])
        task = self.call("writing_task.get", task_id=self.task["data"]["id"])
        operations = self.root / ".novel" / "progress" / "operations"
        progress_before = {f.name: f.read_bytes() for f in operations.glob("*.json")}
        args = self.params()
        result = self.call("desk.save", **args)
        self.assertEqual(result["selection"]["profile"], args["profile"])
        self.assertEqual(result["selection"]["source_revisions"][self.a["id"]], document["revision"])
        self.rpc.close()
        self.rpc.start()
        saved = self.call("desk.saved")
        self.assertEqual(saved["revision"], result["revision"])
        self.assertFalse(saved["validation"]["has_changes"])
        self.assertTrue(self.call("desk.save", **args)["replayed"])
        self.assertEqual(self.call("document.read", node_id=self.a["id"]), document)
        self.assertEqual(self.call("writing_task.get", task_id=self.task["data"]["id"]), task)
        self.assertEqual({f.name: f.read_bytes() for f in operations.glob("*.json")}, progress_before)

    def test_changed_documents_require_explicit_current_version_acknowledgement(self):
        self.call("desk.save", **self.params())
        doc = self.call("document.read", node_id=self.a["id"])
        self.call("document.write", node_id=self.a["id"], revision=doc["revision"], content="その後の人工原稿")
        saved = self.call("desk.saved")
        self.assertTrue(saved["validation"]["has_changes"])
        self.assertTrue(any(d["state"] == "changed" for d in saved["validation"]["documents"]))
        args = self.params(saved["selection"]["profile"])
        args.update(restore_from_revision=saved["revision"], validation_revision=saved["validation"]["revision"], acknowledge_changes=False)
        with self.assertRaisesRegex(RuntimeError, "APPROVAL"):
            self.call("desk.save", **args)
        args["acknowledge_changes"] = True
        restored = self.call("desk.save", **args)
        self.assertEqual(restored["selection"]["source_revisions"][self.a["id"]], self.call("document.read", node_id=self.a["id"])["revision"])
        self.assertEqual(self.call("document.read", node_id=self.a["id"])["content"], "その後の人工原稿")

    def test_change_after_review_is_not_hidden_by_an_earlier_acknowledgement(self):
        self.call("desk.save", **self.params())
        saved = self.call("desk.saved")
        args = self.params(saved["selection"]["profile"])
        args.update(restore_from_revision=saved["revision"], validation_revision=saved["validation"]["revision"], acknowledge_changes=True)
        doc = self.call("document.read", node_id=self.c["id"])
        self.call("document.write", node_id=self.c["id"], revision=doc["revision"], content="確認後の設定")
        with self.assertRaisesRegex(RuntimeError, "STALE"):
            self.call("desk.save", **args)
        self.assertEqual(self.call("desk.saved")["revision"], saved["revision"])

    def test_deleted_reference_is_reported_and_not_silently_replaced(self):
        self.call("desk.save", **self.params())
        self.call("node.delete", node_id=self.c["id"])
        saved = self.call("desk.saved")
        self.assertTrue(saved["validation"]["unavailable"])
        self.assertEqual(saved["selection"]["profile"]["reference_ids"], [self.c["id"]])
        args = self.params(saved["selection"]["profile"])
        args.update(restore_from_revision=saved["revision"], validation_revision=saved["validation"]["revision"], acknowledge_changes=True)
        with self.assertRaisesRegex(RuntimeError, "NOT_FOUND"):
            self.call("desk.save", **args)

    def test_old_selection_cannot_overwrite_a_newer_saved_desk(self):
        first = self.params()
        self.call("desk.save", **first)
        second = self.params({**self.profile(), "node_id": self.b["id"], "task_id": None})
        result = self.call("desk.save", **second)
        with self.assertRaisesRegex(RuntimeError, "CONFLICT"):
            self.call("desk.save", **first)
        self.assertEqual(self.call("desk.saved")["revision"], result["revision"])

    def test_scope_layout_types_and_actor_permissions_are_native_checks(self):
        for invalid in [
            {**self.profile(), "reference_ids": [self.a["id"]]},
            {**self.profile(), "node_id": self.c["id"]},
            {**self.profile(), "font_size": 100},
            {**self.profile(), "task_id": str(uuid.uuid4())},
        ]:
            with self.assertRaises(RuntimeError):
                self.call("desk.save", **self.params(invalid))
        self.assertIsNone(self.call("desk.saved")["selection"])
        self.call("ai.grant", node_ids=[self.a["id"]])
        requests = [("desk.candidates", {}), ("desk.saved", {}), ("desk.save", self.params())]
        for method, args in requests:
            with self.subTest(actor="pi", method=method):
                with self.assertRaisesRegex(RuntimeError, "PERMISSION"):
                    self.rpc.call(method, dict(project_id=self.pid, **args), actor="pi")
        manifest = dict(plugin_id="fixture.desk", publisher="Synthetic", version="1.0.0", api_version="1.0.0", runtime="wasm", entry="plugin.wasm", dependencies=[], capabilities=["workspace.read"])
        self.rpc.call("plugin.install", dict(manifest=manifest, grant=dict(project_id=self.pid, node_ids=[self.a["id"]])))
        for method, args in requests:
            with self.subTest(actor="plugin", method=method):
                with self.assertRaisesRegex(RuntimeError, "PERMISSION"):
                    self.rpc.call("plugin.call", dict(plugin_id=manifest["plugin_id"], method=method, args=dict(project_id=self.pid, **args)))

    def test_date_rollover_and_unknown_state_are_preserved(self):
        self.call("desk.save", **self.params())
        path = self.root / ".novel" / "writing" / "today-desk.json"
        data = json.loads(path.read_text(encoding="utf-8"))
        data["selection"]["local_date"] = "2000-01-01"
        path.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
        self.assertTrue(self.call("desk.saved")["validation"]["different_day"])
        data["schema_version"] = 999
        raw = json.dumps(data, ensure_ascii=False).encode("utf-8")
        path.write_bytes(raw)
        with self.assertRaisesRegex(RuntimeError, "VERSION"):
            self.call("desk.saved")
        self.assertEqual(path.read_bytes(), raw)


if __name__ == "__main__":
    unittest.main()
