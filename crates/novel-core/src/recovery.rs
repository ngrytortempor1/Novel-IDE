//! Crash drafts are separate from the manuscript. Nothing applies them automatically.
use crate::{model::Workspace, storage::*};
use serde_json::{json, Value};
use std::{fs, io::Read, path::PathBuf};

const MAX_FILE: u64 = 24 * 1024 * 1024;
const MAX_TOTAL: u64 = 64 * 1024 * 1024;
const MAX_RECORDS: usize = 32;

fn path(ws: &Workspace, p: &Value) -> Result<PathBuf> {
    let pid = text(p, "project_id")?;
    let nid = text(p, "node_id")?;
    for value in [&pid, &nid] {
        uuid::Uuid::parse_str(value).map_err(|_| error("SCHEMA", "復旧対象のIDが不正です"))?;
    }
    safe(
        &ws.root,
        &format!("projects/{pid}/.novel/recovery/{nid}.json"),
    )
}

fn files(ws: &Workspace) -> Result<(Vec<PathBuf>, usize)> {
    let mut files = vec![];
    let mut issues = 0;
    for project in fs::read_dir(safe(&ws.root, "projects")?)
        .map_err(|_| error("IO", "復旧用原稿の一覧を開けません"))?
    {
        let project = project.map_err(|_| error("IO", "復旧用原稿の一覧を読み込めません"))?;
        let pid = project.file_name().to_string_lossy().to_string();
        if uuid::Uuid::parse_str(&pid).is_err() {
            continue;
        }
        let dir = match safe(&ws.root, &format!("projects/{pid}/.novel/recovery")) {
            Ok(dir) => dir,
            Err(_) => {
                issues += 1;
                continue;
            }
        };
        if !dir.exists() {
            continue;
        }
        for entry in fs::read_dir(&dir).map_err(|_| error("IO", "復旧用原稿の一覧を開けません"))?
        {
            files.push(
                entry
                    .map_err(|_| error("IO", "復旧用原稿の一覧を読み込めません"))?
                    .path(),
            );
        }
    }
    files.sort();
    Ok((files, issues))
}

fn load(file: &std::path::Path) -> Result<Value> {
    let mut bytes = vec![];
    fs::File::open(file)
        .map_err(|_| error("IO", "復旧用原稿を開けません"))?
        .take(MAX_FILE + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| error("IO", "復旧用原稿を読み込めません"))?;
    if bytes.len() as u64 > MAX_FILE {
        return Err(error("LIMIT", "復旧用原稿の容量上限です"));
    }
    let mut value: Value = serde_json::from_slice(&bytes)
        .map_err(|_| error("SCHEMA", "復旧用原稿の形式が壊れています"))?;
    if value["schema_version"] != 1
        || value["content"].as_str().is_none()
        || value["content"].as_str().unwrap().len() > 20_000_000
        || value["base_revision"]
            .as_str()
            .is_none_or(|s| !valid_revision(s))
        || value["saved_at"].as_u64().is_none()
        || value["title"].as_str().is_none_or(|s| s.len() > 2000)
        || ["project_id", "node_id"].iter().any(|k| {
            value[*k]
                .as_str()
                .is_none_or(|s| uuid::Uuid::parse_str(s).is_err())
        })
    {
        return Err(error("SCHEMA", "復旧用原稿の形式が不正です"));
    }
    let expected = format!("{}.json", value["node_id"].as_str().unwrap());
    if file.file_name().and_then(|n| n.to_str()) != Some(expected.as_str()) {
        return Err(error("SCHEMA", "復旧用原稿の対象IDが一致しません"));
    }
    if file
        .parent()
        .and_then(|p| p.parent())
        .and_then(|p| p.parent())
        .and_then(|p| p.file_name())
        .and_then(|p| p.to_str())
        != value["project_id"].as_str()
    {
        return Err(error("SCHEMA", "復旧用原稿の作品IDが一致しません"));
    }
    value["revision"] = json!(hash(&bytes));
    Ok(value)
}

fn valid_revision(value: &str) -> bool {
    value.len() == 64
        && value
            .bytes()
            .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
}

pub fn list(ws: &Workspace) -> Result<Value> {
    let mut entries = vec![];
    let (files, mut issues) = files(ws)?;
    // Unknown files are retained, never silently deleted.
    for file in files {
        if !file
            .file_name()
            .unwrap()
            .to_string_lossy()
            .ends_with(".json")
        {
            continue;
        }
        if entries.len() >= MAX_RECORDS {
            issues += 1;
            continue;
        }
        let rel = file
            .strip_prefix(&ws.root)
            .map_err(|_| error("PATH", "復旧用原稿のパス"))?
            .to_string_lossy()
            .replace('\\', "/");
        match safe(&ws.root, &rel).and_then(|file| load(&file)) {
            Ok(value) => {
                let content = value["content"].as_str().unwrap();
                entries.push(json!({
                    "project_id": value["project_id"], "node_id": value["node_id"],
                    "title": value["title"], "saved_at": value["saved_at"],
                    "base_revision": value["base_revision"], "revision": value["revision"],
                    "bytes": content.len()
                }));
            }
            Err(_) => issues += 1,
        }
    }
    entries.sort_by(|a, b| b["saved_at"].as_u64().cmp(&a["saved_at"].as_u64()));
    Ok(json!({"entries": entries, "issues": issues}))
}

pub fn read(ws: &Workspace, p: &Value) -> Result<Value> {
    load(&path(ws, p)?)
}

/// A protection snapshot may lose its write acknowledgement. Reuse only exactly
/// matching draft bytes and base; a different existing recovery remains CAS-bound.
pub fn ensure(ws: &Workspace, p: &Value) -> Result<Value> {
    let file = path(ws, p)?;
    if file.exists() {
        let record = load(&file)?;
        if record["content"] == p["content"] && record["base_revision"] == p["base_revision"] {
            return Ok(record);
        }
    }
    write(ws, p)
}

pub fn write(ws: &Workspace, p: &Value) -> Result<Value> {
    let file = path(ws, p)?;
    let pid = text(p, "project_id")?;
    let nid = text(p, "node_id")?;
    let node = ws.node(&pid, &nid)?;
    let content = text(p, "content")?;
    let base = text(p, "base_revision")?;
    if content.len() > 20_000_000
        || !valid_revision(&base)
        || node["path"].as_str().is_none_or(str::is_empty)
    {
        return Err(error("LIMIT", "復旧用原稿の対象または容量が不正です"));
    }
    let previous = if file.exists() {
        load(&file)?["revision"].clone()
    } else {
        json!("")
    };
    if p["revision"] != previous {
        return Err(error(
            "CONFLICT",
            "別の復旧用原稿があります。内容を確認してください",
        ));
    }
    let record = json!({
        "schema_version": 1, "project_id": pid, "node_id": nid,
        "base_revision": base, "title": node["title"], "content": content,
        "saved_at": timestamp()
    });
    let bytes = serde_json::to_vec(&record).map_err(|_| error("SCHEMA", "復旧用原稿の形式"))?;
    if bytes.len() as u64 > MAX_FILE {
        return Err(error("LIMIT", "復旧用原稿の容量上限です"));
    }
    let mut total = bytes.len() as u64;
    let mut count = 1;
    let (files, issues) = files(ws)?;
    if issues > 0 {
        return Err(error("PATH", "復旧用原稿の保管場所を確認できません"));
    }
    for entry in files {
        if entry == file {
            continue;
        }
        let metadata = fs::symlink_metadata(entry)
            .map_err(|_| error("IO", "復旧用原稿の容量を確認できません"))?;
        total = total.saturating_add(metadata.len());
        count += 1;
    }
    if total > MAX_TOTAL || count > MAX_RECORDS {
        return Err(error(
            "LIMIT",
            "復旧用原稿は全体64MiB・32文書までです。既存の原稿を確認してください",
        ));
    }
    atomic(&file, &bytes)?;
    Ok(json!({"revision": hash(&bytes), "saved_at": record["saved_at"]}))
}

pub fn remove(ws: &Workspace, p: &Value) -> Result<Value> {
    let file = path(ws, p)?;
    if !file.exists() {
        return Ok(json!({"removed": false}));
    }
    if load(&file)?["revision"] != p["revision"] {
        return Err(error(
            "CONFLICT",
            "復旧用原稿が更新されています。削除を中止しました",
        ));
    }
    fs::remove_file(&file).map_err(|_| error("IO", "復旧用原稿を削除できません"))?;
    #[cfg(unix)]
    fs::File::open(file.parent().unwrap())
        .and_then(|f| f.sync_all())
        .map_err(|_| error("IO", "復旧用原稿の削除を確定できません"))?;
    Ok(json!({"removed": true}))
}
