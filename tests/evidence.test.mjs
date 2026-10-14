import test from "node:test";
import assert from "node:assert/strict";
import {EvidenceRegistry}from "../dist/evidence.mjs";
test("opaque evidence binds run/scope/revision and quotes to actual retrieved text",async()=>{
 const registry=new EvidenceRegistry("run","project",["scene"]),rev="a".repeat(64),source=registry.register("scene",rev,2,5,false,"猫𠮷😀");
 const finding={category:"quote",claim:"𠮷😀",evidence_ids:[source.evidence_id],uncertainty:"",suggested_action:"位置を確認"};assert.equal((await registry.submit([finding],async()=>rev)).length,1);
 await assert.rejects(registry.submit([{...finding,claim:"猫は逃げた"}],async()=>rev),/EVIDENCE/);await assert.rejects(registry.verify([source.evidence_id],async()=>"b".repeat(64)),/STALE/);await assert.rejects(registry.verify(["made-up"],async()=>rev),/PERMISSION/);assert.throws(()=>registry.register("outside",rev,0,1,true,"猫"),/EVIDENCE/);
});
test("coverage merges overlaps without increasing proposal authority or claiming understanding",()=>{const r=new EvidenceRegistry("run","project",["scene"]),rev="a".repeat(64);r.register("scene",rev,0,3,false,"猫猫猫");r.register("scene",rev,2,5,false,"猫猫猫");assert.deepEqual(r.coverage()[0].ranges,[{start:0,end:5}]);assert.equal(r.coverage()[0].retrieved_codepoints,5);assert.match(r.coverage()[0].label,/理解・点検完了率ではありません/);});
