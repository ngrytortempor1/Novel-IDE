// Retain only synthetic prompts and public tool evidence while the model runner
// owns its temporary workspace. Do not copy a profile, account data or tokens.
import fs from "node:fs";
import path from "node:path";
const destination = "docs/quality/v1.6.0/real-ai-tool-evidence.json";
const started = Date.now(), sessions = new Map();
const fields = ["evidence_id", "run_id", "node_id", "revision", "range", "start", "end", "content", "complete", "total_codepoints", "finding_ids", "state", "meaning_validation"];
while (Date.now() - started < 7200000) {
  const report = JSON.parse(fs.readFileSync("docs/quality/v1.6.0/real-ai.json", "utf8"));
  const pointer = JSON.parse(fs.readFileSync(path.join(process.env.APPDATA, "novel-ide/workspace.json"), "utf8"));
  const workspace = path.resolve(pointer.root);
  if (!path.basename(path.dirname(workspace)).startsWith("novel-quality16-model-")) {
    if (report.finished_at || report.stopped_reason) break;
    throw Error("Refusing to inspect a non-fixture workspace");
  }
  for (const project of fs.readdirSync(path.join(workspace, "projects"))) {
    const directory = path.join(workspace, "projects", project, ".novel/sessions/checkpoints");
    if (!fs.existsSync(directory)) continue;
    for (const file of fs.readdirSync(directory).filter(f => /^[a-f0-9-]+\.json$/.test(f))) {
      const source = path.join(directory, file);
      if (fs.statSync(source).size > 1048576) throw Error("Oversized checkpoint");
      const checkpoint = JSON.parse(fs.readFileSync(source, "utf8"));
      const user = checkpoint.messages.find(m => m.role === "user")?.content;
      const request = typeof user === "string" ? user : Array.isArray(user) ? user.filter(c => c.type === "text").map(c => c.text).join("") : "";
      const results = [];
      for (const message of checkpoint.messages) if (message.role === "toolResult" && ["read_scene", "submit_findings", "propose_edit"].includes(message.toolName)) {
        for (const block of Array.isArray(message.content) ? message.content : [{type:"text",text:message.content}]) if (block.type === "text") {
          try {
            const value = JSON.parse(block.text);
            results.push({ tool: message.toolName, is_error: message.isError, result: Object.fromEntries(fields.filter(k => value[k] !== undefined).map(k => [k, value[k]])) });
          } catch { results.push({ tool: message.toolName, is_error: message.isError, result: "not-json; no raw diagnostic copied" }); }
        }
      }
      sessions.set(checkpoint.id, { session_id: checkpoint.id, request, results });
    }
  }
  fs.writeFileSync(destination, JSON.stringify({ updated_at: new Date().toISOString(), source: "Only synthetic evaluation session checkpoints; selected public evidence fields", sessions: [...sessions.values()] }, null, 2) + "\n");
  if (report.finished_at || report.stopped_reason) break;
  await new Promise(r => setTimeout(r, 2000));
}
console.log(JSON.stringify({ retained_sessions: sessions.size }));
