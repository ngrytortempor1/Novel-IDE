"""Deferred CLI acceptance for B133 source revisions; execute after all implementation."""
import hashlib
import json
import pathlib
import tempfile
import unittest
import uuid
from test_core import RPC


class BridgeTaskSourceTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix="novel-task-sources-")
        self.rpc = RPC(self.tmp.name)
        self.pid = self.rpc.call("project.create", {"name": "人工の資料参照"})["id"]
        self.root = pathlib.Path(self.tmp.name) / "projects" / self.pid
        self.nid = self.call("node.create", kind="scene", title="人工原稿", content="原稿は変更しない𠮷\r\n")["id"]
        self.tid = str(uuid.uuid4())
        self.task = self.call("writing_task.plan", task_id=self.tid, scope=[self.nid], goal="資料を照合", steps=["資料確認", "著者比較"])
        self.step = self.task["data"]["steps"][0]["id"]

    def tearDown(self):
        self.rpc.close()
        self.tmp.cleanup()

    def call(self, method, **params):
        return self.rpc.call(method, {"project_id": self.pid, **params})

    def source(self, article=False, title="人工資料"):
        quote = "人工の引用𠮷とéと🐈。"
        sid = str(uuid.uuid4())
        item = {"id": sid, "title": title, "url": "https://example.invalid/" + sid,
                "retrieved_at": 1792029600000, "quote": quote,
                "content_hash": hashlib.sha256(quote.encode()).hexdigest(),
                "selector": {"type": "TextQuoteSelector", "exact": quote},
                "source_type": "web_article" if article else "web_quote"}
        request = {"revision": self.call("research.get")["_revision"], "source": item}
        if article:
            request["markdown"] = "# 人工記事\n\n" + quote
        self.call("sources.clip.create", **request)
        return self.catalog(query=sid)["items"][0]

    def catalog(self, **changes):
        return self.call("sources.catalog", **{"query": "", "offset": 0, "limit": 16, **changes})

    def get(self, step=None):
        return self.call("writing_task.sources.get", task_id=self.tid, step_id=step or self.step)

    def request(self, sources, **changes):
        current = self.get()
        return {"task_id": self.tid, "step_id": self.step, "revision": current["revision"],
                "task_revision": current["task_revision"], "operation_id": str(uuid.uuid4()),
                "sources": [{"source_id": s["source_id"], "source_revision": s["source_revision"]} for s in sources], **changes}

    def update(self, sources, **changes):
        return self.call("writing_task.sources.update", **self.request(sources, **changes))

    def test_references_survive_restart_without_mutating_task_or_manuscript(self):
        source = self.source(article=True)
        manuscript = self.call("document.read", node_id=self.nid)
        saved = self.update([source])
        self.assertTrue(saved["references"][0]["current"])
        path = self.root / ".novel" / "writing" / "task-sources" / (self.tid + ".json")
        raw = path.read_text(encoding="utf-8")
        self.assertNotIn("人工の引用", raw)
        self.assertNotIn("https://", raw)
        self.rpc.close()
        self.rpc.start()
        self.assertEqual(self.get(), {k: v for k, v in saved.items() if k != "replayed"})
        self.assertEqual(self.call("writing_task.get", task_id=self.tid), self.task)
        self.assertEqual(self.call("document.read", node_id=self.nid), manuscript)
        material = self.call("sources.read", source_id=source["source_id"], source_revision=source["source_revision"])
        self.assertIn("人工の引用", material["source"]["quote"])
        self.assertTrue(material["markdown"].startswith("# 人工記事"))

    def test_lost_reply_replay_and_cas_keep_the_current_reference(self):
        first, second = self.source(), self.source(title="別の人工資料")
        request = self.request([first])
        self.call("writing_task.sources.update", **request)
        self.assertTrue(self.call("writing_task.sources.update", **request)["replayed"])
        changed = {**request, "sources": [{"source_id": second["source_id"], "source_revision": second["source_revision"]}]}
        with self.assertRaisesRegex(RuntimeError, "CONFLICT"):
            self.call("writing_task.sources.update", **changed)
        with self.assertRaisesRegex(RuntimeError, "CONFLICT"):
            self.call("writing_task.sources.update", **{**request, "operation_id": str(uuid.uuid4())})
        with self.assertRaisesRegex(RuntimeError, "CONFLICT"):
            self.update([second], task_revision="0" * 64)
        self.assertEqual(self.get()["references"][0]["source_id"], first["source_id"])

    def test_changed_record_requires_explicit_new_revision(self):
        source = self.source()
        self.update([source])
        research = self.call("research.get")
        research["sources"][0]["title"] = "変更した人工資料"
        self.call("research.set", revision=research["_revision"], data=research)
        self.assertFalse(self.get()["references"][0]["current"])
        with self.assertRaisesRegex(RuntimeError, "STALE"):
            self.call("sources.read", source_id=source["source_id"], source_revision=source["source_revision"])
        self.assertFalse(self.update([source])["references"][0]["current"])
        current = self.catalog()["items"][0]
        self.assertTrue(self.update([current])["references"][0]["current"])

    def test_article_bytes_are_part_of_the_revision_even_without_metadata_change(self):
        source = self.source(article=True)
        self.update([source])
        article = self.root / "assets" / "web" / (source["source_id"] + ".md")
        article.write_text("# 変更された人工記事\n\n新しい内容", encoding="utf-8")
        self.assertFalse(self.get()["references"][0]["current"])
        current = self.catalog()["items"][0]
        self.assertNotEqual(current["source_revision"], source["source_revision"])
        with self.assertRaisesRegex(RuntimeError, "STALE"):
            self.call("sources.read", source_id=source["source_id"], source_revision=source["source_revision"])
        self.assertEqual(self.call("sources.read", source_id=current["source_id"], source_revision=current["source_revision"])["markdown"], article.read_bytes().decode("utf-8"))

    def test_deleted_source_and_cancelled_task_can_release_but_not_add(self):
        source = self.source()
        self.update([source])
        research = self.call("research.get")
        research["sources"] = []
        self.call("research.set", revision=research["_revision"], data=research)
        self.assertFalse(self.get()["references"][0]["current"])
        self.call("writing_task.cancel", task_id=self.tid, revision=self.task["revision"])
        self.assertFalse(self.get()["step_active"])
        self.update([])
        with self.assertRaisesRegex(RuntimeError, "STATE"):
            self.update([source])
        self.assertEqual(self.update([])["references"], [])

    def test_owner_step_duplicates_and_content_injection_are_rejected(self):
        source = self.source()
        with self.assertRaisesRegex(RuntimeError, "SCHEMA"):
            self.update([source, source])
        with self.assertRaisesRegex(RuntimeError, "STATE"):
            self.update([source], step_id=str(uuid.uuid4()))
        request = self.request([source])
        request["sources"][0]["quote"] = "混入させない本文"
        with self.assertRaisesRegex(RuntimeError, "SCHEMA"):
            self.call("writing_task.sources.update", **request)
        other = self.rpc.call("project.create", {"name": "別の人工作品"})["id"]
        with self.assertRaisesRegex(RuntimeError, "NOT_FOUND"):
            self.rpc.call("writing_task.sources.get", {"project_id": other, "task_id": self.tid, "step_id": self.step})
        self.assertEqual(self.get()["references"], [])

    def test_unknown_or_corrupt_sidecar_is_preserved(self):
        source = self.source()
        self.update([source])
        path = self.root / ".novel" / "writing" / "task-sources" / (self.tid + ".json")
        original = path.read_bytes()
        future = json.loads(original)
        future["schema_version"] = 999
        path.write_text(json.dumps(future), encoding="utf-8")
        before = path.read_bytes()
        with self.assertRaisesRegex(RuntimeError, "VERSION"):
            self.get()
        self.assertEqual(path.read_bytes(), before)
        path.write_bytes(b"{broken")
        with self.assertRaisesRegex(RuntimeError, "SCHEMA"):
            self.get()
        self.assertEqual(path.read_bytes(), b"{broken")

    def test_catalog_pagination_is_bound_to_the_research_revision(self):
        self.source(title="資料その一")
        self.source(title="資料その二")
        first = self.catalog(limit=1)
        second = self.catalog(limit=1, offset=1, research_revision=first["research_revision"])
        self.assertEqual(first["total"], 2)
        self.assertNotEqual(first["items"][0]["source_id"], second["items"][0]["source_id"])
        self.source(title="資料その三")
        with self.assertRaisesRegex(RuntimeError, "STALE"):
            self.catalog(limit=1, offset=1, research_revision=first["research_revision"])
        with self.assertRaisesRegex(RuntimeError, "SCHEMA"):
            self.catalog(limit=17)

    def test_retired_receipt_never_replays_an_old_reference_change(self):
        source = self.source()
        old = self.request([source])
        self.call("writing_task.sources.update", **old)
        for index in range(66):
            self.update([] if index % 2 == 0 else [source])
        before = self.get()
        with self.assertRaisesRegex(RuntimeError, "CONFLICT"):
            self.call("writing_task.sources.update", **old)
        self.assertEqual(self.get(), before)
        self.assertEqual(len(before["references"]), 1)

    def test_new_native_read_and_reference_apis_do_not_expand_ai_permissions(self):
        source = self.source()
        self.call("ai.grant", node_ids=[self.nid])
        for method, params in [
            ("sources.catalog", {"query": "", "offset": 0, "limit": 16}),
            ("sources.read", {"source_id": source["source_id"], "source_revision": source["source_revision"]}),
            ("writing_task.sources.get", {"task_id": self.tid, "step_id": self.step}),
            ("writing_task.sources.update", self.request([source])),
        ]:
            with self.subTest(method=method), self.assertRaisesRegex(RuntimeError, "PERMISSION"):
                self.rpc.call(method, {"project_id": self.pid, **params}, actor="pi")
