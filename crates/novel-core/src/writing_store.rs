//! Bounded, revision-checked sidecars. Manuscripts remain independent UTF-8 files.
use crate::{model::Workspace, storage::*};
use serde_json::{json, Value};
use std::{fs, io::Read, path::Path};

pub const STORE_LIMIT: usize = 2 * 1024 * 1024;
pub fn uuid(value: &str) -> Result<()> {
    uuid::Uuid::parse_str(value)
        .map(|_| ())
        .map_err(|_| error("SCHEMA", "ID が不正です"))
}
pub fn bounded_json(path: &Path, limit: usize) -> Result<Value> {
    let bytes = bounded_bytes(path, limit)?;
    serde_json::from_slice(&bytes).map_err(|_| {
        error(
            "SCHEMA",
            "保存データが壊れています。元のファイルを保持します",
        )
    })
}
pub fn bounded_bytes(path: &Path, limit: usize) -> Result<Vec<u8>> {
    let mut bytes = Vec::new();
    fs::File::open(path)
        .map_err(|e| e.to_string())?
        .take(limit as u64 + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| e.to_string())?;
    if bytes.len() > limit {
        return Err(error("LIMIT", "保存データの容量上限です"));
    }
    Ok(bytes)
}
pub fn read(ws: &Workspace, pid: &str, name: &str, empty: Value) -> Result<Value> {
    let path = safe(&ws.project(pid)?, &format!(".novel/writing/{name}.json"))?;
    let (data, revision) = if path.exists() {
        let bytes = bounded_bytes(&path, STORE_LIMIT)?;
        (
            serde_json::from_slice(&bytes)
                .map_err(|_| error("SCHEMA", "保存データが壊れています"))?,
            hash(&bytes),
        )
    } else {
        (empty, String::new())
    };
    if !data.is_null() {
        if !data.is_object() || data["schema_version"] != 1 {
            return Err(error(
                "VERSION",
                "未対応の執筆データです。元の記録を保持します",
            ));
        }
        let array = match name {
            "annotations" | "memory" | "series" | "pronunciation" => Some("items"),
            _ => None,
        };
        if let Some(key) = array {
            if !data[key].is_array() {
                return Err(error("SCHEMA", "執筆データの一覧が不正です"));
            }
        }
        if name == "metadata"
            && (!data["fields"].is_array()
                || !data["values"].is_object()
                || !data["collections"].is_array())
        {
            return Err(error("SCHEMA", "項目データの形式が不正です"));
        }
        if name.starts_with("tasks/")
            && (!data["steps"].is_array()
                || !data["scope"].is_array()
                || !data["budget"].is_object()
                || !data["answers"].is_array()
                || !data["operations"].is_array()
                || data["project_id"] != pid)
        {
            return Err(error("SCHEMA", "作業データの形式が不正です"));
        }
    }
    Ok(json!({"data":data,"revision":revision}))
}
pub fn write(ws: &Workspace, p: &Value, name: &str, data: &Value) -> Result<Value> {
    let path = safe(
        &ws.project(&text(p, "project_id")?)?,
        &format!(".novel/writing/{name}.json"),
    )?;
    let bytes = serde_json::to_vec_pretty(data).map_err(|e| e.to_string())?;
    if bytes.len() > STORE_LIMIT {
        return Err(error("LIMIT", "保存データは 2 MiB までです"));
    }
    let current = if path.exists() {
        hash(&bounded_bytes(&path, STORE_LIMIT)?)
    } else {
        String::new()
    };
    if text(p, "revision")? != current {
        return Err(error(
            "CONFLICT",
            "別の編集が保存されています。再読込してください",
        ));
    }
    atomic(&path, &bytes)?;
    Ok(json!({"data":data,"revision":hash(&bytes)}))
}
pub fn string<'a>(v: &'a Value, key: &str, limit: usize) -> Result<&'a str> {
    let s = v[key]
        .as_str()
        .ok_or_else(|| error("SCHEMA", &format!("{key} は文字列です")))?;
    if s.len() > limit {
        return Err(error("LIMIT", key));
    }
    Ok(s)
}
pub fn revision(v: &Value, key: &str) -> Result<String> {
    let s = string(v, key, 64)?;
    if s.len() != 64
        || !s
            .bytes()
            .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
    {
        return Err(error("SCHEMA", "版の識別子が不正です"));
    }
    Ok(s.to_owned())
}
pub fn fields(v: &Value, allowed: &[&str]) -> Result<()> {
    let m = v.as_object().ok_or("SCHEMA: object")?;
    if m.keys().any(|k| !allowed.contains(&k.as_str())) {
        return Err(error("SCHEMA", "未対応の項目です"));
    }
    Ok(())
}
