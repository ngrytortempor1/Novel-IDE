"""Deferred R01/R04 native acceptance. All text is a synthetic work."""
import json
import pathlib
import tempfile
import unittest
import uuid
from test_core import RPC


class ExtensionProjectionTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix="novel-extension-projection-")
        self.rpc = RPC(self.tmp.name)
        self.pid = self.rpc.call("project.create", {"name": "人工の共有範囲"})["id"]
        self.root = pathlib.Path(self.tmp.name) / "projects" / self.pid
        self.first = self.call("node.create", kind="scene", title="冒頭", content="𠮷と猫。\r\n" + "あ" * 6000)
        self.last = self.call("node.create", kind="scene", title="結末の秘密", content="最後に明かす人工の秘密")
        self.character = self.call("node.create", kind="character", title="人物甲", content="人工設定")
        self.manifest = dict(plugin_id="fixture.bridge", publisher="Synthetic fixture", version="1.0.0", api_version="1.1.0", runtime="wasm", entry="plugin.wasm", dependencies=[],
                             capabilities=["bridge.read", "bridge.view", "bridge.state"], bridge={"domains": ["structure", "document", "metadata", "research", "annotations", "tasks", "history"]})
        self.activate()

    def tearDown(self):
        self.rpc.close()
        self.tmp.cleanup()

    def call(self, method, **args):
        return self.rpc.call(method, {"project_id": self.pid, **args})

    def activate(self, nodes=None, domains=None, disclosure=None, records=None):
        self.grant = dict(id=str(uuid.uuid4()), project_id=self.pid, node_ids=nodes if nodes is not None else [self.first["id"], self.last["id"], self.character["id"]],
                          domains=domains if domains is not None else self.manifest["bridge"]["domains"], records=records or {}, disclosure=disclosure or {})
        self.rpc.call("plugin.install", {"manifest": self.manifest, "grant": self.grant})

    def extension(self, method, **args):
        return self.rpc.call("plugin.call", {"plugin_id": self.manifest["plugin_id"], "method": method,
                                             "args": {"project_id": self.pid, "grant_id": self.grant["id"], **args}})

    def state_write(self, data, revision="", operation=None):
        return self.extension("bridge.state.set", data=data, revision=revision, operation_id=operation or str(uuid.uuid4()))

    def test_native_owner_grant_domains_and_legacy_bypass(self):
        self.activate(domains=["structure"])
        with self.assertRaisesRegex(RuntimeError, "PERMISSION"):
            self.extension("bridge.read", domain="document", node_id=self.first["id"])
        with self.assertRaisesRegex(RuntimeError, "PERMISSION"):
            self.extension("bridge.scope", grant_id=str(uuid.uuid4()))
        with self.assertRaisesRegex(RuntimeError, "PERMISSION"):
            self.extension("bridge.scope", project_id=str(uuid.uuid4()))
        with self.assertRaisesRegex(RuntimeError, "PERMISSION"):
            self.extension("document.read", node_id=self.first["id"])
        with self.assertRaisesRegex(RuntimeError, "PERMISSION"):
            self.extension("document.write", node_id=self.first["id"], content="変更禁止")
        self.manifest["capabilities"].append("workspace.read")
        with self.assertRaisesRegex(RuntimeError, "PERMISSION"):
            self.activate()

    def test_disclosure_filters_structure_body_history_and_actions(self):
        self.activate(disclosure={"through_node_id": self.first["id"], "pov_id": self.character["id"]})
        scope = self.extension("bridge.scope")
        self.assertNotIn(self.last["id"], scope["node_ids"])
        self.assertIn(self.character["id"], scope["node_ids"])
        rows = self.extension("bridge.read", domain="structure")
        raw = json.dumps(rows, ensure_ascii=False)
        self.assertNotIn("結末の秘密", raw)
        self.assertNotIn("path", raw)
        for domain in ["document", "history"]:
            with self.assertRaisesRegex(RuntimeError, "PERMISSION"):
                self.extension("bridge.read", domain=domain, node_id=self.last["id"])
        with self.assertRaisesRegex(RuntimeError, "PERMISSION"):
            self.extension("bridge.action.check", node_ids=[self.last["id"]])

    def test_deleted_disclosure_anchor_fails_closed(self):
        self.activate(disclosure={"through_node_id": self.first["id"]})
        self.call("node.delete", node_id=self.first["id"])
        with self.assertRaisesRegex(RuntimeError, "STALE_SCOPE"):
            self.extension("bridge.scope")

    def test_document_field_pages_use_codepoints_and_pin_body_revision(self):
        self.activate(nodes=[self.first["id"]])
        listing = self.extension("bridge.read", domain="document", node_id=self.first["id"])
        item = listing["items"][0]
        self.assertTrue(item["partial"])
        args = dict(domain="document", node_id=self.first["id"], revision=listing["revision"], record_token=item["token"], field=["content"], field_offset=0, field_limit=4)
        field = self.extension("bridge.read", **args)
        self.assertEqual(field["value"], "𠮷と猫。")
        self.assertEqual(field["unit"], "codepoint")
        doc = self.call("document.read", node_id=self.first["id"])
        self.call("document.write", node_id=self.first["id"], revision=doc["revision"], content="その後の人工原稿")
        with self.assertRaisesRegex(RuntimeError, "STALE"):
            self.extension("bridge.read", **args)

    def test_paging_requires_initial_revision_and_detects_structure_changes(self):
        page = self.extension("bridge.read", domain="structure", limit=1)
        with self.assertRaisesRegex(RuntimeError, "STALE"):
            self.extension("bridge.read", domain="structure", offset=1, limit=1)
        second = self.extension("bridge.read", domain="structure", offset=1, limit=1, revision=page["revision"])
        self.assertNotEqual(page["items"][0]["token"], second["items"][0]["token"])
        self.call("node.create", kind="scene", title="構成変更", content="人工追記")
        with self.assertRaisesRegex(RuntimeError, "STALE"):
            self.extension("bridge.read", domain="structure", offset=1, limit=1, revision=page["revision"])

    def test_records_with_hidden_reference_endpoints_do_not_leak(self):
        data = self.call("research.get")
        relation = dict(id=str(uuid.uuid4()), **{"from": self.first["id"], "to": self.last["id"]}, label="隠された関係", note="秘密")
        data["relationships"] = [relation]
        self.call("research.set", revision=data["_revision"], data=data)
        self.activate(nodes=[self.first["id"]], records={"research": ["relationships:" + relation["id"]]})
        rows = self.extension("bridge.read", domain="research", section="relationships")
        self.assertEqual(rows["items"], [])

    def test_state_replay_cas_restart_and_scope_isolation(self):
        operation = str(uuid.uuid4())
        first = self.state_write({"cursor": "人工の続行位置"}, operation=operation)
        self.assertNotIn("_operations", first["data"])
        self.assertTrue(self.state_write({"cursor": "人工の続行位置"}, operation=operation)["replayed"])
        with self.assertRaisesRegex(RuntimeError, "CONFLICT"):
            self.state_write({"cursor": "別の内容"}, operation=operation)
        self.rpc.close()
        self.rpc.start()
        self.activate()
        self.assertEqual(self.extension("bridge.state.get")["data"], {"cursor": "人工の続行位置"})
        self.activate(nodes=[self.first["id"]])
        self.assertEqual(self.extension("bridge.state.get")["data"], {})
        self.state_write({"cursor": "狭い範囲"})
        self.activate()
        self.assertEqual(self.extension("bridge.state.get")["revision"], first["revision"])

    def test_stale_knowledge_pages_still_track_the_actual_source_version(self):
        doc = self.call("document.read", node_id=self.first["id"])
        data = self.call("research.get")
        data["knowledge"] = [dict(id=str(uuid.uuid4()), kind="reader", node_id=self.first["id"], revision=doc["revision"], text="人工の知識")]
        self.call("research.set", revision=data["_revision"], data=data)
        first = self.extension("bridge.read", domain="research", section="knowledge")
        self.assertEqual(first["items"][0]["value"]["evidence_state"], "current")
        self.call("document.write", node_id=self.first["id"], revision=doc["revision"], content="知識をまだ照合していない改稿")
        stale = self.extension("bridge.read", domain="research", section="knowledge")
        self.assertEqual(stale["items"][0]["value"]["evidence_state"], "stale")
        current = self.call("document.read", node_id=self.first["id"])
        self.assertEqual(stale["items"][0]["value"]["current_source_revision"], current["revision"])
        self.call("document.write", node_id=self.first["id"], revision=current["revision"], content="未照合のままの二度目の改稿")
        again = self.extension("bridge.read", domain="research", section="knowledge")
        self.assertEqual(again["items"][0]["value"]["evidence_state"], "stale")
        self.assertNotEqual(stale["revision"], again["revision"])
        with self.assertRaisesRegex(RuntimeError, "STALE"):
            self.extension("bridge.read", domain="research", section="knowledge", revision=stale["revision"])

    def test_quota_applies_to_all_approval_profiles_for_one_plugin(self):
        self.state_write({"value": "a" * 36000})
        self.activate(nodes=[self.first["id"]])
        with self.assertRaisesRegex(RuntimeError, "LIMIT"):
            self.state_write({"value": "b" * 36000})
        self.assertEqual(self.extension("bridge.state.get")["data"], {})

    def test_reordering_changes_effective_state_scope_and_rejects_old_round_writes(self):
        self.activate(disclosure={"through_node_id": self.last["id"]})
        old_scope = self.extension("bridge.scope")["scope_fingerprint"]
        self.state_write({"cached": "冒頭も含む人工の集計"})
        structure = self.call("project.structure")
        self.call("node.reorder", parent="", revision=structure["_revision"], node_ids=[self.last["id"], self.first["id"], self.character["id"]])
        scope = self.extension("bridge.scope")
        self.assertNotIn(self.first["id"], scope["node_ids"])
        self.assertNotEqual(scope["scope_fingerprint"], old_scope)
        self.assertEqual(self.extension("bridge.state.get")["data"], {})
        with self.assertRaisesRegex(RuntimeError, "STALE_SCOPE"):
            self.extension("bridge.state.set", scope_fingerprint=old_scope, revision="", operation_id=str(uuid.uuid4()), data={"cached": "古い広い範囲の応答"})
        self.assertEqual(self.extension("bridge.state.get")["data"], {})
        structure = self.call("project.structure")
        self.call("node.reorder", parent="", revision=structure["_revision"], node_ids=[self.first["id"], self.last["id"], self.character["id"]])
        self.assertEqual(self.extension("bridge.state.get")["data"], {"cached": "冒頭も含む人工の集計"})

    def test_task_scope_requires_all_source_documents_and_unapproved_metadata_is_empty(self):
        self.call("writing_task.plan", task_id=str(uuid.uuid4()), goal="公開していない工程", scope=[self.first["id"], self.last["id"]], steps=["照合"])
        self.activate(nodes=[self.first["id"]])
        self.assertEqual(self.extension("bridge.read", domain="tasks")["items"], [])
        self.assertEqual(self.extension("bridge.read", domain="metadata")["items"], [])
        with self.assertRaisesRegex(RuntimeError, "PERMISSION"):
            self.rpc.call("plugin.call", {"project_id": self.pid, "plugin_id": self.manifest["plugin_id"], "method": "bridge.scope", "args": {}}, actor="pi")


if __name__ == "__main__":
    unittest.main()
