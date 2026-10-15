use crate::{model::Workspace, storage::*, writing_store as store};
use serde_json::{json, Value};
use std::collections::HashSet;
pub fn list(ws: &Workspace, p: &Value) -> Result<Value> {
    store::read(
        ws,
        &text(p, "project_id")?,
        "memory",
        json!({"schema_version":1,"items":[]}),
    )
}
pub fn revision(ws: &Workspace, p: &Value) -> Result<Value> {
    let path = safe(
        &ws.project(&text(p, "project_id")?)?,
        ".novel/writing/memory.json",
    )?;
    Ok(
        json!({"revision":if path.exists(){hash(&store::bounded_bytes(&path,store::STORE_LIMIT)?)}else{String::new()}}),
    )
}
pub fn propose(ws: &Workspace, p: &Value) -> Result<Value> {
    let data = prepare_propose(ws, p)?;
    store::write(ws, p, "memory", &data)
}
pub(crate) fn prepare_propose(ws: &Workspace, p: &Value) -> Result<Value> {
    let pid = text(p, "project_id")?;
    let mut state = list(ws, p)?;
    if p.get("revision").is_some() && p["revision"] != state["revision"] {
        return Err(error("CONFLICT", "執筆方針の候補が更新されています"));
    }
    let entry = &p["entry"];
    store::fields(
        entry,
        &["id", "kind", "value", "scope", "source_refs", "supersedes"],
    )?;
    let mid = store::string(entry, "id", 36)?;
    store::uuid(mid)?;
    if !matches!(
        entry["kind"].as_str(),
        Some("style" | "decision" | "constraint")
    ) {
        return Err(error("SCHEMA", "執筆記憶の種類"));
    }
    store::string(entry, "value", 8192)?;
    let scope = entry["scope"].as_array().ok_or("SCHEMA: scope")?;
    if scope.is_empty() || scope.len() > 10000 {
        return Err(error("LIMIT", "記憶の対象を指定してください"));
    }
    for nid in scope {
        ws.node(&pid, nid.as_str().ok_or("SCHEMA: node")?)?;
    }
    let refs = entry["source_refs"]
        .as_array()
        .ok_or("SCHEMA: source_refs")?;
    if refs.len() > 32 {
        return Err(error("LIMIT", "出典は32件までです"));
    }
    for r in refs {
        store::fields(r, &["node_id", "revision"])?;
        let doc = ws.read(&json!({"project_id":pid,"node_id":r["node_id"]}))?;
        if doc["revision"] != r["revision"] {
            return Err(error("CONFLICT", "記憶の出典が更新されています"));
        }
    }
    let items = state["data"]["items"]
        .as_array_mut()
        .ok_or("SCHEMA: memory")?;
    if items.iter().any(|v| v["id"] == entry["id"]) {
        return Err(error("CONFLICT", "記憶IDが既に存在します"));
    }
    if items.len() >= 4096 {
        return Err(error("LIMIT", "執筆記憶は4096件までです"));
    }
    if let Some(parent) = entry["supersedes"].as_str() {
        if !items
            .iter()
            .any(|v| v["id"].as_str() == Some(parent) && v["status"] == "accepted")
        {
            return Err(error("SCHEMA", "置き換える確定記憶がありません"));
        }
    }
    let mut candidate = entry.clone();
    candidate["status"] = json!("candidate");
    candidate["created_at"] = json!(timestamp());
    items.push(candidate);
    Ok(state["data"].clone())
}
pub fn decide(ws: &Workspace, p: &Value) -> Result<Value> {
    let mut state = list(ws, p)?;
    let mid = text(p, "memory_id")?;
    let decision = text(p, "decision")?;
    if !["accepted", "rejected", "revoked"].contains(&decision.as_str()) {
        return Err(error("SCHEMA", "記憶の判断"));
    }
    let items = state["data"]["items"]
        .as_array_mut()
        .ok_or("SCHEMA: memory")?;
    let i = items
        .iter()
        .position(|v| v["id"].as_str() == Some(&mid))
        .ok_or("NOT_FOUND: memory")?;
    let previous = items[i]["status"].as_str().unwrap_or("");
    if (decision == "revoked" && previous != "accepted")
        || (decision != "revoked" && previous != "candidate")
    {
        return Err(error("STATE", "現在の記憶状態では変更できません"));
    }
    if decision == "accepted" {
        for r in items[i]["source_refs"]
            .as_array()
            .ok_or("SCHEMA: source_refs")?
        {
            if ws.read(&json!({"project_id":p["project_id"],"node_id":r["node_id"]}))?["revision"]
                != r["revision"]
            {
                return Err(error("CONFLICT", "記憶の出典を確認し直してください"));
            }
        }
        if let Some(parent) = items[i]["supersedes"].as_str().map(str::to_owned) {
            let old = items
                .iter_mut()
                .find(|v| v["id"].as_str() == Some(&parent) && v["status"] == "accepted")
                .ok_or("CONFLICT: superseded memory")?;
            old["status"] = json!("superseded");
        }
    }
    items[i]["status"] = json!(decision);
    items[i]["decided_at"] = json!(timestamp());
    store::write(ws, p, "memory", &state["data"])
}
/// Accepted author decisions are data, not privileged prompt instructions.
pub fn context(ws: &Workspace, p: &Value) -> Result<Value> {
    let state = list(ws, p)?;
    let pid = text(p, "project_id")?;
    let allowed: HashSet<_> = p["node_ids"]
        .as_array()
        .ok_or("SCHEMA: node_ids")?
        .iter()
        .filter_map(Value::as_str)
        .collect();
    for nid in &allowed {
        ws.node(&pid, nid)?;
    }
    let mut out = Vec::new();
    let mut stale = Vec::new();
    let root = ws.project(&pid)?;
    let mut revisions = std::collections::HashMap::new();
    let mut used = 0;
    for a in state["data"]["items"].as_array().ok_or("SCHEMA: memory")? {
        if a["status"] != "accepted"
            || !a["scope"]
                .as_array()
                .ok_or("SCHEMA: scope")?
                .iter()
                .any(|v| v.as_str().is_some_and(|nid| allowed.contains(nid)))
        {
            continue;
        }
        let mut current = true;
        for r in a["source_refs"].as_array().ok_or("SCHEMA: refs")? {
            let nid = r["node_id"].as_str().ok_or("SCHEMA: memory source")?;
            if !allowed.contains(nid) {
                return Err(error("MEMORY_PERMISSION","確定方針の出典が今回の許可範囲・焦点に入りません。方針の対象と出典を執筆管理で確認してください"));
            }
            if !revisions.contains_key(nid) {
                let node = ws.node(&pid, nid)?;
                revisions.insert(
                    nid.to_owned(),
                    document_revision(&root, node["path"].as_str().ok_or("SCHEMA: path")?)?,
                );
            }
            if r["revision"].as_str() != Some(&revisions[nid]) {
                current = false;
            }
        }
        if !current {
            stale.push(a["id"].clone());
            continue;
        }
        let entry = json!({"id":a["id"],"kind":a["kind"],"value":a["value"],"source_refs":a["source_refs"]});
        used += serde_json::to_vec(&entry).map_err(|e| e.to_string())?.len() + 1;
        if used > 2048 {
            return Err(error(
                "MEMORY_BUDGET",
                "確定方針が2 KiBの枠を超えています。対象を絞るか方針を整理してください",
            ));
        }
        out.push(entry);
    }
    let stale_count = stale.len();
    stale.truncate(8);
    let packet = json!({"memory_revision":state["revision"],"accepted":out,"stale_ids":stale,"stale_count":stale_count,"limit_bytes":2048});
    if serde_json::to_vec(&packet)
        .map_err(|e| e.to_string())?
        .len()
        > 2048
    {
        return Err(error(
            "MEMORY_BUDGET",
            "確定方針が2 KiBの枠を超えています。対象を絞るか方針を整理してください",
        ));
    }
    Ok(packet)
}

pub fn preflight(ws: &Workspace, p: &Value) -> Result<Value> {
    let pid = text(p, "project_id")?;
    let ids = p["node_ids"].as_array().ok_or("SCHEMA: node_ids")?;
    let allowed: HashSet<_> = ids.iter().filter_map(Value::as_str).collect();
    let ordered = ws.ordered(&pid)?;
    let focus = p["focus_node_id"].as_str();
    if focus.is_some_and(|id| !allowed.contains(id)) {
        return Err(error("PERMISSION", "方針の焦点は許可範囲内です"));
    }
    let cutoff = focus.and_then(|id| ordered.iter().position(|n| n["id"] == id));
    let visible: Vec<_> = ordered
        .iter()
        .enumerate()
        .filter(|(i, n)| {
            allowed.contains(n["id"].as_str().unwrap_or(""))
                && (!matches!(n["kind"].as_str(), Some("part" | "chapter" | "scene"))
                    || cutoff.is_none_or(|limit| *i <= limit))
        })
        .map(|(_, n)| n["id"].clone())
        .collect();
    let result = context(ws, &json!({"project_id":pid,"node_ids":visible}))?;
    if result["stale_count"].as_u64().unwrap_or(0) > 0 {
        return Err(error(
            "MEMORY_STALE",
            "確定方針の出典が変わりました。執筆管理で置換または撤回してからAIへ送信してください",
        ));
    }
    Ok(result)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_author_acceptance_and_current_scoped_sources_enter_context() {
        let d = tempfile::tempdir().unwrap();
        let ws = Workspace::new(d.path()).unwrap();
        let pid = ws.create("記憶").unwrap()["id"].clone();
        let nid = ws
            .add_node(&json!({"project_id":pid,"title":"場面","kind":"scene","content":"猫"}))
            .unwrap()["id"]
            .clone();
        let rev = ws.read(&json!({"project_id":pid,"node_id":nid})).unwrap()["revision"].clone();
        let mid = id();
        let p = json!({"project_id":pid,"revision":"","entry":{"id":mid,"kind":"style","value":"一人称","scope":[nid],"source_refs":[{"node_id":nid,"revision":rev}]}});
        let s = propose(&ws, &p).unwrap();
        let query = json!({"project_id":pid,"node_ids":[nid]});
        assert!(context(&ws, &query).unwrap()["accepted"]
            .as_array()
            .unwrap()
            .is_empty());
        decide(&ws,&json!({"project_id":pid,"revision":s["revision"],"memory_id":mid,"decision":"accepted"})).unwrap();
        assert_eq!(
            context(&ws, &query).unwrap()["accepted"]
                .as_array()
                .unwrap()
                .len(),
            1
        );
        ws.write(&json!({"project_id":pid,"node_id":nid,"revision":rev,"content":"犬"}))
            .unwrap();
        assert_eq!(context(&ws, &query).unwrap()["stale_ids"], json!([mid]));
    }
}
