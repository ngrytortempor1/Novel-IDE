"""Deferred CLI acceptance for B129. All data is an isolated synthetic work."""
import hashlib
import json
import pathlib
import tempfile
import unittest
import uuid
from test_core import RPC


class BridgeRetentionTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix="novel-bridge-retention-")
        self.rpc = RPC(self.tmp.name)
        self.pid = self.rpc.call("project.create", {"name": "人工参照保護"})["id"]
        self.root = pathlib.Path(self.tmp.name) / "projects" / self.pid
        self.nid = self.call("node.create", title="人工原稿", kind="scene", content="𠮷と猫。\r\n")["id"]
        self.doc = self.call("document.read", node_id=self.nid)
        self.tid = str(uuid.uuid4())
        self.call("writing_task.plan", task_id=self.tid, scope=[self.nid], goal="人工検査", steps=["点検", "著者比較"])

    def tearDown(self):
        self.rpc.close()
        self.tmp.cleanup()

    def call(self, method, **params):
        return self.rpc.call(method, {"project_id": self.pid, **params})

    def artifact(self):
        return self.call("artifact.create", task_id=self.tid, node_ids=[self.nid],
                         source_revisions={self.nid: self.doc["revision"]}, kind="findings", items=[{"claim": "人工指摘"}])["artifact_id"]

    def expire(self, aid):
        manifest = self.root / ".novel" / "task-artifacts" / aid / "manifest.json"
        value = json.loads(manifest.read_text(encoding="utf-8"))
        value["expires_at"] = 1
        manifest.write_text(json.dumps(value), encoding="utf-8")

    def annotation(self):
        aid = str(uuid.uuid4())
        state = self.call("annotations.list")
        state = self.call("annotations.upsert", revision=state["revision"], annotation={
            "id": aid, "node_id": self.nid, "body_revision": self.doc["revision"],
            "range_unit": "codepoint", "start": 0, "end": 1, "exact": "𠮷", "note": "人工確認",
        })
        return aid, state["revision"]

    def protect(self, artifact_id, kind, anchor_id, anchor_revision):
        state = self.call("artifact.retention.list")
        return self.call("artifact.retention.update", revision=state["revision"], artifact_id=artifact_id,
                         kind=kind, anchor_id=anchor_id, anchor_revision=anchor_revision, protect=True)

    def read(self, aid):
        return self.call("artifact.read_page", task_id=self.tid, node_ids=[self.nid], artifact_id=aid, page=0)

    def test_unresolved_annotation_protects_expired_bytes_across_restart(self):
        artifact = self.artifact()
        annotation, revision = self.annotation()
        self.protect(artifact, "annotation", annotation, revision)
        self.expire(artifact)
        self.rpc.close()
        self.rpc.start()
        self.assertEqual(self.call("artifact.gc")["removed"], 0)
        self.assertEqual(self.read(artifact)["items"][0]["claim"], "人工指摘")
        self.assertEqual(self.call("artifact.list", task_id=self.tid, node_ids=[self.nid])["items"][0]["artifact_id"], artifact)
        self.call("annotations.resolve", revision=revision, annotation_id=annotation, resolved=True)
        self.assertFalse(self.call("artifact.retention.list")["items"][0]["active"])
        self.assertEqual(self.call("artifact.gc")["removed"], 1)

    def test_fixed_version_keeps_references_until_it_is_unpinned(self):
        aid = self.artifact()
        structure = self.root / ".novel" / "structure.json"
        frozen = self.call("milestone.create", name="人工固定版", structure_revision=hashlib.sha256(structure.read_bytes()).hexdigest(),
                           document_revisions={self.nid: self.doc["revision"]})
        row = next(m for m in self.call("milestone.list") if m["id"] == frozen["id"])
        self.protect(aid, "milestone", row["id"], row["revision"])
        self.expire(aid)
        self.assertEqual(self.call("artifact.gc")["removed"], 0)
        self.call("milestone.unpin", milestone_id=row["id"], revision=row["revision"])
        self.assertEqual(self.call("artifact.gc")["removed"], 1)

    def test_incomplete_work_receipt_is_an_automatic_reference(self):
        aid = self.artifact()
        task = self.call("writing_task.get", task_id=self.tid)
        self.call("writing_task.record", task_id=self.tid, revision=task["revision"],
                  receipt={"id": str(uuid.uuid4()), "kind": "findings", "key": "artificial-result", "reference": aid})
        self.expire(aid)
        self.assertEqual(self.call("artifact.gc")["removed"], 0)
        report = self.call("artifact.retention.report", artifact_id=aid)
        self.assertEqual(report["items"][0]["reasons"][0]["kind"], "task")
        task = self.call("writing_task.get", task_id=self.tid)
        self.call("writing_task.cancel", task_id=self.tid, revision=task["revision"])
        self.assertEqual(self.call("artifact.gc")["removed"], 1)

    def test_stale_anchor_and_stale_reference_cas_are_rejected(self):
        aid = self.artifact()
        anchor, revision = self.annotation()
        state = self.protect(aid, "annotation", anchor, revision)
        self.assertEqual(len(state["items"]), 1)
        with self.assertRaisesRegex(RuntimeError, "CONFLICT"):
            self.call("artifact.retention.update", artifact_id=aid, kind="annotation", anchor_id=anchor,
                      anchor_revision=revision, revision="", protect=True)
        self.call("annotations.resolve", revision=revision, annotation_id=anchor, resolved=True)
        with self.assertRaisesRegex(RuntimeError, "CONFLICT"):
            self.protect(aid, "annotation", anchor, revision)
        self.assertEqual(len(self.call("artifact.retention.list")["items"]), 1)

    def test_protection_does_not_bypass_revision_scope_or_page_hash(self):
        aid = self.artifact()
        anchor, revision = self.annotation()
        self.protect(aid, "annotation", anchor, revision)
        self.expire(aid)
        page = self.root / ".novel" / "task-artifacts" / aid / "pages" / "0000.json"
        original = page.read_bytes()
        page.write_text("[]", encoding="utf-8")
        with self.assertRaisesRegex(RuntimeError, "HASH"):
            self.read(aid)
        page.write_bytes(original)
        other = self.call("node.create", title="別原稿", kind="scene", content="人工別範囲")["id"]
        with self.assertRaisesRegex(RuntimeError, "PERMISSION"):
            self.call("artifact.read_page", task_id=self.tid, node_ids=[other], artifact_id=aid, page=0)
        self.call("document.write", node_id=self.nid, revision=self.doc["revision"], content="変更済み")
        with self.assertRaisesRegex(RuntimeError, "STALE"):
            self.read(aid)
        self.assertEqual(self.call("artifact.gc")["removed"], 0)

    def test_damaged_reference_sources_stop_collection_before_any_deletion(self):
        first, second = self.artifact(), self.artifact()
        self.expire(first)
        self.expire(second)
        path = self.root / ".novel" / "writing" / "artifact-retention.json"
        path.write_text('{"schema_version":99,"items":[]}', encoding="utf-8")
        with self.assertRaisesRegex(RuntimeError, "VERSION"):
            self.call("artifact.gc")
        for aid in [first, second]:
            self.assertTrue((self.root / ".novel" / "task-artifacts" / aid).exists())
        self.assertEqual(path.read_text(encoding="utf-8"), '{"schema_version":99,"items":[]}')

    def test_expired_unreferenced_artifact_is_still_collectable(self):
        aid = self.artifact()
        self.expire(aid)
        with self.assertRaisesRegex(RuntimeError, "EXPIRED"):
            self.read(aid)
        self.assertEqual(self.call("artifact.gc")["removed"], 1)
        self.assertEqual(self.call("document.read", node_id=self.nid)["content"], self.doc["content"])

    def test_ai_cannot_add_or_remove_reference_guards(self):
        self.call("ai.grant", node_ids=[self.nid])
        for method in ["artifact.retention.update", "artifact.retention.list", "artifact.gc"]:
            with self.assertRaisesRegex(RuntimeError, "PERMISSION"):
                self.rpc.call(method, {"project_id": self.pid}, actor="pi")


if __name__ == "__main__":
    unittest.main()
