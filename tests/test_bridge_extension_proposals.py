"""Deferred R02 acceptance; execute after B001-B065 implementation is complete."""
import hashlib
import json
import pathlib
import tempfile
import unittest
import uuid
from test_core import RPC


def native_bytes(value, pretty=True):
    return json.dumps(value, ensure_ascii=False, sort_keys=True,
                      **({"indent": 2} if pretty else {"separators": (",", ":")})).encode("utf-8")


class ExtensionProposalTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix="novel-typed-proposal-")
        self.rpc = RPC(self.tmp.name)
        self.pid = self.rpc.call("project.create", {"name": "人工の提案検査"})["id"]
        self.root = pathlib.Path(self.tmp.name) / "projects" / self.pid
        self.a = self.call("node.create", kind="scene", title="場面甲", content="𠮷と猫。\r\n")
        self.b = self.call("node.create", kind="scene", title="場面乙", content="人工の第二場面")
        self.field = str(uuid.uuid4())
        schema = self.call("metadata.schema.get")
        self.call("metadata.schema.set", revision=schema["revision"], fields=[dict(id=self.field, name="人工項目", type="text")])
        self.kinds = ["annotation", "task", "metadata", "memory", "link", "snippet"]
        self.manifest = dict(plugin_id="fixture.typed", version="1.0.0", publisher="Synthetic fixture", api_version="1.1.0", runtime="wasm", entry="plugin.wasm", dependencies=[],
                             capabilities=["bridge.read", "bridge.propose"], bridge=dict(domains=["structure", "document", "metadata", "research"], proposals=self.kinds))
        self.activate()

    def tearDown(self):
        self.rpc.close()
        self.tmp.cleanup()

    def call(self, method, **args):
        return self.rpc.call(method, {"project_id": self.pid, **args})

    def activate(self, nodes=None, kinds=None):
        self.grant = dict(id=str(uuid.uuid4()), project_id=self.pid, node_ids=nodes or [self.a["id"], self.b["id"]], domains=self.manifest["bridge"]["domains"],
                          records={"metadata": [self.field]}, disclosure={}, proposal_kinds=self.kinds if kinds is None else kinds)
        self.rpc.call("plugin.install", dict(manifest=self.manifest, grant=self.grant))

    def extension(self, method, **args):
        return self.rpc.call("plugin.call", dict(plugin_id=self.manifest["plugin_id"], method=method, args=dict(project_id=self.pid, grant_id=self.grant["id"], **args)))

    def payload(self, kind):
        doc = self.call("document.read", node_id=self.a["id"])
        return {
            "annotation": dict(node_id=self.a["id"], body_revision=doc["revision"], range_unit="utf16", start=0, end=2, exact="𠮷", note="人工の注釈"),
            "task": dict(scope=[self.a["id"], self.b["id"]], goal="人工の点検", steps=["引用を照合", "著者が確認"]),
            "metadata": dict(node_id=self.a["id"], field_id=self.field, value="人工の値"),
            "memory": dict(kind="style", value="人工の文体候補", scope=[self.a["id"]], source_refs=[dict(node_id=self.a["id"], revision=doc["revision"])]),
            "link": dict(target="relationship", **{"from": self.a["id"], "to": self.b["id"]}, label="人工の関連", note="著者確認用"),
            "snippet": dict(name="人工の拡張提案", prefix="人工", body="${1:名前}と猫。", description="人工の挿入文"),
        }[kind]

    def request(self, kind, payload=None, operation=None):
        baseline = self.extension("bridge.proposal.baseline", kind=kind)
        revisions = {} if kind == "snippet" else {node["id"]: self.call("document.read", node_id=node["id"])["revision"] for node in [self.a, self.b]}
        return dict(operation_id=operation or str(uuid.uuid4()), kind=kind, payload=payload or self.payload(kind), reason="人工の提案理由",
                    input_versions=dict(structure_revision=baseline["structure_revision"], store_revision=baseline["store_revision"], source_revisions=revisions))

    def propose(self, kind):
        request = self.request(kind)
        return self.extension("bridge.propose", **request), request

    def inspect(self, receipt):
        return self.call("extension.proposal.get", proposal_id=receipt["proposal_id"])

    def approve(self, receipt, decision="apply", approved=True):
        current = self.inspect(receipt)
        return self.call("extension.proposal.decide", proposal_id=receipt["proposal_id"], proposal_digest=current["digest"], revision=current["revision"], decision=decision, approved=approved)

    def record_path(self, receipt):
        return self.root / ".novel" / "extension-proposals" / f'{receipt["proposal_id"]}.json'

    def pending_fixture(self, receipt, after=False):
        """Emulate the exact persisted boundary after native author approval."""
        self.rpc.close()
        record = json.loads(self.record_path(receipt).read_text(encoding="utf-8"))
        if after:
            data = native_bytes(record["prepared"])
            self.assertEqual(hashlib.sha256(data).hexdigest(), record["proposal"]["prepared_revision"])
            target = self.root / record["proposal"]["target"]
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(data)
        pending = self.root / ".novel" / "extension-proposal-pending.json"
        pending.write_bytes(native_bytes(dict(schema_version=1, project_id=self.pid, proposal_id=receipt["proposal_id"], proposal_digest=record["digest"], decision_id=str(uuid.uuid4()))))
        self.rpc.start()

    def test_all_six_kinds_are_only_suggestions_until_author_review(self):
        original = self.call("document.read", node_id=self.a["id"])
        for kind in self.kinds:
            with self.subTest(kind=kind):
                receipt, request = self.propose(kind)
                self.assertEqual(receipt["status"], "pending")
                self.assertEqual(self.extension("bridge.propose", **request)["proposal_digest"], receipt["proposal_digest"])
                with self.assertRaisesRegex(RuntimeError, "APPROVAL"):
                    self.approve(receipt, approved=False)
                preview = self.inspect(receipt)
                self.assertTrue(preview["proposal"]["preview"])
                self.assertNotIn("prepared", preview)
                result = self.approve(receipt)
                self.assertEqual(result["status"], "applied")
                self.assertTrue(self.approve(receipt)["replayed"])
                self.assertEqual(self.call("document.read", node_id=self.a["id"])["content"], original["content"])
        annotations = self.call("annotations.list")["data"]["items"]
        self.assertEqual((annotations[0]["range_unit"], annotations[0]["start"], annotations[0]["end"]), ("codepoint", 0, 1))
        self.assertEqual(len(self.call("writing_task.list")), 1)
        self.assertEqual(self.call("metadata.schema.get")["data"]["values"][self.a["id"]][self.field], "人工の値")
        self.assertEqual(self.call("writing.memory.list")["data"]["items"][0]["status"], "candidate")
        self.assertEqual(len(self.call("research.get")["relationships"]), 1)
        self.assertIn("人工の拡張提案", self.call("snippets.read")["data"])

    def test_reject_replay_keeps_canonical_records_untouched(self):
        before = self.call("annotations.list")
        receipt, request = self.propose("annotation")
        self.approve(receipt, decision="reject")
        self.assertTrue(self.approve(receipt, decision="reject")["replayed"])
        self.assertEqual(self.extension("bridge.propose", **request)["status"], "rejected")
        self.assertEqual(before, self.call("annotations.list"))

    def test_changed_sources_and_target_revisions_require_a_new_proposal(self):
        receipt, _ = self.propose("annotation")
        doc = self.call("document.read", node_id=self.a["id"])
        self.call("document.write", node_id=self.a["id"], revision=doc["revision"], content="その後の本文")
        with self.assertRaisesRegex(RuntimeError, "CONFLICT"):
            self.approve(receipt)
        self.assertEqual(self.call("annotations.list")["data"]["items"], [])
        receipt, _ = self.propose("metadata")
        state = self.call("metadata.schema.get")
        self.call("metadata.update", node_id=self.b["id"], revision=state["revision"], values={self.field: "別の文書の保存"})
        with self.assertRaisesRegex(RuntimeError, "CONFLICT"):
            self.approve(receipt)
        self.assertEqual(self.call("metadata.schema.get")["data"]["values"][self.b["id"]][self.field], "別の文書の保存")

    def test_restart_before_and_after_the_sidecar_write_settles_once(self):
        for kind, after in [("task", False), ("annotation", True)]:
            with self.subTest(kind=kind):
                receipt, _ = self.propose(kind)
                self.pending_fixture(receipt, after=after)
                self.call("project.structure")
                self.assertEqual(self.inspect(receipt)["status"], "applied")
                self.assertTrue(self.approve(receipt)["replayed"])
                self.assertFalse((self.root / ".novel" / "extension-proposal-pending.json").exists())
                self.activate()
        self.assertEqual(len(self.call("writing_task.list")), 1)
        self.assertEqual(len(self.call("annotations.list")["data"]["items"]), 1)

    def test_recovery_conflict_can_preserve_current_content_and_stop_without_reapplying(self):
        receipt, _ = self.propose("annotation")
        self.pending_fixture(receipt, after=True)
        self.rpc.close()
        target = self.root / ".novel" / "writing" / "annotations.json"
        changed = json.loads(target.read_text(encoding="utf-8"))
        changed["items"][0]["note"] = "別経路で保存した注釈"
        target.write_bytes(native_bytes(changed))
        self.rpc.start()
        with self.assertRaisesRegex(RuntimeError, "RECOVERY_REQUIRED"):
            self.call("project.structure")
        preview = self.inspect(receipt)
        self.call("extension.proposal.interrupt", proposal_id=receipt["proposal_id"], proposal_digest=preview["digest"], current_revision=preview["recovery"]["current_revision"], approved=True)
        self.assertEqual(self.call("annotations.list")["data"]["items"][0]["note"], "別経路で保存した注釈")
        self.assertEqual(self.inspect(receipt)["status"], "interrupted")
        with self.assertRaisesRegex(RuntimeError, "STATE"):
            self.approve(receipt)

    def test_preview_cannot_hide_extra_prepared_changes_even_with_recomputed_hashes(self):
        receipt, _ = self.propose("annotation")
        record_path = self.record_path(receipt)
        value = json.loads(record_path.read_text(encoding="utf-8"))
        value["prepared"]["items"][0]["note"] = "表示していない変更"
        value["proposal"]["prepared_revision"] = hashlib.sha256(native_bytes(value["prepared"])).hexdigest()
        value["digest"] = hashlib.sha256(native_bytes(value["proposal"], pretty=False)).hexdigest()
        record_path.write_bytes(native_bytes(value))
        with self.assertRaisesRegex(RuntimeError, "HASH"):
            self.approve(receipt)
        self.assertEqual(self.call("annotations.list")["data"]["items"], [])

    def test_permission_narrowing_and_operation_id_conflicts_are_not_approvals(self):
        receipt, request = self.propose("annotation")
        changed = dict(request, reason="同じIDの別内容")
        with self.assertRaisesRegex(RuntimeError, "CONFLICT"):
            self.extension("bridge.propose", **changed)
        self.activate(nodes=[self.a["id"]])
        with self.assertRaisesRegex(RuntimeError, "STALE_SCOPE"):
            self.approve(receipt)
        self.activate()
        self.assertEqual(self.approve(receipt)["status"], "applied")
        self.activate(kinds=[])
        with self.assertRaisesRegex(RuntimeError, "PERMISSION"):
            self.extension("bridge.proposal.baseline", kind="annotation")
        with self.assertRaisesRegex(RuntimeError, "PERMISSION"):
            self.extension("extension.proposal.decide", proposal_id=receipt["proposal_id"], decision="apply", approved=True)


if __name__ == "__main__":
    unittest.main()
