"""Deferred CLI acceptance for B055; every manuscript is an isolated fixture."""
import json
import pathlib
import tempfile
import unittest
import uuid
from test_core import RPC


class BridgeNodeDeletionTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix="novel-bridge-delete-")
        self.rpc = RPC(self.tmp.name)
        self.pid = self.rpc.call("project.create", {"name": "依存の人工作品"})["id"]
        self.root = pathlib.Path(self.tmp.name) / "projects" / self.pid
        self.old = self.call("node.create", kind="scene", title="削除する場面", content="𠮷と猫。")
        self.new = self.call("node.create", kind="scene", title="代替場面", content="𠮷と猫。")
        self.source = self.call("node.create", kind="scene", title="参照元", content=f'𠮷 [場面](novel:{self.old["id"]})')
        data = self.call("research.get")
        revision = self.call("document.read", node_id=self.old["id"])["revision"]
        data["knowledge"] = [dict(id=str(uuid.uuid4()), kind="reader", node_id=self.old["id"], text="猫を知った", revision=revision)]
        self.call("research.set", revision=data["_revision"], data=data)

    def tearDown(self):
        self.rpc.close()
        self.tmp.cleanup()

    def call(self, method, **params):
        return self.rpc.call(method, {"project_id": self.pid, **params})

    def plan(self):
        params = dict(node_id=self.old["id"], replacements={self.old["id"]: self.new["id"]})
        preview = self.call("node.delete.preview", **params)
        return dict(params, plan_revision=preview["plan_revision"], operation_id=str(uuid.uuid4()))

    def test_native_entrypoint_denies_unreviewed_dependencies_and_ai_access(self):
        with self.assertRaisesRegex(RuntimeError, "DEPENDENCIES"):
            self.call("node.delete", node_id=self.old["id"])
        self.call("ai.grant", node_ids=[self.old["id"], self.new["id"], self.source["id"]])
        with self.assertRaisesRegex(RuntimeError, "PERMISSION"):
            self.rpc.call("node.delete.preview", dict(project_id=self.pid, node_id=self.old["id"]), actor="pi")
        with self.assertRaisesRegex(RuntimeError, "PERMISSION"):
            self.rpc.call("node.delete", dict(project_id=self.pid, **self.plan()), actor="pi")
        self.assertEqual(len(self.call("project.structure")["nodes"]), 3)

    def test_source_revision_is_bound_to_approval_and_repeated_commit_preserves_new_work(self):
        plan = self.plan()
        doc = self.call("document.read", node_id=self.source["id"])
        self.call("document.write", node_id=self.source["id"], revision=doc["revision"], content=doc["content"] + "追記")
        with self.assertRaisesRegex(RuntimeError, "PREFLIGHT"):
            self.call("node.delete", **plan)
        plan = self.plan()
        committed = self.call("node.delete", **plan)
        self.rpc.close()
        self.rpc.start()
        knowledge = self.call("research.get")["knowledge"][0]
        self.assertEqual(knowledge["node_id"], self.new["id"])
        self.assertEqual(knowledge["review_status"], "needs_review")
        doc = self.call("document.read", node_id=self.source["id"])
        self.call("document.write", node_id=self.source["id"], revision=doc["revision"], content="その後の原稿")
        replay = self.call("node.delete", **plan)
        self.assertTrue(replay["replayed"])
        self.assertEqual(replay["review_task_id"], committed["review_task_id"])
        self.assertEqual(self.call("document.read", node_id=self.source["id"])["content"], "その後の原稿")
        self.assertEqual(len(self.call("writing_task.list")), 1)
        self.assertTrue((self.root / self.old["path"]).is_file())

    def test_restart_completes_pending_record_before_regular_ui_reads(self):
        result = self.call("node.delete", **self.plan())
        self.rpc.close()
        receipt = self.root / ".novel" / "node-delete-receipts" / f'{result["operation_id"]}.json'
        record = json.loads(receipt.read_text(encoding="utf-8"))
        objects = self.root / ".novel" / "objects"
        (self.root / ".novel" / "structure.json").write_bytes((objects / record["before_structure"]).read_bytes())
        for change in record["changes"] + record["sidecars"]:
            target = self.root / change["path"]
            if change["before"] is None:
                target.unlink(missing_ok=True)
            else:
                target.write_bytes((objects / change["before"]).read_bytes())
        task = self.root / ".novel" / "writing" / "tasks" / f'{record["review_task"]["id"]}.json'
        task.unlink()
        receipt.unlink()
        pending = self.root / ".novel" / "node-delete-pending.json"
        pending.write_text(json.dumps(record, ensure_ascii=False), encoding="utf-8")
        self.rpc.start()
        structure = self.call("project.structure")
        self.assertNotIn(self.old["id"], [node["id"] for node in structure["nodes"]])
        self.assertIn(f'novel:{self.new["id"]}', self.call("document.read", node_id=self.source["id"])["content"])
        self.assertEqual(len(self.call("writing_task.list")), 1)
        self.assertFalse(pending.exists())
        self.assertTrue(receipt.exists())

    def test_unchanged_target_text_does_not_allow_proposal_from_before_structure_change(self):
        self.call("ai.grant", node_ids=[self.old["id"], self.new["id"], self.source["id"]])
        doc = self.call("document.read", node_id=self.new["id"])
        proposal = self.rpc.call("ai.propose", dict(project_id=self.pid, node_id=self.new["id"],
                                                  base_revision=doc["revision"], after="構成変更前の提案", reason="人工比較"), actor="pi")
        self.call("node.delete", **self.plan())
        with self.assertRaisesRegex(RuntimeError, "CONFLICT"):
            self.rpc.call("ai.apply", dict(proposal_id=proposal["id"], approved=True,
                                           proposal_digest=proposal["digest"], base_revision=proposal["revision"]))
        self.assertEqual(self.call("document.read", node_id=self.new["id"])["content"], doc["content"])
        self.assertTrue(any(row["id"] == proposal["id"] for row in self.rpc.call("ai.proposals")))
