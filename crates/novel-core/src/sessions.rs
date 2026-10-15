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
pub fn checkpoint_revision(ws: &Workspace, p: &Value) -> Result<Value> {
    let path = file(ws, p, true)?;
    Ok(
        json!({"revision":if path.exists(){hash(&bytes_bounded(&path,1048576)?)}else{String::new()}}),
    )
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
                let branch_path=safe(&root,&format!(".novel/sessions/branches/{sid}.json"))?;let branch=if branch_path.exists(){crate::writing_store::bounded_json(&branch_path,8192)?}else{Value::Null};
                rows.push(json!({"id":sid,"title":branch["label"].as_str().unwrap_or(&title),"original_title":title,"branch":branch,"mode":data["mode"].as_str().filter(|v| v.len() <= 64),"provider":data["provider"].as_str().filter(|v| v.len() <= 64),"message_count":data["messages"].as_array().map(Vec::len).unwrap_or(0),"updated_at":time}));
            }
            Err(_) => rows.push(json!({"id":sid,"title":"読み込めない会話履歴（元ファイルを保持）","damaged":true,"updated_at":time})),
        }
    }
    Ok(json!(rows))
}
pub fn branch(ws: &Workspace, p: &Value) -> Result<Value> {
    recover_branch(ws, p)?;
    let pid = text(p, "project_id")?;
    let parent = text(p, "parent_id")?;
    let sid = text(p, "session_id")?;
    crate::writing_store::uuid(&parent)?;
    crate::writing_store::uuid(&sid)?;
    let label = crate::writing_store::string(p, "label", 256)?;
    if label.trim().is_empty() {
        return Err(error("SCHEMA", "別案の名前を入力してください"));
    }
    let original = read(ws, &json!({"project_id":pid,"session_id":parent}), true)?;
    if original["revision"] != p["checkpoint_revision"] {
        return Err(error("CONFLICT", "分岐元の会話が更新されています"));
    }
    let mut checkpoint = original["data"].clone();
    validate_boundary(&checkpoint)?;
    checkpoint["id"] = json!(sid);
    let display = read(ws, &json!({"project_id":pid,"session_id":parent}), false)?;
    let display = json!({"id":sid,"mode":display["mode"],"provider":display["provider"],"messages":display["messages"]});
    let metadata = json!({"schema_version":1,"id":sid,"parent_id":parent,"base_checkpoint_revision":original["revision"],"label":label,"created_at":timestamp()});
    let journal = json!({"metadata":metadata,"checkpoint":checkpoint,"display":display});
    if serde_json::to_vec(&journal)
        .map_err(|e| e.to_string())?
        .len()
        > 6 * 1024 * 1024
    {
        return Err(error("LIMIT", "会話分岐の容量上限"));
    }
    let root = ws.project(&pid)?;
    let dest = file(ws, &json!({"project_id":pid,"session_id":sid}), true)?;
    if dest.exists() {
        return Err(error("CONFLICT", "別案の会話IDが既に存在します"));
    }
    write_json(&safe(&root, ".novel/branch-pending.json")?, &journal)?;
    recover_branch(ws, p)
}
fn validate_boundary(data: &Value) -> Result<()> {
    if data["checkpoint_version"] != 1 || data["profile"] != "author" {
        return Err(error("SCHEMA", "執筆用の正常な会話境界が必要です"));
    }
    let messages = data["messages"].as_array().ok_or("SCHEMA: messages")?;
    if messages.is_empty() || messages.len() > 256 {
        return Err(error("SCHEMA", "完了した会話がありません"));
    }
    let mut waiting = std::collections::HashMap::new();
    let mut previous = "";
    for m in messages {
        let role = m["role"].as_str().ok_or("SCHEMA: role")?;
        if role != "toolResult" && !waiting.is_empty() {
            return Err(error("SCHEMA", "未完了のツールは分岐できません"));
        }
        match role {
            "user" => {
                // SDK steering may append adjacent user messages at a completed tool boundary.
                if !previous.is_empty() && !matches!(previous, "assistant" | "user") {
                    return Err(error("SCHEMA", "会話の順序"));
                }
            }
            "assistant" => {
                if previous.is_empty()
                    || previous == "assistant"
                    || !matches!(
                        m["stopReason"].as_str(),
                        Some("stop" | "length" | "toolUse")
                    )
                {
                    return Err(error("SCHEMA", "正常な会話境界ではありません"));
                }
                for part in m["content"].as_array().ok_or("SCHEMA: content")? {
                    if part["type"] == "toolCall" {
                        let id = text(part, "id")?;
                        let name = text(part, "name")?;
                        if waiting.insert(id, name).is_some() {
                            return Err(error("SCHEMA", "重複したツール呼出し"));
                        }
                    }
                }
            }
            "toolResult" => {
                if waiting.remove(&text(m, "toolCallId")?).as_deref() != Some(&text(m, "toolName")?)
                {
                    return Err(error("SCHEMA", "対応しないツール結果"));
                }
            }
            _ => return Err(error("SCHEMA", "会話に未対応の役割があります")),
        }
        previous = role;
    }
    if !waiting.is_empty() || previous != "assistant" {
        return Err(error("SCHEMA", "完了した会話境界ではありません"));
    }
    Ok(())
}
pub fn recover_branch(ws: &Workspace, p: &Value) -> Result<Value> {
    let pid = text(p, "project_id")?;
    let root = ws.project(&pid)?;
    let path = safe(&root, ".novel/branch-pending.json")?;
    if !path.exists() {
        return Ok(json!({"pending":false}));
    }
    let j = crate::writing_store::bounded_json(&path, 6 * 1024 * 1024)?;
    let metadata = &j["metadata"];
    let sid = text(metadata, "id")?;
    crate::writing_store::uuid(&sid)?;
    validate_boundary(&j["checkpoint"])?;
    for (checkpoint, key) in [(true, "checkpoint"), (false, "display")] {
        let params = json!({"project_id":pid,"session_id":sid});
        let target = file(ws, &params, checkpoint)?;
        if target.exists() {
            let stored = read_bounded(&target, if checkpoint { 1048576 } else { 4194304 })?.0;
            if stored != j[key] {
                return Err(error(
                    "RECOVERY_CONFLICT",
                    "分岐の保存途中に会話が変更されました。復旧記録を保持します",
                ));
            }
        } else {
            write(
                ws,
                &json!({"project_id":pid,"session_id":sid,"revision":"","data":j[key]}),
                checkpoint,
            )?;
        }
    }
    write_json(
        &safe(&root, &format!(".novel/sessions/branches/{sid}.json"))?,
        metadata,
    )?;
    fs::remove_file(path).map_err(|e| e.to_string())?;
    Ok(json!({"created":true,"session_id":sid,"branch":metadata}))
}
