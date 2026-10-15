"""Selected B023/B030/B039/B062: real Core RPC, synthetic manuscripts only."""
import copy
import json
import pathlib
import tempfile
import unittest
import uuid
from test_core import RPC


def uid():
    return str(uuid.uuid4())


class StoryFixture(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix="novel-story-inspection-")
        self.rpc = RPC(self.tmp.name)
        self.pid = self.rpc.call("project.create", {"name": "人工の点検作品"})["id"]
        self.root = pathlib.Path(self.tmp.name) / "projects" / self.pid

    def tearDown(self):
        self.rpc.close()
        self.tmp.cleanup()

    def call(self, method, **args):
        return self.rpc.call(method, {"project_id": self.pid, **args})

    def node(self, title, kind="scene", content="𠮷😀が秘密を使う。"):
        return self.call("node.create", title=title, kind=kind, content=content)

    def doc(self, node):
        return self.call("document.read", node_id=node["id"])

    def write(self, node, content):
        return self.call("document.write", node_id=node["id"], revision=self.doc(node)["revision"], content=content)

    def reorder(self, scenes):
        s = self.call("project.structure")
        scene_ids = {n["id"] for n in scenes}
        others = [n["id"] for n in s["nodes"] if n["id"] not in scene_ids]
        self.call("node.reorder", parent="", revision=s["_revision"], node_ids=others + [n["id"] for n in scenes])


class ImpactTests(StoryFixture):
    def setUp(self):
        super().setUp()
        self.setting = self.node("人物甲", "character", "左利き")
        self.place = self.node("剣術の決まり", "world", f'[設定](novel:{self.setting["id"]})')
        self.scenes = [self.node(f"場面{i+1}", content="無関係な人工原稿") for i in range(12)]
        self.write(self.scenes[0], f'[人物](novel:{self.setting["id"]})が剣を振る。')
        self.write(self.scenes[1], f'[決まり](novel:{self.place["id"]})を守る。')
        self.write(self.scenes[3], "人物甲と同じ名前の船。依存の証拠なし。")
        data = self.call("research.get")
        data["scene_cards"] = [dict(id=uid(), node_id=self.scenes[2]["id"], pov_id=self.setting["id"])]
        self.call("research.set", revision=data["_revision"], data=data)
        self.change = self.call("impact.begin", id=uid(), node_id=self.setting["id"], revision=self.call("impact.list")["revision"], source_revision=self.doc(self.setting)["revision"])

    def scan(self):
        return self.call("impact.scan", id=self.change["id"])

    def context(self, scan):
        return self.call("impact.context", id=scan["id"], node_id=self.scenes[1]["id"], token=scan["token"])

    def confirm(self, scan):
        return self.call("impact.confirm", id=scan["id"], node_id=self.scenes[1]["id"], revision=scan["revision"], token=scan["token"], note="設定と前後場面を読み、右手の描写を確認")

    def test_twelve_scenes_three_explicit_dependencies_and_one_keyword_candidate(self):
        self.write(self.setting, "右利き")
        scan = self.scan()
        self.assertTrue(scan["changed"])
        self.assertEqual(scan["before"], "左利き")
        self.assertEqual(scan["after"], "右利き")
        self.assertEqual([t["node_id"] for t in scan["targets"]], [s["id"] for s in self.scenes[:3]])
        self.assertEqual(len(scan["targets"][1]["path"]), 2)
        self.assertIn("場面カード", scan["targets"][2]["path"][0]["reason"])
        self.assertEqual([t["node_id"] for t in scan["candidates"]], [self.scenes[3]["id"]])
        self.assertTrue(scan["coverage"]["complete"])
        self.assertEqual(scan["coverage"]["semantic_dependencies"], "unconfirmed")

    def test_context_contains_target_setting_path_and_both_neighbours(self):
        scan = self.scan()
        context = self.context(scan)
        ids = {d["node_id"] for d in context["documents"]}
        self.assertEqual(ids, {self.setting["id"], self.place["id"], *(s["id"] for s in self.scenes[:3])})
        self.assertFalse(context["semantic_guarantee"])
        with self.assertRaisesRegex(RuntimeError, "SCOPE"):
            self.call("impact.context", id=scan["id"], node_id=self.scenes[3]["id"], token=scan["token"])

    def test_confirmation_survives_restart_but_source_body_and_context_changes_expire_it(self):
        for node in [self.setting, self.scenes[1], self.scenes[0]]:
            scan = self.scan()
            self.context(scan)
            confirmed = self.confirm(scan)
            self.assertTrue(confirmed["targets"][1]["checked"])
            self.rpc.close()
            self.rpc.start()
            self.assertTrue(self.scan()["targets"][1]["checked"])
            self.write(node, self.doc(node)["content"] + "追記")
            self.assertFalse(self.scan()["targets"][1]["checked"])
            with self.assertRaisesRegex(RuntimeError, "STALE"):
                self.confirm(confirmed)

    def test_graph_cycles_and_code_links_do_not_invent_dependencies(self):
        self.write(self.setting, f'[決まり](novel:{self.place["id"]})')
        self.write(self.scenes[5], f'`[記号](novel:{self.setting["id"]})`')
        self.assertEqual(len(self.scan()["targets"]), 3)

    def test_removing_reference_during_revision_keeps_original_target_for_recheck(self):
        self.write(self.scenes[1], "参照リンクを除いて改稿した原稿")
        scan = self.scan()
        target = next(t for t in scan["targets"] if t["node_id"] == self.scenes[1]["id"])
        self.assertEqual(target["path_origin"], "before_change")
        self.context(scan)
        confirmed = self.confirm(scan)
        self.assertTrue(next(t for t in confirmed["targets"] if t["node_id"] == self.scenes[1]["id"])["checked"])

    def test_conflicting_sidecar_and_deleted_root_are_explicit(self):
        scan = self.scan()
        self.confirm(scan)
        with self.assertRaisesRegex(RuntimeError, "CONFLICT"):
            self.confirm(scan)
        with self.assertRaisesRegex(RuntimeError, "DEPENDENCIES"):
            self.call("node.delete", node_id=self.setting["id"])
        self.write(self.place, "依存を外した設定")
        self.write(self.scenes[0], "依存を外した原稿")
        data = self.call("research.get")
        data["scene_cards"] = []
        self.call("research.set", revision=data["_revision"], data=data)
        self.call("node.delete", node_id=self.setting["id"])
        with self.assertRaisesRegex(RuntimeError, "NOT_FOUND"):
            self.scan()

    def test_author_only_and_unknown_schema_does_not_get_overwritten(self):
        for method in ["impact.list", "impact.scan", "impact.confirm"]:
            with self.assertRaisesRegex(RuntimeError, "PERMISSION"):
                self.rpc.call(method, {"project_id": self.pid, "id": self.change["id"]}, actor="pi")
        path = self.root / ".novel/writing/change-impact.json"
        path.write_text('{"schema_version":99,"items":[]}', encoding="utf8")
        before = path.read_bytes()
        with self.assertRaisesRegex(RuntimeError, "VERSION"):
            self.call("impact.list")
        self.assertEqual(before, path.read_bytes())


class KnowledgeTests(StoryFixture):
    def setUp(self):
        super().setUp()
        self.a = self.node("人物甲", "character")
        self.b = self.node("人物乙", "character")
        self.c = self.node("未設定の人物", "character")
        self.scenes = [self.node(f"場面{i+1}") for i in range(6)]
        self.fact = dict(id=uid(), text="秘密の合言葉は海猫", reveal=self.evidence(3),
                         learns=[dict(character_id=self.a["id"], **self.evidence(3)), dict(character_id=self.b["id"], **self.evidence(0))],
                         uses=[self.usage(self.a["id"], 1), self.usage(self.b["id"], 1), self.usage(self.c["id"], 1), self.usage("reader", 4)])
        self.save(self.fact)

    def evidence(self, i):
        return dict(node_id=self.scenes[i]["id"], revision=self.doc(self.scenes[i])["revision"])

    def usage(self, who, i):
        return dict(id=uid(), audience=who, **self.evidence(i), start=0, end=2, quote="𠮷😀")

    def save(self, fact, revision=None):
        return self.call("knowledge.save", revision=revision if revision is not None else self.call("knowledge.get")["revision"], fact=fact)

    def report(self):
        return self.call("knowledge.inspect")

    def pin(self):
        report = self.report()
        return self.call("knowledge.baseline", revision=report["revision"], token=report["token"])

    def test_six_scenes_two_characters_unknown_is_not_a_violation(self):
        checks = {c["audience"]: c for c in self.report()["checks"]}
        self.assertEqual(checks[self.a["id"]]["status"], "before_learning")
        self.assertEqual(checks[self.b["id"]]["status"], "consistent")
        self.assertEqual(checks[self.c["id"]]["status"], "unset")
        self.assertEqual(checks["reader"]["status"], "consistent")
        self.assertEqual(checks[self.a["id"]]["source"]["quote"], "𠮷😀")

    def test_reordering_compares_disclosure_locations_and_new_violations(self):
        self.pin()
        self.reorder([self.scenes[i] for i in [0, 1, 2, 4, 5, 3]])
        report = self.report()
        self.assertTrue(report["has_baseline"])
        reader_move = next(m for m in report["movements"] if m["audience"] == "reader")
        self.assertEqual((reader_move["before"], reader_move["after"]), (3, 5))
        self.assertEqual(next(c for c in report["checks"] if c["audience"] == "reader")["status"], "before_learning")
        self.assertEqual(next(c for c in report["previous_checks"] if c["audience"] == "reader")["status"], "consistent")
        self.rpc.close()
        self.rpc.start()
        self.assertEqual(report, self.report())

    def test_core_view_filters_secret_before_serialization_and_same_scene_is_uncertain(self):
        for index in [0, 2, 3]:
            view = self.call("knowledge.view", node_id=self.scenes[index]["id"], audience="reader")
            self.assertEqual(view["known"], [])
            self.assertNotIn(self.fact["text"], json.dumps(view, ensure_ascii=False))
        view = self.call("knowledge.view", node_id=self.scenes[4]["id"], audience="reader")
        self.assertEqual(view["known"][0]["text"], self.fact["text"])
        self.assertEqual(self.call("knowledge.view", node_id=self.scenes[1]["id"], audience=self.b["id"])["known"][0]["text"], self.fact["text"])
        self.fact["uses"].append(self.usage("reader", 3))
        self.save(self.fact)
        self.assertEqual(self.report()["checks"][-1]["status"], "same_scene")

    def test_existing_ai_review_receives_only_granted_current_knowledge_for_its_pov(self):
        scope = [self.a["id"], self.b["id"], *(n["id"] for n in self.scenes)]
        self.call("ai.grant", node_ids=scope)
        def context(index=None):
            args = dict(project_id=self.pid)
            if index is not None:
                args["focus_node_id"] = self.scenes[index]["id"]
            return self.rpc.call("research.context", args, actor="pi")
        for index in [None, 1, 3]:
            self.assertNotIn(self.fact["text"], json.dumps(context(index), ensure_ascii=False))
        self.assertIn(self.fact["text"], json.dumps(context(4), ensure_ascii=False))
        data = self.call("research.get")
        data["scene_cards"] = [dict(id=uid(), node_id=self.scenes[1]["id"], pov_id=self.a["id"])]
        self.call("research.set", revision=data["_revision"], data=data)
        self.assertNotIn(self.fact["text"], json.dumps(context(1), ensure_ascii=False))
        data = self.call("research.get")
        data["scene_cards"][0]["pov_id"] = self.b["id"]
        self.call("research.set", revision=data["_revision"], data=data)
        packet = context(1)
        row = next(f for f in packet["knowledge"] if f.get("authored"))
        self.assertEqual((row["text"], row["character_id"]), (self.fact["text"], self.b["id"]))
        self.assertEqual(row["fact_revision"], self.call("knowledge.get")["revision"])
        self.call("ai.grant", node_ids=[self.b["id"], self.scenes[1]["id"]])
        self.assertNotIn(self.fact["text"], json.dumps(context(1), ensure_ascii=False))
        self.call("ai.grant", node_ids=scope)
        self.write(self.scenes[0], "古くなった習得の出典")
        self.assertNotIn(self.fact["text"], json.dumps(context(1), ensure_ascii=False))
        data = self.call("research.get")
        data["scene_cards"][0].update(node_id=self.scenes[4]["id"], pov_id=self.a["id"])
        self.call("research.set", revision=data["_revision"], data=data)
        self.call("ai.grant", node_ids=[self.b["id"], *(n["id"] for n in self.scenes)])
        # The reader knows by this point; an ungranted character is still not a
        # reason to inject that reader's knowledge into the character review.
        self.assertNotIn(self.fact["text"], json.dumps(context(4), ensure_ascii=False))

    def test_changed_body_and_evidence_need_review_not_silent_reanchoring(self):
        self.write(self.scenes[1], "追記𠮷😀が秘密を使う。")
        self.assertEqual([c["status"] for c in self.report()["checks"][:3]], ["needs_review"]*3)
        with self.assertRaisesRegex(RuntimeError, "STALE"):
            self.save(self.fact)
        self.write(self.scenes[3], "開示の意味が変わった人工原稿")
        self.assertEqual(self.report()["checks"][-1]["status"], "needs_review")
        self.assertEqual(self.call("knowledge.view", node_id=self.scenes[4]["id"], audience="reader")["known"], [])

    def test_deleted_scene_is_unknown_and_not_a_new_order_violation(self):
        self.call("node.delete", node_id=self.scenes[3]["id"])
        self.assertEqual(self.report()["checks"][0]["status"], "needs_review")
        self.assertEqual(self.call("knowledge.view", node_id=self.scenes[4]["id"], audience="reader")["known"], [])

    def test_deleted_character_requires_review_instead_of_a_valid_order_result(self):
        self.call("node.delete", node_id=self.b["id"])
        self.assertEqual(self.report()["checks"][1]["status"], "needs_review")

    def test_baseline_retains_its_actual_result_after_evidence_changes(self):
        self.pin()
        self.write(self.scenes[1], "別の人工原稿")
        report = self.report()
        self.assertEqual(report["checks"][1]["status"], "needs_review")
        self.assertEqual(report["previous_checks"][1]["status"], "consistent")

    def test_plugins_cannot_read_author_only_fact_records_or_use_author_endpoints(self):
        manifest = dict(plugin_id="fixture.story",publisher="Synthetic",version="1.0.0",api_version="1.1.0",runtime="wasm",entry="plugin.wasm",dependencies=[],capabilities=["bridge.read"],bridge={"domains":["research"]})
        grant = dict(id=uid(),project_id=self.pid,node_ids=[self.scenes[0]["id"]],domains=["research"],records={},disclosure={"through_node_id":self.scenes[0]["id"]})
        self.rpc.call("plugin.install",dict(manifest=manifest,grant=grant))
        for method in ["knowledge.get","knowledge.view","knowledge.inspect"]:
            with self.assertRaisesRegex(RuntimeError,"PERMISSION"):
                self.rpc.call("plugin.call",dict(plugin_id="fixture.story",method=method,args=dict(project_id=self.pid,grant_id=grant["id"])))
        rows = self.rpc.call("plugin.call",dict(plugin_id="fixture.story",method="bridge.read",args=dict(project_id=self.pid,grant_id=grant["id"],domain="research",section="knowledge")))
        self.assertNotIn(self.fact["text"],json.dumps(rows,ensure_ascii=False))

    def test_validation_quota_cas_and_baseline_invalidation(self):
        stale = self.call("knowledge.get")["revision"]
        self.pin()
        with self.assertRaisesRegex(RuntimeError, "CONFLICT"):
            self.save(self.fact, stale)
        self.fact["text"] += "（著者が更新）"
        self.save(self.fact)
        self.assertFalse(self.report()["has_baseline"])
        bad = copy.deepcopy(self.fact)
        bad["uses"][0]["quote"] = "違う引用"
        with self.assertRaisesRegex(RuntimeError, "STALE"):
            self.save(bad)
        bad = copy.deepcopy(self.fact)
        bad["learns"].append(bad["learns"][0])
        with self.assertRaisesRegex(RuntimeError, "SCHEMA"):
            self.save(bad)
        for i in range(4):
            self.save(dict(id=uid(), text=f"事実{i}", reveal=None, learns=[], uses=[]))
        with self.assertRaisesRegex(RuntimeError, "LIMIT"):
            self.save(dict(id=uid(), text="第六の事実", reveal=None, learns=[], uses=[]))

    def test_baseline_cannot_acknowledge_old_structure_and_author_apis_are_private(self):
        report = self.report()
        self.reorder(list(reversed(self.scenes)))
        with self.assertRaisesRegex(RuntimeError, "STALE"):
            self.call("knowledge.baseline", revision=report["revision"], token=report["token"])
        for method in ["knowledge.get", "knowledge.inspect", "knowledge.view", "knowledge.save"]:
            with self.assertRaisesRegex(RuntimeError, "PERMISSION"):
                self.rpc.call(method, {"project_id":self.pid}, actor="pi")


if __name__ == "__main__":
    unittest.main()
