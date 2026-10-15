//! Durable references are enforced by Core GC, independently of any plugin.
//! An obsolete source revision never becomes permission to apply a proposal.
use crate::{annotations, model::Workspace, storage::*, writing_store as store, writing_tasks};
use serde_json::{json, Value};
use std::{
    collections::{HashMap, HashSet},
    fs,
};

const MAX_REFERENCES: usize = 4096;
fn load(ws: &Workspace, pid: &str) -> Result<Value> {
    let state = store::read(
        ws,
        pid,
        "artifact-retention",
        json!({"schema_version":1,"items":[]}),
    )?;
    let rows = state["data"]["items"]
        .as_array()
        .ok_or("SCHEMA: artifact references")?;
    if rows.len() > MAX_REFERENCES {
        return Err(error("LIMIT", "成果物参照の上限"));
    }
    let mut unique = HashSet::new();
    for row in rows {
        store::fields(
            row,
            &["artifact_id", "kind", "anchor_id", "anchor_revision"],
        )?;
        store::uuid(store::string(row, "artifact_id", 36)?)?;
        store::uuid(store::string(row, "anchor_id", 36)?)?;
        store::revision(row, "anchor_revision")?;
        let kind = store::string(row, "kind", 16)?;
        if !["annotation", "milestone"].contains(&kind)
            || !unique.insert((
                row["artifact_id"].clone().to_string(),
                kind.to_owned(),
                row["anchor_id"].clone().to_string(),
            ))
        {
            return Err(error("SCHEMA", "成果物参照の種類・重複"));
        }
    }
    Ok(state)
}

fn milestone(ws: &Workspace, pid: &str, id: &str) -> Result<Option<String>> {
    store::uuid(id)?;
    let path = safe(&ws.project(pid)?, &format!(".novel/milestones/{id}.json"))?;
    if !path.exists() {
        return Ok(None);
    }
    let bytes = store::bounded_bytes(&path, store::STORE_LIMIT)?;
    let record: Value = serde_json::from_slice(&bytes)
        .map_err(|_| error("SCHEMA", "固定版の記録が破損しています"))?;
    if record["schema_version"] != 1 || record["id"] != id || !record["documents"].is_array() {
        return Err(error(
            "SCHEMA",
            "固定版の記録を確認できません。整理を停止します",
        ));
    }
    Ok(Some(hash(&bytes)))
}

fn annotate_rows(ws: &Workspace, pid: &str, state: &Value) -> Result<Vec<Value>> {
    // Load and validate all reference sources before offering any deletion.
    let annotations = annotations::list(ws, &json!({"project_id":pid}))?;
    let unresolved: HashSet<&str> = annotations["data"]["items"]
        .as_array()
        .ok_or("SCHEMA: annotations")?
        .iter()
        .filter(|a| a["status"] != "resolved")
        .filter_map(|a| a["id"].as_str())
        .collect();
    let mut milestones = HashMap::new();
    let mut out = Vec::new();
    for row in state["data"]["items"]
        .as_array()
        .ok_or("SCHEMA: references")?
    {
        let anchor = row["anchor_id"].as_str().ok_or("SCHEMA: anchor")?;
        let active = if row["kind"] == "annotation" {
            unresolved.contains(anchor)
        } else {
            if !milestones.contains_key(anchor) {
                milestones.insert(anchor.to_owned(), milestone(ws, pid, anchor)?);
            }
            milestones[anchor].is_some()
        };
        let mut value = row.clone();
        value["active"] = json!(active);
        out.push(value);
    }
    Ok(out)
}

pub fn list(ws: &Workspace, p: &Value) -> Result<Value> {
    let pid = text(p, "project_id")?;
    let state = load(ws, &pid)?;
    let items = annotate_rows(ws, &pid, &state)?;
    Ok(json!({"schema_version":1,"revision":state["revision"],"items":items}))
}

pub fn update(ws: &Workspace, p: &Value) -> Result<Value> {
    store::fields(
        p,
        &[
            "project_id",
            "revision",
            "artifact_id",
            "kind",
            "anchor_id",
            "anchor_revision",
            "protect",
        ],
    )?;
    let pid = text(p, "project_id")?;
    let aid = store::string(p, "artifact_id", 36)?;
    store::uuid(aid)?;
    let anchor = store::string(p, "anchor_id", 36)?;
    store::uuid(anchor)?;
    let kind = store::string(p, "kind", 16)?;
    if !["annotation", "milestone"].contains(&kind) {
        return Err(error("SCHEMA", "参照元の種類"));
    }
    let protect = p["protect"].as_bool().ok_or("SCHEMA: protect")?;
    let expected = store::revision(p, "anchor_revision")?;
    let mut state = load(ws, &pid)?;
    // Verify CAS before all mutations. Removal can clear a dangling reference;
    // adding a reference must prove the current anchor and artifact exist.
    if text(p, "revision")? != state["revision"].as_str().ok_or("SCHEMA: revision")? {
        return Err(error(
            "CONFLICT",
            "参照一覧が変更されています。再読込してください",
        ));
    }
    if protect {
        let manifest = store::bounded_json(
            &safe(
                &ws.project(&pid)?,
                &format!(".novel/task-artifacts/{aid}/manifest.json"),
            )?,
            512 * 1024,
        )?;
        if manifest["schema_version"] != 1
            || manifest["id"] != aid
            || manifest["project_id"] != pid
            || manifest["completed"] != true
        {
            return Err(error(
                "SCHEMA",
                "完成した同じ作品の成果物を指定してください",
            ));
        }
        if kind == "annotation" {
            let annotations = annotations::list(ws, &json!({"project_id":pid}))?;
            if annotations["revision"] != expected {
                return Err(error("CONFLICT", "注釈が変更されています"));
            }
            if !annotations["data"]["items"]
                .as_array()
                .ok_or("SCHEMA: annotations")?
                .iter()
                .any(|a| a["id"] == anchor && a["status"] != "resolved")
            {
                return Err(error("NOT_FOUND", "未解決の注釈がありません"));
            }
        } else if milestone(ws, &pid, anchor)?.as_deref() != Some(&expected) {
            return Err(error("CONFLICT", "固定版が変更・解除されています"));
        }
    }
    let items = state["data"]["items"]
        .as_array_mut()
        .ok_or("SCHEMA: references")?;
    items.retain(|r| !(r["artifact_id"] == aid && r["kind"] == kind && r["anchor_id"] == anchor));
    if protect {
        if items.len() >= MAX_REFERENCES {
            return Err(error("LIMIT", "成果物参照の上限"));
        }
        items.push(
            json!({"artifact_id":aid,"kind":kind,"anchor_id":anchor,"anchor_revision":expected}),
        );
    }
    store::write(ws, p, "artifact-retention", &state["data"])?;
    list(ws, p)
}

/// Fully resolve and validate the reference graph before GC mutates any folder.
pub fn protected(ws: &Workspace, pid: &str) -> Result<HashMap<String, Vec<Value>>> {
    let state = load(ws, pid)?;
    let mut out: HashMap<String, Vec<Value>> = HashMap::new();
    for row in annotate_rows(ws, pid, &state)? {
        if row["active"] == true {
            out.entry(text(&row, "artifact_id")?).or_default().push(row);
        }
    }
    let dir = safe(&ws.project(pid)?, ".novel/writing/tasks")?;
    let mut reference_count = out.values().map(Vec::len).sum::<usize>();
    if dir.is_dir() {
        let mut count = 0;
        for entry in fs::read_dir(&dir).map_err(|e| e.to_string())? {
            let entry = entry.map_err(|e| e.to_string())?;
            let name = entry.file_name().to_string_lossy().to_string();
            let Some(tid) = name.strip_suffix(".json") else {
                continue;
            };
            if store::uuid(tid).is_err() {
                continue;
            }
            count += 1;
            if count > 256 {
                return Err(error("LIMIT", "作業参照を確認できません。整理を停止します"));
            }
            let task = writing_tasks::get(ws, &json!({"project_id":pid,"task_id":tid}))?;
            let data = &task["data"];
            if data.is_null() {
                return Err(error("SCHEMA", "作業参照がありません"));
            }
            if matches!(data["state"].as_str(), Some("done" | "cancelled")) {
                continue;
            }
            if !data["results"].is_null() {
                let results = data["results"].as_array().ok_or("SCHEMA: task results")?;
                if results.len() > 128 {
                    return Err(error(
                        "LIMIT",
                        "作業結果の上限を超えています。整理を停止します",
                    ));
                }
                for receipt in results {
                    if matches!(receipt["kind"].as_str(), Some("findings" | "review")) {
                        let aid = store::string(receipt, "reference", 36)?;
                        store::uuid(aid)?;
                        reference_count += 1;
                        if reference_count > MAX_REFERENCES {
                            return Err(error("LIMIT", "作業成果物参照の上限"));
                        }
                        out.entry(aid.to_owned())
                            .or_default()
                            .push(json!({"kind":"task","anchor_id":tid,"active":true}));
                    }
                }
            }
        }
    }
    Ok(out)
}

pub fn protection_report(ws: &Workspace, p: &Value) -> Result<Value> {
    let filter = p["artifact_id"].as_str();
    if let Some(id) = filter {
        store::uuid(id)?;
    }
    let mut rows: Vec<_> = protected(ws, &text(p, "project_id")?)?
        .into_iter()
        .filter(|(id, _)| filter.is_none_or(|selected| selected == id))
        .map(|(id, reasons)| json!({"artifact_id":id,"reasons":reasons}))
        .collect();
    rows.sort_by_key(|v| v["artifact_id"].as_str().unwrap_or("").to_owned());
    Ok(json!({"items":rows}))
}
