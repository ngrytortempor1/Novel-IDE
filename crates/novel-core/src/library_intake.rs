//! Durable intake requests. OS-selected paths are Main-only, never model context.
use crate::{library, model::Workspace, storage::*, writing_store as store};
use serde_json::{json, Value};
use std::{fs, path::PathBuf};

fn root(ws: &Workspace, p: &Value) -> Result<PathBuf> {
    library::location(ws, p)?;
    library::root(ws, &text(p, "library_id")?)
}
fn read(root: &std::path::Path, id: &str) -> Result<Value> {
    store::uuid(id)?;
    let file = safe(root, &format!("inbox/{id}.json"))?;
    if !file.exists() {
        return Ok(json!({"data":null,"revision":""}));
    }
    let bytes = store::bounded_bytes(&file, 32768)?;
    let data: Value = serde_json::from_slice(&bytes)
        .map_err(|_| error("SCHEMA", "資料投入の記録が壊れています"))?;
    if data["schema_version"] != 1 {
        return Err(error("VERSION", "未対応の資料投入記録です"));
    }
    if data["id"] != id {
        return Err(error("SCHEMA", "資料投入のIDが一致しません"));
    }
    Ok(json!({"data":data,"revision":hash(&bytes)}))
}
pub fn get(ws: &Workspace, p: &Value) -> Result<Value> {
    let root = root(ws, p)?;
    let id = text(p, "id")?;
    let mut record = read(&root, &id)?;
    if !record["data"].is_null() {
        let sid = record["data"]["source_id"].as_str().unwrap_or(&id);
        if safe(&root, &format!("sources/{sid}.json"))?.exists() {
            let mut source =
                library::source_read(ws, &json!({"library_id":p["library_id"],"source_id":sid}))?;
            if record["data"]["state"] == "done" || source["origin"] == format!("inbox:{id}") {
                source
                    .as_object_mut()
                    .ok_or("SCHEMA: 原資料")?
                    .remove("content");
                record["acquired"] = source;
            }
        }
    }
    Ok(record)
}
pub fn put(ws: &Workspace, p: &Value) -> Result<Value> {
    let root = root(ws, p)?;
    let id = text(p, "id")?;
    store::uuid(&id)?;
    let old = read(&root, &id)?;
    if old["revision"] != p["revision"] {
        return Err(error("CONFLICT", "資料投入の状態が変わりました"));
    }
    let mut data = p["data"].clone();
    store::fields(
        &data,
        &[
            "kind",
            "title",
            "url",
            "file_path",
            "source_kind",
            "state",
            "error",
            "source_id",
        ],
    )?;
    let kind = store::string(&data, "kind", 8)?;
    if !matches!(kind, "url" | "file" | "text") {
        return Err(error("SCHEMA", "投入する資料の種類"));
    }
    let title = store::string(&data, "title", 500)?;
    if title.trim().is_empty() {
        return Err(error("SCHEMA", "資料の題名を入力してください"));
    }
    let source_kind = store::string(&data, "source_kind", 20)?;
    if !matches!(
        source_kind,
        "official" | "wiki" | "analysis" | "forum" | "fanwork" | "user" | "unknown"
    ) {
        return Err(error("SCHEMA", "情報源の種類"));
    }
    let state = store::string(&data, "state", 10)?;
    if !matches!(state, "pending" | "failed" | "done") {
        return Err(error("SCHEMA", "資料投入の状態"));
    }
    if let Some(url) = data["url"].as_str() {
        if url.len() > 4096
            || !(url.is_empty() || url.starts_with("https://") || url.starts_with("http://"))
        {
            return Err(error("SCHEMA", "資料URL"));
        }
    }
    if kind == "url" && data["url"].as_str().is_none_or(str::is_empty) {
        return Err(error("SCHEMA", "資料URLを指定してください"));
    }
    if kind == "file"
        && data["file_path"]
            .as_str()
            .is_none_or(|s| s.is_empty() || s.len() > 4096)
    {
        return Err(error("SCHEMA", "選択済みファイルの場所"));
    }
    if kind != "file" && data.get("file_path").is_some() {
        return Err(error("SCHEMA", "ファイル以外へパスを保存できません"));
    }
    if data["error"].as_str().is_some_and(|s| s.len() > 8000) {
        return Err(error("LIMIT", "投入エラーの記録上限"));
    }
    if let Some(sid) = data["source_id"].as_str() {
        library::source_read(ws, &json!({"library_id":p["library_id"],"source_id":sid}))?;
    } else if state == "done" {
        return Err(error("EVIDENCE", "取得済みの資料を指定してください"));
    }
    if !old["data"].is_null() {
        for field in ["kind", "url", "file_path", "source_kind"] {
            if old["data"][field] != data[field] {
                return Err(error("CONFLICT", "投入依頼の内容は変更できません"));
            }
        }
    }
    data["id"] = json!(id);
    data["schema_version"] = json!(1);
    data["created_at"] = if old["data"].is_null() {
        json!(now())
    } else {
        old["data"]["created_at"].clone()
    };
    data["updated_at"] = json!(now());
    write_json(&safe(&root, &format!("inbox/{id}.json"))?, &data)?;
    read(&root, &id)
}
fn now() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}
pub fn list(ws: &Workspace, p: &Value) -> Result<Value> {
    let root = root(ws, p)?;
    let directory = safe(&root, "inbox")?;
    let offset = p["offset"].as_u64().unwrap_or(0) as usize;
    let state = p["state"].as_str().unwrap_or("all");
    if !matches!(state, "all" | "pending" | "failed" | "done" | "unfinished") {
        return Err(error("SCHEMA", "投入状態の絞り込み"));
    }
    let mut items = vec![];
    for (count, entry) in fs::read_dir(directory)
        .map_err(|e| e.to_string())?
        .enumerate()
    {
        if count >= 20000 {
            return Err(error("LIMIT", "資料投入の記録上限です"));
        }
        let entry = entry.map_err(|e| e.to_string())?;
        if entry.path().extension().and_then(|s| s.to_str()) != Some("json") {
            continue;
        }
        let id = entry
            .path()
            .file_stem()
            .and_then(|s| s.to_str())
            .ok_or("SCHEMA: 投入ID")?
            .to_owned();
        let record = read(&root, &id)?;
        let mut data = record["data"].clone();
        let current = data["state"].as_str().unwrap_or("");
        if state != "all"
            && state != current
            && !(state == "unfinished" && matches!(current, "pending" | "failed"))
        {
            continue;
        }
        data.as_object_mut()
            .ok_or("SCHEMA: 投入記録")?
            .remove("file_path");
        data["revision"] = record["revision"].clone();
        items.push(data);
    }
    items.sort_by_key(|r| std::cmp::Reverse(r["created_at"].as_u64().unwrap_or(0)));
    Ok(
        json!({"items":items.iter().skip(offset).take(50).collect::<Vec<_>>(),"total":items.len(),"next_offset":if offset+50<items.len(){Some(offset+50)}else{None}}),
    )
}
