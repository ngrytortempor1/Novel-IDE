"""1.6 acceptance additions; real Core and synthetic, isolated workspaces."""
import hashlib
import json
import pathlib
import tempfile
import unittest
import uuid
import zipfile
from test_core import RPC


def uid():
    return str(uuid.uuid4())


class Quality16(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="novel-quality-16-")
        self.root = pathlib.Path(self.temp.name)
        self.rpc = RPC(self.root)
        self.pid = self.rpc.call("project.create", {"name": "1.6人工原稿"})["id"]
        self.project = self.root / "projects" / self.pid

    def tearDown(self):
        self.rpc.close()
        self.temp.cleanup()

    def call(self, method, **params):
        return self.rpc.call(method, {"project_id": self.pid, **params})

    def node(self, content="", title="場面", kind="scene"):
        return self.call("node.create", kind=kind, title=title, content=content)

    def write(self, node, content):
        before = self.call("document.read", node_id=node["id"])
        request = dict(node_id=node["id"], revision=before["revision"], content=content, operation_id=uid())
        return self.call("document.write", **request), request

    def test_i05_short_aliases_do_not_promote_identifier_fragments_or_ambiguous_japanese(self):
        bob = self.node(title="Bobの設定", kind="character")
        summer = self.node(title="夏の一人目", kind="character")
        other = self.node(title="夏の二人目", kind="character")
        for node, names in [(bob, ["Bob"]), (summer, ["夏"]), (other, ["夏"])]:
            state = self.call("aliases.get")
            self.call("aliases.update", revision=state["revision"], node_id=node["id"], names=names)
        text = "Bobcat xBob Bob_x " * 100 + f"Bob (Bob) Bobさん 夏祭り 夏。 [Bob](novel:{bob['id']}) `Bob 夏`"
        scene = self.node(text)
        rows = []
        cursor = None
        while True:
            page = self.call("mentions.query", **dict(limit=1, **({"cursor": cursor} if cursor is not None else {})))
            self.assertEqual(page["kind"], "unlinked_candidate")
            rows.extend(page["items"])
            cursor = page.get("next_cursor")
            if cursor is None:
                break
        self.assertEqual(len(rows), 5)
        self.assertTrue(all(row["node_id"] == scene["id"] for row in rows))
        self.assertEqual([row["alias"] for row in rows], ["Bob", "Bob", "Bob", "夏", "夏"])
        for row in rows[-2:]:
            self.assertTrue(row["ambiguous"])
            self.assertEqual(set(row["candidate_ids"]), {summer["id"], other["id"]})
        formal = self.call("links.backlinks", target_id=bob["id"])
        self.assertEqual(formal["kind"], "formal_link")
        self.assertEqual(len(formal["items"]), 1)
        self.assertEqual(self.call("links.backlinks", target_id=summer["id"])["items"], [])

    def test_i11_origins_at_1000_rejects_overflow_before_manuscript_adoption(self):
        node = self.node("引用𠮷😀と原稿。")
        doc = self.call("document.read", node_id=node["id"])
        params = dict(node_id=node["id"], revision=doc["revision"], start=0, end=4, text="引用𠮷😀", note="人工の由来")
        for i in range(1000):
            self.call("origins.record", **{**params, "note": f"人工の由来{i}"})
        before = self.call("origins.list")
        self.assertEqual(len(before["items"]), 1000)
        self.assertTrue(all(r["position_current"] and r["adoption_confirmed"] for r in before["items"]))
        with self.assertRaisesRegex(RuntimeError, "LIMIT"):
            self.call("origins.record", **params)
        proposal = self.call("document.propose", node_id=node["id"], revision=doc["revision"], after="採用を阻止する人工原稿。")
        with self.assertRaisesRegex(RuntimeError, "LIMIT"):
            self.rpc.call("ai.apply", dict(proposal_id=proposal["id"], proposal_digest=proposal["digest"], base_revision=proposal["revision"], approved=True))
        self.assertEqual(self.call("document.read", node_id=node["id"]), doc)
        self.assertEqual(self.call("origins.list"), before)
        self.rpc.close()
        self.rpc.start()
        self.assertEqual(self.call("origins.list"), before)
        self.assertEqual(self.call("document.read", node_id=node["id"]), doc)

    def test_i02_30_replays_conflicts_and_forced_restarts_preserve_unicode(self):
        node = self.node("最初\r\n｜𠮷野《よしの》😀。")
        for i in range(30):
            with self.subTest(cycle=i):
                expected = f"保存{i}\r\n｜𠮷野《よしの》😀。"
                result, request = self.write(node, expected)
                self.assertTrue(self.call("document.write", **request)["replayed"])
                external = expected + "\r\n外部編集を保持。"
                (self.project / node["path"]).write_bytes(external.encode("utf8"))
                with self.assertRaisesRegex(RuntimeError, "CONFLICT"):
                    self.call("document.write", **request)
                self.assertEqual(self.call("document.read", node_id=node["id"])["content"], external)
                self.write(node, expected)
                self.rpc.p.kill()
                self.rpc.p.wait()
                self.rpc.close()
                self.rpc.start()
                self.assertEqual(self.call("document.read", node_id=node["id"])["content"], expected)
        progress = self.call("writing.progress.query")
        self.assertEqual(progress["recorded_operations"], 60)

    def test_i02_streaming_backup_restores_all_target_file_hashes(self):
        node = self.node("# 題名\r\n｜猫《ねこ》と𠮷😀。")
        self.write(node, "原稿を改稿した。\r\n｜猫《ねこ》")
        assets = self.project / "assets"
        assets.mkdir(exist_ok=True)
        (assets / "大きな人工資料.bin").write_bytes(bytes(range(256)) * 65536)
        library = self.rpc.call("library.create", {"name": "バックアップの人工資料", "theme": "保存と復元"})
        self.rpc.call("library.ingest", dict(library_id=library["id"], id=uid(), title="原資料", content="原資料を保持。"))
        expected = {str(p.relative_to(self.root)).replace("\\", "/"): hashlib.sha256(p.read_bytes()).hexdigest()
                    for p in self.root.rglob("*") if p.is_file() and "backups" not in p.parts and "export-jobs" not in p.parts}
        backup = self.rpc.call("backup.create")
        with zipfile.ZipFile(backup["path"]) as archive:
            self.assertEqual({entry.filename: hashlib.sha256(archive.read(entry)).hexdigest() for entry in archive.infolist() if not entry.is_dir()}, expected)
        with tempfile.TemporaryDirectory(prefix="novel-quality-16-restore-") as restored:
            other = RPC(restored)
            try:
                other.call("backup.restore_file", {"file_path": backup["path"]})
                for name, digest in expected.items():
                    self.assertEqual(hashlib.sha256((pathlib.Path(restored) / name).read_bytes()).hexdigest(), digest, name)
            finally:
                other.close()
        self.assertFalse(list((self.root / "backups").glob("*.tmp")))

    def test_i06_empty_intake_is_not_a_normal_source_and_note_receipts_check_current(self):
        library = self.rpc.call("library.create", {"name": "人工資料庫", "theme": "取得と版照合"})["id"]
        for content in ["", "　\r\n\t"]:
            with self.assertRaisesRegex(RuntimeError, "READER"):
                self.rpc.call("library.ingest", dict(library_id=library, id=uid(), title="空資料", content=content))
        request = dict(library_id=library, note_id=uid(), operation_id=uid(), revision="", title="ノート", content="原文𠮷😀", folder="未分類", tags=[], nature="original", sources=[], links=[])
        saved = self.rpc.call("library.note.write", request)
        self.assertEqual(self.rpc.call("library.note.write", request), saved)
        current = self.rpc.call("library.note.write", {**request, "operation_id": uid(), "revision": saved["revision"], "content": "変更後"})
        with self.assertRaisesRegex(RuntimeError, "CONFLICT"):
            self.rpc.call("library.note.write", request)
        self.assertEqual(self.rpc.call("library.note.read", dict(library_id=library, note_id=request["note_id"])), current)

    def test_i07_32_premises_and_source_update_keep_the_adopted_revision(self):
        lid = self.rpc.call("library.create", {"name": "前提を固定する人工資料", "theme": "採用版"})["id"]
        note_request = dict(library_id=lid, note_id=uid(), revision="", title="原設定", content="甲は左利き", folder="人物", tags=[], nature="original", sources=[], links=[])
        note = self.rpc.call("library.note.write", note_request)
        old = self.call("world_branch.get")
        premises = [dict(id=uid(), kind="adopted", text=f"前提{i}", note_id=note["data"]["id"], source_revision=note["revision"]) for i in range(32)]
        data = dict(schema_version=1, library_id=lid, mode="if", boundary="祭りの日", premises=premises, parent=None)
        branch = self.call("world_branch.save", revision=old["revision"], data=data)
        context = self.call("world_branch.context")
        newer = self.rpc.call("library.note.write", {**note_request, "revision": note["revision"], "content": "甲は右利き"})
        self.assertEqual(self.call("world_branch.context"), context)
        self.assertTrue(all(p["source_revision"] == note["revision"] for p in context["premises"]))
        comparison = self.call("world_branch.compare")
        self.assertTrue(all(row["changed"] and row["current"]["revision"] == newer["revision"] for row in comparison["items"]))
        with self.assertRaisesRegex(RuntimeError, "32"):
            self.call("world_branch.save", revision=branch["revision"], data={**data, "premises": premises + [dict(id=uid(), kind="override", text="超過")]})
        self.assertEqual(self.call("world_branch.get"), branch)

    def test_i09_quote_cannot_extend_past_the_saved_manuscript(self):
        node = self.node("𠮷😀秘密。")
        doc = self.call("document.read", node_id=node["id"])
        use = dict(id=uid(), audience="reader", node_id=node["id"], revision=doc["revision"], start=0, end=len(doc["content"]) + 1, quote=doc["content"])
        fact = dict(id=uid(), text="秘密", reveal=None, learns=[], uses=[use])
        before = self.call("knowledge.get")
        with self.assertRaisesRegex(RuntimeError, "STALE"):
            self.call("knowledge.save", revision=before["revision"], fact=fact)
        self.assertEqual(self.call("knowledge.get"), before)

    def test_i09_exact_document_and_aggregate_boundaries_do_not_silently_truncate(self):
        nodes = [self.node(title=f"文書{i}") for i in range(512)]
        payload = b"a" * (2 * 1024 * 1024)
        for node in nodes[:16]:
            (self.project / node["path"]).write_bytes(payload)
        self.assertEqual(self.call("knowledge.inspect")["checks"], [])
        (self.project / nodes[16]["path"]).write_bytes(b"a")
        with self.assertRaisesRegex(RuntimeError, "32MiB"):
            self.call("knowledge.inspect")
        (self.project / nodes[16]["path"]).write_bytes(b"")
        self.node(title="513文書目")
        with self.assertRaisesRegex(RuntimeError, "512"):
            self.call("knowledge.inspect")

    def test_i12_heading_newline_count_matches_the_display_definition(self):
        self.node("#\n次の行")
        self.assertEqual(self.call("writing.progress.query")["current_characters"], 4)

    def test_i13_patch_original_text_is_checked_before_a_proposal_is_persisted(self):
        content = "　𠮷é\r\n琥珀色の鍵。"
        node = self.node(content)
        revision = self.call("document.read", node_id=node["id"])["revision"]
        self.call("ai.grant", node_ids=[node["id"]])
        request = dict(project_id=self.pid, node_id=node["id"], base_revision=revision, reason="人工の原文照合")
        with self.assertRaisesRegex(RuntimeError, "CONFLICT"):
            self.rpc.call("ai.propose", dict(**request, patches=[dict(start=8, end=9, before="は", text="")]), actor="pi")
        self.assertEqual(self.call("ai.proposals"), [])
        self.assertEqual(self.call("document.read", node_id=node["id"])["content"], content)
        proposal = self.rpc.call("ai.propose", dict(**request, patches=[dict(start=1, end=2, before="𠮷", text="吉")]), actor="pi")
        self.assertEqual(proposal["after"], content.replace("𠮷", "吉"))
        self.assertEqual(self.call("document.read", node_id=node["id"])["content"], content)
        self.rpc.close()
        self.rpc.start()
        self.assertEqual(len(self.call("ai.proposals")), 1)

    def test_i14_4096_codepoint_boundary_ranges_rejoin_without_loss(self):
        source = "a" * 4094 + "𠮷😀" + "｜猫《ねこ》\r\n\r\n次の段落。"
        node = self.node(source)
        doc = self.call("document.read", node_id=node["id"])
        pieces = [self.call("document.read_range", node_id=node["id"], revision=doc["revision"], start=start, end=min(len(source), start + 4096))["content"] for start in range(0, len(source), 4096)]
        self.assertEqual("".join(pieces), source)


if __name__ == "__main__":
    unittest.main()
