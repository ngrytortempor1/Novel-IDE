import fs from "node:fs";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { NativeSpeech } from "../dist/native-speech.mjs";
const output = path.resolve("docs/quality/v1.6.0/speech");
fs.mkdirSync(output, { recursive: true });
const raw = "𠮷野は｜黒猫《くろねこ》と黒猫を見た。第12章、午後7時。";
const revision = createHash("sha256").update(raw).digest("hex");
const report = { checked_at: new Date().toISOString(), os: "Windows", raw, revision, speaker_playback: false, human_listening: "not performed; user requested automatic evaluation only", runs: [] };
let voice;
const until = async fn => { const end = Date.now() + 20000; while (!fn()) { if (Date.now() > end) throw Error("Speech deadline"); await new Promise(r => setTimeout(r, 20)); } };
for (const rate of [0, 2]) {
  const events = [], target = path.join(output, `rate-${rate}.wav`);
  const speech = new NativeSpeech(path.resolve("resources/platforms/win32-x64"), async method => method === "speech.dictionary.get" ? { data: { items: [{ text: "黒", reading: "くろ" }, { text: "黒猫", reading: "くろねこ" }] } } : { revision, content: raw }, (event, data) => events.push({ event, data }), { waveFile: target });
  try {
    voice ||= (await speech.voices()).voices.find(v => v.culture === "ja-JP");
    assert.ok(voice, "A Japanese OS voice is required");
    const state = await speech.play({ project_id: randomUUID(), node_id: randomUUID(), revision, voice: voice.name, rate });
    await until(() => events.some(e => e.event === "speech.state" && !e.data.playing && e.data.generation === state.generation));
    const ranges = events.filter(e => e.event === "speech.range").map(e => ({ start: e.data.start, end: e.data.end, text: [...raw].slice(e.data.start, e.data.end).join("") }));
    assert.ok(ranges.length > 0);
    assert.ok(ranges.every(r => Number.isInteger(r.start) && Number.isInteger(r.end) && r.start >= 0 && r.end > r.start && r.end <= [...raw].length));
    assert.ok(fs.statSync(target).size > 1000);
    report.runs.push({ rate, voice: voice.name, culture: voice.culture, file: path.basename(target), sha256: createHash("sha256").update(fs.readFileSync(target)).digest("hex"), bytes: fs.statSync(target).size, native_word_ranges: ranges, range_bounds_match_raw_codepoints: true });
  } finally { speech.dispose(); await until(() => speech.status().helperProcesses === 0); }
}
fs.writeFileSync(path.join(output, "evidence.json"), JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify(report));
