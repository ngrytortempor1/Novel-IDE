use crate::{model::Workspace, storage::*, writing_store as store};
use serde_json::Value;
use std::{collections::HashMap, fs};
const LIMIT: usize = 64 * 1024 * 1024;
pub fn load(ws: &Workspace) -> Result<HashMap<String, Value>> {
    let mut result = HashMap::new();
    let mut bytes = 0usize;
    for project in ws.list()?.as_array().ok_or("SCHEMA: projects")? {
        let pid = text(project, "id")?;
        let dir = safe(&ws.project(&pid)?, ".novel/proposals")?;
        if !dir.is_dir() {
            continue;
        }
        for entry in fs::read_dir(&dir).map_err(|e| e.to_string())? {
            let entry = entry.map_err(|e| e.to_string())?;
            let name = entry.file_name().to_string_lossy().to_string();
            let Some(id) = name.strip_suffix(".json") else {
                continue;
            };
            store::uuid(id)?;
            let content = store::bounded_bytes(&safe(&dir, &name)?, LIMIT.saturating_sub(bytes))?;
            bytes = bytes.saturating_add(content.len());
            if bytes > LIMIT || result.len() >= 32 {
                return Err(error("LIMIT", "保存済みの未承認提案の上限です"));
            }
            let mut value: Value = serde_json::from_slice(&content).map_err(|_| {
                error(
                    "SCHEMA",
                    "保存済み提案が破損しています。元の記録を保持します",
                )
            })?;
            if value["id"].as_str() != Some(id) || value["project_id"].as_str() != Some(&pid) {
                return Err(error("SCHEMA", "提案の所有者が不一致です"));
            }
            let digest = text(&value, "digest")?;
            value
                .as_object_mut()
                .ok_or("SCHEMA: proposal")?
                .remove("digest");
            if hash(&serde_json::to_vec(&value).map_err(|e| e.to_string())?) != digest {
                return Err(error("HASH", "保存済み提案の内容が変わっています"));
            }
            value["digest"] = serde_json::json!(digest);
            if result.insert(id.to_owned(), value).is_some() {
                return Err(error("SCHEMA", "提案IDの重複"));
            }
        }
    }
    Ok(result)
}
pub fn save(ws: &Workspace, p: &Value) -> Result<()> {
    let pid = text(p, "project_id")?;
    let id = text(p, "id")?;
    store::uuid(&id)?;
    write_json(
        &safe(&ws.project(&pid)?, &format!(".novel/proposals/{id}.json"))?,
        p,
    )
}
pub fn remove(ws: &Workspace, p: &Value) -> Result<()> {
    let pid = text(p, "project_id")?;
    let id = text(p, "id")?;
    store::uuid(&id)?;
    let path = safe(&ws.project(&pid)?, &format!(".novel/proposals/{id}.json"))?;
    if path.exists() {
        fs::remove_file(path).map_err(|e| e.to_string())?;
    }
    Ok(())
}
