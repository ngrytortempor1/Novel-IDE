//! Bridge sidecars are independent of manuscript and research schemas. All writes
//! are atomic CAS, including operation receipts, so a restart cannot replay a write.
use crate::{model::Workspace, storage::*, writing_store as store};
use serde_json::{json, Value};
use std::{
    collections::{HashMap, HashSet},
    fs,
};

const LIMIT: usize = 2 * 1024 * 1024;
fn namespace(p: &Value) -> Result<String> {
    let name = store::string(p, "namespace", 120)?;
    if name.is_empty()
        || !name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b".-_".contains(&b))
    {
        return Err(error("SCHEMA", "Bridge保存領域"));
    }
    Ok(name.into())
}
fn validate(data: &Value, depth: usize) -> Result<()> {
    if depth > 16 {
        return Err(error("LIMIT", "Bridgeデータの階層"));
    }
    match data {
        Value::Array(items) => {
            if items.len() > 10000 {
                return Err(error("LIMIT", "Bridge一覧"));
            }
            for value in items {
                validate(value, depth + 1)?;
            }
        }
        Value::Object(map) => {
            if map.len() > 1000 {
                return Err(error("LIMIT", "Bridge項目"));
            }
            for (key, value) in map {
                if key.len() > 200
                    || ["__proto__", "prototype", "constructor"].contains(&key.as_str())
                {
                    return Err(error("SCHEMA", "Bridge項目名"));
                }
                validate(value, depth + 1)?;
            }
        }
        _ => (),
    }
    Ok(())
}
pub fn get(ws: &Workspace, p: &Value) -> Result<Value> {
    let root = ws.project(&text(p, "project_id")?)?;
    let path = safe(&root, &format!(".novel/bridge/{}.json", namespace(p)?))?;
    if !path.exists() {
        return Ok(json!({"data":{"schema_version":1,"items":[]},"revision":""}));
    }
    let bytes = store::bounded_bytes(&path, LIMIT)?;
    let data: Value = serde_json::from_slice(&bytes).map_err(|_| {
        error(
            "SCHEMA",
            "Bridgeデータが破損しています。元のファイルを保持します",
        )
    })?;
    if data["schema_version"] != 1 {
        return Err(error(
            "VERSION",
            "未対応のBridgeデータです。元のファイルを保持します",
        ));
    }
    validate(&data, 0)?;
    if let Some(receipts) = data.get("_operations") {
        let receipts = receipts
            .as_array()
            .ok_or("SCHEMA: Bridge操作記録が破損しています。元のファイルを保持します")?;
        if receipts.len() > 2000 {
            return Err(error("LIMIT", "Bridge操作記録の上限"));
        }
        let mut ids = HashSet::new();
        for receipt in receipts {
            store::fields(receipt, &["id", "digest"])?;
            let id = store::string(receipt, "id", 36)?;
            store::uuid(id)?;
            store::revision(receipt, "digest")?;
            if !ids.insert(id) {
                return Err(error("SCHEMA", "Bridge操作記録が重複しています"));
            }
        }
    }
    Ok(json!({"data":data,"revision":hash(&bytes)}))
}
pub fn set(ws: &Workspace, p: &Value) -> Result<Value> {
    set_inner(ws, p, None)
}
pub(crate) fn set_plugin(ws: &Workspace, p: &Value, prefix: &str) -> Result<Value> {
    if !namespace(p)?.starts_with(prefix) {
        return Err(error("PERMISSION", "拡張の保存領域が一致しません"));
    }
    set_inner(ws, p, Some(prefix))
}
fn set_inner(ws: &Workspace, p: &Value, owner_prefix: Option<&str>) -> Result<Value> {
    store::fields(
        p,
        &[
            "project_id",
            "namespace",
            "revision",
            "data",
            "operation_id",
            "source_revisions",
        ],
    )?;
    let current = get(ws, p)?;
    let operation = text(p, "operation_id")?;
    store::uuid(&operation)?;
    let digest = hash(&serde_json::to_vec(&json!({"data":p["data"],"source_revisions":p["source_revisions"],"revision":p["revision"]})).map_err(|e| e.to_string())?);
    if let Some(receipt) = current["data"]["_operations"]
        .as_array()
        .and_then(|a| a.iter().find(|v| v["id"] == operation))
    {
        if receipt["digest"] != digest {
            return Err(error("CONFLICT", "操作IDが別の保存に使用されています"));
        }
        let mut out = current;
        out["replayed"] = json!(true);
        return Ok(out);
    }
    if p["revision"].as_str() != current["revision"].as_str() {
        return Err(error(
            "CONFLICT",
            "Bridgeデータが更新されています。再読込してください",
        ));
    }
    check_sources(ws, p)?;
    let mut data = p["data"].clone();
    if !data.is_object() || data["schema_version"] != 1 || data.get("_operations").is_some() {
        return Err(error("SCHEMA", "版付きBridgeデータ"));
    }
    validate(&data, 0)?;
    let mut receipts = current["data"]["_operations"]
        .as_array()
        .cloned()
        .unwrap_or_default();
    // Never evict an operation receipt silently: callers rotate namespaces only
    // after completing a workflow, rather than replaying old IDs as new writes.
    if receipts.len() >= 2000 {
        return Err(error(
            "LIMIT",
            "操作履歴の上限です。完了済み工程を別の保存領域へ整理してください",
        ));
    }
    receipts.push(json!({"id":operation,"digest":digest}));
    data["_operations"] = json!(receipts);
    let bytes = serde_json::to_vec_pretty(&data).map_err(|e| e.to_string())?;
    let limit = if namespace(p)?.starts_with("plugin.") {
        64 * 1024
    } else {
        LIMIT
    };
    if bytes.len() > limit {
        return Err(error("LIMIT", "Bridge保存領域の容量上限"));
    }
    let root = ws.project(&text(p, "project_id")?)?;
    let name = namespace(p)?;
    let path = safe(&root, &format!(".novel/bridge/{name}.json"))?;
    let names = list(ws, p)?;
    if !path.exists() && names.as_array().ok_or("SCHEMA: namespaces")?.len() >= 1000 {
        return Err(error("LIMIT", "Bridge保存領域は作品あたり1000件までです"));
    }
    // Bound total disk usage as well as each individual record. Unknown files
    // cannot be silently ignored when calculating the quota.
    let dir = safe(&root, ".novel/bridge")?;
    let mut total = bytes.len() as u64;
    let mut owner_total = bytes.len() as u64;
    if dir.is_dir() {
        for (index, entry) in fs::read_dir(&dir).map_err(|e| e.to_string())?.enumerate() {
            if index >= 1000 {
                return Err(error(
                    "LIMIT",
                    "Bridge保存領域の件数を確認できません。整理してください",
                ));
            }
            let entry = entry.map_err(|e| e.to_string())?;
            let filename = entry.file_name().to_string_lossy().to_string();
            if filename == format!("{name}.json") {
                continue;
            }
            let file = safe(&dir, &filename)?;
            let metadata = fs::metadata(&file).map_err(|e| e.to_string())?;
            if !metadata.is_file() {
                return Err(error("PATH", "Bridge保存領域に未対応の項目があります"));
            }
            total = total.saturating_add(metadata.len());
            if owner_prefix.is_some_and(|prefix| filename.starts_with(prefix)) {
                owner_total = owner_total.saturating_add(metadata.len());
            }
            if total > 32 * 1024 * 1024 {
                return Err(error("LIMIT", "Bridge保存領域は作品あたり32 MiBまでです"));
            }
        }
    }
    if owner_prefix.is_some() && owner_total > 64 * 1024 {
        return Err(error(
            "LIMIT",
            "拡張自身の状態は作品ごとに全範囲合計64 KiBまでです",
        ));
    }
    if get(ws, p)?["revision"] != current["revision"] {
        return Err(error(
            "CONFLICT",
            "保存準備中にBridgeデータが更新されました",
        ));
    }
    check_sources(ws, p)?;
    atomic(&path, &bytes)?;
    Ok(json!({"data":data,"revision":hash(&bytes),"replayed":false}))
}
pub fn check_sources(ws: &Workspace, p: &Value) -> Result<Value> {
    let pid = text(p, "project_id")?;
    let sources = p["source_revisions"]
        .as_object()
        .ok_or("SCHEMA: source_revisions")?;
    if sources.len() > 500 {
        return Err(error("LIMIT", "参照文書の上限"));
    }
    let root = ws.project(&pid)?;
    for (nid, revision) in sources {
        store::uuid(nid)?;
        let node = ws.node(&pid, nid)?;
        if document_revision(&root, node["path"].as_str().ok_or("SCHEMA: path")?)?
            != revision.as_str().ok_or("SCHEMA: revision")?
        {
            return Err(error(
                "STALE",
                "参照原稿が更新されています。再確認してください",
            ));
        }
    }
    Ok(json!({"checked":sources.len()}))
}
pub fn list(ws: &Workspace, p: &Value) -> Result<Value> {
    let dir = safe(&ws.project(&text(p, "project_id")?)?, ".novel/bridge")?;
    if !dir.exists() {
        return Ok(json!([]));
    }
    let mut names = vec![];
    for entry in fs::read_dir(dir).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let name = entry.file_name().to_string_lossy().to_string();
        if let Some(name) = name.strip_suffix(".json") {
            if names.len() >= 1000 {
                return Err(error("LIMIT", "Bridge保存領域数"));
            }
            names.push(name.to_owned());
        }
    }
    names.sort();
    Ok(json!(names))
}
/// Native projection: IDs and range/revision checks happen before returning text.
/// Plugins never receive this RPC directly; Main intersects scope with grants.
pub fn page(ws: &Workspace, p: &Value) -> Result<Value> {
    let pid = text(p, "project_id")?;
    let ids = p["node_ids"].as_array().ok_or("SCHEMA: node_ids")?;
    if ids.len() > 500 {
        return Err(error("LIMIT", "承認文書集合"));
    }
    let mut seen = HashSet::new();
    let start = p["offset"].as_u64().ok_or("SCHEMA: offset")? as usize;
    let limit = p["limit"]
        .as_u64()
        .filter(|n| *n > 0 && *n <= 50)
        .ok_or("SCHEMA: limit")? as usize;
    let structure = ws.structure(&pid)?;
    if let Some(expected) = p["structure_revision"].as_str() {
        if structure["_revision"].as_str() != Some(expected) {
            return Err(error(
                "STALE",
                "一覧の取得中に構成が変更されました。最初から再取得してください",
            ));
        }
    } else if start != 0 {
        return Err(error(
            "SCHEMA",
            "続きの取得には最初の一覧の構成版が必要です",
        ));
    }
    let nodes: HashMap<_, _> = structure["nodes"]
        .as_array()
        .ok_or("SCHEMA: nodes")?
        .iter()
        .filter_map(|n| Some((n["id"].as_str()?, n)))
        .collect();
    let mut rows = vec![];
    for item in ids {
        let nid = item.as_str().ok_or("SCHEMA: node_id")?;
        store::uuid(nid)?;
        if !seen.insert(nid) {
            return Err(error("SCHEMA", "重複する文書ID"));
        }
        if !nodes.contains_key(nid) {
            return Err(error("NOT_FOUND", "文書が削除されています"));
        }
    }
    let root = ws.project(&pid)?;
    for item in ids.iter().skip(start).take(limit) {
        let nid = item.as_str().unwrap();
        let node = nodes.get(nid).ok_or("NOT_FOUND: node")?;
        rows.push(json!({"node":node,"revision":document_revision(&root,node["path"].as_str().ok_or("SCHEMA: path")?)?}));
    }
    if ws.structure(&pid)?["_revision"] != structure["_revision"] {
        return Err(error("STALE", "一覧の取得中に構成が変更されました"));
    }
    Ok(
        json!({"items":rows,"structure_revision":structure["_revision"],"offset":start,"next_offset":if start.saturating_add(limit) < ids.len() {Some(start+limit)} else {None},"total":ids.len()}),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    fn fixture() -> (tempfile::TempDir, Workspace, String, String) {
        let tmp = tempfile::tempdir().unwrap();
        let ws = Workspace::new(tmp.path()).unwrap();
        let pid = ws.create("連携保存").unwrap()["id"]
            .as_str()
            .unwrap()
            .to_owned();
        let nid = ws
            .add_node(&json!({"project_id":pid,"kind":"scene","title":"第一場","content":"正本"}))
            .unwrap()["id"]
            .as_str()
            .unwrap()
            .to_owned();
        (tmp, ws, pid, nid)
    }
    fn write_params(pid: &str) -> Value {
        json!({"project_id":pid,"namespace":"desk","revision":"","operation_id":id(),"source_revisions":{},"data":{"schema_version":1,"items":[]}})
    }
    #[test]
    fn replay_does_not_overwrite_later_state_and_conflicting_operation_is_refused() {
        let (_tmp, ws, pid, _) = fixture();
        let p = write_params(&pid);
        let first = set(&ws, &p).unwrap();
        let mut next = write_params(&pid);
        next["revision"] = first["revision"].clone();
        next["data"]["items"] = json!(["後の状態"]);
        let later = set(&ws, &next).unwrap();
        let replay = set(&ws, &p).unwrap();
        assert_eq!(replay["replayed"], true);
        assert_eq!(replay["revision"], later["revision"]);
        assert_eq!(replay["data"]["items"], json!(["後の状態"]));
        let mut collision = p;
        collision["data"]["items"] = json!(["別の操作"]);
        assert!(set(&ws, &collision).unwrap_err().starts_with("CONFLICT:"));
        assert_eq!(get(&ws, &next).unwrap()["revision"], later["revision"]);
    }
    #[test]
    fn stale_source_or_cas_never_writes_or_resets_receipts() {
        let (_tmp, ws, pid, nid) = fixture();
        let old = ws.read(&json!({"project_id":pid,"node_id":nid})).unwrap();
        let mut p = write_params(&pid);
        p["source_revisions"] = json!({(nid.clone()):old["revision"]});
        ws.write(
            &json!({"project_id":pid,"node_id":nid,"revision":old["revision"],"content":"変更後"}),
        )
        .unwrap();
        assert!(set(&ws, &p).unwrap_err().starts_with("STALE:"));
        assert_eq!(get(&ws, &p).unwrap()["revision"], "");
        p["source_revisions"] = json!({});
        let saved = set(&ws, &p).unwrap();
        let other = write_params(&pid);
        assert!(set(&ws, &other).unwrap_err().starts_with("CONFLICT:"));
        assert_eq!(get(&ws, &p).unwrap()["revision"], saved["revision"]);
    }
    #[test]
    fn corrupt_operation_receipt_is_preserved_instead_of_forgetting_replay_protection() {
        let (_tmp, ws, pid, _) = fixture();
        let p = write_params(&pid);
        let root = ws.project(&pid).unwrap();
        let path = safe(&root, ".novel/bridge/desk.json").unwrap();
        write_json(
            &path,
            &json!({"schema_version":1,"items":[],"_operations":"damaged"}),
        )
        .unwrap();
        let before = fs::read(&path).unwrap();
        assert!(set(&ws, &p).unwrap_err().starts_with("SCHEMA:"));
        assert_eq!(fs::read(&path).unwrap(), before);
    }
    #[test]
    fn next_page_is_bound_to_structure_version_and_rejects_duplicate_scope() {
        let (_tmp, ws, pid, nid) = fixture();
        let p = json!({"project_id":pid,"node_ids":[nid],"offset":0,"limit":1});
        let first = page(&ws, &p).unwrap();
        let mut next = p.clone();
        next["offset"] = json!(1);
        assert!(page(&ws, &next).unwrap_err().starts_with("SCHEMA:"));
        next["structure_revision"] = first["structure_revision"].clone();
        ws.update_node(&json!({"project_id":pid,"node_id":nid,"title":"改題"}))
            .unwrap();
        assert!(page(&ws, &next).unwrap_err().starts_with("STALE:"));
        let mut duplicate = p;
        duplicate["node_ids"] = json!([nid, nid]);
        assert!(page(&ws, &duplicate).unwrap_err().starts_with("SCHEMA:"));
    }
}
