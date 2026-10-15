"""Deferred CLI acceptance for B137. No network or actual manuscripts."""
import hashlib
import json
import pathlib
import tempfile
import unittest
import uuid
from test_core import RPC


class BridgeResearchResumeTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix="novel-research-resume-")
        self.rpc = RPC(self.tmp.name)
        self.pid = self.rpc.call("project.create", {"name": "人工取材工程"})["id"]
        self.root = pathlib.Path(self.tmp.name) / "projects" / self.pid
        self.nid = self.call("node.create", title="人工場面", kind="scene", content="原稿は変更しない𠮷\r\n")["id"]
        self.tid = str(uuid.uuid4())
        self.call("writing_task.plan", task_id=self.tid, scope=[self.nid], goal="人工の取材確認", steps=["読む", "著者確認"])

    def tearDown(self):
        self.rpc.close()
        self.tmp.cleanup()

    def call(self, method, **params):
        return self.rpc.call(method, {"project_id": self.pid, **params})

    def source(self, article=False):
        quote = "引用は𠮷とéと🐈。"
        source = {"id": str(uuid.uuid4()), "title": "人工引用", "url": "https://example.invalid/artificial",
                  "retrieved_at": 1792029600000, "quote": quote,
                  "selector": {"type": "TextQuoteSelector", "exact": quote},
                  "content_hash": hashlib.sha256(quote.encode()).hexdigest(),
                  "source_type": "web_article" if article else "web_quote"}
        request = {"revision": self.call("research.get")["_revision"], "source": source}
        if article:
            request["markdown"] = "# 人工記事\n\n" + quote
        return request

    def save_and_bookmark(self, request, task=True):
        saved = self.call("sources.clip.ensure", **request)
        params = {"id": request["source"]["id"], "source_id": request["source"]["id"],
                  "research_revision": saved["_revision"], "revision": self.call("research.resume.list")["revision"]}
        if task:
            params["task_id"] = self.tid
        return params, self.call("research.resume.create", **params)

    def test_saved_source_and_task_target_survive_restart_without_running_ai(self):
        task_before = self.call("writing_task.get", task_id=self.tid)
        manuscript = self.call("document.read", node_id=self.nid)
        params, bookmark = self.save_and_bookmark(self.source())
        self.assertFalse(bookmark["replayed"])
        self.rpc.close()
        self.rpc.start()
        restored = self.call("research.resume.get", id=params["id"])
        self.assertEqual(restored["item"]["task_id"], self.tid)
        self.assertEqual(restored["item"]["status"], "paused")
        self.assertEqual(restored["source"]["quote"], "引用は𠮷とéと🐈。")
        self.assertEqual(self.call("writing_task.get", task_id=self.tid), task_before)
        self.assertEqual(self.call("document.read", node_id=self.nid), manuscript)
        self.assertEqual(self.call("research.resume.list", task_id=self.tid)["items"][0]["source_current"], True)

    def test_partial_save_retry_reuses_exact_source_and_bookmark(self):
        request = self.source()
        self.call("sources.clip.ensure", **request)
        self.assertEqual(len(self.call("sources.clip.ensure", **request)["sources"]), 1)
        with self.assertRaisesRegex(RuntimeError, "CONFLICT"):
            self.call("sources.clip.create", **request)
        params, _ = self.save_and_bookmark(request)
        self.assertTrue(self.call("research.resume.create", **params)["replayed"])
        self.assertEqual(len(self.call("research.resume.list")["items"]), 1)
        self.assertEqual(len(self.call("research.get")["sources"]), 1)

    def test_changed_retry_and_changed_saved_article_do_not_overwrite(self):
        request = self.source(article=True)
        self.call("sources.clip.ensure", **request)
        changed = {**request, "source": {**request["source"], "url": "https://example.invalid/other"}}
        with self.assertRaisesRegex(RuntimeError, "CONFLICT"):
            self.call("sources.clip.ensure", **changed)
        article = self.root / "assets" / "web" / (request["source"]["id"] + ".md")
        article.write_text("人工外部編集を保持", encoding="utf-8")
        with self.assertRaisesRegex(RuntimeError, "CONFLICT"):
            self.call("sources.clip.ensure", **request)
        self.assertEqual(article.read_text(encoding="utf-8"), "人工外部編集を保持")

    def test_bookmark_cas_and_operation_identity_prevent_duplicate_rebinding(self):
        params, _ = self.save_and_bookmark(self.source())
        other = self.source()
        saved = self.call("sources.clip.ensure", **other)
        with self.assertRaisesRegex(RuntimeError, "CONFLICT"):
            self.call("research.resume.create", **{**params, "source_id": other["source"]["id"]})
        with self.assertRaisesRegex(RuntimeError, "CONFLICT"):
            self.call("research.resume.create", **{**params, "id": str(uuid.uuid4()), "source_id": other["source"]["id"], "research_revision": saved["_revision"]})
        self.assertEqual(len(self.call("research.resume.list")["items"]), 1)

    def test_changed_or_removed_citation_needs_review_and_preserves_bookmark(self):
        params, _ = self.save_and_bookmark(self.source())
        state = self.call("research.get")
        state["sources"][0]["url"] = "https://example.invalid/new-edition"
        self.call("research.set", revision=state["_revision"], data=state)
        self.assertFalse(self.call("research.resume.list")["items"][0]["source_current"])
        with self.assertRaisesRegex(RuntimeError, "STALE"):
            self.call("research.resume.get", id=params["id"])
        data = self.call("research.get")
        data["sources"] = []
        self.call("research.set", revision=data["_revision"], data=data)
        self.assertFalse(self.call("research.resume.list")["items"][0]["source_current"])
        self.assertEqual(len(self.call("research.resume.list")["items"]), 1)

    def test_completion_is_manual_cas_and_does_not_finish_the_writing_task(self):
        params, original = self.save_and_bookmark(self.source())
        before = self.call("writing_task.get", task_id=self.tid)
        completed = self.call("research.resume.finish", id=params["id"], revision=original["revision"], completed=True)
        self.assertEqual(completed["items"][0]["status"], "done")
        with self.assertRaisesRegex(RuntimeError, "CONFLICT"):
            self.call("research.resume.finish", id=params["id"], revision=original["revision"], completed=False)
        self.assertTrue(self.call("research.resume.create", **params)["replayed"])
        self.assertEqual(self.call("research.resume.get", id=params["id"])["item"]["status"], "done")
        self.assertEqual(self.call("writing_task.get", task_id=self.tid), before)

    def test_foreign_task_cannot_be_bound_and_ai_cannot_operate_bookmarks(self):
        request = self.source()
        saved = self.call("sources.clip.ensure", **request)
        with self.assertRaisesRegex(RuntimeError, "STATE"):
            self.call("research.resume.create", id=request["source"]["id"], source_id=request["source"]["id"],
                      revision="", research_revision=saved["_revision"], task_id=str(uuid.uuid4()))
        self.assertEqual(self.call("research.resume.list")["items"], [])
        self.call("ai.grant", node_ids=[self.nid])
        for method in ["research.resume.list", "research.resume.get", "research.resume.create", "research.resume.finish", "sources.clip.ensure"]:
            with self.assertRaisesRegex(RuntimeError, "PERMISSION"):
                self.rpc.call(method, {"project_id": self.pid}, actor="pi")

    def test_unknown_sidecar_version_is_preserved(self):
        self.save_and_bookmark(self.source())
        path = self.root / ".novel" / "writing" / "research-resume.json"
        content = '{"schema_version":900,"items":[]}'
        path.write_text(content, encoding="utf-8")
        with self.assertRaisesRegex(RuntimeError, "VERSION"):
            self.call("research.resume.list")
        self.assertEqual(path.read_text(encoding="utf-8"), content)


if __name__ == "__main__":
    unittest.main()
