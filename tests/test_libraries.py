"""Real Core integration: synthetic evidence, conflicting interpretations, and independent stories."""
import copy
import hashlib
import json
import pathlib
import tempfile
import unittest
import uuid
import zipfile
from test_core import RPC, ROOT


def uid():
    return str(uuid.uuid4())


class Libraries(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="novel-library-")
        self.root = pathlib.Path(self.temp.name)
        self.rpc = RPC(self.root)
        self.lid = self.rpc.call("library.create", {"name": "人工の原作世界", "theme": "人物と世界設定"})["id"]
        self.pid = self.rpc.call("project.create", {"name": "短編"})["id"]

    def tearDown(self):
        self.rpc.close()
        self.temp.cleanup()

    def call(self, method, **p):
        return self.rpc.call(method, {"library_id": self.lid, **p})

    def source(self, content="人工の原作では、甲と乙は港で出会った。𠮷😀", **kw):
        return self.call("library.ingest", id=uid(), title="原資料", content=content, url="https://example.org/source", source_kind="official", **kw)

    def note(self, sources=None, **kw):
        params = dict(note_id=uid(), revision="", title="二人の関係", content="甲と乙は港で出会った。", folder="人物/関係性", tags=["甲", "乙"], nature="statement", sources=sources or [], links=[])
        params.update(kw)
        return self.call("library.note.write", **params)

    def save_note(self, before, **kw):
        d = before["data"]
        params = dict(note_id=d["id"], revision=before["revision"], title=d["title"], content=d["content"], folder="/".join(d["path"].split("/")[1:-1]), tags=d["tags"], nature=d["nature"], sources=d["sources"], links=d["links"])
        params.update(kw)
        return self.call("library.note.write", **params)

    def branch(self, mode="original", premise=None, pid=None):
        pid = pid or self.pid
        old = self.rpc.call("world_branch.get", {"project_id": pid})
        data = dict(schema_version=1, library_id=self.lid, mode=mode, boundary="第3話の港で分岐", premises=[premise] if premise else [], parent=None)
        return self.rpc.call("world_branch.save", dict(project_id=pid, revision=old["revision"], data=data))

    def adopt(self, note, text="二人は港で出会った"):
        return dict(id=uid(), kind="adopted", text=text, note_id=note["data"]["id"], source_revision=note["revision"])

    def test_sources_are_immutable_deduplicated_and_tampering_is_detected(self):
        s = self.source()
        duplicate = self.source()
        self.assertEqual(s["id"], duplicate["id"])
        read = self.call("library.source.read", source_id=s["id"])
        self.assertEqual(read["content_hash"], hashlib.sha256(read["content"].encode()).hexdigest())
        with self.assertRaisesRegex(RuntimeError, "CONFLICT"):
            self.call("library.ingest", id=s["id"], title="別内容", content="改変", url=s["url"])
        file = self.root / "libraries" / self.lid / s["path"]
        file.write_text("原資料への外部変更", encoding="utf-8")
        with self.assertRaisesRegex(RuntimeError, "HASH"):
            self.call("library.source.read", source_id=s["id"])

    def test_docx_uses_existing_core_import_validation_without_modifying_a_story(self):
        file = self.root / "人工資料.docx"
        with zipfile.ZipFile(ROOT / "templates/export/reference.docx") as before, zipfile.ZipFile(file, "w") as after:
            for row in before.infolist():
                content = before.read(row.filename)
                if row.filename == "word/document.xml":
                    content = '<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>人工の港の資料。𠮷😀</w:t></w:r></w:p></w:body></w:document>'.encode()
                after.writestr(row, content)
        params = dict(library_id=self.lid, file_path=str(file))
        for actor in ["ui", "pi"]:
            with self.assertRaisesRegex(RuntimeError, "PERMISSION"):
                self.rpc.call("library.import_docx_file", params, actor=actor)
        result = self.rpc.call("library.import_docx_file", params, actor="main")
        self.assertIn("人工の港の資料。𠮷😀", result["content"])
        self.assertEqual(self.rpc.call("project.structure", {"project_id": self.pid})["nodes"], [])
        with zipfile.ZipFile(file, "a") as archive:
            archive.writestr("word/media/../bad.png", b"invalid image name")
        with self.assertRaisesRegex(RuntimeError, "PATH"):
            self.rpc.call("library.import_docx_file", params, actor="main")

    def test_job_workspaces_are_core_scoped_and_keep_artifact_versions(self):
        jid = uid()
        job = dict(id=jid, library_id=self.lid, role="collector", work_area="../../outside", results=[{"method": "library.source.read", "data": {"id": uid(), "content_hash": "a" * 64}}])
        self.rpc.call("library.state.write", dict(library_id=self.lid, key="job", id=jid, revision="", data=job), actor="main")
        params = dict(library_id=self.lid, id=jid)
        for actor in ["ui", "pi"]:
            with self.assertRaisesRegex(RuntimeError, "PERMISSION"):
                self.rpc.call("library.job.prepare", params, actor=actor)
        prepared = self.rpc.call("library.job.prepare", params, actor="main")
        self.assertEqual(prepared["work_area"], f".state/work/{jid}")
        area = self.root / "libraries" / self.lid / ".state/work" / jid
        self.assertTrue(area.is_dir())
        artifacts = json.loads((area / "artifacts.json").read_text(encoding="utf-8"))
        self.assertEqual(artifacts["job_id"], jid)
        self.assertEqual(artifacts["artifacts"], job["results"])
        with self.assertRaisesRegex(RuntimeError, "SCHEMA"):
            self.rpc.call("library.job.prepare", dict(params, id="../outside"), actor="main")

    def test_job_pages_bound_bytes_and_keep_every_record(self):
        directory = self.root / "libraries" / self.lid / ".state/job"
        directory.rmdir()  # ZIP restore may omit an empty operational directory.
        params = dict(library_id=self.lid, offset=0)
        self.assertEqual(self.rpc.call("library.state.page", params, actor="main")["items"], [])
        expected = set()
        for index in range(55):
            jid = uid()
            expected.add(jid)
            self.rpc.call("library.state.write", dict(library_id=self.lid, key="job", id=jid, revision="", data=dict(id=jid, padding="人工資料" * 3000)), actor="main")
        found = []
        pages = 0
        while True:
            page = self.rpc.call("library.state.page", params, actor="main")
            self.assertLessEqual(len(json.dumps(page, ensure_ascii=False).encode()), 270000)
            found.extend(row["id"] for row in page["items"])
            pages += 1
            if page["next_offset"] is None:
                break
            params["offset"] = page["next_offset"]
        self.assertGreater(pages, 2)
        self.assertEqual(set(found), expected)
        self.assertEqual(len(found), len(expected))
        with self.assertRaisesRegex(RuntimeError, "PERMISSION"):
            self.rpc.call("library.state.page", params)

    def test_search_finds_original_source_body_and_reports_filtered_totals(self):
        self.source("本文だけにある秘密の港。")
        self.source("別の人工資料。")
        result = self.call("library.search", query="秘密の港")
        self.assertEqual(result["source_total"], 1)
        self.assertEqual(len(result["sources"]), 1)
        self.assertEqual(result["total"], 0)

    def test_shared_usage_rejects_negative_counts_duplicate_reservations_and_future_formats(self):
        params = dict(data={"schema_version": 1, "entries": [{"id": uid(), "kind": "model", "count": -1, "time": 1}]}, revision="")
        with self.assertRaisesRegex(RuntimeError, "SCHEMA"):
            self.rpc.call("research.quota.write", params, actor="main")
        params["data"]["entries"][0]["count"] = 10
        params["data"]["entries"].append(copy.deepcopy(params["data"]["entries"][0]))
        with self.assertRaisesRegex(RuntimeError, "SCHEMA"):
            self.rpc.call("research.quota.write", params, actor="main")
        file = self.root / "research-quota.json"
        file.write_text('{"schema_version":99,"entries":[]}', encoding="utf-8")
        with self.assertRaisesRegex(RuntimeError, "VERSION"):
            self.rpc.call("research.quota.read", actor="main")
        self.assertIn('99', file.read_text(encoding="utf-8"))

    def test_conflicting_interpretations_are_independent_and_have_provenance(self):
        a = self.source()
        b = self.source("ファンの考察では以前から知り合いだった可能性がある。")
        first = self.note([a["id"]])
        second = self.note([b["id"]], title="別解釈", nature="hypothesis", content="実は幼なじみだったかもしれない。")
        rows = self.call("library.catalog")["notes"]
        self.assertEqual(len(rows), 2)
        self.assertEqual({n["nature"] for n in rows}, {"statement", "hypothesis"})
        self.assertNotEqual(first["data"]["sources"], second["data"]["sources"])
        with self.assertRaisesRegex(RuntimeError, "EVIDENCE"):
            self.note()

    def test_move_preserves_id_and_links_and_history_restores_path_and_text(self):
        s = self.source()
        n = self.note([s["id"]])
        linked = self.note([s["id"]], title="相互参照", links=[n["data"]["id"]])
        moved = self.save_note(n, folder="世界設定/港", content="別の内容と𠮷😀")
        self.assertEqual(n["data"]["id"], moved["data"]["id"])
        self.assertFalse((self.root / "libraries" / self.lid / n["data"]["path"]).exists())
        self.assertEqual(self.call("library.note.read", note_id=linked["data"]["id"])["data"]["links"], [n["data"]["id"]])
        history = self.call("library.note.history", note_id=n["data"]["id"])
        self.assertEqual(history[0]["revision"], n["revision"])
        restored = self.call("library.note.restore", note_id=n["data"]["id"], revision=moved["revision"], snapshot_revision=n["revision"])
        self.assertEqual(restored["data"]["content"], n["data"]["content"])
        self.assertEqual(restored["data"]["path"], n["data"]["path"])

    def test_external_author_edits_are_preserved_on_conflict(self):
        n = self.note(nature="original")
        file = self.root / "libraries" / self.lid / n["data"]["path"]
        file.write_text("著者の追記。", encoding="utf-8")
        with self.assertRaisesRegex(RuntimeError, "CONFLICT"):
            self.save_note(n, content="AIの古い提案")
        self.assertEqual(file.read_text(encoding="utf-8"), "著者の追記。")

    def test_operation_receipt_does_not_reapply_an_edit_after_restart(self):
        op = uid()
        n = self.note(nature="original", operation_id=op)
        self.rpc.close(); self.rpc.start()
        replay = self.note(nature="original", operation_id=op, note_id=n["data"]["id"])
        self.assertEqual(n, replay)
        with self.assertRaisesRegex(RuntimeError, "CONFLICT"):
            self.note(nature="original", operation_id=op, note_id=n["data"]["id"], content="異なる再送")

    def test_recovery_replays_a_partially_written_transaction(self):
        base = self.root / "libraries" / self.lid
        journal = {"schema_version": 1, "ops": [{"path": "notes/人工.md", "before": None, "after": "復旧した本文"}, {"path": "notes/人工2.md", "before": None, "after": "次の本文"}]}
        (base / ".state/pending.json").write_text(json.dumps(journal), encoding="utf-8")
        (base / "notes/人工.md").write_text("復旧した本文", encoding="utf-8")
        self.call("library.catalog")
        self.assertEqual((base / "notes/人工2.md").read_text(encoding="utf-8"), "次の本文")
        self.assertFalse((base / ".state/pending.json").exists())

    def test_recovery_keeps_external_conflict_and_unknown_versions(self):
        base = self.root / "libraries" / self.lid
        target = base / "notes/人工.md"; target.write_text("著者が変更", encoding="utf-8")
        journal = base / ".state/pending.json"
        journal.write_text(json.dumps({"schema_version": 1, "ops": [{"path": "notes/人工.md", "before": None, "after": "AI"}]}), encoding="utf-8")
        with self.assertRaisesRegex(RuntimeError, "CONFLICT"):
            self.call("library.catalog")
        self.assertEqual(target.read_text(encoding="utf-8"), "著者が変更")
        journal.write_text('{"schema_version":99,"ops":[]}', encoding="utf-8")
        with self.assertRaisesRegex(RuntimeError, "VERSION"):
            self.call("library.catalog")
        self.assertTrue(journal.exists())

    def test_scope_actor_path_and_private_operational_records(self):
        for actor in ["pi", "plugin"]:
            with self.assertRaisesRegex(RuntimeError, "PERMISSION"):
                self.rpc.call("library.catalog", {"library_id": self.lid}, actor=actor)
        with self.assertRaisesRegex(RuntimeError, "PERMISSION"):
            self.call("library.state.write", key="job", id=uid(), data={})
        for folder in ["../sources", "人物/../../sources", "C:/outside", "CON"]:
            with self.assertRaisesRegex(RuntimeError, "PATH"):
                self.note(nature="original", folder=folder)
        with self.assertRaisesRegex(RuntimeError, "LIMIT"):
            self.source("あ" * 400000)

    def test_raw_note_metadata_cannot_redirect_writes_into_sources(self):
        s = self.source(); n = self.note([s["id"]])
        meta = self.root / "libraries" / self.lid / ".state/notes" / (n["data"]["id"] + ".json")
        data = json.loads(meta.read_text(encoding="utf-8")); data["path"] = s["path"]
        meta.write_text(json.dumps(data), encoding="utf-8")
        with self.assertRaisesRegex(RuntimeError, "PATH"):
            self.call("library.note.read", note_id=n["data"]["id"])

    def test_premises_pin_a_version_and_do_not_follow_updates(self):
        s = self.source(); n = self.note([s["id"]]); premise = self.adopt(n)
        branch = self.branch(premise=premise)
        self.save_note(n, content="資料側で新たな解釈を追加")
        current = self.rpc.call("world_branch.get", {"project_id": self.pid})
        self.assertEqual(current, branch)
        compared = self.rpc.call("world_branch.compare", {"project_id": self.pid})
        self.assertTrue(compared["items"][0]["changed"])
        self.assertEqual(compared["items"][0]["before"]["content"], n["data"]["content"])
        with self.assertRaisesRegex(RuntimeError, "STALE"):
            self.branch(premise={**premise, "id": uid()})

    def test_original_if_and_alternate_universe_are_independent(self):
        n = self.note([self.source()["id"]])
        original = self.branch(premise=self.adopt(n))
        others = []
        for mode in ["if", "au"]:
            pid = self.rpc.call("project.create", {"name": mode})["id"]
            others.append(self.branch(mode, dict(id=uid(), kind="override", text="この作品では幼なじみ"), pid))
        self.assertEqual(self.rpc.call("world_branch.get", {"project_id": self.pid}), original)
        self.assertEqual([r["data"]["mode"] for r in others], ["if", "au"])

    def test_pinned_snapshot_is_not_forgeable_and_unicode_context_is_preserved(self):
        n = self.note([self.source()["id"]]); premise = self.adopt(n, "𠮷😀はこの短編では幼なじみ")
        premise["snapshot"] = {"content": "偽の原資料"}
        b = self.branch(premise=premise)
        self.assertEqual(b["data"]["premises"][0]["snapshot"]["content"], n["data"]["content"])
        context = self.rpc.call("world_branch.context", {"project_id": self.pid})
        self.assertEqual(context["premises"][0]["text"], premise["text"])

    def test_fork_copies_selected_manuscript_and_remaps_links_idempotently(self):
        b = self.branch("if", dict(id=uid(), kind="override", text="分岐した前提"))
        chapter = self.rpc.call("node.create", dict(project_id=self.pid, kind="chapter", title="港"))
        hero = self.rpc.call("node.create", dict(project_id=self.pid, kind="character", title="甲", content="港の人物"))
        scene = self.rpc.call("node.create", dict(project_id=self.pid, kind="scene", title="出会い", parent=chapter["id"], content=f'[甲](novel:{hero["id"]}) と会う。`novel:{hero["id"]}`'))
        self.rpc.call("node.create", dict(project_id=self.pid, kind="scene", title="別の場面", parent=chapter["id"], content="複製しない"))
        args = dict(project_id=self.pid, operation_id=uid(), revision=b["revision"], name="IFの別案", node_ids=[scene["id"], hero["id"]])
        child = self.rpc.call("world_branch.fork", args)
        self.assertEqual(child, self.rpc.call("world_branch.fork", args))
        structure = self.rpc.call("project.structure", {"project_id": child["id"]})
        self.assertEqual({n["title"] for n in structure["nodes"]}, {"甲", "港", "出会い"})
        copied = self.rpc.call("document.read", dict(project_id=child["id"], node_id=child["node_mapping"][scene["id"]]))
        self.assertIn(f'(novel:{child["node_mapping"][hero["id"]]})', copied["content"])
        self.assertIn(f'`novel:{hero["id"]}`', copied["content"])
        self.rpc.call("document.write", dict(project_id=child["id"], node_id=copied["node"]["id"], revision=copied["revision"], content="子で独立編集"))
        self.assertIn("と会う", self.rpc.call("document.read", dict(project_id=self.pid, node_id=scene["id"]))["content"])

    def test_settings_document_connects_to_existing_impact_graph(self):
        b = self.branch(premise=dict(id=uid(), kind="override", text="甲は左利き"))
        setting = self.rpc.call("world_branch.setting", dict(project_id=self.pid, revision=b["revision"]))
        self.assertEqual(setting["kind"], "world")
        self.assertIn("甲は左利き", self.rpc.call("document.read", dict(project_id=self.pid, node_id=setting["id"]))["content"])

    def test_fork_preserves_scene_metadata_aliases_and_pinned_series_overrides(self):
        branch = self.branch("au", dict(id=uid(), kind="override", text="現代の港へ置き換える"))
        hero = self.rpc.call("node.create", dict(project_id=self.pid, kind="character", title="甲", content="港の人物"))
        scene = self.rpc.call("node.create", dict(project_id=self.pid, kind="scene", title="出会い", content=f'[甲](novel:{hero["id"]}) と会う。'))
        self.rpc.call("node.update", dict(project_id=self.pid, node_id=scene["id"], status="revised", memo="守るべき執筆メモ"))
        aliases = self.rpc.call("aliases.get", {"project_id": self.pid})
        self.rpc.call("aliases.update", dict(project_id=self.pid, node_id=hero["id"], revision=aliases["revision"], names=["港の甲"]))
        field = uid()
        meta = self.rpc.call("metadata.schema.get", {"project_id": self.pid})
        meta = self.rpc.call("metadata.schema.set", dict(project_id=self.pid, revision=meta["revision"], fields=[dict(id=field, name="舞台", type="text", options=[])]))
        self.rpc.call("metadata.update", dict(project_id=self.pid, node_id=scene["id"], revision=meta["revision"], values={field: "港"}))
        research = self.rpc.call("research.get", {"project_id": self.pid})
        research["scene_cards"] = [dict(id=uid(), node_id=scene["id"], pov_id=hero["id"], title="再会", conflict="秘密を言えない", turn="甲が決める", consequence="出航する", text="人物の知識に注意")]
        self.rpc.call("research.set", dict(project_id=self.pid, revision=research["_revision"], data=research))
        series = self.rpc.call("series.create", dict(name="人工の共通世界"))
        sid = series["data"]["id"]
        entity = self.rpc.call("series.entity.update", dict(series_id=sid, entity_id=uid(), series_revision=series["revision"], revision="", name="甲", kind="character", fields={"故郷": "港"}))
        binding = self.rpc.call("series.bindings", dict(project_id=self.pid))
        self.rpc.call("series.attach", dict(project_id=self.pid, revision=binding["revision"], series_id=sid, entity_id=entity["data"]["id"], entity_revision=entity["revision"], overrides={"故郷": {"action": "set", "value": "現代の港"}}))
        args = dict(project_id=self.pid, operation_id=uid(), revision=branch["revision"], name="独立した別世界", node_ids=[scene["id"]])
        with self.assertRaisesRegex(RuntimeError, "DEPENDENCIES"):
            self.rpc.call("world_branch.fork", args)
        args["operation_id"] = uid(); args["node_ids"].append(hero["id"])
        child = self.rpc.call("world_branch.fork", args)
        copied = self.rpc.call("project.structure", {"project_id": child["id"]})
        copied_scene = next(n for n in copied["nodes"] if n["id"] == child["node_mapping"][scene["id"]])
        self.assertEqual(copied_scene["status"], "revised"); self.assertEqual(copied_scene["memo"], "守るべき執筆メモ")
        card = self.rpc.call("research.get", {"project_id": child["id"]})["scene_cards"][0]
        self.assertEqual(card["pov_id"], child["node_mapping"][hero["id"]]); self.assertEqual(card["title"], "再会")
        child_meta = self.rpc.call("metadata.schema.get", {"project_id": child["id"]})
        self.assertEqual(child_meta["data"]["values"][copied_scene["id"]][field], "港")
        view = self.rpc.call("series.view", dict(project_id=child["id"], series_id=sid, entity_id=entity["data"]["id"]))
        self.assertEqual(view["binding"]["entity_revision"], entity["revision"]); self.assertEqual(view["effective_fields"]["故郷"], "現代の港")
        self.assertEqual(self.rpc.call("aliases.get", {"project_id": child["id"]})["data"]["items"][0]["node_id"], child["node_mapping"][hero["id"]])

    def test_workspace_backup_restores_shared_library_pinned_settings_and_history(self):
        n = self.note([self.source()["id"]]); self.branch(premise=self.adopt(n)); self.save_note(n, content="新しい版")
        backup = self.rpc.call("backup.create")
        with tempfile.TemporaryDirectory() as dest:
            other = RPC(dest)
            try:
                other.call("backup.restore_file", {"file_path": backup["path"]})
                restored = other.call("world_branch.compare", {"project_id": self.pid})
                self.assertTrue(restored["items"][0]["changed"])
                self.assertEqual(restored["items"][0]["before"]["content"], n["data"]["content"])
                self.assertEqual(len(other.call("library.note.history", dict(library_id=self.lid, note_id=n["data"]["id"]))), 1)
            finally:
                other.close()

    def test_unknown_note_version_is_preserved(self):
        n = self.note(nature="original")
        path = self.root / "libraries" / self.lid / ".state/notes" / (n["data"]["id"] + ".json")
        raw = json.loads(path.read_text(encoding="utf-8")); raw["schema_version"] = 99
        path.write_text(json.dumps(raw), encoding="utf-8")
        with self.assertRaisesRegex(RuntimeError, "VERSION"):
            self.save_note(n)
        self.assertEqual(json.loads(path.read_text(encoding="utf-8"))["schema_version"], 99)


    def test_repeated_identical_organization_does_not_change_pins_or_grow_history(self):
        note = self.note([self.source()["id"]])
        pinned = self.branch(premise=self.adopt(note))
        same = self.save_note(note, operation_id=uid())
        self.assertEqual(same["revision"], note["revision"])
        self.assertEqual(self.call("library.note.history", note_id=note["data"]["id"]), [])
        self.assertFalse(self.rpc.call("world_branch.compare", {"project_id": self.pid})["items"][0]["changed"])
        self.assertEqual(self.rpc.call("world_branch.get", {"project_id": self.pid})["revision"], pinned["revision"])


if __name__ == "__main__":
    unittest.main()
