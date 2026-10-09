use crate::{model::Workspace, storage::*};
use serde_json::{json, Value};
use std::fs;
pub fn get(ws: &Workspace, pid: &str) -> Result<Value> {
    let file = safe(&ws.project(pid)?, ".novel/research.json")?;
    let mut data = if file.exists() {
        read_json(&file)?
    } else {
        json!({"events":[],"relationships":[],"foreshadows":[],"sources":[],"summaries":[]})
    };
    validate_shape(&data)?;
    data["_revision"] = json!(hash(
        if file.exists() {
            fs::read(&file).map_err(|e| e.to_string())?
        } else {
            vec![]
        }
        .as_slice()
    ));
    Ok(data)
}
pub fn set(ws: &Workspace, p: &Value) -> Result<Value> {
    let pid = text(p, "project_id")?;
    let root = ws.project(&pid)?;
    let old = get(ws, &pid)?;
    if p["revision"] != old["_revision"] {
        return Err(error("CONFLICT", "資料メタデータが更新されています"));
    }
    let mut data = p["data"].clone();
    validate_shape(&data)?;
    if !data.is_object() {
        return Err(error("SCHEMA", "資料形式"));
    }
    let nodes = ws.structure(&pid)?;
    let valid = |v: &Value| -> bool {
        v.as_str().is_some_and(|id| {
            nodes["nodes"]
                .as_array()
                .unwrap()
                .iter()
                .any(|n| n["id"] == id)
        })
    };
    for key in [
        "events",
        "relationships",
        "foreshadows",
        "sources",
        "summaries",
    ] {
        let items = data[key].as_array().ok_or("SCHEMA: research list")?;
        if items.len() > 5000 {
            return Err(error("LIMIT", "資料項目数"));
        }
        for item in items {
            if !item.is_object() {
                return Err(error("SCHEMA", "資料項目"));
            }
            for (field, value) in item.as_object().unwrap() {
                if ["node_id", "from", "to", "setup_id", "payoff_id"].contains(&field.as_str())
                    && !value.as_str().unwrap_or("").is_empty()
                    && !valid(value)
                {
                    return Err(error("NOT_FOUND", "資料が参照する文書がありません"));
                }
            }
            if key == "sources" {
                if let Some(url) = item["url"].as_str().filter(|s| !s.is_empty()) {
                    if !(url.starts_with("https://") || url.starts_with("http://"))
                        || url.len() > 4096
                    {
                        return Err(error("SCHEMA", "Web資料URLはHTTP(S)のみです"));
                    }
                }
                if let Some(asset) = item["asset"].as_str().filter(|s| !s.is_empty()) {
                    if !asset.starts_with("assets/") || !safe(&root, asset)?.is_file() {
                        return Err(error("PATH", "添付資料が見つかりません"));
                    }
                }
                if let Some(a) = item["annotations"].as_array() {
                    if a.len() > 5000 {
                        return Err(error("LIMIT", "注釈数"));
                    }
                }
            }
            if key == "summaries"
                && (!valid(&item["node_id"])
                    || item["revision"].as_str().is_none()
                    || item["text"].as_str().is_none())
            {
                return Err(error("SCHEMA", "要約の出典・版・本文が必要です"));
            }
        }
    }
    if serde_json::to_vec(&data).map_err(|e| e.to_string())?.len() > 5_000_000 {
        return Err(error("LIMIT", "資料メタデータサイズ"));
    }
    data.as_object_mut().unwrap().remove("_revision");
    snapshot(
        &root,
        "research",
        &serde_json::to_string(&old).map_err(|e| e.to_string())?,
    )?;
    write_json(&safe(&root, ".novel/research.json")?, &data)?;
    get(ws, &pid)
}
pub fn context(ws: &Workspace, pid: &str, ids: &[String]) -> Result<Value> {
    let data = get(ws, pid)?;
    let mut summaries = vec![];
    for summary in data["summaries"].as_array().unwrap() {
        if ids.iter().any(|id| summary["node_id"] == *id) {
            let doc = ws.read(&json!({"project_id":pid,"node_id":summary["node_id"]}))?;
            if summary["revision"] == doc["revision"] {
                summaries.push(summary.clone());
            }
        }
    }
    let events = data["events"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|event| ids.iter().any(|id| event["node_id"] == *id))
        .cloned()
        .collect::<Vec<_>>();
    Ok(json!({"project_id":pid,"summaries":summaries,"events":events}))
}

fn validate_shape(data: &Value) -> Result<()> {
    if !data.is_object() {
        return Err(error("SCHEMA", "資料形式"));
    }
    for key in [
        "events",
        "relationships",
        "foreshadows",
        "sources",
        "summaries",
    ] {
        let items = data[key].as_array().ok_or("SCHEMA: research list")?;
        if items.len() > 5000 {
            return Err(error("LIMIT", "資料項目数"));
        }
        for item in items {
            let obj = item.as_object().ok_or("SCHEMA: research item")?;
            for (field, value) in obj {
                if field != "annotations"
                    && (!value.is_string() || value.as_str().unwrap().len() > 100000)
                {
                    return Err(error("SCHEMA", "資料テキスト形式"));
                }
            }
            if let Some(value) = obj.get("annotations") {
                let annotations = value.as_array().ok_or("SCHEMA: annotations")?;
                if annotations.len() > 5000 {
                    return Err(error("LIMIT", "注釈数"));
                }
                for a in annotations {
                    if !a.is_object()
                        || !a["page"]
                            .as_u64()
                            .is_some_and(|p| (1..=100000).contains(&p))
                    {
                        return Err(error("SCHEMA", "注釈ページ"));
                    }
                    for field in ["quote", "note"] {
                        if a.get(field).is_some_and(|v| !v.is_string()) {
                            return Err(error("SCHEMA", "注釈本文"));
                        }
                    }
                }
            }
        }
    }
    Ok(())
}
