use crate::{model::Workspace, storage::*};
use serde_json::{json, Value};
use std::{fs, io::Read};

pub fn validate(data: &Value) -> Result<()> {
    let entries = data
        .as_object()
        .ok_or_else(|| error("SCHEMA", "スニペットはオブジェクトです"))?;
    if entries.len() > 256
        || serde_json::to_vec_pretty(data)
            .map_err(|e| e.to_string())?
            .len()
            > 1_000_000
    {
        return Err(error("LIMIT", "スニペットは256件・1MBまでです"));
    }
    for (name, s) in entries {
        if name.trim().is_empty()
            || name.encode_utf16().count() > 128
            || ["__proto__", "prototype", "constructor"].contains(&name.as_str())
            || !s.is_object()
        {
            return Err(error("SCHEMA", "スニペット名・形式が不正です"));
        }
        let prefixes = match &s["prefix"] {
            Value::String(_) => vec![&s["prefix"]],
            Value::Array(a) => a.iter().collect(),
            _ => return Err(error("SCHEMA", "呼出語は文字列です")),
        };
        if prefixes.is_empty()
            || prefixes.len() > 8
            || prefixes.iter().any(|p| {
                !p.as_str()
                    .is_some_and(|t| !t.trim().is_empty() && t.encode_utf16().count() <= 128)
            })
        {
            return Err(error("SCHEMA", "呼出語は128文字・8個までです"));
        }
        let size = match &s["body"] {
            Value::String(t) => t.len(),
            Value::Array(a) => {
                let mut n = a.len().saturating_sub(1);
                for line in a {
                    n += line
                        .as_str()
                        .ok_or_else(|| error("SCHEMA", "本文配列は文字列です"))?
                        .len();
                }
                n
            }
            _ => return Err(error("SCHEMA", "本文は文字列または文字列の配列です")),
        };
        if size > 32_000 {
            return Err(error("LIMIT", "スニペット本文は32KBまでです"));
        }
        if s.get("description")
            .is_some_and(|d| !d.as_str().is_some_and(|t| t.encode_utf16().count() <= 1000))
            || s.get("favorite").is_some_and(|v| !v.is_boolean())
        {
            return Err(error("SCHEMA", "説明・お気に入りの形式が不正です"));
        }
    }
    Ok(())
}
pub fn read(ws: &Workspace, pid: &str) -> Result<Value> {
    let file = safe(&ws.project(pid)?, "snippets/user.json")?;
    let mut bytes = Vec::new();
    fs::File::open(file)
        .map_err(|e| e.to_string())?
        .take(1_000_001)
        .read_to_end(&mut bytes)
        .map_err(|e| e.to_string())?;
    if bytes.len() > 1_000_000 {
        return Err(error("LIMIT", "スニペットは1MBまでです"));
    }
    let data: Value =
        serde_json::from_slice(&bytes).map_err(|_| error("SCHEMA", "スニペットJSONが不正です"))?;
    validate(&data)?;
    Ok(json!({"data":data,"revision":hash(&bytes)}))
}
pub fn write(ws: &Workspace, p: &Value, require_revision: bool) -> Result<Value> {
    validate(&p["data"])?;
    let pid = text(p, "project_id")?;
    if require_revision || p.get("revision").is_some() {
        let old = read(ws, &pid)?;
        if p["revision"] != old["revision"] {
            return Err(error(
                "CONFLICT",
                "スニペットが外部で更新されています。入力を保持して最新版を読み込んでください",
            ));
        }
    }
    write_json(&safe(&ws.project(&pid)?, "snippets/user.json")?, &p["data"])?;
    read(ws, &pid)
}
