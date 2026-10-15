"""Deferred B135 CLI acceptance. Only synthetic workspace data and mock proposals."""
import json
import pathlib
import tempfile
import unittest
import uuid
from test_core import RPC


class BridgeMemoryResumeTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix="novel-memory-resume-")
        self.rpc = RPC(self.tmp.name)
        self.pid = self.rpc.call("project.create", {"name": "人工保護停止"})["id"]
        self.nid = self.call("node.create", kind="scene", title="人工原稿", content="保存済み正本𠮷\r\n")["id"]
        self.doc = self.call("document.read", node_id=self.nid)
        self.tid = str(uuid.uuid4())
        self.task = self.call("writing_task.plan", task_id=self.tid, scope=[self.nid], goal="人工確認", steps=["読む", "著者確認"])
        self.incident = str(uuid.uuid4())
        self.content = "再開票へ本文を複製しない人工印。𠮷é🐈\r\n"

    def tearDown(self):
        self.rpc.close()
        self.tmp.cleanup()

    def call(self, method, **params):
        return self.rpc.call(method, {"project_id": self.pid, **params})

    def core(self, method, **params):
        return self.rpc.call(method, params)

    def draft(self, saved=True):
        revision = None
        if saved:
            result = self.call("recovery.write", node_id=self.nid, base_revision=self.doc["revision"], revision="", content=self.content)
            revision = result["revision"]
        return {"project_id": self.pid, "node_id": self.nid, "base_revision": self.doc["revision"],
                "recovery_revision": revision, "status": "saved" if saved else "deferred"}

    def capture(self, drafts=None, stage=None, incident=None, composing=False):
        return self.core("memory.resume.capture", id=incident or self.incident,
                         drafts=drafts or [], stage=stage, omitted=0, partial=False, composing=composing)

    def inspect(self):
        return self.core("memory.resume.inspect", id=self.incident)

    def ack(self, revision, incident=None, checks=None):
        return self.core("memory.resume.acknowledge", id=incident or self.incident, revision=revision,
                         checks=checks or {"drafts": True, "revisions": True, "questions": True, "proposals": True})

    def test_capture_is_metadata_only_and_preserves_manuscript_across_restart(self):
        snapshot = self.capture([self.draft()], {"project_id": self.pid, "task_id": self.tid})
        ticket = snapshot["items"][0]
        self.assertTrue(ticket["drafts"][0]["verified"])
        self.assertFalse(ticket["partial"])
        self.assertNotIn(self.content, json.dumps(snapshot, ensure_ascii=False))
        self.assertEqual(self.call("document.read", node_id=self.nid), self.doc)
        self.rpc.close()
        self.rpc.start()
        compared = self.inspect()["ticket"]
        self.assertEqual(compared["drafts"][0]["disk_state"], "unchanged")
        self.assertEqual(compared["drafts"][0]["recovery_state"], "same")
        self.assertEqual(compared["stage"]["task_state"], "unchanged")
        self.assertEqual(self.call("recovery.read", node_id=self.nid)["content"], self.content)

    def test_ime_deferral_can_be_recaptured_without_erasing_the_initial_stage(self):
        stage = {"project_id": self.pid, "task_id": self.tid, "run_id": str(uuid.uuid4())}
        first = self.capture([self.draft(False)], stage, composing=True)["items"][0]
        self.assertTrue(first["partial"])
        self.assertFalse(first["drafts"][0]["verified"])
        second = self.capture([self.draft()], None)["items"][0]
        self.assertEqual(first["stage"], second["stage"])
        self.assertFalse(second["partial"])
        self.assertTrue(second["drafts"][0]["verified"])

    def test_unreviewed_or_wrong_recovery_revision_is_never_overwritten(self):
        draft = self.draft()
        file = pathlib.Path(self.tmp.name) / "projects" / self.pid / ".novel/recovery" / (self.nid + ".json")
        before = file.read_bytes()
        replay = self.call("recovery.ensure", node_id=self.nid, base_revision=self.doc["revision"], revision="", content=self.content)
        self.assertEqual(replay["revision"], draft["recovery_revision"])
        self.assertEqual(file.read_bytes(), before)
        wrong = {**draft, "recovery_revision": "0" * 64}
        self.assertFalse(self.capture([wrong])["items"][0]["drafts"][0]["verified"])
        self.assertEqual(file.read_bytes(), before)
        self.assertEqual(self.inspect()["ticket"]["drafts"][0]["recovery_state"], "changed")

    def test_pending_proposals_are_compared_without_inferring_applied_or_rejected(self):
        self.call("ai.grant", node_ids=[self.nid])
        proposal = self.rpc.call("ai.propose", {"project_id": self.pid, "node_id": self.nid,
            "base_revision": self.doc["revision"], "after": "人工提案の別本文", "reason": "人工比較"}, actor="pi")
        self.capture([self.draft()])
        self.assertEqual(self.inspect()["ticket"]["proposals"][0]["pending_state"], "same")
        self.assertNotIn("人工提案の別本文", json.dumps(self.core("memory.resume.list"), ensure_ascii=False))
        self.call("ai.apply", proposal_id=proposal["id"], approved=True, proposal_digest=proposal["digest"], base_revision=proposal["revision"])
        result = self.inspect()["ticket"]
        self.assertEqual(result["proposals"][0]["pending_state"], "not_pending")
        self.assertEqual(result["proposals"][0]["source_state"], "changed")
        self.assertEqual(result["drafts"][0]["disk_state"], "changed")

    def test_acknowledgement_requires_all_checks_and_current_cas(self):
        first = self.capture([self.draft(False)])
        with self.assertRaisesRegex(RuntimeError, "STATE"):
            self.ack(first["revision"], checks={"drafts": True})
        second = self.capture([self.draft()])
        with self.assertRaisesRegex(RuntimeError, "CONFLICT"):
            self.ack(first["revision"])
        self.assertTrue(self.ack(second["revision"])["items"][0]["acknowledged"])
        with self.assertRaisesRegex(RuntimeError, "STATE"):
            self.capture()

    def test_unacknowledged_history_is_not_evicted_at_the_capacity_limit(self):
        ids = [str(uuid.uuid4()) for _ in range(9)]
        for incident in ids[:8]:
            result = self.capture(incident=incident)
        with self.assertRaisesRegex(RuntimeError, "LIMIT"):
            self.capture(incident=ids[8])
        self.assertEqual([r["id"] for r in self.core("memory.resume.list")["items"]], ids[:8])
        self.ack(result["revision"], incident=ids[0])
        result = self.capture(incident=ids[8])
        self.assertEqual(len(result["items"]), 8)
        self.assertEqual({r["id"] for r in result["items"]}, set(ids[1:]))

    def test_capture_inspection_and_ack_do_not_settle_or_restart_the_task(self):
        before = self.call("writing_task.get", task_id=self.tid)
        self.capture(stage={"project_id": self.pid, "task_id": self.tid, "session_id": str(uuid.uuid4())})
        inspected = self.inspect()
        self.assertTrue(inspected["ticket"]["partial"])
        self.assertEqual(inspected["ticket"]["stage"]["checkpoint_revision"], "")
        self.ack(inspected["revision"])
        self.assertEqual(self.call("writing_task.get", task_id=self.tid), before)

    def test_unknown_schema_body_injection_and_ai_access_are_rejected(self):
        draft = self.draft(False)
        with self.assertRaisesRegex(RuntimeError, "SCHEMA"):
            self.capture([{**draft, "content": self.content}])
        self.call("ai.grant", node_ids=[self.nid])
        for method in ["memory.resume.capture", "memory.resume.list", "memory.resume.inspect", "memory.resume.acknowledge"]:
            with self.assertRaisesRegex(RuntimeError, "PERMISSION"):
                self.rpc.call(method, {}, actor="pi")
        file = pathlib.Path(self.tmp.name) / "runtime-resume.json"
        text = '{"schema_version":900,"items":[]}'
        file.write_text(text, encoding="utf-8")
        with self.assertRaisesRegex(RuntimeError, "VERSION"):
            self.core("memory.resume.list")
        self.assertEqual(file.read_text(encoding="utf-8"), text)


if __name__ == "__main__":
    unittest.main()
