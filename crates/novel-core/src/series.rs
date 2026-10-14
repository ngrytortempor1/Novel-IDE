use crate::{model::Workspace, storage::*, writing_store as store};
use serde_json::{json, Value};
use std::{
    collections::BTreeSet,
    fs,
    path::{Path, PathBuf},
};
fn root(ws: &Workspace, sid: &str) -> Result<PathBuf> {
    store::uuid(sid)?;
    safe(&ws.root, &format!("series/{sid}"))
}
fn meta(ws: &Workspace, sid: &str) -> Result<Value> {
    let path = safe(&root(ws, sid)?, "meta.json")?;
    let bytes = store::bounded_bytes(&path, store::STORE_LIMIT)?;
    let data: Value = serde_json::from_slice(&bytes)
        .map_err(|_| error("SCHEMA", "シリーズ情報が破損しています"))?;
    Ok(json!({"data":data,"revision":hash(&bytes)}))
}
fn object_path(root: &Path, rev: &str) -> Result<PathBuf> {
    store::revision(&json!({"revision":rev}), "revision")?;
    safe(root, &format!("objects/{rev}.json"))
}
fn object(root: &Path, rev: &str) -> Result<Value> {
    let bytes = store::bounded_bytes(&object_path(root, rev)?, 65536)?;
    if hash(&bytes) != rev {
        return Err(error("HASH", "共通設定の固定版が破損しています"));
    }
    serde_json::from_slice(&bytes).map_err(|_| error("SCHEMA", "共通設定の形式"))
}
fn entity_meta<'a>(m: &'a Value, eid: &str) -> Result<&'a Value> {
    m["data"]["entities"]
        .as_array()
        .ok_or("SCHEMA: entities")?
        .iter()
        .find(|e| e["id"].as_str() == Some(eid))
        .ok_or_else(|| error("NOT_FOUND", "共通設定"))
}
pub fn create(ws: &Workspace, p: &Value) -> Result<Value> {
    let name = store::string(p, "name", 256)?;
    if name.trim().is_empty() {
        return Err(error("SCHEMA", "シリーズ名を入力してください"));
    }
    let dir = safe(&ws.root, "series")?;
    if dir.is_dir()
        && fs::read_dir(dir)
            .map_err(|e| e.to_string())?
            .filter_map(|e| e.ok())
            .count()
            >= 128
    {
        return Err(error("LIMIT", "シリーズは128件までです"));
    }
    let sid = id();
    write_json(
        &safe(&root(ws, &sid)?, "meta.json")?,
        &json!({"schema_version":1,"id":sid,"name":name,"entities":[]}),
    )?;
    meta(ws, &sid)
}
pub fn list(ws: &Workspace) -> Result<Value> {
    let dir = safe(&ws.root, "series")?;
    let mut out = Vec::new();
    if dir.is_dir() {
        for e in fs::read_dir(dir).map_err(|e| e.to_string())? {
            let e = e.map_err(|e| e.to_string())?;
            let sid = e.file_name().to_string_lossy().to_string();
            if store::uuid(&sid).is_err() {
                continue;
            }
            let m = meta(ws, &sid)?;
            out.push(json!({"id":sid,"name":m["data"]["name"],"revision":m["revision"],"entity_count":m["data"]["entities"].as_array().map(Vec::len)}));
            if out.len() > 128 {
                return Err(error("LIMIT", "シリーズ数の上限"));
            }
        }
    }
    out.sort_by(|a, b| a["name"].as_str().cmp(&b["name"].as_str()));
    Ok(json!(out))
}
pub fn get(ws: &Workspace, p: &Value) -> Result<Value> {
    let sid = text(p, "series_id")?;
    let eid = text(p, "entity_id")?;
    store::uuid(&eid)?;
    let m = meta(ws, &sid)?;
    let e = entity_meta(&m, &eid)?;
    let rev = p["entity_revision"]
        .as_str()
        .unwrap_or(e["revision"].as_str().ok_or("SCHEMA: revision")?);
    let data = object(&root(ws, &sid)?, rev)?;
    if data["id"].as_str() != Some(&eid) {
        return Err(error("SCHEMA", "別の共通設定の版です"));
    }
    Ok(json!({"data":data,"revision":rev,"series_revision":m["revision"]}))
}
pub fn read(ws: &Workspace, p: &Value) -> Result<Value> {
    let sid = text(p, "series_id")?;
    let m = meta(ws, &sid)?;
    let entities = m["data"]["entities"].as_array().ok_or("SCHEMA: entities")?;
    let cursor = p["cursor"].as_u64().unwrap_or(0).min(1024) as usize;
    Ok(
        json!({"id":sid,"name":m["data"]["name"],"revision":m["revision"],"entities":entities.iter().skip(cursor).take(50).collect::<Vec<_>>(),"next_cursor":if cursor+50<entities.len(){Some(cursor+50)}else{None}}),
    )
}
fn validate_fields(fields: &Value) -> Result<()> {
    let values = fields.as_object().ok_or("SCHEMA: fields")?;
    if values.len() > 64 {
        return Err(error("LIMIT", "共通設定は64項目までです"));
    }
    for (key, value) in values {
        if key.is_empty() || key.len() > 128 || value.as_str().is_none_or(|s| s.len() > 8192) {
            return Err(error("SCHEMA", "共通設定の項目と値"));
        }
    }
    Ok(())
}
pub fn update(ws: &Workspace, p: &Value) -> Result<Value> {
    let sid = text(p, "series_id")?;
    let eid = text(p, "entity_id")?;
    store::uuid(&eid)?;
    let mut m = meta(ws, &sid)?;
    if m["revision"] != p["series_revision"] {
        return Err(error("CONFLICT", "シリーズが変更されています"));
    }
    let name = store::string(p, "name", 256)?;
    let kind = store::string(p, "kind", 32)?;
    if !["character", "world", "place", "term"].contains(&kind) {
        return Err(error("SCHEMA", "共通設定の種類"));
    }
    validate_fields(&p["fields"])?;
    let entities = m["data"]["entities"]
        .as_array_mut()
        .ok_or("SCHEMA: entities")?;
    if let Some(e) = entities.iter().find(|e| e["id"].as_str() == Some(&eid)) {
        if e["revision"] != p["revision"] {
            return Err(error("CONFLICT", "共通設定が変更されています"));
        }
    } else if p["revision"] != "" || entities.len() >= 1024 {
        return Err(error("CONFLICT", "共通設定の新規作成を確認してください"));
    }
    let data = json!({"schema_version":1,"id":eid,"name":name,"kind":kind,"fields":p["fields"]});
    let bytes = serde_json::to_vec_pretty(&data).map_err(|e| e.to_string())?;
    if bytes.len() > 65536 {
        return Err(error("LIMIT", "共通設定の固定版は64 KiBまでです"));
    }
    let rev = hash(&bytes);
    let series_root = root(ws, &sid)?;
    let path = object_path(&series_root, &rev)?;
    if path.exists() {
        object(&series_root, &rev)?;
    } else {
        let dir = safe(&series_root, "objects")?;
        let mut total = bytes.len() as u64;
        if dir.is_dir() {
            for e in fs::read_dir(dir).map_err(|e| e.to_string())? {
                let e = e.map_err(|e| e.to_string())?;
                let metadata = fs::symlink_metadata(e.path()).map_err(|e| e.to_string())?;
                if is_link(&metadata) {
                    return Err(error("PATH", "共通設定へのリンクは禁止です"));
                }
                total = total.saturating_add(metadata.len());
            }
        }
        if total > 64 * 1024 * 1024 {
            return Err(error(
                "LIMIT",
                "共通設定の固定版はシリーズあたり64 MiBまでです",
            ));
        }
        atomic(&path, &bytes)?;
    }
    let row = json!({"id":eid,"name":name,"kind":kind,"revision":rev});
    if let Some(e) = entities.iter_mut().find(|e| e["id"].as_str() == Some(&eid)) {
        *e = row;
    } else {
        entities.push(row);
    }
    let meta_path = safe(&series_root, "meta.json")?;
    if hash(&store::bounded_bytes(&meta_path, store::STORE_LIMIT)?)
        != p["series_revision"]
            .as_str()
            .ok_or("SCHEMA: series_revision")?
    {
        return Err(error("CONFLICT", "シリーズが作成中に変更されました"));
    }
    write_json(&meta_path, &m["data"])?;
    get(ws, &json!({"series_id":sid,"entity_id":eid}))
}
pub fn bindings(ws: &Workspace, p: &Value) -> Result<Value> {
    store::read(
        ws,
        &text(p, "project_id")?,
        "series",
        json!({"schema_version":1,"items":[]}),
    )
}
fn validate_override(v: &Value) -> Result<()> {
    let entries = v.as_object().ok_or("SCHEMA: overrides")?;
    if entries.len() > 64 {
        return Err(error("LIMIT", "巻の差分は64項目までです"));
    }
    for (key, value) in entries {
        if key.is_empty() || key.len() > 128 {
            return Err(error("SCHEMA", "差分の項目名"));
        }
        store::fields(value, &["action", "value"])?;
        match value["action"].as_str() {
            Some("set") => {
                store::string(value, "value", 8192)?;
            }
            Some("delete") => {
                if !value["value"].is_null() {
                    return Err(error("SCHEMA", "削除差分には値を指定できません"));
                }
            }
            _ => return Err(error("SCHEMA", "差分は設定または削除です")),
        }
    }
    Ok(())
}
fn cache(ws: &Workspace, pid: &str, base: &Value, rev: &str) -> Result<()> {
    let root = ws.project(pid)?;
    let bytes = serde_json::to_vec_pretty(base).map_err(|e| e.to_string())?;
    if hash(&bytes) != rev {
        return Err(error("HASH", "共通設定の版"));
    }
    let target = safe(&root, &format!(".novel/series-cache/{rev}.json"))?;
    if target.exists() {
        cached(ws, pid, rev)?;
        return Ok(());
    }
    let dir = safe(&root, ".novel/series-cache")?;
    let mut total = bytes.len() as u64;
    if dir.is_dir() {
        for e in fs::read_dir(dir).map_err(|e| e.to_string())? {
            let e = e.map_err(|e| e.to_string())?;
            let metadata = fs::symlink_metadata(e.path()).map_err(|e| e.to_string())?;
            if is_link(&metadata) {
                return Err(error("PATH", "共通設定へのリンクは禁止です"));
            }
            total = total.saturating_add(metadata.len());
        }
    }
    if total > 32 * 1024 * 1024 {
        return Err(error("LIMIT", "共通設定の固定版は作品あたり32 MiBまでです"));
    }
    atomic(
        &safe(&root, &format!(".novel/series-cache/{rev}.json"))?,
        &bytes,
    )
}
fn cached(ws: &Workspace, pid: &str, rev: &str) -> Result<Value> {
    store::revision(&json!({"revision":rev}), "revision")?;
    let bytes = store::bounded_bytes(
        &safe(
            &ws.project(pid)?,
            &format!(".novel/series-cache/{rev}.json"),
        )?,
        65536,
    )?;
    if hash(&bytes) != rev {
        return Err(error("HASH", "作品内の共通設定が破損しています"));
    }
    serde_json::from_slice(&bytes).map_err(|_| error("SCHEMA", "共通設定の形式"))
}
pub fn attach(ws: &Workspace, p: &Value) -> Result<Value> {
    let pid = text(p, "project_id")?;
    let mut s = bindings(ws, p)?;
    validate_override(&p["overrides"])?;
    let base = get(ws, p)?;
    let rev = base["revision"].as_str().ok_or("SCHEMA: revision")?;
    cache(ws, &pid, &base["data"], rev)?;
    let sid = text(p, "series_id")?;
    let eid = text(p, "entity_id")?;
    let m = meta(ws, &sid)?;
    let items = s["data"]["items"].as_array_mut().ok_or("SCHEMA: items")?;
    let value = json!({"series_id":sid,"series_name":m["data"]["name"],"entity_id":eid,"entity_name":base["data"]["name"],"entity_revision":rev,"overrides":p["overrides"]});
    if let Some(e) = items
        .iter_mut()
        .find(|e| e["series_id"] == p["series_id"] && e["entity_id"] == p["entity_id"])
    {
        if e["entity_revision"] != value["entity_revision"] {
            return Err(error(
                "CONFLICT",
                "固定版の変更には比較と採用を使ってください",
            ));
        }
        *e = value;
    } else {
        if items.len() >= 256 {
            return Err(error("LIMIT", "共通設定の参照は256件までです"));
        }
        items.push(value);
    }
    store::write(ws, p, "series", &s["data"])
}
fn binding<'a>(s: &'a Value, p: &Value) -> Result<&'a Value> {
    s["data"]["items"]
        .as_array()
        .ok_or("SCHEMA: series bindings")?
        .iter()
        .find(|e| e["series_id"] == p["series_id"] && e["entity_id"] == p["entity_id"])
        .ok_or_else(|| error("NOT_FOUND", "作品の共通設定"))
}
fn effective(base: &Value, overrides: &Value) -> Result<Value> {
    validate_override(overrides)?;
    let mut fields = base["fields"].clone();
    for (key, v) in overrides.as_object().unwrap() {
        if v["action"] == "delete" {
            fields.as_object_mut().ok_or("SCHEMA: fields")?.remove(key);
        } else {
            fields[key] = v["value"].clone();
        }
    }
    Ok(fields)
}
pub fn view(ws: &Workspace, p: &Value) -> Result<Value> {
    let s = bindings(ws, p)?;
    let b = binding(&s, p)?;
    let base = cached(
        ws,
        &text(p, "project_id")?,
        b["entity_revision"].as_str().ok_or("SCHEMA: revision")?,
    )?;
    if base["id"] != b["entity_id"] {
        return Err(error("SCHEMA", "共通設定のIDと固定版が一致しません"));
    }
    Ok(
        json!({"binding":b,"base":base,"effective_fields":effective(&base,&b["overrides"])?,"revision":s["revision"]}),
    )
}
fn present(fields: &Value, key: &str) -> Value {
    json!({"present":fields.get(key).is_some(),"value":fields.get(key)})
}
pub fn compare(ws: &Workspace, p: &Value) -> Result<Value> {
    store::revision(p, "new_revision")?;
    let old = view(ws, p)?;
    let latest = get(
        ws,
        &json!({"series_id":p["series_id"],"entity_id":p["entity_id"],"entity_revision":p["new_revision"]}),
    )?;
    let base = &old["base"]["fields"];
    let next = &latest["data"]["fields"];
    let current = &old["effective_fields"];
    let keys: BTreeSet<_> = base
        .as_object()
        .ok_or("SCHEMA: fields")?
        .keys()
        .chain(next.as_object().ok_or("SCHEMA: fields")?.keys())
        .chain(current.as_object().ok_or("SCHEMA: fields")?.keys())
        .collect();
    let mut changes = Vec::new();
    for key in keys {
        let before = present(base, key);
        let after = present(next, key);
        let local = present(current, key);
        if before != after {
            changes.push(json!({"field":key,"before":before,"new_base":after,"local":local,"conflict":before!=local&&local!=after}));
        }
    }
    Ok(json!({"old":old,"latest":latest,"changes":changes}))
}
pub fn adopt(ws: &Workspace, p: &Value) -> Result<Value> {
    let comparison = compare(ws, p)?;
    let mut s = bindings(ws, p)?;
    let pid = text(p, "project_id")?;
    let items = s["data"]["items"].as_array_mut().ok_or("SCHEMA: series")?;
    let b = items
        .iter_mut()
        .find(|e| e["series_id"] == p["series_id"] && e["entity_id"] == p["entity_id"])
        .ok_or("NOT_FOUND: binding")?;
    for c in comparison["changes"].as_array().unwrap() {
        if c["conflict"] == true {
            let key = c["field"].as_str().unwrap();
            match p["resolutions"][key].as_str() {
                Some("keep_override") => {}
                Some("use_new_base") => {
                    b["overrides"].as_object_mut().unwrap().remove(key);
                }
                _ => {
                    return Err(error(
                        "CONFLICT",
                        "巻の差分と競合した項目の採用方法を選んでください",
                    ))
                }
            }
        }
    }
    let latest = &comparison["latest"];
    let rev = latest["revision"].as_str().ok_or("SCHEMA: revision")?;
    cache(ws, &pid, &latest["data"], rev)?;
    b["entity_revision"] = json!(rev);
    b["entity_name"] = latest["data"]["name"].clone();
    store::write(ws, p, "series", &s["data"])
}
pub fn dependencies(ws: &Workspace, p: &Value) -> Result<Value> {
    let sid = text(p, "series_id")?;
    store::uuid(&sid)?;
    let eid = text(p, "entity_id")?;
    store::uuid(&eid)?;
    let mut out = Vec::new();
    for project in ws.list()?.as_array().ok_or("SCHEMA: projects")? {
        let s = bindings(ws, &json!({"project_id":project["id"]}))?;
        for b in s["data"]["items"].as_array().ok_or("SCHEMA: bindings")? {
            if b["series_id"] == sid && b["entity_id"] == eid {
                out.push(json!({"project":project,"pinned_revision":b["entity_revision"]}));
            }
        }
    }
    Ok(json!(out))
}
