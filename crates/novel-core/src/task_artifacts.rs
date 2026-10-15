use crate::{
    artifact_retention, model::Workspace, storage::*, writing_store as store, writing_tasks,
};
use serde_json::{json, Value};
use std::{collections::HashSet, fs};
const PAGE_BYTES: usize = 3600;
const ITEM_BYTES: usize = 3500;
fn directory(ws: &Workspace, p: &Value) -> Result<std::path::PathBuf> {
    let aid = text(p, "artifact_id")?;
    store::uuid(&aid)?;
    safe(
        &ws.project(&text(p, "project_id")?)?,
        &format!(".novel/task-artifacts/{aid}"),
    )
}
fn task(ws: &Workspace, p: &Value) -> Result<Value> {
    let task = writing_tasks::get(ws, p)?["data"].clone();
    if task.is_null() {
        return Err(error("NOT_FOUND", "成果物の作業がありません"));
    }
    let ids = p["node_ids"].as_array().ok_or("SCHEMA: node_ids")?;
    let allowed: HashSet<_> = task["scope"]
        .as_array()
        .ok_or("SCHEMA: scope")?
        .iter()
        .filter_map(Value::as_str)
        .collect();
    if ids.is_empty()
        || ids.len() > 10000
        || ids
            .iter()
            .any(|v| v.as_str().is_none_or(|s| !allowed.contains(s)))
    {
        return Err(error(
            "PERMISSION",
            "成果物の範囲が作業の許可を超えています",
        ));
    }
    Ok(task)
}
fn source_check(ws: &Workspace, p: &Value, sources: &Value) -> Result<()> {
    let pid = text(p, "project_id")?;
    let ids = p["node_ids"].as_array().ok_or("SCHEMA: node_ids")?;
    let map = sources.as_object().ok_or("SCHEMA: source_revisions")?;
    if map.len() > 32 {
        return Err(error("LIMIT", "成果物の出典は32文書までです"));
    }
    for (nid, rev) in map {
        if !ids.contains(&json!(nid)) {
            return Err(error("PERMISSION", "成果物の出典は範囲外です"));
        }
        let node = ws.node(&pid, nid)?;
        let current = document_revision(
            &ws.project(&pid)?,
            node["path"].as_str().ok_or("SCHEMA: path")?,
        )?;
        if rev.as_str() != Some(&current) {
            return Err(error("STALE", "成果物の出典が変更されています"));
        }
    }
    Ok(())
}
pub fn create(ws: &Workspace, p: &Value) -> Result<Value> {
    task(ws, p)?;
    source_check(ws, p, &p["source_revisions"])?;
    let kind = store::string(p, "kind", 32)?;
    if ![
        "findings",
        "outline",
        "scene_cards",
        "comparison",
        "search_results",
    ]
    .contains(&kind)
    {
        return Err(error("SCHEMA", "成果物の種類"));
    }
    let items = p["items"].as_array().ok_or("SCHEMA: items")?;
    if items.len() > 4096 {
        return Err(error("LIMIT", "成果物は4096項目までです"));
    }
    let aid = id();
    let mut params = p.clone();
    params["artifact_id"] = json!(aid);
    let dir = directory(ws, &params)?;
    let root = safe(
        &ws.project(&text(p, "project_id")?)?,
        ".novel/task-artifacts",
    )?;
    let mut total = 0u64;
    let mut count = 0;
    if root.is_dir() {
        for entry in fs::read_dir(&root).map_err(|e| e.to_string())? {
            let entry = entry.map_err(|e| e.to_string())?;
            let id = entry.file_name().to_string_lossy().to_string();
            if store::uuid(&id).is_err() {
                continue;
            }
            count += 1;
            let folder = safe(&root, &id)?;
            for entry in walkdir::WalkDir::new(&folder).follow_links(false) {
                let entry = entry.map_err(|e| e.to_string())?;
                let relative = entry
                    .path()
                    .strip_prefix(&root)
                    .map_err(|e| e.to_string())?
                    .to_string_lossy()
                    .replace('\\', "/");
                let checked = safe(&root, &relative)?;
                if entry.file_type().is_file() {
                    total = total
                        .saturating_add(fs::metadata(checked).map_err(|e| e.to_string())?.len());
                }
            }
        }
    }
    if count >= 128 {
        return Err(error("LIMIT", "成果物は作品あたり128件までです"));
    }
    let mut needed = 2usize;
    for item in items {
        let size = serde_json::to_vec(item).map_err(|e| e.to_string())?.len();
        if size > ITEM_BYTES {
            return Err(error("LIMIT", "成果物の一項目は3500 byteまでです"));
        }
        needed = needed.saturating_add(size + 3);
    }
    if needed > 16 * 1024 * 1024
        || total.saturating_add(needed as u64 + 512 * 1024) > 32 * 1024 * 1024
    {
        return Err(error("LIMIT", "成果物の保存容量上限です"));
    }
    let mut pages = Vec::new();
    let mut page: Vec<Value> = Vec::new();
    let mut bytes = 2usize;
    let mut artifact_bytes = 0;
    for item in items {
        let size = serde_json::to_vec(item).map_err(|e| e.to_string())?.len();
        if size > ITEM_BYTES {
            return Err(error("LIMIT", "成果物の一項目は3500 byteまでです"));
        }
        if bytes + size + 1 > PAGE_BYTES && !page.is_empty() {
            let content = serde_json::to_vec(&page).map_err(|e| e.to_string())?;
            artifact_bytes += content.len();
            atomic(
                &safe(&dir, &format!("pages/{:04}.json", pages.len()))?,
                &content,
            )?;
            pages.push(json!({"hash":hash(&content),"items":page.len(),"bytes":content.len()}));
            page.clear();
            bytes = 2;
        }
        bytes += size + 1;
        page.push(item.clone());
    }
    if !page.is_empty() || pages.is_empty() {
        let content = serde_json::to_vec(&page).map_err(|e| e.to_string())?;
        artifact_bytes += content.len();
        atomic(
            &safe(&dir, &format!("pages/{:04}.json", pages.len()))?,
            &content,
        )?;
        pages.push(json!({"hash":hash(&content),"items":page.len(),"bytes":content.len()}));
    }
    if artifact_bytes > 16 * 1024 * 1024
        || total.saturating_add(artifact_bytes as u64) > 32 * 1024 * 1024
    {
        return Err(error("LIMIT", "成果物の保存容量上限です"));
    }
    source_check(ws, p, &p["source_revisions"])?;
    let now = timestamp();
    let expires = now + 7 * 24 * 60 * 60 * 1000;
    let scope = writing_tasks::fingerprint(p["node_ids"].as_array().unwrap())?;
    let manifest = json!({"schema_version":1,"id":aid,"project_id":p["project_id"],"task_id":p["task_id"],"kind":kind,"scope_fingerprint":scope,"source_revisions":p["source_revisions"],"created_at":now,"expires_at":expires,"pages":pages,"total_items":items.len(),"total_bytes":artifact_bytes,"completed":true});
    write_json(&safe(&dir, "manifest.json")?, &manifest)?;
    let mut query = p.clone();
    query["artifact_id"] = json!(aid);
    describe(ws, &query)
}
fn checked(ws: &Workspace, p: &Value) -> Result<Value> {
    task(ws, p)?;
    let dir = directory(ws, p)?;
    let m = store::bounded_json(&safe(&dir, "manifest.json")?, 512 * 1024)?;
    if m["project_id"] != p["project_id"] || m["task_id"] != p["task_id"] {
        return Err(error("PERMISSION", "別の作業の成果物です"));
    }
    if m["expires_at"].as_u64().ok_or("SCHEMA: expiry")? as u128 <= timestamp()
        && !artifact_retention::protected(ws, &text(p, "project_id")?)?
            .contains_key(&text(p, "artifact_id")?)
    {
        return Err(error("EXPIRED", "成果物の保持期限が終了しました"));
    }
    if m["scope_fingerprint"].as_str()
        != Some(&writing_tasks::fingerprint(
            p["node_ids"].as_array().ok_or("SCHEMA: node_ids")?,
        )?)
    {
        return Err(error(
            "PERMISSION",
            "成果物を作った時の範囲と現在の許可が異なります",
        ));
    }
    source_check(ws, p, &m["source_revisions"])?;
    Ok(m)
}
pub fn describe(ws: &Workspace, p: &Value) -> Result<Value> {
    let m = checked(ws, p)?;
    let all = m["source_revisions"]
        .as_object()
        .ok_or("SCHEMA: source revisions")?;
    let sources: serde_json::Map<String, Value> = all
        .iter()
        .take(16)
        .map(|(id, revision)| (id.clone(), revision.clone()))
        .collect();
    let metadata = json!({"artifact_id":m["id"],"kind":m["kind"],"task_id":m["task_id"],"total_items":m["total_items"],"total_bytes":m["total_bytes"],"page_count":m["pages"].as_array().map(Vec::len),"source_revisions":sources,"omitted_source_count":all.len().saturating_sub(16),"expires_at":m["expires_at"]});
    if serde_json::to_vec(&metadata)
        .map_err(|e| e.to_string())?
        .len()
        > 4096
    {
        return Err(error("LIMIT", "成果物の説明は4 KiBまでです"));
    }
    Ok(metadata)
}
pub fn read_page(ws: &Workspace, p: &Value) -> Result<Value> {
    let m = checked(ws, p)?;
    let index = p["page"].as_u64().ok_or("SCHEMA: page")? as usize;
    let pages = m["pages"].as_array().ok_or("SCHEMA: pages")?;
    let page = pages.get(index).ok_or("RANGE: 成果物のページ")?;
    if index >= 4096 {
        return Err(error("LIMIT", "ページ上限"));
    }
    let bytes = store::bounded_bytes(
        &safe(&directory(ws, p)?, &format!("pages/{index:04}.json"))?,
        PAGE_BYTES,
    )?;
    if hash(&bytes) != page["hash"].as_str().ok_or("SCHEMA: hash")? {
        return Err(error("HASH", "成果物のページが破損しています"));
    }
    let items: Value =
        serde_json::from_slice(&bytes).map_err(|_| error("SCHEMA", "成果物の形式"))?;
    let result = json!({"artifact_id":m["id"],"page":index,"items":items,"next_page":if index+1<pages.len(){Some(index+1)}else{None}});
    if serde_json::to_vec(&result)
        .map_err(|e| e.to_string())?
        .len()
        > 4096
    {
        return Err(error("LIMIT", "成果物の応答は4 KiBまでです"));
    }
    Ok(result)
}
pub fn list(ws: &Workspace, p: &Value) -> Result<Value> {
    task(ws, p)?;
    let root = safe(
        &ws.project(&text(p, "project_id")?)?,
        ".novel/task-artifacts",
    )?;
    let fingerprint =
        writing_tasks::fingerprint(p["node_ids"].as_array().ok_or("SCHEMA: node_ids")?)?;
    let mut rows = Vec::new();
    let protected = artifact_retention::protected(ws, &text(p, "project_id")?)?;
    if root.is_dir() {
        for e in fs::read_dir(&root).map_err(|e| e.to_string())? {
            let e = e.map_err(|e| e.to_string())?;
            let aid = e.file_name().to_string_lossy().to_string();
            if store::uuid(&aid).is_err() {
                continue;
            }
            let path = safe(&root, &format!("{aid}/manifest.json"))?;
            if !path.exists() {
                continue;
            }
            let m = store::bounded_json(&path, 512 * 1024)?;
            if m["task_id"] != p["task_id"]
                || m["project_id"] != p["project_id"]
                || m["scope_fingerprint"].as_str() != Some(&fingerprint)
                || (m["expires_at"].as_u64().unwrap_or(0) as u128 <= timestamp()
                    && !protected.contains_key(&aid))
            {
                continue;
            }
            rows.push(json!({"artifact_id":aid,"kind":m["kind"],"page_count":m["pages"].as_array().map(Vec::len),"created_at":m["created_at"],"revision_check_required":true}));
            if rows.len() > 128 {
                return Err(error("LIMIT", "成果物一覧の上限"));
            }
        }
    }
    rows.sort_by_key(|r| std::cmp::Reverse(r["created_at"].as_u64().unwrap_or(0)));
    let total = rows.len();
    rows.truncate(16);
    Ok(json!({"items":rows,"omitted":total.saturating_sub(16)}))
}
/// Core runs creation/GC serially. No active create lease is collected mid-write.
pub fn gc(ws: &Workspace, p: &Value) -> Result<Value> {
    let protected = artifact_retention::protected(ws, &text(p, "project_id")?)?;
    let root = safe(
        &ws.project(&text(p, "project_id")?)?,
        ".novel/task-artifacts",
    )?;
    let mut removed = 0;
    if root.is_dir() {
        for e in fs::read_dir(&root).map_err(|e| e.to_string())? {
            let e = e.map_err(|e| e.to_string())?;
            let aid = e.file_name().to_string_lossy().to_string();
            if store::uuid(&aid).is_err() {
                continue;
            }
            if protected.contains_key(&aid) {
                continue;
            }
            let dir = safe(&root, &aid)?;
            let manifest = safe(&dir, "manifest.json")?;
            let expired = if manifest.exists() {
                store::bounded_json(&manifest, 512 * 1024)?["expires_at"]
                    .as_u64()
                    .is_some_and(|n| n as u128 <= timestamp())
            } else {
                fs::metadata(&dir)
                    .map_err(|e| e.to_string())?
                    .modified()
                    .ok()
                    .and_then(|t| t.elapsed().ok())
                    .is_some_and(|d| d.as_secs() > 3600)
            };
            if expired {
                for entry in walkdir::WalkDir::new(&dir).follow_links(false) {
                    let entry = entry.map_err(|e| e.to_string())?;
                    let rel = entry
                        .path()
                        .strip_prefix(&root)
                        .map_err(|e| e.to_string())?
                        .to_string_lossy()
                        .replace('\\', "/");
                    safe(&root, &rel)?;
                }
                if !dir.starts_with(&root) || dir == root {
                    return Err(error("PATH", "成果物の整理先が不正です"));
                }
                fs::remove_dir_all(&dir).map_err(|e| e.to_string())?;
                removed += 1;
            }
        }
    }
    Ok(json!({"removed":removed,"protected":protected.len()}))
}
