use crate::{model::Workspace, storage::*, writing_store as store};
use serde_json::{json, Value};
use std::{fs, io::Read, path::Path};
const OBJECT_QUOTA: u64 = 512 * 1024 * 1024;
pub(crate) fn object_usage(root: &Path) -> Result<u64> {
    let dir = safe(root, ".novel/objects")?;
    let mut bytes = 0u64;
    let mut count = 0;
    if dir.is_dir() {
        for e in fs::read_dir(&dir).map_err(|e| e.to_string())? {
            let e = e.map_err(|e| e.to_string())?;
            let name = e.file_name().to_string_lossy().to_string();
            store::revision(&json!({"hash":name}), "hash")?;
            let path = safe(&dir, &name)?;
            let meta = fs::metadata(path).map_err(|e| e.to_string())?;
            if !meta.is_file() {
                return Err(error("PATH", "固定版の保存領域に未対応の項目があります"));
            }
            bytes = bytes.saturating_add(meta.len());
            count += 1;
            if count > 100000 {
                return Err(error("LIMIT", "固定版の内容件数上限です"));
            }
        }
    }
    Ok(bytes)
}
pub(crate) fn reserve_object(root: &Path, bytes: &[u8], usage: &mut u64) -> Result<String> {
    if bytes.len() > 20_000_000 {
        return Err(error("LIMIT", "固定した内容の1件あたりの容量上限です"));
    }
    let h = hash(bytes);
    let path = safe(root, &format!(".novel/objects/{h}"))?;
    if !path.exists() {
        *usage = usage.saturating_add(bytes.len() as u64);
        if *usage > OBJECT_QUOTA {
            return Err(error(
                "LIMIT",
                "固定版は作品あたり512 MiBまでです。不要な固定版を解除し整理してください",
            ));
        }
    }
    object(root, bytes)
}
fn object(root: &Path, bytes: &[u8]) -> Result<String> {
    let h = hash(bytes);
    let path = safe(root, &format!(".novel/objects/{h}"))?;
    if path.exists() {
        if object_read(root, &h)? != bytes {
            return Err(error("HASH", "固定版の内容が一致しません"));
        }
    } else {
        atomic(&path, bytes)?;
    }
    Ok(h)
}
pub(crate) fn object_read(root: &Path, h: &str) -> Result<Vec<u8>> {
    store::revision(&json!({"hash":h}), "hash")?;
    let mut b = Vec::new();
    fs::File::open(safe(root, &format!(".novel/objects/{h}"))?)
        .map_err(|e| e.to_string())?
        .take(20_000_001)
        .read_to_end(&mut b)
        .map_err(|e| e.to_string())?;
    if b.len() > 20_000_000 {
        return Err(error("LIMIT", "固定版の容量上限"));
    }
    if hash(&b) != h {
        return Err(error("HASH", "固定版の内容が破損しています"));
    }
    Ok(b)
}
pub fn create(ws: &Workspace, p: &Value) -> Result<Value> {
    let pid = text(p, "project_id")?;
    recover(ws, &json!({"project_id":pid}))?;
    let name = store::string(p, "name", 256)?;
    let note = p["note"].as_str().unwrap_or("");
    if note.len() > 16384 {
        return Err(error("LIMIT", "改稿メモは16 KiBまでです"));
    }
    if name.trim().is_empty() {
        return Err(error("SCHEMA", "版の名前を入力してください"));
    }
    let root = ws.project(&pid)?;
    let mut usage = object_usage(&root)?;
    let structure = ws.structure(&pid)?;
    let structure_path = safe(&root, ".novel/structure.json")?;
    let bytes = fs::read(&structure_path).map_err(|e| e.to_string())?;
    let structure_hash = reserve_object(&root, &bytes, &mut usage)?;
    if p["structure_revision"].as_str() != Some(&structure_hash) {
        return Err(error("CONFLICT", "構成が変更されています"));
    }
    let filter = p["node_id"].as_str();
    if let Some(nid) = filter {
        ws.node(&pid, nid)?;
    }
    let context = crate::milestone_context::capture(&root, &mut usage)?;
    let mut documents = Vec::new();
    for n in structure["nodes"].as_array().ok_or("SCHEMA: nodes")? {
        if filter.is_some_and(|nid| n["id"].as_str() != Some(nid)) {
            continue;
        }
        let doc = ws.read(&json!({"project_id":pid,"node_id":n["id"]}))?;
        if p["document_revisions"][n["id"].as_str().unwrap()] != doc["revision"] {
            return Err(error(
                "CONFLICT",
                "未保存または外部で変更された文書があります",
            ));
        }
        let h = reserve_object(
            &root,
            doc["content"].as_str().unwrap().as_bytes(),
            &mut usage,
        )?;
        documents.push(json!({"node_id":n["id"],"content_hash":h,"path":n["path"]}));
    }
    // Optimistic freeze: recheck every source after writing the immutable objects.
    if fs::read(&structure_path).map_err(|e| e.to_string())? != bytes {
        return Err(error("CONFLICT", "構成が作成中に変更されました"));
    }
    for d in &documents {
        if document_revision(&root, d["path"].as_str().unwrap())?
            != d["content_hash"].as_str().unwrap()
        {
            return Err(error("CONFLICT", "本文が作成中に変更されました"));
        }
    }
    crate::milestone_context::recheck(&root, &context)?;
    let folder = safe(&root, ".novel/milestones")?;
    fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
    if fs::read_dir(&folder)
        .map_err(|e| e.to_string())?
        .filter_map(|e| e.ok())
        .filter(|e| e.path().extension().is_some_and(|s| s == "json"))
        .count()
        >= 1024
    {
        return Err(error("LIMIT", "固定版は1024件までです"));
    }
    let mid = id();
    let manifest = json!({"schema_version":1,"id":mid,"name":name,"note":note,"created_at":timestamp(),"structure_hash":structure_hash,"documents":documents,"context":context,"kind":if filter.is_some(){"document"}else{"project"}});
    if serde_json::to_vec(&manifest)
        .map_err(|e| e.to_string())?
        .len()
        > store::STORE_LIMIT
    {
        return Err(error("LIMIT", "固定版の記録の容量上限です"));
    }
    write_json(
        &safe(&root, &format!(".novel/milestones/{mid}.json"))?,
        &manifest,
    )?;
    Ok(manifest)
}
pub fn list(ws: &Workspace, p: &Value) -> Result<Value> {
    let root = ws.project(&text(p, "project_id")?)?;
    let folder = safe(&root, ".novel/milestones")?;
    let mut out = Vec::new();
    if folder.is_dir() {
        for e in fs::read_dir(folder).map_err(|e| e.to_string())? {
            let e = e.map_err(|e| e.to_string())?;
            let stem = e
                .path()
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or("")
                .to_owned();
            if store::uuid(&stem).is_err() {
                continue;
            }
            let m = store::bounded_json(
                &safe(&root, &format!(".novel/milestones/{stem}.json"))?,
                store::STORE_LIMIT,
            )?;
            let revision = hash(&store::bounded_bytes(
                &safe(&root, &format!(".novel/milestones/{stem}.json"))?,
                store::STORE_LIMIT,
            )?);
            out.push(json!({"id":m["id"],"name":m["name"],"note":m["note"],"created_at":m["created_at"],"kind":m["kind"],"document_count":m["documents"].as_array().map(Vec::len),"node_ids":m["documents"].as_array().into_iter().flatten().map(|d|d["node_id"].clone()).collect::<Vec<_>>(),"revision":revision}));
            if out.len() > 1024 {
                return Err(error("LIMIT", "固定版の件数上限"));
            }
        }
    }
    out.sort_by_key(|m| std::cmp::Reverse(m["created_at"].as_u64().unwrap_or(0)));
    Ok(json!(out))
}
pub(crate) fn manifest(ws: &Workspace, p: &Value) -> Result<Value> {
    let mid = text(p, "milestone_id")?;
    store::uuid(&mid)?;
    let value = store::bounded_json(
        &safe(
            &ws.project(&text(p, "project_id")?)?,
            &format!(".novel/milestones/{mid}.json"),
        )?,
        store::STORE_LIMIT,
    )?;
    if value["schema_version"] != 1 {
        return Err(error("VERSION", "未対応の固定版です。元の記録を保持します"));
    }
    Ok(value)
}
pub fn read(ws: &Workspace, p: &Value) -> Result<Value> {
    let m = manifest(ws, p)?;
    let root = ws.project(&text(p, "project_id")?)?;
    let nid = text(p, "node_id")?;
    let d = m["documents"]
        .as_array()
        .ok_or("SCHEMA: documents")?
        .iter()
        .find(|d| d["node_id"].as_str() == Some(&nid))
        .ok_or("NOT_FOUND: 固定版の文書")?;
    let content = String::from_utf8(object_read(
        &root,
        d["content_hash"].as_str().ok_or("SCHEMA: hash")?,
    )?)
    .map_err(|_| error("SCHEMA", "固定版はUTF-8です"))?;
    Ok(json!({"content":content,"revision":d["content_hash"],"manifest":m}))
}
pub fn restore(ws: &Workspace, p: &Value) -> Result<Value> {
    let pid = text(p, "project_id")?;
    recover(ws, &json!({"project_id":pid}))?;
    let root = ws.project(&pid)?;
    let operation = match p.get("operation_id") {
        Some(value) => value.as_str().ok_or("SCHEMA: operation_id")?.to_owned(),
        None => id(),
    };
    store::uuid(&operation)?;
    let request_digest = hash(
        &serde_json::to_vec(&json!({"project_id":pid,"milestone_id":p["milestone_id"],
        "preflight_revision":p["preflight_revision"],"structure_revision":p["structure_revision"],
        "document_revisions":p["document_revisions"],"recheck_node_ids":p["recheck_node_ids"]}))
        .map_err(|e| e.to_string())?,
    );
    let receipt = safe(&root, &format!(".novel/restore-receipts/{operation}.json"))?;
    if receipt.exists() {
        let record = store::bounded_json(&receipt, store::STORE_LIMIT)?;
        if record["schema_version"] != 1
            || record["operation_id"] != operation
            || record["request_digest"] != request_digest
        {
            return Err(error("CONFLICT", "復元の操作IDが別の内容に使われています"));
        }
        return Ok(
            json!({"pending":false,"restored":true,"replayed":true,"operation_id":operation,
            "milestone_id":record["milestone_id"],"review_task_id":record["review_task"]["id"]}),
        );
    }
    let receipts = safe(&root, ".novel/restore-receipts")?;
    if receipts.is_dir()
        && fs::read_dir(&receipts)
            .map_err(|e| e.to_string())?
            .take(4096)
            .count()
            >= 4096
    {
        return Err(error(
            "LIMIT",
            "復旧記録の件数上限です。既存の記録を保持して復元を停止します",
        ));
    }
    let m = manifest(ws, p)?;
    let preflight = crate::milestone_context::preflight(ws, p)?;
    if p["preflight_revision"] != preflight["revision"] {
        return Err(error(
            "PREFLIGHT",
            "復元前の影響点検を確認してください。原稿や設定が変わった場合は再点検が必要です",
        ));
    }
    let mut usage = object_usage(&root)?;
    let current = ws.structure(&pid)?;
    let structure_bytes =
        fs::read(safe(&root, ".novel/structure.json")?).map_err(|e| e.to_string())?;
    if p["structure_revision"].as_str() != Some(&hash(&structure_bytes)) {
        return Err(error("CONFLICT", "構成が変更されています"));
    }
    let new_structure = object_read(
        &root,
        m["structure_hash"]
            .as_str()
            .ok_or("SCHEMA: structure_hash")?,
    )?;
    let new_data: Value =
        serde_json::from_slice(&new_structure).map_err(|_| error("SCHEMA", "固定版の構成"))?;
    // Validate the captured paths against its structure rather than trusting manifest paths.
    let mut changes = Vec::new();
    for d in m["documents"].as_array().ok_or("SCHEMA: documents")? {
        let nid = d["node_id"].as_str().ok_or("SCHEMA: node_id")?;
        let target = new_data["nodes"]
            .as_array()
            .ok_or("SCHEMA: nodes")?
            .iter()
            .find(|n| n["id"] == d["node_id"])
            .ok_or("SCHEMA: milestone node")?;
        if target["path"] != d["path"] {
            return Err(error("SCHEMA", "固定版のパスが一致しません"));
        }
        let path = target["path"].as_str().ok_or("SCHEMA: path")?;
        let target_path = safe(&root, path)?;
        let old = if target_path.exists() {
            Some(document_revision(&root, path)?)
        } else {
            None
        };
        if let Some(n) = current["nodes"]
            .as_array()
            .ok_or("SCHEMA: nodes")?
            .iter()
            .find(|n| n["id"].as_str() == Some(nid))
        {
            if n["path"] != target["path"]
                || p["document_revisions"][nid].as_str() != old.as_deref()
            {
                return Err(error("CONFLICT", "本文が変更されています"));
            }
        } else if old.is_some() {
            return Err(error("CONFLICT", "同じパスに別の文書があります"));
        }
        if let Some(ref old_hash) = old {
            let b = fs::read(&target_path).map_err(|e| e.to_string())?;
            if reserve_object(&root, &b, &mut usage)? != *old_hash {
                return Err(error("CONFLICT", "復旧用の現在版が変化しました"));
            }
        }
        object_read(&root, d["content_hash"].as_str().ok_or("SCHEMA: hash")?)?;
        changes.push(json!({"path":path,"before":old,"after":d["content_hash"]}));
    }
    let before = reserve_object(&root, &structure_bytes, &mut usage)?;
    let after = if m["kind"] == "document" {
        before.clone()
    } else {
        m["structure_hash"]
            .as_str()
            .ok_or("SCHEMA: hash")?
            .to_owned()
    };
    let goals = crate::writing_progress::goals_get(ws, &json!({"project_id":pid}))?;
    if p.get("recheck_node_ids")
        .is_some_and(|value| !value.is_array())
    {
        return Err(error("SCHEMA", "再確認する文書の一覧"));
    }
    let review_ids = p["recheck_node_ids"]
        .as_array()
        .cloned()
        .unwrap_or_default();
    let unique: std::collections::HashSet<_> =
        review_ids.iter().filter_map(Value::as_str).collect();
    if review_ids.len() > 10000
        || unique.len() != review_ids.len()
        || review_ids.iter().any(|nid| {
            !preflight["review_node_ids"]
                .as_array()
                .is_some_and(|ids| ids.contains(nid))
        })
    {
        return Err(error("PERMISSION", "再確認の範囲が影響点検の範囲外です"));
    }
    let review = if review_ids.is_empty() {
        Value::Null
    } else {
        let mut data = crate::writing_tasks::prepare_plan(
            ws,
            &json!({"project_id":pid,"task_id":id(),
            "goal":format!("固定版「{}」の復元後点検",m["name"].as_str().unwrap_or("")),"scope":review_ids,
            "steps":["復元した本文と注釈の位置・引用を照合する","現在の構成・開示・シリーズ設定との違いを確認する","必要な修正と保留理由を記録する"]}),
        )?;
        for d in m["documents"].as_array().ok_or("SCHEMA: documents")? {
            if review_ids.contains(&d["node_id"]) {
                data["source_revisions"][d["node_id"].as_str().ok_or("SCHEMA: node_id")?] =
                    d["content_hash"].clone();
            }
        }
        data["restore_milestone_id"] = m["id"].clone();
        data
    };
    // Recheck after preparing all objects and the optional task, before committing.
    if crate::milestone_context::preflight(ws, p)?["revision"] != preflight["revision"] {
        return Err(error(
            "CONFLICT",
            "復元の準備中に原稿や周辺情報が変更されました",
        ));
    }
    let journal = json!({"schema_version":1,"operation_id":operation,"request_digest":request_digest,"milestone_id":m["id"],"changes":changes,"before_structure":before,"after_structure":after,"created_at":timestamp(),"progress_timezone":goals["data"]["timezone"],"preflight":preflight,"review_task":review,"reference_context":m["context"],"source_structure_hash":m["structure_hash"]});
    if serde_json::to_vec(&journal)
        .map_err(|e| e.to_string())?
        .len()
        > store::STORE_LIMIT
    {
        return Err(error(
            "LIMIT",
            "復元の影響記録が大きすぎます。文書ごとの復元に分けてください",
        ));
    }
    write_json(&safe(&root, ".novel/restore-pending.json")?, &journal)?;
    recover(ws, &json!({"project_id":pid}))
}
/// A durable roll-forward journal, not a claim that separate files change atomically.
/// On divergence no further writes occur; both versions and the journal are retained.
pub fn recover(ws: &Workspace, p: &Value) -> Result<Value> {
    let pid = text(p, "project_id")?;
    let root = ws.project(&pid)?;
    let path = safe(&root, ".novel/restore-pending.json")?;
    if !path.exists() {
        return Ok(json!({"pending":false}));
    }
    let j = store::bounded_json(&path, store::STORE_LIMIT)?;
    if j["schema_version"] != 1 {
        return Err(error(
            "VERSION",
            "未対応の復旧記録です。原稿と記録を保持します",
        ));
    }
    if !j["reference_context"].is_null() {
        crate::milestone_context::validate(&j["reference_context"])?;
    }
    if !j["source_structure_hash"].is_null() {
        store::revision(&j, "source_structure_hash")?;
    }
    if !j["request_digest"].is_null() {
        store::revision(&j, "request_digest")?;
    }
    let changes = j["changes"].as_array().ok_or("SCHEMA: changes")?;
    let structure_path = safe(&root, ".novel/structure.json")?;
    let current = hash(&fs::read(&structure_path).map_err(|e| e.to_string())?);
    if current != j["before_structure"].as_str().ok_or("SCHEMA: before")?
        && current != j["after_structure"].as_str().ok_or("SCHEMA: after")?
    {
        return Err(error(
            "RECOVERY_CONFLICT",
            "構成が復元途中に変更されました。復旧記録を保持します",
        ));
    }
    for c in changes {
        let rel = c["path"].as_str().ok_or("SCHEMA: path")?;
        let f = safe(&root, rel)?;
        let current = if f.exists() {
            Some(document_revision(&root, rel)?)
        } else {
            None
        };
        if current.as_deref() != c["before"].as_str() && current.as_deref() != c["after"].as_str() {
            return Err(error(
                "RECOVERY_CONFLICT",
                "本文が復元途中に変更されました。復旧記録を保持します",
            ));
        }
        object_read(&root, c["after"].as_str().ok_or("SCHEMA: after")?)?;
        if let Some(h) = c["before"].as_str() {
            object_read(&root, h)?;
        }
    }
    let review = &j["review_task"];
    let review_path = if review.is_null() {
        None
    } else {
        let tid = store::string(review, "id", 36)?;
        store::uuid(tid)?;
        if review["schema_version"] != 1
            || review["project_id"] != pid
            || review["restore_milestone_id"] != j["milestone_id"]
        {
            return Err(error("SCHEMA", "復元後の点検作業の形式"));
        }
        let path = safe(&root, &format!(".novel/writing/tasks/{tid}.json"))?;
        if path.exists() && store::bounded_json(&path, store::STORE_LIMIT)? != *review {
            return Err(error(
                "RECOVERY_CONFLICT",
                "復元後の点検作業が変更されています。復旧記録を保持します",
            ));
        }
        Some(path)
    };
    for c in changes {
        atomic(
            &safe(&root, c["path"].as_str().unwrap())?,
            &object_read(&root, c["after"].as_str().unwrap())?,
        )?;
    }
    let new_bytes = object_read(&root, j["after_structure"].as_str().unwrap())?;
    let new_data: Value =
        serde_json::from_slice(&new_bytes).map_err(|_| error("SCHEMA", "復旧用構成"))?;
    ws.persist_structure(&pid, &new_data)?;
    for c in changes {
        let before = if let Some(h) = c["before"].as_str() {
            String::from_utf8(object_read(&root, h)?)
                .map_err(|_| error("SCHEMA", "復元前の文字コード"))?
        } else {
            String::new()
        };
        let after = String::from_utf8(object_read(&root, c["after"].as_str().unwrap())?)
            .map_err(|_| error("SCHEMA", "復元後の文字コード"))?;
        crate::writing_progress::restored(ws, &pid, &j, c, &before, &after)?;
    }
    // Archive the receipt (and its before-object roots) before clearing pending.
    if let Some(path) = review_path {
        if !path.exists() {
            write_json(&path, review)?;
        }
    }
    let op = store::string(&j, "operation_id", 36)?;
    store::uuid(op)?;
    write_json(
        &safe(&root, &format!(".novel/restore-receipts/{op}.json"))?,
        &j,
    )?;
    fs::remove_file(path).map_err(|e| e.to_string())?;
    Ok(
        json!({"pending":false,"restored":true,"operation_id":op,"milestone_id":j["milestone_id"],"review_task_id":review["id"]}),
    )
}

pub fn unpin(ws: &Workspace, p: &Value) -> Result<Value> {
    let root = ws.project(&text(p, "project_id")?)?;
    let mid = text(p, "milestone_id")?;
    store::uuid(&mid)?;
    if safe(&root, ".novel/restore-pending.json")?.exists() {
        return Err(error("STATE", "固定版の復旧を確認してから解除してください"));
    }
    let path = safe(&root, &format!(".novel/milestones/{mid}.json"))?;
    let bytes = store::bounded_bytes(&path, store::STORE_LIMIT)?;
    if p["revision"].as_str() != Some(&hash(&bytes)) {
        return Err(error("CONFLICT", "固定版の記録が変わりました"));
    }
    fs::remove_file(path).map_err(|e| e.to_string())?;
    Ok(json!({"unpinned":true,"milestone_id":mid}))
}
pub fn gc(ws: &Workspace, p: &Value) -> Result<Value> {
    let root = ws.project(&text(p, "project_id")?)?;
    let mut roots = std::collections::HashSet::new();
    roots.extend(crate::node_deletion::retained_objects(
        ws,
        &text(p, "project_id")?,
    )?);
    fn validate(v: &Value, milestone: bool) -> Result<()> {
        if v["schema_version"] != 1 {
            return Err(error(
                "VERSION",
                "未対応の固定版参照があるため整理を保留します",
            ));
        }
        if milestone {
            store::uuid(store::string(v, "id", 36)?)?;
            store::revision(v, "structure_hash")?;
            if !v["context"].is_null() {
                crate::milestone_context::validate(&v["context"])?;
            }
            for d in v["documents"]
                .as_array()
                .ok_or("SCHEMA: milestone documents")?
            {
                store::uuid(store::string(d, "node_id", 36)?)?;
                store::revision(d, "content_hash")?;
            }
        } else {
            store::revision(v, "before_structure")?;
            store::revision(v, "after_structure")?;
            if !v["reference_context"].is_null() {
                crate::milestone_context::validate(&v["reference_context"])?;
            }
            if !v["source_structure_hash"].is_null() {
                store::revision(v, "source_structure_hash")?;
            }
            for c in v["changes"].as_array().ok_or("SCHEMA: restore changes")? {
                if !c["before"].is_null() {
                    store::revision(c, "before")?;
                }
                store::revision(c, "after")?;
            }
        }
        Ok(())
    }
    fn collect(v: &Value, roots: &mut std::collections::HashSet<String>) {
        match v {
            Value::Object(map) => {
                for (key, value) in map {
                    if [
                        "content_hash",
                        "structure_hash",
                        "before_structure",
                        "after_structure",
                        "source_structure_hash",
                        "before",
                        "after",
                    ]
                    .contains(&key.as_str())
                    {
                        if let Some(s) = value
                            .as_str()
                            .filter(|s| s.len() == 64 && s.bytes().all(|c| c.is_ascii_hexdigit()))
                        {
                            roots.insert(s.to_owned());
                        }
                    }
                    collect(value, roots);
                }
            }
            Value::Array(a) => {
                for v in a {
                    collect(v, roots);
                }
            }
            _ => {}
        }
    }
    let mut count = 0;
    let mut total = 0;
    for rel in [".novel/milestones", ".novel/restore-receipts"] {
        let dir = safe(&root, rel)?;
        if !dir.is_dir() {
            continue;
        }
        for entry in fs::read_dir(&dir).map_err(|e| e.to_string())? {
            let entry = entry.map_err(|e| e.to_string())?;
            let name = entry.file_name().to_string_lossy().to_string();
            let Some(id) = name.strip_suffix(".json") else {
                return Err(error("SCHEMA", "固定版の参照記録に未対応の項目があります"));
            };
            store::uuid(id)?;
            let bytes = store::bounded_bytes(&safe(&dir, &name)?, store::STORE_LIMIT)?;
            count += 1;
            total += bytes.len();
            if count > 4096 || total > 32 * 1024 * 1024 {
                return Err(error("LIMIT", "固定版の参照が多いため整理を保留しました"));
            }
            let value: Value = serde_json::from_slice(&bytes)
                .map_err(|_| error("SCHEMA", "固定版の参照が壊れています。整理を保留しました"))?;
            validate(&value, rel == ".novel/milestones")?;
            collect(&value, &mut roots);
        }
    }
    let pending = safe(&root, ".novel/restore-pending.json")?;
    if pending.exists() {
        validate(&store::bounded_json(&pending, store::STORE_LIMIT)?, false)?;
        collect(
            &store::bounded_json(&pending, store::STORE_LIMIT)?,
            &mut roots,
        );
    }
    let s = ws.structure(&text(p, "project_id")?)?;
    roots.insert(hash(&store::bounded_bytes(
        &safe(&root, ".novel/structure.json")?,
        store::STORE_LIMIT,
    )?));
    for n in s["nodes"].as_array().ok_or("SCHEMA: nodes")? {
        roots.insert(document_revision(
            &root,
            n["path"].as_str().ok_or("SCHEMA: path")?,
        )?);
    }
    let dir = safe(&root, ".novel/objects")?;
    let mut candidates = Vec::new();
    let now = std::time::SystemTime::now();
    if dir.is_dir() {
        for e in fs::read_dir(&dir).map_err(|e| e.to_string())? {
            let e = e.map_err(|e| e.to_string())?;
            let h = e.file_name().to_string_lossy().to_string();
            store::revision(&json!({"hash":h}), "hash")?;
            let path = safe(&dir, &h)?;
            let meta = fs::metadata(&path).map_err(|e| e.to_string())?;
            if !meta.is_file() {
                return Err(error("PATH", "内容領域の項目が未対応です"));
            }
            if !roots.contains(&h)
                && now
                    .duration_since(meta.modified().map_err(|e| e.to_string())?)
                    .is_ok_and(|d| d.as_secs() >= 86400)
            {
                candidates.push((path, meta.len()));
            }
        }
    }
    let mut released = 0;
    let mut bytes = 0;
    for (path, size) in candidates {
        fs::remove_file(path).map_err(|e| e.to_string())?;
        released += 1;
        bytes += size;
    }
    Ok(
        json!({"released_objects":released,"released_bytes":bytes,"remaining_bytes":object_usage(&root)?,"minimum_age_hours":24,"retained_roots":roots.len()}),
    )
}
#[cfg(test)]
mod tests {
    use super::*;
    fn fixture() -> (tempfile::TempDir, Workspace, String, Vec<String>) {
        let d = tempfile::tempdir().unwrap();
        let ws = Workspace::new(d.path()).unwrap();
        let pid = ws.create("固定版").unwrap()["id"]
            .as_str()
            .unwrap()
            .to_owned();
        let ids=["一","二"].into_iter().map(|title|ws.add_node(&json!({"project_id":pid,"kind":"scene","title":title,"content":format!("{title}𠮷\r\n")})).unwrap()["id"].as_str().unwrap().to_owned()).collect();
        (d, ws, pid, ids)
    }
    fn capture(ws: &Workspace, pid: &str) -> Value {
        let s = ws.structure(pid).unwrap();
        let mut revs = serde_json::Map::new();
        for n in s["nodes"].as_array().unwrap() {
            let d = ws
                .read(&json!({"project_id":pid,"node_id":n["id"]}))
                .unwrap();
            revs.insert(n["id"].as_str().unwrap().to_owned(), d["revision"].clone());
        }
        json!({"project_id":pid,"name":"初稿","structure_revision":s["_revision"],"document_revisions":revs})
    }
    #[test]
    fn restores_multiple_documents_and_keeps_current_objects() {
        let (_d, ws, pid, ids) = fixture();
        let m = create(&ws, &capture(&ws, &pid)).unwrap();
        for nid in &ids {
            let d = ws.read(&json!({"project_id":pid,"node_id":nid})).unwrap();
            ws.write(&json!({"project_id":pid,"node_id":nid,"revision":d["revision"],"content":"改稿😀"})).unwrap();
        }
        let mut p = capture(&ws, &pid);
        p["milestone_id"] = m["id"].clone();
        p["preflight_revision"] =
            crate::milestone_context::preflight(&ws, &p).unwrap()["revision"].clone();
        restore(&ws, &p).unwrap();
        for (i, nid) in ids.iter().enumerate() {
            assert_eq!(
                ws.read(&json!({"project_id":pid,"node_id":nid})).unwrap()["content"],
                format!("{}𠮷\r\n", if i == 0 { "一" } else { "二" })
            );
        }
        assert!(safe(
            &ws.project(&pid).unwrap(),
            &format!(".novel/objects/{}", hash("改稿😀".as_bytes()))
        )
        .unwrap()
        .exists());
    }
    #[test]
    fn gc_reclaims_only_old_unrooted_objects_and_fails_closed_on_unknown_manifest() {
        let (_d, ws, pid, _ids) = fixture();
        let m = create(&ws, &capture(&ws, &pid)).unwrap();
        let root = ws.project(&pid).unwrap();
        let garbage = object(&root, b"old orphan").unwrap();
        let old = std::time::SystemTime::now() - std::time::Duration::from_secs(172800);
        for hash in [
            &garbage,
            m["structure_hash"].as_str().unwrap(),
            m["documents"][0]["content_hash"].as_str().unwrap(),
        ] {
            fs::File::options()
                .write(true)
                .open(root.join(format!(".novel/objects/{hash}")))
                .unwrap()
                .set_times(fs::FileTimes::new().set_modified(old))
                .unwrap();
        }
        let invalid = root.join(format!(".novel/milestones/{}.json", id()));
        write_json(&invalid, &json!({"schema_version":99})).unwrap();
        assert!(gc(&ws, &json!({"project_id":pid}))
            .unwrap_err()
            .starts_with("VERSION"));
        assert!(root.join(format!(".novel/objects/{garbage}")).exists());
        fs::remove_file(invalid).unwrap();
        assert_eq!(
            gc(&ws, &json!({"project_id":pid})).unwrap()["released_objects"],
            1
        );
        assert!(root
            .join(format!(
                ".novel/objects/{}",
                m["structure_hash"].as_str().unwrap()
            ))
            .exists());
        let listed = list(&ws, &json!({"project_id":pid})).unwrap();
        unpin(
            &ws,
            &json!({"project_id":pid,"milestone_id":m["id"],"revision":listed[0]["revision"]}),
        )
        .unwrap();
        assert_eq!(list(&ws, &json!({"project_id":pid})).unwrap(), json!([]));
    }
    #[test]
    fn corrupt_object_refuses_before_any_document_is_changed() {
        let (_d, ws, pid, ids) = fixture();
        let m = create(&ws, &capture(&ws, &pid)).unwrap();
        let root = ws.project(&pid).unwrap();
        atomic(
            &safe(
                &root,
                &format!(
                    ".novel/objects/{}",
                    m["documents"][1]["content_hash"].as_str().unwrap()
                ),
            )
            .unwrap(),
            b"damaged",
        )
        .unwrap();
        let mut p = capture(&ws, &pid);
        p["milestone_id"] = m["id"].clone();
        p["preflight_revision"] =
            crate::milestone_context::preflight(&ws, &p).unwrap()["revision"].clone();
        assert!(restore(&ws, &p).unwrap_err().starts_with("HASH"));
        assert_eq!(
            ws.read(&json!({"project_id":pid,"node_id":ids[0]}))
                .unwrap()["content"],
            "一𠮷\r\n"
        );
    }
    #[test]
    fn restart_rolls_forward_partial_journal_but_never_overwrites_divergence() {
        let (_d, ws, pid, ids) = fixture();
        let root = ws.project(&pid).unwrap();
        let sbytes = fs::read(root.join(".novel/structure.json")).unwrap();
        let sh = object(&root, &sbytes).unwrap();
        let mut changes = Vec::new();
        for nid in &ids {
            let d = ws.read(&json!({"project_id":pid,"node_id":nid})).unwrap();
            let after = object(&root, "復元😀".as_bytes()).unwrap();
            object(&root, d["content"].as_str().unwrap().as_bytes()).unwrap();
            changes.push(json!({"path":d["node"]["path"],"before":d["revision"],"after":after}));
        }
        let j = json!({"schema_version":1,"operation_id":id(),"milestone_id":id(),"before_structure":sh,"after_structure":sh,"changes":changes,"created_at":timestamp(),"progress_timezone":"Asia/Tokyo"});
        write_json(&root.join(".novel/restore-pending.json"), &j).unwrap();
        atomic(
            &safe(&root, j["changes"][0]["path"].as_str().unwrap()).unwrap(),
            "復元😀".as_bytes(),
        )
        .unwrap();
        atomic(
            &safe(&root, j["changes"][1]["path"].as_str().unwrap()).unwrap(),
            "外部変更".as_bytes(),
        )
        .unwrap();
        assert!(recover(&ws, &json!({"project_id":pid}))
            .unwrap_err()
            .starts_with("RECOVERY_CONFLICT"));
        assert_eq!(
            ws.read(&json!({"project_id":pid,"node_id":ids[1]}))
                .unwrap()["content"],
            "外部変更"
        );
        atomic(
            &safe(&root, j["changes"][1]["path"].as_str().unwrap()).unwrap(),
            "二𠮷\r\n".as_bytes(),
        )
        .unwrap();
        let fresh = Workspace::new(&ws.root).unwrap();
        recover(&fresh, &json!({"project_id":pid})).unwrap();
        assert_eq!(
            fresh
                .read(&json!({"project_id":pid,"node_id":ids[1]}))
                .unwrap()["content"],
            "復元😀"
        );
    }
}
