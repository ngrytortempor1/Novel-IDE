import {test} from "node:test";import assert from "node:assert/strict";import fs from "node:fs";import os from "node:os";import path from "node:path";import {randomUUID}from "node:crypto";import{NativeSpeech}from "../dist/native-speech.mjs";
async function until(fn){const end=Date.now()+5000;while(!fn()){if(Date.now()>end)throw Error("Speech lifecycle deadline");await new Promise(r=>setTimeout(r,20));}}
test("Windows OS音声を無音のWAVへ出力し一時停止・移動・原稿変更・終了で旧位置を無効化",{skip:process.platform!=="win32"},async()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"novel-speech-state-")),events=[];let revision="a".repeat(64);
  const speech=new NativeSpeech(path.resolve("resources/platforms/win32-x64"),async(method)=>method==="speech.dictionary.get"?{data:{items:[{text:"吾輩",reading:"わがはい"}]}}:{revision,content:("吾輩は猫である。名前はまだ無い。𠮷😀".repeat(80)+"\r\n").repeat(3)},(event,data)=>events.push({event,data}),{waveFile:path.join(root,"test.wav")});
  try{
    const voices=(await speech.voices()).voices,voice=voices.find(v=>v.culture==="ja-JP");assert.ok(voice,"日本語OS音声が必要です");
    const input={project_id:randomUUID(),node_id:randomUUID(),revision,voice:voice.name,rate:0};
    const state=await speech.play(input);assert.equal(state.playing,true);assert.ok(state.paragraphs>=3);assert.equal(state.helperProcesses,1);
    const generation=state.generation;await until(()=>events.some(e=>e.event==="speech.range"&&e.data.generation===generation));
    const position=events.find(e=>e.event==="speech.range"&&e.data.generation===generation).data;assert.equal(position.range_unit,"codepoint");assert.ok(position.end>position.start);
    const paused=await speech.pause();assert.equal(paused.paused,true);const paragraph=paused.paragraph;
    await new Promise(r=>setTimeout(r,80));assert.equal(speech.status().paragraph,paragraph);
    assert.equal((await speech.resume()).paused,false);await speech.paragraph(1);assert.ok(speech.status().paragraph>=2);
    const before=events.length;revision="b".repeat(64);speech.changed(input.project_id,input.node_id,revision);assert.equal(speech.status().playing,false);
    await new Promise(r=>setTimeout(r,100));assert.equal(events.slice(before).filter(e=>e.event==="speech.range"&&e.data.generation===generation).length,0);
    await speech.stop();await speech.stop();speech.dispose();await until(()=>speech.status().helperProcesses===0);
    assert.ok(fs.existsSync(path.join(root,"test.wav")));
  }finally{speech.dispose();await until(()=>speech.status().helperProcesses===0);const resolved=path.resolve(root);assert.equal(path.dirname(resolved),path.resolve(os.tmpdir()));assert.ok(path.basename(resolved).startsWith("novel-speech-state-"));fs.rmSync(resolved,{recursive:true,force:true,maxRetries:8,retryDelay:200});}
});
