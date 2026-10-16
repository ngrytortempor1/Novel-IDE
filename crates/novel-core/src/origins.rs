//! Known input/adoption records, never a classifier of arbitrary prose.
use crate::{model::Workspace, storage::*, writing_store as store};
use serde_json::{json, Value};

fn load(ws: &Workspace, pid: &str) -> Result<Value> {
    store::read(ws, pid, "origins", json!({"schema_version":1,"items":[]}))
}
fn append(ws: &Workspace, pid: &str, record: Value) -> Result<()> {
    let mut s = load(ws, pid)?;
    let items = s["data"]["items"].as_array_mut().ok_or("SCHEMA: origins")?;
    if items.iter().any(|r| r["id"] == record["id"]) {
        return Ok(());
    }
    if items.len() >= 1000 {
        return Err(error("LIMIT", "由来記録は1,000件までです"));
    }
    items.push(record);
    store::write(
        ws,
        &json!({"project_id":pid,"revision":s["revision"]}),
        "origins",
        &s["data"],
    )?;
    Ok(())
}
pub fn list(ws: &Workspace, p: &Value) -> Result<Value> {
    let pid = text(p, "project_id")?;
    let root = ws.project(&pid)?;
    let mut s = load(ws, &pid)?;
    let mut revisions = std::collections::HashMap::new();
    for r in s["data"]["items"].as_array_mut().ok_or("SCHEMA: origins")? {
        let nid = text(r, "node_id")?;
        let revision = revisions.entry(nid.clone()).or_insert_with(|| {
            ws.node(&pid, &nid)
                .ok()
                .and_then(|n| document_revision(&root, n["path"].as_str()?).ok())
                .map(Value::String)
        });
        r["position_current"] = json!(revision.as_ref() == Some(&r["revision"]));
        // A crash between body commit and receipt commit is recoverable only
        // when the saved body proves this exact intended result.
        let committed = if let Some(op) = r["proposal_id"].as_str() {
            store::uuid(op)?;
            let path = safe(&root, &format!(".novel/progress/operations/{op}.json"))?;
            path.exists()
                && store::bounded_json(&path, 8192).is_ok_and(|receipt| {
                    receipt["node_id"] == r["node_id"]
                        && receipt["after"] == r["revision"]
                        && receipt["before"] == r["before_revision"]
                })
        } else {
            false
        };
        r["adoption_confirmed"] = json!(r["confirmed"] == true || committed);
    }
    Ok(json!({"items":s["data"]["items"],"revision":s["revision"]}))
}
pub fn record(ws: &Workspace, p: &Value) -> Result<Value> {
    let pid = text(p, "project_id")?;
    let doc = ws.read(p)?;
    let start = p["start"].as_u64().ok_or("RANGE: start")? as usize;
    let end = p["end"].as_u64().ok_or("RANGE: end")? as usize;
    let body = doc["content"].as_str().ok_or("SCHEMA: content")?;
    if doc["revision"] != p["revision"]
        || end <= start
        || end > body.chars().count()
        || body
            .chars()
            .skip(start)
            .take(end - start)
            .collect::<String>()
            != text(p, "text")?
    {
        return Err(error(
            "CONFLICT",
            "由来を記録する本文・選択範囲が変わりました",
        ));
    }
    let record = json!({"id":id(),"node_id":p["node_id"],"revision":doc["revision"],"start":start,"end":end,"kind":"manual","note":store::string(p,"note",2000)?,"created_at":timestamp(),"confirmed":true});
    append(ws, &pid, record.clone())?;
    Ok(record)
}
pub fn prepare_adoption(ws: &Workspace, p: &Value) -> Result<()> {
    let before: Vec<char> = text(p, "before")?.chars().collect();
    let after: Vec<char> = text(p, "after")?.chars().collect();
    let start = before
        .iter()
        .zip(&after)
        .take_while(|(a, b)| a == b)
        .count();
    let tail = before[start..]
        .iter()
        .rev()
        .zip(after[start..].iter().rev())
        .take_while(|(a, b)| a == b)
        .count();
    let pid = text(p, "project_id")?;
    let mut sources = vec![];
    for source in p["claims"]
        .as_array()
        .into_iter()
        .flatten()
        .flat_map(|c| c["sources"].as_array().into_iter().flatten())
    {
        let item = json!({"node_id":source["node_id"],"revision":source["revision"],"evidence_id":source["evidence_id"],"start":source["start"],"end":source["end"]});
        if !sources.contains(&item) {
            sources.push(item);
        }
    }
    if sources.len() > 32 {
        return Err(error("LIMIT", "採用記録の出典は32件までです"));
    }
    append(
        ws,
        &pid,
        json!({"id":p["id"],"node_id":p["node_id"],"revision":hash(text(p,"after")?.as_bytes()),"before_revision":p["revision"],"start":start,"end":after.len()-tail,"kind":if p["source"]=="docx"{"import"}else if p["plugin_id"].is_string(){"extension"}else{"ai"},"note":p["reason"].as_str().unwrap_or("").chars().take(2000).collect::<String>(),"proposal_id":p["id"],"created_at":timestamp(),"confirmed":false,"sources":sources,"before_excerpt":before[start..before.len()-tail].iter().take(4096).collect::<String>(),"after_excerpt":after[start..after.len()-tail].iter().take(4096).collect::<String>(),"before_characters":before.len()-tail-start,"after_characters":after.len()-tail-start}),
    )
}
pub fn confirm_adoption(ws: &Workspace, p: &Value) -> Result<()> {
    let pid = text(p, "project_id")?;
    let mut s = load(ws, &pid)?;
    if let Some(r) = s["data"]["items"]
        .as_array_mut()
        .ok_or("SCHEMA: origins")?
        .iter_mut()
        .find(|r| r["id"] == p["id"])
    {
        r["confirmed"] = json!(true);
    }
    store::write(
        ws,
        &json!({"project_id":pid,"revision":s["revision"]}),
        "origins",
        &s["data"],
    )?;
    Ok(())
}
