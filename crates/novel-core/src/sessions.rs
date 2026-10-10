use crate::{model::Workspace, storage::*};
use serde_json::{json, Value};
use std::{
    fs,
    io::Read,
    path::{Path, PathBuf},
};

fn file(ws: &Workspace, p: &Value, checkpoint: bool) -> Result<PathBuf> {
    let root = ws.project(&text(p, "project_id")?)?;
    let sid = text(p, "session_id")?;
    uuid::Uuid::parse_str(&sid).map_err(|_| error("SCHEMA", "会話ID"))?;
    safe(
        &root,
        &format!(
            ".novel/sessions/{}{sid}.json",
            if checkpoint { "checkpoints/" } else { "" }
        ),
    )
}
fn bytes_bounded(path: &Path, limit: u64) -> Result<Vec<u8>> {
    if !path.exists() {
        return Err(error("NOT_FOUND", "会話履歴はありません"));
    }
    if fs::metadata(path).map_err(|e| e.to_string())?.len() > limit {
        return Err(error("LIMIT", "会話履歴の容量上限を超えています"));
    }
    let mut bytes = Vec::new();
    fs::File::open(path)
        .map_err(|e| e.to_string())?
        .take(limit + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| e.to_string())?;
    if bytes.len() as u64 > limit {
        return Err(error("LIMIT", "会話履歴の容量上限を超えています"));
    }
    Ok(bytes)
}
fn read_bounded(path: &Path, limit: u64) -> Result<(Value, String)> {
    let bytes = bytes_bounded(path, limit)?;
    let data: Value = serde_json::from_slice(&bytes).map_err(|_| {
        error(
            "SCHEMA",
            "会話履歴が壊れています。元のファイルを保持しています",
        )
    })?;
    if !data.is_object() {
        return Err(error("SCHEMA", "会話履歴はオブジェクトです"));
    }
    Ok((data, hash(&bytes)))
}
pub fn read(ws: &Workspace, p: &Value, checkpoint: bool) -> Result<Value> {
    let path = file(ws, p, checkpoint)?;
    let (data, revision) = read_bounded(&path, if checkpoint { 1_048_576 } else { 4_194_304 })?;
    if checkpoint {
        Ok(json!({"data":data,"revision":revision}))
    } else {
        validate_display(&data)?;
        Ok(json!({"id":p["session_id"],"messages":data["messages"],
            "mode":data["mode"].as_str().filter(|v| v.len() <= 64),
            "provider":data["provider"].as_str().filter(|v| v.len() <= 64)}))
    }
}
fn validate_display(data: &Value) -> Result<()> {
    let messages = data["messages"].as_array().ok_or("SCHEMA: messages")?;
    if messages.len() > 1024 {
        return Err(error("LIMIT", "表示用会話は1024メッセージまでです"));
    }
    for message in messages {
        if !matches!(message["role"].as_str(), Some("user" | "assistant"))
            || message["text"]
                .as_str()
                .is_none_or(|v| v.len() > 256 * 1024)
        {
            return Err(error("SCHEMA", "表示用会話の形式が不正です"));
        }
    }
    Ok(())
}
pub fn write(ws: &Workspace, p: &Value, checkpoint: bool) -> Result<Value> {
    let path = file(ws, p, checkpoint)?;
    let data = &p["data"];
    if !data.is_object() || !data["messages"].is_array() || data["id"] != p["session_id"] {
        return Err(error("SCHEMA", "会話IDとメッセージ形式が一致しません"));
    }
    if !checkpoint {
        validate_display(data)?;
    }
    let bytes = serde_json::to_vec_pretty(data).map_err(|_| error("SCHEMA", "会話形式"))?;
    let limit = if checkpoint { 1_048_576 } else { 4_194_304 };
    if bytes.len() > limit {
        return Err(error(
            "LIMIT",
            "会話履歴の容量上限です。新しい会話を開始してください",
        ));
    }
    if checkpoint {
        let current = if path.exists() {
            hash(&bytes_bounded(&path, 1_048_576)?)
        } else {
            String::new()
        };
        if text(p, "revision")? != current {
            return Err(error("CONFLICT", "別の実行が会話を更新しました"));
        }
    }
    let mut count = 0usize;
    let mut total = 0u64;
    if let Ok(entries) = fs::read_dir(path.parent().ok_or("PATH: session parent")?) {
        for entry in entries {
            let entry = entry.map_err(|e| e.to_string())?;
            if entry.path() == path
                || entry.path().extension().and_then(|v| v.to_str()) != Some("json")
            {
                continue;
            }
            let metadata = fs::symlink_metadata(entry.path()).map_err(|e| e.to_string())?;
            if is_link(&metadata) {
                return Err(error("PATH", "会話履歴のリンクは禁止です"));
            }
            if metadata.is_file() {
                count += 1;
                total = total.saturating_add(metadata.len());
            }
        }
    }
    let quota = if checkpoint {
        64 * 1024 * 1024
    } else {
        128 * 1024 * 1024
    };
    if count >= 256 || total.saturating_add(bytes.len() as u64) > quota {
        return Err(error(
            "LIMIT",
            "作品内の会話履歴の保存上限です。既存ファイルを保管・整理してください",
        ));
    }
    atomic(&path, &bytes)?;
    Ok(json!({"saved":true,"revision":hash(&bytes)}))
}
pub fn list(ws: &Workspace, p: &Value) -> Result<Value> {
    let root = ws.project(&text(p, "project_id")?)?;
    let folder = safe(&root, ".novel/sessions")?;
    let mut files = vec![];
    for entry in fs::read_dir(folder).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let name = entry.file_name().to_string_lossy().to_string();
        let Some(sid) = name.strip_suffix(".json") else {
            continue;
        };
        if uuid::Uuid::parse_str(sid).is_err() {
            continue;
        }
        let meta = fs::symlink_metadata(entry.path()).map_err(|e| e.to_string())?;
        let time = meta
            .modified()
            .ok()
            .and_then(|v| v.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|v| v.as_millis())
            .unwrap_or(0);
        files.push((time, sid.to_owned()));
        if files.len() >= 1024 {
            break;
        }
    }
    files.sort_by(|a, b| b.cmp(a));
    let cursor = p["cursor"].as_u64().unwrap_or(0).min(1024) as usize;
    let mut rows = vec![];
    for (time, sid) in files.into_iter().skip(cursor).take(50) {
        let params = json!({"project_id":p["project_id"],"session_id":sid});
        match read(ws, &params, false) {
            Ok(data) => {
                let title: String = data["messages"][0]["text"].as_str().unwrap_or("会話履歴").chars().take(45).collect();
                rows.push(json!({"id":sid,"title":title,"mode":data["mode"].as_str().filter(|v| v.len() <= 64),"provider":data["provider"].as_str().filter(|v| v.len() <= 64),"message_count":data["messages"].as_array().map(Vec::len).unwrap_or(0),"updated_at":time}));
            }
            Err(_) => rows.push(json!({"id":sid,"title":"読み込めない会話履歴（元ファイルを保持）","damaged":true,"updated_at":time})),
        }
    }
    Ok(json!(rows))
}
