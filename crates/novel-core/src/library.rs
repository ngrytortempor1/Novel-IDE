//! File-backed research libraries. Imported evidence is immutable; notes are CAS edited.
use crate::{model::Workspace, storage::*, writing_store as store};
use serde_json::{json, Value};
use std::{
    fs,
    path::{Path, PathBuf},
};

const LIMIT: usize = 2 * 1024 * 1024;
pub(crate) const LIBRARY_DIRECTORIES: &[&str] = &[
    "inbox",
    "sources",
    "notes",
    ".state/notes",
    ".state/history",
    ".state/job",
    ".state/checkpoint",
];
pub fn root(ws: &Workspace, lid: &str) -> Result<PathBuf> {
    store::uuid(lid)?;
    safe(&ws.root, &format!("libraries/{lid}"))
}
fn load(path: &Path) -> Result<Value> {
    let data: Value = serde_json::from_slice(&store::bounded_bytes(path, LIMIT)?)
        .map_err(|_| error("SCHEMA", "資料庫の記録が破損しています"))?;
    if data["schema_version"] != 1 {
        return Err(error("VERSION", "未対応の資料庫形式です"));
    }
    Ok(data)
}
fn current(path: &Path) -> Result<Option<String>> {
    if !path.exists() {
        return Ok(None);
    }
    Ok(Some(hash(&store::bounded_bytes(path, 16 * LIMIT)?)))
}
// A journal records every write before the first mutation. Replays accept only before/after bytes.
pub fn recover(root: &Path) -> Result<()> {
    let path = safe(root, ".state/pending.json")?;
    if !path.exists() {
        return Ok(());
    }
    let journal: Value = serde_json::from_slice(&store::bounded_bytes(&path, 16 * LIMIT)?)
        .map_err(|_| error("SCHEMA", "資料庫の復旧記録"))?;
    if journal["schema_version"] != 1 {
        return Err(error("VERSION", "資料庫の復旧形式"));
    }
    let ops = journal["ops"].as_array().ok_or("SCHEMA: ops")?;
    for op in ops {
        let target = safe(root, &text(op, "path")?)?;
        let now = current(&target)?;
        let before = op["before"].as_str().map(String::from);
        let after = op["after"].as_str().map(|s| hash(s.as_bytes()));
        if now != before && now != after {
            return Err(error(
                "CONFLICT",
                "整理途中に外部編集されました。復旧記録と編集を保持しています",
            ));
        }
    }
    for op in ops {
        let target = safe(root, &text(op, "path")?)?;
        if let Some(after) = op["after"].as_str() {
            atomic(&target, after.as_bytes())?;
        } else if target.exists() {
            fs::remove_file(target).map_err(|e| e.to_string())?;
        }
    }
    fs::remove_file(path).map_err(|e| e.to_string())
}
fn commit(root: &Path, changes: Vec<(String, Option<String>)>) -> Result<()> {
    recover(root)?;
    let mut ops = vec![];
    for (path, after) in changes {
        let before = current(&safe(root, &path)?)?;
        ops.push(json!({"path":path,"before":before,"after":after}));
    }
    let data =
        serde_json::to_vec(&json!({"schema_version":1,"ops":ops})).map_err(|e| e.to_string())?;
    if data.len() > 16 * LIMIT {
        return Err(error("LIMIT", "整理の変更量が大きすぎます"));
    }
    atomic(&safe(root, ".state/pending.json")?, &data)?;
    recover(root)
}
fn encoded(v: &Value) -> Result<String> {
    serde_json::to_string_pretty(v).map_err(|e| e.to_string())
}
fn checked(ws: &Workspace, p: &Value) -> Result<PathBuf> {
    let root = root(ws, &text(p, "library_id")?)?;
    let _ = load(&safe(&root, "library.json")?)?;
    recover(&root)?;
    Ok(root)
}
fn records(root: &Path, dir: &str) -> Result<Vec<Value>> {
    let path = safe(root, dir)?;
    let mut result = vec![];
    if path.is_dir() {
        for entry in fs::read_dir(path).map_err(|e| e.to_string())? {
            let name = entry
                .map_err(|e| e.to_string())?
                .file_name()
                .to_string_lossy()
                .to_string();
            if !name.ends_with(".json") {
                continue;
            }
            let row = load(&safe(root, &format!("{dir}/{name}"))?)?;
            result.push(row);
            if result.len() > 10000 {
                return Err(error("LIMIT", "資料件数の上限です"));
            }
        }
    }
    result.sort_by(|a, b| a["id"].as_str().cmp(&b["id"].as_str()));
    Ok(result)
}
pub fn create(ws: &Workspace, p: &Value) -> Result<Value> {
    let name = store::string(p, "name", 500)?;
    let _ = store::string(p, "theme", 2000)?;
    if name.trim().is_empty() {
        return Err(error("SCHEMA", "資料庫名を入力してください"));
    }
    let lid = id();
    let root = root(ws, &lid)?;
    let data = json!({"schema_version":1,"id":lid,"name":name,"theme":p["theme"].as_str().unwrap_or(""),"created_at":timestamp()});
    for dir in LIBRARY_DIRECTORIES {
        fs::create_dir_all(safe(&root, dir)?).map_err(|e| e.to_string())?;
    }
    write_json(&safe(&root, "library.json")?, &data)?;
    Ok(data)
}
pub fn list(ws: &Workspace) -> Result<Value> {
    let mut result = vec![];
    let base = safe(&ws.root, "libraries")?;
    if base.is_dir() {
        for entry in fs::read_dir(base).map_err(|e| e.to_string())? {
            let lid = entry
                .map_err(|e| e.to_string())?
                .file_name()
                .to_string_lossy()
                .to_string();
            if store::uuid(&lid).is_err() {
                continue;
            }
            result.push(load(&safe(&root(ws, &lid)?, "library.json")?)?);
            if result.len() > 128 {
                return Err(error("LIMIT", "資料庫数の上限です"));
            }
        }
    }
    Ok(json!(result))
}
fn source_kind(p: &Value) -> Result<String> {
    let kind = p["source_kind"].as_str().unwrap_or("user");
    if ![
        "official", "wiki", "analysis", "forum", "fanwork", "user", "unknown",
    ]
    .contains(&kind)
    {
        return Err(error("SCHEMA", "情報源の種類"));
    }
    Ok(kind.into())
}
pub fn ingest(ws: &Workspace, p: &Value) -> Result<Value> {
    let root = checked(ws, p)?;
    let sid = text(p, "id")?;
    store::uuid(&sid)?;
    let title = store::string(p, "title", 500)?;
    if title.trim().is_empty() {
        return Err(error("SCHEMA", "資料の題名を入力してください"));
    }
    let content = store::string(p, "content", LIMIT / 2)?;
    if content.trim().is_empty() {
        return Err(error(
            "READER",
            "資料の本文が空です。取得結果を確認して再投入してください",
        ));
    }
    let url = p["url"].as_str().unwrap_or("");
    if url.len() > 4096
        || !(url.is_empty() || url.starts_with("https://") || url.starts_with("http://"))
    {
        return Err(error("SCHEMA", "資料URL"));
    }
    let record_path = format!("sources/{sid}.json");
    let record = json!({"schema_version":1,"id":sid,"title":title,"url":url,"source_kind":source_kind(p)?,"retrieved_at":timestamp(),"content_hash":hash(content.as_bytes()),"path":format!("sources/{sid}.md"),"origin":p["origin"].as_str().unwrap_or("import")});
    if safe(&root, &record_path)?.exists() {
        let old = load(&safe(&root, &record_path)?)?;
        if old["content_hash"] != record["content_hash"] || old["url"] != record["url"] {
            return Err(error("CONFLICT", "同じ取込IDに異なる資料があります"));
        }
        source_read(ws, &json!({"library_id":p["library_id"],"source_id":sid}))?;
        return Ok(old);
    }
    // Same URL and exact content is one piece of evidence, even across workers.
    for old in records(&root, "sources")? {
        if old["url"] == record["url"] && old["content_hash"] == record["content_hash"] {
            source_read(
                ws,
                &json!({"library_id":p["library_id"],"source_id":old["id"]}),
            )?;
            return Ok(old);
        }
    }
    commit(
        &root,
        vec![
            (record_path, Some(encoded(&record)?)),
            (text(&record, "path")?, Some(content.to_string())),
        ],
    )?;
    Ok(record)
}
pub fn source_read(ws: &Workspace, p: &Value) -> Result<Value> {
    let root = checked(ws, p)?;
    let sid = text(p, "source_id")?;
    store::uuid(&sid)?;
    let mut record = load(&safe(&root, &format!("sources/{sid}.json"))?)?;
    if text(&record, "path")? != format!("sources/{sid}.md") {
        return Err(error("PATH", "原資料の保存先が不正です"));
    }
    let content = String::from_utf8(store::bounded_bytes(
        &safe(&root, &text(&record, "path")?)?,
        LIMIT,
    )?)
    .map_err(|_| error("UTF8", "資料の文字コード"))?;
    if hash(content.as_bytes()) != record["content_hash"] {
        return Err(error("HASH", "取得時の資料が変更されています"));
    }
    record["content"] = json!(content);
    Ok(record)
}
pub fn note_read(ws: &Workspace, p: &Value) -> Result<Value> {
    let root = checked(ws, p)?;
    let nid = text(p, "note_id")?;
    store::uuid(&nid)?;
    let mut data = load(&safe(&root, &format!(".state/notes/{nid}.json"))?)?;
    let body_path = text(&data, "path")?;
    if !body_path.starts_with("notes/") || !body_path.ends_with(&format!("/{nid}.md")) {
        return Err(error("PATH", "ノートの保存先が不正です"));
    }
    let content = String::from_utf8(store::bounded_bytes(&safe(&root, &body_path)?, LIMIT)?)
        .map_err(|_| error("UTF8", "ノートの文字コード"))?;
    data["content"] = json!(content);
    let revision = hash(encoded(&data)?.as_bytes());
    Ok(json!({"data":data,"revision":revision}))
}
pub fn note_write(ws: &Workspace, p: &Value) -> Result<Value> {
    let root = checked(ws, p)?;
    let nid = text(p, "note_id")?;
    store::uuid(&nid)?;
    let receipt = if let Some(op) = p["operation_id"].as_str() {
        store::uuid(op)?;
        Some(format!(".state/receipts/{op}.json"))
    } else {
        None
    };
    let request_hash = hash(encoded(p)?.as_bytes());
    if let Some(path) = &receipt {
        if safe(&root, path)?.exists() {
            let saved = load(&safe(&root, path)?)?;
            if saved["request_hash"] != request_hash {
                return Err(error("CONFLICT", "整理操作IDに異なる内容があります"));
            }
            if note_read(ws, p)?["revision"] != saved["result"]["revision"] {
                return Err(error("CONFLICT", "前回の整理操作は完了していますが、資料ノートはその後に変更されています。現在版と比較してください"));
            }
            return Ok(saved["result"].clone());
        }
    }
    let title = store::string(p, "title", 500)?;
    if title.trim().is_empty() {
        return Err(error("SCHEMA", "ノートの題名を入力してください"));
    }
    let content = store::string(p, "content", LIMIT / 2)?;
    let folder = p["folder"].as_str().unwrap_or("未分類");
    if folder.len() > 256 || folder.starts_with('.') {
        return Err(error("PATH", "資料分類のフォルダー名"));
    }
    let body_path = format!("notes/{folder}/{nid}.md");
    let _ = safe(&root, &body_path)?;
    let nature = p["nature"].as_str().unwrap_or("interpretation");
    if !["statement", "interpretation", "hypothesis", "original"].contains(&nature) {
        return Err(error("SCHEMA", "資料の性質"));
    }
    let tags = p["tags"].as_array().ok_or("SCHEMA: tags")?;
    if tags.len() > 32
        || tags
            .iter()
            .any(|t| t.as_str().is_none_or(|s| s.len() > 128))
    {
        return Err(error("LIMIT", "資料タグ"));
    }
    let sources = p["sources"].as_array().ok_or("SCHEMA: sources")?;
    if sources.len() > 32 {
        return Err(error("LIMIT", "資料の出典数"));
    }
    for source in sources {
        let sid = source.as_str().ok_or("SCHEMA: source")?;
        store::uuid(sid)?;
        let _ = source_read(ws, &json!({"library_id":p["library_id"],"source_id":sid}))?;
    }
    if nature == "statement" && sources.is_empty() {
        return Err(error("EVIDENCE", "出典の記述には資料が必要です"));
    }
    let links = p["links"].as_array().cloned().unwrap_or_default();
    if links.len() > 128 {
        return Err(error("LIMIT", "相互参照数"));
    }
    for link in &links {
        store::uuid(link.as_str().ok_or("SCHEMA: link")?)?;
    }
    let meta = format!(".state/notes/{nid}.json");
    let old = if safe(&root, &meta)?.exists() {
        Some(note_read(ws, p)?)
    } else {
        None
    };
    if old
        .as_ref()
        .map(|s| s["revision"].as_str().unwrap_or(""))
        .unwrap_or("")
        != p["revision"].as_str().unwrap_or("")
    {
        return Err(error("CONFLICT", "資料ノートが編集されています"));
    }
    let data = json!({"schema_version":1,"id":nid,"title":title,"path":body_path,"tags":tags,"nature":nature,"sources":sources,"links":links,"updated_at":timestamp(),"editor":p["editor"].as_str().unwrap_or("author")});
    if let Some(before) = old.as_ref() {
        if before["data"]["content"] == content
            && ["title", "path", "tags", "nature", "sources", "links"]
                .iter()
                .all(|key| before["data"][key] == data[key])
        {
            if let Some(receipt) = receipt {
                commit(
                    &root,
                    vec![(
                        receipt,
                        Some(encoded(
                            &json!({"schema_version":1,"request_hash":request_hash,"result":before}),
                        )?),
                    )],
                )?;
            }
            return Ok(before.clone());
        }
    }
    let mut changes = vec![
        (meta, Some(encoded(&data)?)),
        (body_path.clone(), Some(content.to_string())),
    ];
    if let Some(old) = old {
        changes.push((
            format!(
                ".state/history/{nid}/{}.json",
                old["revision"].as_str().unwrap()
            ),
            Some(encoded(&json!({"schema_version":1,"snapshot":old}))?),
        ));
        let old_path = text(&old["data"], "path")?;
        if old_path != body_path {
            changes.push((old_path, None));
        }
    }
    if let Some(receipt) = receipt {
        let mut result_data = data.clone();
        result_data["content"] = json!(content);
        let result = json!({"revision":hash(encoded(&result_data)?.as_bytes()),"data":result_data});
        changes.push((
            receipt,
            Some(encoded(
                &json!({"schema_version":1,"request_hash":request_hash,"result":result}),
            )?),
        ));
    }
    commit(&root, changes)?;
    note_read(ws, p)
}
pub fn history(ws: &Workspace, p: &Value) -> Result<Value> {
    let root = checked(ws, p)?;
    let nid = text(p, "note_id")?;
    store::uuid(&nid)?;
    let rows = records(&root, &format!(".state/history/{nid}"))?;
    Ok(json!(rows.iter().map(|r|json!({"revision":r["snapshot"]["revision"],"title":r["snapshot"]["data"]["title"],"updated_at":r["snapshot"]["data"]["updated_at"]})).collect::<Vec<_>>()))
}
pub fn restore(ws: &Workspace, p: &Value) -> Result<Value> {
    let root = checked(ws, p)?;
    let nid = text(p, "note_id")?;
    store::uuid(&nid)?;
    let rev = store::revision(p, "snapshot_revision")?;
    let old = load(&safe(&root, &format!(".state/history/{nid}/{rev}.json"))?)?;
    let mut params = old["snapshot"]["data"].clone();
    params["library_id"] = p["library_id"].clone();
    params["note_id"] = json!(nid);
    params["revision"] = p["revision"].clone();
    let path = text(&params, "path")?;
    params["folder"] = json!(
        path.strip_prefix("notes/")
            .unwrap()
            .rsplit_once('/')
            .unwrap()
            .0
    );
    note_write(ws, &params)
}
pub fn catalog(ws: &Workspace, p: &Value) -> Result<Value> {
    let root = checked(ws, p)?;
    let query = p["query"].as_str().unwrap_or("").to_lowercase();
    let offset = if p["offset"].is_null() {
        0
    } else {
        p["offset"].as_u64().ok_or("SCHEMA: offset")? as usize
    };
    let mut notes = vec![];
    let mut scanned = 0;
    for row in records(&root, ".state/notes")? {
        let note = note_read(
            ws,
            &json!({"library_id":p["library_id"],"note_id":row["id"]}),
        )?;
        let content = note["data"]["content"].as_str().unwrap_or("");
        scanned += content.len();
        if scanned > 32 * 1024 * 1024 {
            return Err(error(
                "LIMIT",
                "資料検索は32 MiBまでです。資料庫を分けてください",
            ));
        }
        if query.is_empty()
            || format!("{} {} {}", row["title"], row["tags"], content)
                .to_lowercase()
                .contains(&query)
        {
            let mut item = row.clone();
            item["revision"] = note["revision"].clone();
            item["excerpt"] = json!(content.chars().take(500).collect::<String>());
            notes.push(item);
        }
    }
    let mut sources = vec![];
    for source in records(&root, "sources")? {
        let matches_metadata = query.is_empty()
            || format!("{} {}", source["title"], source["url"])
                .to_lowercase()
                .contains(&query);
        let matches_body = if matches_metadata {
            false
        } else {
            let read = source_read(
                ws,
                &json!({"library_id":p["library_id"],"source_id":source["id"]}),
            )?;
            let content = read["content"].as_str().unwrap_or("");
            scanned += content.len();
            if scanned > 32 * 1024 * 1024 {
                return Err(error(
                    "LIMIT",
                    "資料検索は32 MiBまでです。資料庫を分けてください",
                ));
            }
            content.to_lowercase().contains(&query)
        };
        if matches_metadata || matches_body {
            sources.push(source);
        }
    }
    let intake = crate::library_intake::list(
        ws,
        &json!({"library_id":p["library_id"],"state":"unfinished"}),
    )?;
    let pending_intake: Vec<Value> = intake["items"]
        .as_array()
        .unwrap()
        .iter()
        .take(10)
        .map(|r| json!({"id":r["id"],"title":r["title"],"kind":r["kind"],"state":r["state"]}))
        .collect();
    Ok(
        json!({"notes":notes.iter().skip(offset).take(50).collect::<Vec<_>>(),"total":notes.len(),"next_offset":if offset+50<notes.len().max(sources.len()){Some(offset+50)}else{None},"sources":sources.iter().skip(offset).take(50).collect::<Vec<_>>(),"source_total":sources.len(),"pending_intake":pending_intake,"intake_total":intake["total"]}),
    )
}
pub fn location(ws: &Workspace, p: &Value) -> Result<Value> {
    let root = checked(ws, p)?;
    Ok(json!({"path":root.to_string_lossy(),"library":load(&safe(&root,"library.json")?)?}))
}

pub fn prepare_job(ws: &Workspace, p: &Value) -> Result<Value> {
    let root = checked(ws, p)?;
    let jid = text(p, "id")?;
    store::uuid(&jid)?;
    let job = load(&safe(&root, &format!(".state/job/{jid}.json"))?)?;
    if job["id"] != jid || job["library_id"] != p["library_id"] {
        return Err(error("SCOPE", "調査ジョブの作業場所"));
    }
    let role = text(&job, "role")?;
    if !["coordinator", "collector", "librarian", "verifier"].contains(&role.as_str()) {
        return Err(error("SCHEMA", "調査ジョブの役割"));
    }
    let relative = format!(".state/work/{jid}");
    let workspace = safe(&root, &relative)?;
    fs::create_dir_all(&workspace).map_err(|e| e.to_string())?;
    let artifacts = json!({"schema_version":1,"job_id":jid,"library_id":p["library_id"],"role":role,"work_area":relative,"run_limits":job["run_limits"],"source_revision":job["source_revision"],"artifacts":job["results"]});
    write_json(
        &safe(&root, &format!("{relative}/artifacts.json"))?,
        &artifacts,
    )?;
    let cwd = if role == "collector" {
        &workspace
    } else {
        &root
    };
    Ok(
        json!({"path":root.to_string_lossy(),"workspace_path":cwd.to_string_lossy(),"work_area":relative,"library":load(&safe(&root,"library.json")?)?}),
    )
}

// Main-only durable operational records. The UI never receives these write methods.
pub fn state(ws: &Workspace, p: &Value, write: bool) -> Result<Value> {
    let root = checked(ws, p)?;
    let key = text(p, "key")?;
    if !["runtime", "checkpoint", "job", "quota", "web-cache"].contains(&key.as_str()) {
        return Err(error("SCHEMA", "調査記録の種類"));
    }
    let rid = text(p, "id")?;
    store::uuid(&rid)?;
    let path = safe(&root, &format!(".state/{key}/{rid}.json"))?;
    if write {
        let mut data = p["data"].clone();
        if !data.is_object() {
            return Err(error("SCHEMA", "調査記録"));
        }
        data["schema_version"] = json!(1);
        let bytes = encoded(&data)?;
        if bytes.len() > LIMIT {
            return Err(error("LIMIT", "調査記録の容量"));
        }
        let before = current(&path)?.unwrap_or_default();
        if p["revision"].as_str().unwrap_or("") != before {
            return Err(error("CONFLICT", "調査記録の版が変わりました"));
        }
        atomic(&path, bytes.as_bytes())?;
    }
    if !path.exists() {
        return Ok(json!({"data":null,"revision":""}));
    }
    Ok(json!({"data":load(&path)?,"revision":current(&path)?.unwrap()}))
}
pub fn state_list(ws: &Workspace, p: &Value) -> Result<Value> {
    let root = checked(ws, p)?;
    let key = text(p, "key")?;
    if !["runtime", "checkpoint", "job", "quota", "web-cache"].contains(&key.as_str()) {
        return Err(error("SCHEMA", "調査記録の種類"));
    }
    Ok(json!(records(&root, &format!(".state/{key}"))?))
}
pub fn state_page(ws: &Workspace, p: &Value) -> Result<Value> {
    let root = checked(ws, p)?;
    let offset = p["offset"].as_u64().unwrap_or(0) as usize;
    if offset > 10000 {
        return Err(error("LIMIT", "調査記録の読込位置"));
    }
    let directory = safe(&root, ".state/job")?;
    if !directory.exists() {
        return Ok(json!({"items":[],"total":0,"next_offset":null}));
    }
    let mut names = Vec::new();
    for entry in fs::read_dir(directory).map_err(|e| e.to_string())? {
        let name = entry
            .map_err(|e| e.to_string())?
            .file_name()
            .to_string_lossy()
            .to_string();
        if name.ends_with(".json") {
            names.push(name);
        }
        if names.len() > 10000 {
            return Err(error("LIMIT", "調査記録の件数"));
        }
    }
    names.sort();
    let mut items = Vec::new();
    let mut bytes = 0;
    for name in names.iter().skip(offset).take(50) {
        let row = load(&safe(&root, &format!(".state/job/{name}"))?)?;
        let size = serde_json::to_vec(&row).map_err(|e| e.to_string())?.len();
        if size > 1024 * 1024 {
            return Err(error("LIMIT", "調査記録一件の読込容量"));
        }
        if !items.is_empty() && bytes + size > 256 * 1024 {
            break;
        }
        bytes += size;
        items.push(row);
    }
    let next = offset + items.len();
    Ok(
        json!({"items":items,"total":names.len(),"next_offset":if next<names.len(){Some(next)}else{None}}),
    )
}
pub fn archive_job(ws: &Workspace, p: &Value) -> Result<Value> {
    let root = checked(ws, p)?;
    let jid = text(p, "id")?;
    store::uuid(&jid)?;
    let original = format!(".state/job/{jid}.json");
    let archived = format!(".state/archive-jobs/{jid}.json");
    if !safe(&root, &original)?.exists() {
        let saved = load(&safe(&root, &archived)?)?;
        if saved["id"] != jid || saved["library_id"] != p["library_id"] || saved["state"] != "done"
        {
            return Err(error("SCOPE", "調査履歴の対象が一致しません"));
        }
        return Ok(saved);
    }
    let job = load(&safe(&root, &original)?)?;
    if job["id"] != jid || job["library_id"] != p["library_id"] || job["state"] != "done" {
        return Err(error(
            "STATE",
            "完了した同じ資料庫の調査だけを履歴へ移せます",
        ));
    }
    if current(&safe(&root, &original)?)?.unwrap_or_default()
        != p["revision"].as_str().unwrap_or("")
    {
        return Err(error("CONFLICT", "履歴へ移す調査の版が変わりました"));
    }
    if safe(&root, &archived)?.exists() && load(&safe(&root, &archived)?)? != job {
        return Err(error("CONFLICT", "異なる調査履歴が存在します"));
    }
    let index = format!(
        ".state/archive-index/{:013}-{jid}.json",
        job["created_at"].as_u64().ok_or("SCHEMA: 調査日時")?
    );
    let summary = job["summary"]
        .as_str()
        .unwrap_or("")
        .chars()
        .take(1000)
        .collect::<String>();
    let meta = json!({"schema_version":1,"id":jid,"library_id":p["library_id"],"role":job["role"],"task":job["task"],"state":"done","created_at":job["created_at"],"updated_at":job["updated_at"],"summary":summary,"turns":job["turns"],"tools":job["tools"]});
    let mut changes = vec![
        (archived, Some(encoded(&job)?)),
        (index, Some(encoded(&meta)?)),
        (original, None),
    ];
    let checkpoint = format!(".state/checkpoint/{jid}.json");
    if safe(&root, &checkpoint)?.exists() {
        let data = load(&safe(&root, &checkpoint)?)?;
        changes.push((
            format!(".state/archive-checkpoints/{jid}.json"),
            Some(encoded(&data)?),
        ));
        changes.push((checkpoint, None));
    }
    commit(&root, changes)?;
    Ok(job)
}
pub fn job_history(ws: &Workspace, p: &Value) -> Result<Value> {
    let root = checked(ws, p)?;
    let dir = safe(&root, ".state/archive-index")?;
    let offset = p["offset"].as_u64().unwrap_or(0) as usize;
    if offset > 10000 {
        return Err(error("LIMIT", "履歴の表示範囲上限です"));
    }
    let mut newest = std::collections::BTreeSet::new();
    let mut total = 0;
    if dir.is_dir() {
        for entry in fs::read_dir(dir).map_err(|e| e.to_string())? {
            let name = entry
                .map_err(|e| e.to_string())?
                .file_name()
                .to_string_lossy()
                .to_string();
            if !name.ends_with(".json") {
                continue;
            }
            total += 1;
            newest.insert(name);
            if newest.len() > offset + 50 {
                newest.pop_first();
            }
        }
    }
    let mut items = vec![];
    for name in newest.iter().rev().skip(offset) {
        items.push(load(&safe(
            &root,
            &format!(".state/archive-index/{name}"),
        )?)?);
    }
    Ok(
        json!({"items":items,"total":total,"next_offset":if offset+50<total{Some(offset+50)}else{None}}),
    )
}
pub fn quota(ws: &Workspace, p: &Value, write: bool) -> Result<Value> {
    let path = safe(&ws.root, "research-quota.json")?;
    if write {
        if current(&path)?.unwrap_or_default() != p["revision"].as_str().unwrap_or("") {
            return Err(error("CONFLICT", "調査の共有枠が更新されています"));
        }
        let data = &p["data"];
        validate_quota(data)?;
        let bytes = encoded(data)?;
        if bytes.len() > LIMIT {
            return Err(error("LIMIT", "共有枠の記録上限"));
        }
        atomic(&path, bytes.as_bytes())?;
    }
    let data = if path.exists() {
        let data = load(&path)?;
        validate_quota(&data)?;
        data
    } else {
        Value::Null
    };
    Ok(json!({"data":data,"revision":current(&path)?.unwrap_or_default()}))
}
fn validate_quota(data: &Value) -> Result<()> {
    if data["schema_version"] != 1 {
        return Err(error("SCHEMA", "調査の共有利用枠"));
    }
    if let Some(limits) = data.get("limits") {
        if limits["model_calls_per_hour"]
            .as_u64()
            .is_none_or(|n| !(10..=10000).contains(&n))
            || limits["searches_per_hour"]
                .as_u64()
                .is_none_or(|n| !(1..=10000).contains(&n))
        {
            return Err(error("SCHEMA", "調査の共有利用枠の上限"));
        }
    }
    let entries = data["entries"]
        .as_array()
        .filter(|e| e.len() <= 30000)
        .ok_or_else(|| error("SCHEMA", "調査の共有利用枠"))?;
    let mut ids = std::collections::HashSet::new();
    for entry in entries {
        let eid = entry["id"]
            .as_str()
            .ok_or_else(|| error("SCHEMA", "利用枠ID"))?;
        store::uuid(eid)?;
        if !ids.insert(eid)
            || !matches!(entry["kind"].as_str(), Some("model" | "search"))
            || entry["time"].as_u64().is_none()
            || entry["count"].as_u64().is_none_or(|c| c > 10000)
        {
            return Err(error("SCHEMA", "調査の利用枠記録"));
        }
    }
    Ok(())
}
