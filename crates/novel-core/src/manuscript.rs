use crate::{model::Workspace, storage::*};
use serde_json::{json, Value};
pub fn excerpt(ws: &Workspace, p: &Value) -> Result<Value> {
    let doc = ws.read(p)?;
    let text = doc["content"].as_str().unwrap_or("");
    let total = text.chars().count();
    let content: String = text.chars().take(2048).collect();
    Ok(json!({"node_id":p["node_id"], "revision":doc["revision"],
        "title":doc["node"]["title"], "content":content, "total":total,
        "truncated":total > 2048}))
}
pub fn index(ws: &Workspace, p: &Value) -> Result<Value> {
    let pid = text(p, "project_id")?;
    let s = ws.structure(&pid)?;
    let nodes = crate::model::ordered_nodes(s["nodes"].as_array().ok_or("SCHEMA: nodes")?);
    let filter = p["node_ids"].as_array();
    validate_ids(ws, p)?;
    let mut selected: std::collections::HashSet<String> = filter
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .map(str::to_owned)
        .collect();
    let mut out = Vec::new();
    let mut chunks = 0;
    for n in nodes {
        let included = filter.is_none()
            || selected.contains(n["id"].as_str().unwrap_or(""))
            || selected.contains(n["parent"].as_str().unwrap_or(""));
        if included {
            selected.insert(n["id"].as_str().unwrap_or("").to_owned());
        }
        if !matches!(n["kind"].as_str(), Some("part" | "chapter" | "scene")) {
            continue;
        }
        if !included {
            continue;
        }
        let doc = ws.read(&json!({"project_id":pid,"node_id":n["id"]}))?;
        let count = doc["content"].as_str().unwrap().chars().count();
        let pages = count.div_ceil(4096).max(1);
        chunks += pages;
        if chunks > 100000 {
            return Err(error(
                "LIMIT",
                "通し原稿の範囲を絞ってください（10万区間まで）",
            ));
        }
        out.push(json!({"node_id":n["id"],"title":n["title"],"revision":doc["revision"],"codepoints":count,"chunks":pages}));
    }
    Ok(json!({"documents":out,"chunk_codepoints":4096,"structure_revision":s["_revision"]}))
}
pub fn read_range(ws: &Workspace, p: &Value) -> Result<Value> {
    let doc = ws.read(p)?;
    if doc["revision"] != p["revision"] {
        return Err(error(
            "CONFLICT",
            "通し原稿の本文が変わりました。再読込してください",
        ));
    }
    let start = p["start"].as_u64().ok_or("RANGE: start")? as usize;
    let end = p["end"].as_u64().ok_or("RANGE: end")? as usize;
    if end < start || end - start > 4096 {
        return Err(error("LIMIT", "通読範囲は4096文字までです"));
    }
    let text = doc["content"].as_str().unwrap();
    let count = text.chars().count();
    if start > count || end > count {
        return Err(error("RANGE", "本文の範囲外です"));
    }
    let content: String = text.chars().skip(start).take(end - start).collect();
    Ok(
        json!({"node_id":p["node_id"],"revision":doc["revision"],"range_unit":"codepoint","start":start,"end":end,"content":content,"complete":start==0&&end==count}),
    )
}
pub fn validate_ids(ws: &Workspace, p: &Value) -> Result<()> {
    let pid = text(p, "project_id")?;
    if let Some(ids) = p["node_ids"].as_array() {
        for nid in ids {
            ws.node(&pid, nid.as_str().ok_or("SCHEMA: node_id")?)?;
        }
    }
    Ok(())
}
