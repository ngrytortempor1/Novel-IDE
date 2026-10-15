//! Author-reviewed deletion with dependency transfer and a durable roll-forward
//! record. Manuscript files of removed nodes remain available for recovery.
use crate::{
    milestones,
    model::{removal_ids, validate_structure, Workspace},
    references,
    storage::*,
    writing_store as store,
};
use serde_json::{json, Value};
use std::{
    collections::{BTreeMap, HashMap, HashSet},
    fs,
    path::Path,
};

const PENDING: &str = ".novel/node-delete-pending.json";
const MAX_SCANNED: usize = 128 * 1024 * 1024;
const GROUPS: [&str; 8] = [
    "events",
    "relationships",
    "foreshadows",
    "sources",
    "summaries",
    "cards",
    "scene_cards",
    "knowledge",
];
const FIELDS: [&str; 9] = [
    "node_id",
    "from",
    "to",
    "setup_id",
    "payoff_id",
    "character_id",
    "pov_id",
    "place_id",
    "world_id",
];
const SIDECARS: [&str; 4] = [
    ".novel/research.json",
    ".novel/writing/annotations.json",
    ".novel/writing/metadata.json",
    ".novel/writing/aliases.json",
];

struct Scan {
    structure: Value,
    research: Value,
    annotations: Value,
    metadata: Value,
    aliases: Value,
    removed: Vec<String>,
    dependencies: Vec<Value>,
    sources: BTreeMap<String, String>,
    sidecar_revisions: BTreeMap<String, Option<String>>,
    revision: String,
}
fn push_dependency(rows: &mut Vec<Value>, row: Value) -> Result<()> {
    if rows.len() >= 10000 {
        return Err(error(
            "LIMIT",
            "依存が1万件を超えるため削除を保留しました。先に参照を整理してください",
        ));
    }
    rows.push(row);
    Ok(())
}
fn scan(ws: &Workspace, pid: &str, nid: &str) -> Result<Scan> {
    let root = ws.project(pid)?;
    let structure = ws.structure(pid)?;
    let nodes = structure["nodes"].as_array().ok_or("SCHEMA: nodes")?;
    if nodes.len() > 10000 {
        return Err(error(
            "LIMIT",
            "削除点検の文書件数上限です。構造を変更せず停止しました",
        ));
    }
    if !nodes.iter().any(|n| n["id"] == nid) {
        return Err(error("NOT_FOUND", "削除する項目がありません"));
    }
    let removed = removal_ids(nodes, nid);
    let removed_set: HashSet<_> = removed.iter().map(String::as_str).collect();
    let research = crate::research::get(ws, pid)?;
    let annotations = crate::annotations::list(ws, &json!({"project_id":pid}))?;
    let metadata = crate::metadata::get(ws, &json!({"project_id":pid}))?;
    let aliases = references::aliases_get(ws, &json!({"project_id":pid}))?;
    let mut sources = BTreeMap::new();
    let mut dependencies = vec![];
    let mut bytes = 0usize;
    for n in nodes {
        let path = n["path"].as_str().ok_or("SCHEMA: path")?;
        let doc = read_document(&root, path)?;
        let text = doc["content"].as_str().ok_or("SCHEMA: content")?;
        bytes = bytes.saturating_add(text.len());
        if bytes > MAX_SCANNED {
            return Err(error(
                "LIMIT",
                "削除点検は作品の本文合計128 MiBまでです。構造を変更せず停止しました",
            ));
        }
        sources.insert(
            path.to_owned(),
            doc["revision"]
                .as_str()
                .ok_or("SCHEMA: revision")?
                .to_owned(),
        );
        if removed_set.contains(n["id"].as_str().unwrap_or("")) {
            continue;
        }
        let edges: Vec<_> = references::edges(text)?
            .into_iter()
            .filter(|edge| removed_set.contains(edge.target.as_str()))
            .collect();
        if dependencies.len().saturating_add(edges.len()) > 10000 {
            return Err(error("LIMIT", "依存が1万件を超えるため削除を保留しました"));
        }
        let boundaries: std::collections::BTreeSet<_> = edges
            .iter()
            .flat_map(|edge| [edge.start, edge.end])
            .collect();
        let mut locations = HashMap::new();
        let mut byte = 0;
        let mut codepoint = 0;
        for boundary in boundaries {
            codepoint += text[byte..boundary].chars().count();
            locations.insert(boundary, codepoint);
            byte = boundary;
        }
        for e in edges {
            push_dependency(
                &mut dependencies,
                json!({"kind":"link","source_id":n["id"],"title":n["title"],"target_id":e.target,
                    "revision":doc["revision"],"start":locations[&e.start],"end":locations[&e.end],"range_unit":"codepoint"}),
            )?;
        }
    }
    for group in GROUPS {
        for (index, row) in research[group]
            .as_array()
            .ok_or("SCHEMA: research list")?
            .iter()
            .enumerate()
        {
            for field in FIELDS {
                if let Some(target) = row[field].as_str().filter(|id| removed_set.contains(*id)) {
                    push_dependency(
                        &mut dependencies,
                        json!({"kind":group,"index":index,"record_id":row["id"],"field":field,"target_id":target,"source_id":row["node_id"],
                        "title":row["title"].as_str().or_else(||row["text"].as_str()).unwrap_or("").chars().take(160).collect::<String>()}),
                    )?;
                }
            }
        }
    }
    for a in annotations["data"]["items"]
        .as_array()
        .ok_or("SCHEMA: annotations")?
    {
        if removed_set.contains(a["node_id"].as_str().unwrap_or("")) {
            push_dependency(
                &mut dependencies,
                json!({"kind":"annotation","record_id":a["id"],"target_id":a["node_id"],"title":a["note"].as_str().unwrap_or("").chars().take(160).collect::<String>(),
                    "quote":a["exact"].as_str().unwrap_or("").chars().take(160).collect::<String>(),"field":"node_id"}),
            )?;
        }
    }
    if dependencies.len() > 10000 {
        return Err(error(
            "LIMIT",
            "依存が1万件を超えるため削除を保留しました。先に参照を整理してください",
        ));
    }
    let mut sidecar_revisions = BTreeMap::new();
    for path in SIDECARS {
        let file = safe(&root, path)?;
        sidecar_revisions.insert(
            path.to_owned(),
            if file.exists() {
                Some(hash(&store::bounded_bytes(&file, 5_000_000)?))
            } else {
                None
            },
        );
    }
    let revision=hash(&serde_json::to_vec(&json!({"structure":structure["_revision"],"research":research["_revision"],
        "annotations":annotations["revision"],"metadata":metadata["revision"],"aliases":aliases["revision"],"sources":sources,"sidecars":sidecar_revisions,"node_id":nid})).map_err(|e|e.to_string())?);
    Ok(Scan {
        structure,
        research,
        annotations,
        metadata,
        aliases,
        removed,
        dependencies,
        sources,
        sidecar_revisions,
        revision,
    })
}
fn replacement_map(p: &Value, s: &Scan) -> Result<HashMap<String, String>> {
    let empty = serde_json::Map::new();
    let supplied = match p.get("replacements") {
        Some(v) => v.as_object().ok_or("SCHEMA: replacements")?,
        None => &empty,
    };
    if supplied.len() > 10000 {
        return Err(error("LIMIT", "代替先の件数"));
    }
    let nodes: HashMap<_, _> = s.structure["nodes"]
        .as_array()
        .ok_or("SCHEMA: nodes")?
        .iter()
        .filter_map(|n| Some((n["id"].as_str()?, n)))
        .collect();
    let removed: HashSet<_> = s.removed.iter().map(String::as_str).collect();
    let targets: HashSet<_> = s
        .dependencies
        .iter()
        .filter_map(|d| d["target_id"].as_str())
        .collect();
    let mut out = HashMap::new();
    for (old, new) in supplied {
        store::uuid(old)?;
        let new = new.as_str().ok_or("SCHEMA: replacement")?;
        store::uuid(new)?;
        let from = nodes.get(old.as_str()).ok_or("NOT_FOUND: 元の項目")?;
        let to = nodes.get(new).ok_or("NOT_FOUND: 代替の項目")?;
        if !targets.contains(old.as_str()) || removed.contains(new) || from["kind"] != to["kind"] {
            return Err(error(
                "PERMISSION",
                "代替先は削除範囲外の同じ種類の項目から選んでください",
            ));
        }
        out.insert(old.clone(), new.to_owned());
    }
    Ok(out)
}
pub struct Prepared {
    pub structure: Value,
    pub documents: Vec<(String, String, Vec<u8>)>,
    pub sidecars: Vec<(String, Option<String>, Vec<u8>)>,
    pub review: Value,
}
fn prepare(ws: &Workspace, pid: &str, s: &Scan, map: &HashMap<String, String>) -> Result<Prepared> {
    let root = ws.project(pid)?;
    let removed: HashSet<_> = s.removed.iter().map(String::as_str).collect();
    let mut structure = s.structure.clone();
    structure.as_object_mut().unwrap().remove("_revision");
    structure["nodes"]
        .as_array_mut()
        .unwrap()
        .retain(|n| !removed.contains(n["id"].as_str().unwrap_or("")));
    validate_structure(&structure)?;
    let mut documents = vec![];
    let mut affected = HashSet::new();
    let mut total = 0usize;
    for node in structure["nodes"].as_array().unwrap() {
        let path = node["path"].as_str().ok_or("SCHEMA: path")?;
        let doc = read_document(&root, path)?;
        if s.sources.get(path).map(String::as_str) != doc["revision"].as_str() {
            return Err(error("CONFLICT", "リンク点検後に本文が変更されました"));
        }
        let old = doc["content"].as_str().unwrap();
        let next = references::replace_targets(old, map)?;
        if next != old {
            total = total.saturating_add(next.len());
            if total > 32 * 1024 * 1024 || documents.len() >= 512 {
                return Err(error(
                    "LIMIT",
                    "一度に移し替える本文が多すぎます。先に参照を整理してください",
                ));
            }
            documents.push((
                path.to_owned(),
                doc["revision"].as_str().unwrap().to_owned(),
                next.into_bytes(),
            ));
            affected.insert(node["id"].as_str().unwrap().to_owned());
        }
    }
    let mut research = s.research.clone();
    research.as_object_mut().unwrap().remove("_revision");
    for group in GROUPS {
        for row in research[group].as_array_mut().unwrap() {
            let mut changed = false;
            for field in FIELDS {
                if let Some(target) = row[field].as_str().and_then(|id| map.get(id)).cloned() {
                    if group == "sources" && row.get("selector_json").is_some() {
                        return Err(error("SOURCE_REVIEW","取得資料の出典文書は自動移動できません。先に資料の関連付けを整理してください"));
                    }
                    row[field] = json!(target);
                    changed = true;
                }
            }
            if changed && matches!(group, "knowledge" | "summaries") {
                row["review_status"] = json!("needs_review");
            }
        }
    }
    let mut scene_ids = HashSet::new();
    for row in research["scene_cards"].as_array().unwrap() {
        if !scene_ids.insert(row["node_id"].as_str().unwrap_or("")) {
            return Err(error(
                "MERGE_REVIEW",
                "代替場面に場面カードが既にあります。ボードで内容を統合してから再点検してください",
            ));
        }
    }
    let mut annotations = s.annotations["data"].clone();
    for a in annotations["items"].as_array_mut().unwrap() {
        if let Some(target) = a["node_id"].as_str().and_then(|id| map.get(id)).cloned() {
            a["node_id"] = json!(target);
            a["status"] = json!("needs_review");
        } else if affected.contains(a["node_id"].as_str().unwrap_or("")) {
            a["status"] = json!("needs_review");
        }
    }
    let mut metadata = s.metadata["data"].clone();
    if let Some(values) = metadata["values"].as_object_mut() {
        values.retain(|nid, _| !removed.contains(nid.as_str()));
    }
    let mut aliases = s.aliases["data"].clone();
    aliases["items"]
        .as_array_mut()
        .ok_or("SCHEMA: aliases")?
        .retain(|a| !removed.contains(a["node_id"].as_str().unwrap_or("")));
    let mut sidecars = vec![];
    for (path, value, previous) in [
        (SIDECARS[0], research, &s.research),
        (SIDECARS[1], annotations, &s.annotations["data"]),
        (SIDECARS[2], metadata, &s.metadata["data"]),
        (SIDECARS[3], aliases, &s.aliases["data"]),
    ] {
        let mut previous = previous.clone();
        if let Some(obj) = previous.as_object_mut() {
            obj.remove("_revision");
        }
        if value == previous {
            continue;
        }
        let file = safe(&root, path)?;
        let before = if file.exists() {
            Some(hash(&store::bounded_bytes(&file, 5_000_000)?))
        } else {
            None
        };
        let bytes = serde_json::to_vec_pretty(&value).map_err(|e| e.to_string())?;
        if bytes.len()
            > if path == SIDECARS[0] {
                5_000_000
            } else {
                store::STORE_LIMIT
            }
        {
            return Err(error("LIMIT", "依存情報の保存容量上限"));
        }
        sidecars.push((path.to_owned(), before, bytes));
    }
    affected.extend(map.values().cloned());
    let mut scope: Vec<_> = affected.into_iter().collect();
    scope.sort();
    let review = if scope.is_empty() {
        Value::Null
    } else {
        let mut data = crate::writing_tasks::prepare_plan(
            ws,
            &json!({"project_id":pid,"task_id":id(),"goal":"場面削除後の依存・引用・開示の点検","scope":scope,
            "steps":["代替した場面の役割とリンクを確認する","移した注釈の引用位置と知識の出典を確認する","伏線・開示順と保留理由を記録する"]}),
        )?;
        for (path, _, bytes) in &documents {
            if let Some(node) = structure["nodes"]
                .as_array()
                .unwrap()
                .iter()
                .find(|n| n["path"] == path.as_str())
            {
                data["source_revisions"][node["id"].as_str().unwrap()] = json!(hash(bytes));
            }
        }
        data
    };
    Ok(Prepared {
        structure,
        documents,
        sidecars,
        review,
    })
}

pub fn preview(ws: &Workspace, p: &Value) -> Result<Value> {
    let pid = text(p, "project_id")?;
    recover(ws, &pid)?;
    milestones::recover(ws, &json!({"project_id":pid}))?;
    let s = scan(ws, &pid, &text(p, "node_id")?)?;
    let map = replacement_map(p, &s)?;
    let missing: HashSet<_> = s
        .dependencies
        .iter()
        .filter_map(|d| d["target_id"].as_str())
        .filter(|id| !map.contains_key(*id))
        .collect();
    let prepared = if missing.is_empty() {
        Some(prepare(ws, &pid, &s, &map)?)
    } else {
        None
    };
    let offset = p["offset"].as_u64().unwrap_or(0) as usize;
    if offset > 0 && p["scan_revision"].as_str() != Some(&s.revision) {
        return Err(error("STALE", "続きの点検には最初の点検版が必要です"));
    }
    let target_ids: HashSet<_> = s
        .dependencies
        .iter()
        .filter_map(|d| d["target_id"].as_str())
        .collect();
    let removed_ids: HashSet<_> = s.removed.iter().map(String::as_str).collect();
    let targets: Vec<_>=s.structure["nodes"].as_array().unwrap().iter().filter(|n|target_ids.contains(n["id"].as_str().unwrap_or("")))
        .map(|n|json!({"id":n["id"],"title":n["title"],"kind":n["kind"],"missing":missing.contains(n["id"].as_str().unwrap_or(""))})).collect();
    let removed: Vec<_> = s.structure["nodes"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|n| removed_ids.contains(n["id"].as_str().unwrap_or("")))
        .map(|n| json!({"id":n["id"],"title":n["title"],"kind":n["kind"]}))
        .collect();
    let plan_revision = hash(
        &serde_json::to_vec(&json!({"revision":s.revision,"replacements":p["replacements"]}))
            .map_err(|e| e.to_string())?,
    );
    if let Some(expected) = p["scan_revision"].as_str() {
        if expected != s.revision {
            return Err(error(
                "STALE",
                "依存情報が変わりました。最初から再点検してください",
            ));
        }
    }
    let changed: Vec<_>=prepared.as_ref().map(|plan|plan.documents.iter().map(|(path,before,after)|json!({"path":path,"before":before,"after":hash(after)})).collect()).unwrap_or_default();
    Ok(
        json!({"revision":s.revision,"plan_revision":plan_revision,"ready":missing.is_empty(),"removed":removed,"targets":targets,
        "dependencies":s.dependencies.iter().skip(offset).take(50).collect::<Vec<_>>(),"total_dependencies":s.dependencies.len(),
        "offset":offset,"next_offset":if offset.saturating_add(50)<s.dependencies.len(){Some(offset+50)}else{None},"changed_documents":changed,
        "review_scope":prepared.as_ref().map(|plan|&plan.review["scope"])}),
    )
}

pub fn document_preview(ws: &Workspace, p: &Value) -> Result<Value> {
    let pid = text(p, "project_id")?;
    let s = scan(ws, &pid, &text(p, "node_id")?)?;
    if p["scan_revision"].as_str() != Some(&s.revision) {
        return Err(error(
            "STALE",
            "点検後に原稿や関連情報が変わりました。再点検してください",
        ));
    }
    let map = replacement_map(p, &s)?;
    if s.dependencies
        .iter()
        .any(|d| !map.contains_key(d["target_id"].as_str().unwrap_or("")))
    {
        return Err(error("DEPENDENCIES", "代替先をすべて指定してください"));
    }
    let plan = prepare(ws, &pid, &s, &map)?;
    let selected = text(p, "preview_node_id")?;
    let node = s.structure["nodes"]
        .as_array()
        .unwrap()
        .iter()
        .find(|n| n["id"] == selected)
        .ok_or("NOT_FOUND: 文書")?;
    let path = node["path"].as_str().ok_or("SCHEMA: path")?;
    let change = plan
        .documents
        .iter()
        .find(|(target, _, _)| target == path)
        .ok_or("NOT_FOUND: この文書の変更はありません")?;
    let before = read_document(&ws.project(&pid)?, path)?;
    let offset = p["offset"].as_u64().unwrap_or(0) as usize;
    let limit = p["limit"].as_u64().unwrap_or(4000) as usize;
    if limit == 0 || limit > 4096 {
        return Err(error("LIMIT", "比較する本文の文字数"));
    }
    let after = std::str::from_utf8(&change.2).map_err(|_| error("SCHEMA", "原稿の文字コード"))?;
    let original = before["content"].as_str().unwrap();
    Ok(
        json!({"node_id":selected,"title":node["title"],"before":original.chars().skip(offset).take(limit).collect::<String>(),
        "after":after.chars().skip(offset).take(limit).collect::<String>(),"offset":offset,"total":original.chars().count().max(after.chars().count())}),
    )
}

fn receipt_path(root: &Path, operation: &str) -> Result<std::path::PathBuf> {
    store::uuid(operation)?;
    safe(
        root,
        &format!(".novel/node-delete-receipts/{operation}.json"),
    )
}
pub fn delete(ws: &Workspace, p: &Value) -> Result<Value> {
    let pid = text(p, "project_id")?;
    recover(ws, &pid)?;
    milestones::recover(ws, &json!({"project_id":pid}))?;
    let root = ws.project(&pid)?;
    let operation = match p.get("operation_id") {
        Some(v) => v.as_str().ok_or("SCHEMA: operation_id")?.to_owned(),
        None => id(),
    };
    store::uuid(&operation)?;
    let digest=hash(&serde_json::to_vec(&json!({"node_id":p["node_id"],"plan_revision":p["plan_revision"],"replacements":p["replacements"]})).map_err(|e|e.to_string())?);
    let receipt = receipt_path(&root, &operation)?;
    if receipt.exists() {
        let j = store::bounded_json(&receipt, store::STORE_LIMIT)?;
        validate_journal(&root, &j)?;
        if j["request_digest"] != digest || j["operation_id"] != operation || j["project_id"] != pid
        {
            return Err(error("CONFLICT", "削除の操作IDが別の変更に使われています"));
        }
        return Ok(
            json!({"removed":j["removed"],"files_retained":true,"replayed":true,"operation_id":operation,"review_task_id":j["review_task"]["id"]}),
        );
    }
    let s = scan(ws, &pid, &text(p, "node_id")?)?;
    let map = replacement_map(p, &s)?;
    if s.dependencies
        .iter()
        .any(|d| !map.contains_key(d["target_id"].as_str().unwrap_or("")))
    {
        return Err(error(
            "DEPENDENCIES",
            "削除する項目を参照する記録があります。依存点検で代替先を指定してください",
        ));
    }
    let plan_revision = hash(
        &serde_json::to_vec(&json!({"revision":s.revision,"replacements":p["replacements"]}))
            .map_err(|e| e.to_string())?,
    );
    // Legacy callers can remove an independent node; dependencies always require
    // the exact plan that was displayed and explicitly approved by the author.
    if (p.get("plan_revision").is_some() || !s.dependencies.is_empty())
        && p["plan_revision"].as_str() != Some(&plan_revision)
    {
        return Err(error(
            "PREFLIGHT",
            "削除と代替の変更内容を再確認してください",
        ));
    }
    let plan = prepare(ws, &pid, &s, &map)?;
    let mut usage = milestones::object_usage(&root)?;
    let before_structure = milestones::reserve_object(
        &root,
        &store::bounded_bytes(&safe(&root, ".novel/structure.json")?, 20_000_000)?,
        &mut usage,
    )?;
    let after_structure = milestones::reserve_object(
        &root,
        &serde_json::to_vec_pretty(&plan.structure).map_err(|e| e.to_string())?,
        &mut usage,
    )?;
    let mut changes = vec![];
    for (path, before, bytes) in plan.documents {
        let actual = store::bounded_bytes(&safe(&root, &path)?, 20_000_000)?;
        if milestones::reserve_object(&root, &actual, &mut usage)? != before {
            return Err(error("CONFLICT", "点検後に原稿が変更されました"));
        }
        let after = milestones::reserve_object(&root, &bytes, &mut usage)?;
        changes.push(json!({"path":path,"before":before,"after":after}));
    }
    let mut sidecars = vec![];
    for (path, before, bytes) in plan.sidecars {
        if let Some(ref revision) = before {
            let actual = store::bounded_bytes(&safe(&root, &path)?, 5_000_000)?;
            if milestones::reserve_object(&root, &actual, &mut usage)? != *revision {
                return Err(error("CONFLICT", "点検後に関連情報が変更されました"));
            }
        }
        let after = milestones::reserve_object(&root, &bytes, &mut usage)?;
        sidecars.push(json!({"path":path,"before":before,"after":after}));
    }
    if scan(ws, &pid, &text(p, "node_id")?)?.revision != s.revision {
        return Err(error(
            "CONFLICT",
            "削除の準備中に原稿や依存情報が変更されました",
        ));
    }
    let goals = crate::writing_progress::goals_get(ws, &json!({"project_id":pid}))?;
    let journal = json!({"schema_version":1,"kind":"node_delete","project_id":pid,"operation_id":operation,"request_digest":digest,
        "before_structure":before_structure,"after_structure":after_structure,"changes":changes,"sidecars":sidecars,"source_revisions":s.sources,"sidecar_revisions":s.sidecar_revisions,
        "node_id":p["node_id"],"removed":s.removed,"replacements":map,"review_task":plan.review,"created_at":timestamp(),"progress_timezone":goals["data"]["timezone"]});
    if serde_json::to_vec_pretty(&journal)
        .map_err(|e| e.to_string())?
        .len()
        > store::STORE_LIMIT
    {
        return Err(error(
            "LIMIT",
            "削除の復旧記録が大きすぎます。先に依存を整理してください",
        ));
    }
    let dir = safe(&root, ".novel/node-delete-receipts")?;
    if dir.is_dir()
        && fs::read_dir(dir)
            .map_err(|e| e.to_string())?
            .take(1024)
            .count()
            >= 1024
    {
        return Err(error("LIMIT", "削除の復旧記録の件数上限です"));
    }
    validate_journal(&root, &journal)?;
    if safe(&root, PENDING)?.exists() {
        return Err(error(
            "CONFLICT",
            "別の削除処理が始まりました。先にその復旧を確認してください",
        ));
    }
    write_json(&safe(&root, PENDING)?, &journal)?;
    recover(ws, &pid)?;
    Ok(
        json!({"removed":journal["removed"],"files_retained":true,"operation_id":operation,"review_task_id":journal["review_task"]["id"],"changed_documents":journal["changes"]}),
    )
}

fn validate_journal(root: &Path, j: &Value) -> Result<()> {
    if j["schema_version"] != 1 || j["kind"] != "node_delete" {
        return Err(error(
            "VERSION",
            "未対応の削除復旧記録です。元のファイルを保持します",
        ));
    }
    store::uuid(store::string(j, "operation_id", 36)?)?;
    store::uuid(store::string(j, "project_id", 36)?)?;
    store::revision(j, "request_digest")?;
    store::revision(j, "before_structure")?;
    store::revision(j, "after_structure")?;
    let mut paths = HashSet::new();
    let before: Value = serde_json::from_slice(&milestones::object_read(
        root,
        j["before_structure"].as_str().unwrap(),
    )?)
    .map_err(|_| error("SCHEMA", "削除前の構成"))?;
    let after: Value = serde_json::from_slice(&milestones::object_read(
        root,
        j["after_structure"].as_str().unwrap(),
    )?)
    .map_err(|_| error("SCHEMA", "削除後の構成"))?;
    validate_structure(&before)?;
    validate_structure(&after)?;
    let node_id = store::string(j, "node_id", 36)?;
    store::uuid(node_id)?;
    if !before["nodes"]
        .as_array()
        .unwrap()
        .iter()
        .any(|node| node["id"] == node_id)
    {
        return Err(error("SCHEMA", "削除する項目が元の構成にありません"));
    }
    let expected_removed = removal_ids(before["nodes"].as_array().unwrap(), node_id);
    if j["removed"] != json!(expected_removed) {
        return Err(error("SCHEMA", "削除する階層の記録が一致しません"));
    }
    let removed_ids: HashSet<_> = expected_removed.iter().map(String::as_str).collect();
    let mut expected_structure = before.clone();
    expected_structure
        .as_object_mut()
        .unwrap()
        .remove("_revision");
    expected_structure["nodes"]
        .as_array_mut()
        .unwrap()
        .retain(|node| !removed_ids.contains(node["id"].as_str().unwrap_or("")));
    if after != expected_structure {
        return Err(error("SCHEMA", "削除以外の構成変更が混在しています"));
    }
    let after_paths: HashSet<_> = after["nodes"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|node| node["path"].as_str())
        .collect();
    for n in before["nodes"].as_array().unwrap() {
        let path = n["path"].as_str().unwrap();
        safe(root, path)?;
        if !path.ends_with(".md") || path.starts_with(".novel/") {
            return Err(error("PATH", "文書の保存先が不正です"));
        }
        paths.insert(path);
    }
    let changes = j["changes"].as_array().ok_or("SCHEMA: changes")?;
    if changes.len() > 512 {
        return Err(error("LIMIT", "削除時の本文変更件数"));
    }
    let mut unique = HashSet::new();
    for c in changes {
        let path = store::string(c, "path", 4096)?;
        if !paths.contains(path) || !after_paths.contains(path) || !unique.insert(path) {
            return Err(error("PATH", "本文変更の保存先が不正です"));
        }
        store::revision(c, "before")?;
        store::revision(c, "after")?;
    }
    let sidecars = j["sidecars"].as_array().ok_or("SCHEMA: sidecars")?;
    if sidecars.len() > 4 {
        return Err(error("LIMIT", "依存情報の保存件数"));
    }
    for c in sidecars {
        let path = store::string(c, "path", 4096)?;
        if !SIDECARS.contains(&path) || !unique.insert(path) {
            return Err(error("PATH", "依存情報の保存先が不正です"));
        }
        if !c["before"].is_null() {
            store::revision(c, "before")?;
        }
        store::revision(c, "after")?;
    }
    let sources = j["source_revisions"].as_object().ok_or("SCHEMA: sources")?;
    if sources.len() != paths.len() {
        return Err(error("SCHEMA", "点検した原稿の記録が不足しています"));
    }
    for (path, revision) in sources {
        if !paths.contains(path.as_str()) {
            return Err(error("PATH", "点検対象の保存先が不正です"));
        }
        store::revision(&json!({"revision":revision}), "revision")?;
    }
    let inputs = j["sidecar_revisions"]
        .as_object()
        .ok_or("SCHEMA: sidecar inputs")?;
    if inputs.len() != SIDECARS.len() || SIDECARS.iter().any(|path| !inputs.contains_key(*path)) {
        return Err(error("SCHEMA", "関連情報の点検版が不足しています"));
    }
    for revision in inputs.values() {
        if !revision.is_null() {
            store::revision(&json!({"revision":revision}), "revision")?;
        }
    }
    let removed = j["removed"].as_array().ok_or("SCHEMA: removed")?;
    for id in removed {
        store::uuid(id.as_str().ok_or("SCHEMA: removed id")?)?;
    }
    if !j["review_task"].is_null() {
        let review = &j["review_task"];
        store::uuid(store::string(review, "id", 36)?)?;
        if review["schema_version"] != 1
            || review["project_id"] != j["project_id"]
            || !review["scope"].is_array()
            || !review["steps"].is_array()
        {
            return Err(error("SCHEMA", "削除後の点検作業"));
        }
        let scope = review["scope"].as_array().unwrap();
        let ids: HashSet<_> = scope.iter().filter_map(Value::as_str).collect();
        if scope.is_empty()
            || scope.len() > 10000
            || ids.len() != scope.len()
            || review["scope_fingerprint"] != crate::writing_tasks::fingerprint(scope)?
            || review["state"] != "pending"
            || review["budget"] != json!({"turns":0,"tools":0,"wall_ms":0})
        {
            return Err(error("SCHEMA", "点検作業の対象・開始状態が不正です"));
        }
        let nodes: HashMap<_, _> = after["nodes"]
            .as_array()
            .unwrap()
            .iter()
            .filter_map(|node| Some((node["id"].as_str()?, node)))
            .collect();
        let revisions = review["source_revisions"]
            .as_object()
            .ok_or("SCHEMA: review sources")?;
        if revisions.len() != ids.len() {
            return Err(error("SCHEMA", "点検作業の出典版が不足しています"));
        }
        for id in ids {
            let node = nodes
                .get(id)
                .ok_or("SCHEMA: 点検作業の文書が削除対象です")?;
            let path = node["path"].as_str().unwrap();
            let expected = changes
                .iter()
                .find(|change| change["path"] == path)
                .map(|change| &change["after"])
                .unwrap_or(&sources[path]);
            if revisions.get(id) != Some(expected) {
                return Err(error("SCHEMA", "点検作業の出典版が一致しません"));
            }
        }
        let steps = review["steps"].as_array().unwrap();
        if steps.is_empty() || steps.len() > 32 {
            return Err(error("SCHEMA", "点検作業の手順件数"));
        }
        let mut step_ids = HashSet::new();
        for step in steps {
            let id = store::string(step, "id", 36)?;
            store::uuid(id)?;
            store::string(step, "title", 512)?;
            if step["state"] != "pending" || !step_ids.insert(id) {
                return Err(error("SCHEMA", "点検作業の手順が不正です"));
            }
        }
    }
    Ok(())
}

pub fn pending(ws: &Workspace, pid: &str) -> Result<bool> {
    Ok(safe(&ws.project(pid)?, PENDING)?.exists())
}
pub fn recover(ws: &Workspace, pid: &str) -> Result<Value> {
    let root = ws.project(pid)?;
    let pending = safe(&root, PENDING)?;
    if !pending.exists() {
        return Ok(json!({"pending":false}));
    }
    let j = store::bounded_json(&pending, store::STORE_LIMIT)?;
    validate_journal(&root, &j)?;
    if j["project_id"] != pid {
        return Err(error("SCHEMA", "削除記録の作品が一致しません"));
    }
    let completed = receipt_path(&root, j["operation_id"].as_str().unwrap())?;
    if completed.exists() && store::bounded_json(&completed, store::STORE_LIMIT)? != j {
        return Err(error(
            "RECOVERY_CONFLICT",
            "削除の完了記録が別の処理と競合しています",
        ));
    }
    let structure_path = safe(&root, ".novel/structure.json")?;
    let current = hash(&store::bounded_bytes(&structure_path, 20_000_000)?);
    if Some(current.as_str()) != j["before_structure"].as_str()
        && Some(current.as_str()) != j["after_structure"].as_str()
    {
        return Err(error(
            "RECOVERY_CONFLICT",
            "構成が削除の途中に変更されました。復旧記録を保持します",
        ));
    }
    let changes = j["changes"].as_array().unwrap();
    let sidecars = j["sidecars"].as_array().unwrap();
    for (path, expected) in j["sidecar_revisions"].as_object().unwrap() {
        let file = safe(&root, path)?;
        let current = if file.exists() {
            Some(hash(&store::bounded_bytes(&file, 5_000_000)?))
        } else {
            None
        };
        let after = sidecars
            .iter()
            .find(|change| change["path"] == path.as_str())
            .and_then(|change| change["after"].as_str());
        if current.as_deref() != expected.as_str()
            && (after.is_none() || current.as_deref() != after)
        {
            return Err(error(
                "RECOVERY_CONFLICT",
                "点検した関連情報が削除の途中に変更されました。復旧記録を保持します",
            ));
        }
    }
    for (path, expected) in j["source_revisions"].as_object().unwrap() {
        let current = hash(&store::bounded_bytes(&safe(&root, path)?, 20_000_000)?);
        let after = changes
            .iter()
            .find(|c| c["path"] == path.as_str())
            .and_then(|c| c["after"].as_str());
        if Some(current.as_str()) != expected.as_str() && Some(current.as_str()) != after {
            return Err(error(
                "RECOVERY_CONFLICT",
                "点検した原稿が削除の途中に変更されました。復旧記録を保持します",
            ));
        }
    }
    for c in changes.iter().chain(sidecars) {
        let path = safe(&root, c["path"].as_str().unwrap())?;
        let current = if path.exists() {
            Some(hash(&store::bounded_bytes(&path, 20_000_000)?))
        } else {
            None
        };
        if current.as_deref() != c["before"].as_str() && current.as_deref() != c["after"].as_str() {
            return Err(error(
                "RECOVERY_CONFLICT",
                "関連情報が削除の途中に変更されました。復旧記録を保持します",
            ));
        }
        milestones::object_read(&root, c["after"].as_str().unwrap())?;
        if let Some(hash) = c["before"].as_str() {
            milestones::object_read(&root, hash)?;
        }
    }
    let review = &j["review_task"];
    let review_path = if review.is_null() {
        None
    } else {
        let path = safe(
            &root,
            &format!(
                ".novel/writing/tasks/{}.json",
                review["id"].as_str().unwrap()
            ),
        )?;
        if path.exists() && store::bounded_json(&path, store::STORE_LIMIT)? != *review {
            return Err(error(
                "RECOVERY_CONFLICT",
                "削除後の点検作業が変更されています",
            ));
        }
        Some(path)
    };
    // Validate every source and every output object before the first write.
    for c in changes.iter().chain(sidecars) {
        atomic(
            &safe(&root, c["path"].as_str().unwrap())?,
            &milestones::object_read(&root, c["after"].as_str().unwrap())?,
        )?;
    }
    let after: Value = serde_json::from_slice(&milestones::object_read(
        &root,
        j["after_structure"].as_str().unwrap(),
    )?)
    .map_err(|_| error("SCHEMA", "削除後の構成"))?;
    ws.persist_structure(pid, &after)?;
    for c in changes {
        let before = String::from_utf8(milestones::object_read(
            &root,
            c["before"].as_str().unwrap(),
        )?)
        .map_err(|_| error("SCHEMA", "原稿の文字コード"))?;
        let after = String::from_utf8(milestones::object_read(
            &root,
            c["after"].as_str().unwrap(),
        )?)
        .map_err(|_| error("SCHEMA", "原稿の文字コード"))?;
        crate::writing_progress::restored(ws, pid, &j, c, &before, &after)?;
    }
    if let Some(path) = review_path {
        if !path.exists() {
            write_json(&path, review)?;
        }
    }
    write_json(
        &receipt_path(&root, j["operation_id"].as_str().unwrap())?,
        &j,
    )?;
    fs::remove_file(pending).map_err(|e| e.to_string())?;
    Ok(json!({"pending":false,"operation_id":j["operation_id"]}))
}

/// GC must keep both sides of an unfinished or completed deletion. A damaged
/// record stops collection before any content object is removed.
pub fn retained_objects(ws: &Workspace, pid: &str) -> Result<HashSet<String>> {
    let root = ws.project(pid)?;
    let mut records = vec![];
    let pending = safe(&root, PENDING)?;
    if pending.exists() {
        records.push(store::bounded_json(&pending, store::STORE_LIMIT)?);
    }
    let dir = safe(&root, ".novel/node-delete-receipts")?;
    let mut bytes = 0usize;
    if dir.is_dir() {
        for entry in fs::read_dir(&dir).map_err(|e| e.to_string())? {
            let entry = entry.map_err(|e| e.to_string())?;
            let name = entry.file_name().to_string_lossy().to_string();
            let operation = name.strip_suffix(".json").ok_or("SCHEMA: 削除復旧記録")?;
            store::uuid(operation)?;
            let data = store::bounded_bytes(&safe(&dir, &name)?, store::STORE_LIMIT)?;
            bytes = bytes.saturating_add(data.len());
            if records.len() >= 1025 || bytes > 32 * 1024 * 1024 {
                return Err(error("LIMIT", "削除記録の点検上限です。整理を保留しました"));
            }
            records.push(
                serde_json::from_slice(&data)
                    .map_err(|_| error("SCHEMA", "削除復旧記録が破損しています"))?,
            );
        }
    }
    let mut roots = HashSet::new();
    for j in records {
        validate_journal(&root, &j)?;
        if j["project_id"] != pid {
            return Err(error("SCHEMA", "削除記録の作品が一致しません"));
        }
        roots.insert(j["before_structure"].as_str().unwrap().to_owned());
        roots.insert(j["after_structure"].as_str().unwrap().to_owned());
        for c in j["changes"]
            .as_array()
            .unwrap()
            .iter()
            .chain(j["sidecars"].as_array().unwrap())
        {
            for key in ["before", "after"] {
                if let Some(hash) = c[key].as_str() {
                    roots.insert(hash.to_owned());
                }
            }
        }
    }
    Ok(roots)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn fixture() -> (tempfile::TempDir, Workspace, String, String, String, String) {
        let tmp = tempfile::tempdir().unwrap();
        let ws = Workspace::new(tmp.path()).unwrap();
        let pid = ws.create("依存削除の人工作品").unwrap()["id"]
            .as_str()
            .unwrap()
            .to_owned();
        let add = |title: &str, content: &str| {
            ws.add_node(&json!({"project_id":pid,"kind":"scene","title":title,"content":content}))
                .unwrap()["id"]
                .as_str()
                .unwrap()
                .to_owned()
        };
        let old = add("削除する場面", "𠮷と猫が会う。");
        let next = add("役割を引き継ぐ場面", "𠮷と猫が会う。");
        let source = add(
            "参照する場面",
            &format!("前𠮷 [場面](novel:{old})\r\n`[記号](novel:{old})`\r\n"),
        );
        let mut data = crate::research::get(&ws, &pid).unwrap();
        data["foreshadows"] =
            json!([{"id":id(),"title":"猫の予告","setup_id":old,"payoff_id":source}]);
        let revision =
            ws.read(&json!({"project_id":pid,"node_id":old})).unwrap()["revision"].clone();
        data["knowledge"] = json!([{"id":id(),"node_id":old,"kind":"reader","text":"猫と出会った","revision":revision}]);
        crate::research::set(
            &ws,
            &json!({"project_id":pid,"revision":data["_revision"],"data":data}),
        )
        .unwrap();
        crate::annotations::upsert(&ws,&json!({"project_id":pid,"revision":"","annotation":{
            "id":id(),"node_id":old,"body_revision":revision,"range_unit":"codepoint","start":0,"end":1,"exact":"𠮷","note":"引用の点検"}})).unwrap();
        (tmp, ws, pid, old, next, source)
    }
    fn approved(ws: &Workspace, pid: &str, old: &str, next: &str) -> Value {
        let mut p = json!({"project_id":pid,"node_id":old,"replacements":{old:next}});
        p["plan_revision"] = preview(ws, &p).unwrap()["plan_revision"].clone();
        p["operation_id"] = json!(id());
        p
    }
    #[test]
    fn native_delete_requires_approval_and_preserves_evidence_as_needing_review() {
        let (_tmp, ws, pid, old, next, source) = fixture();
        let p = json!({"project_id":pid,"node_id":old});
        let initial = preview(&ws, &p).unwrap();
        assert_eq!(initial["ready"], false);
        assert_eq!(initial["total_dependencies"], 4);
        let link = initial["dependencies"]
            .as_array()
            .unwrap()
            .iter()
            .find(|d| d["kind"] == "link")
            .unwrap();
        assert_eq!(link["start"], 3);
        assert_eq!(link["range_unit"], "codepoint");
        assert!(ws.delete_node(&p).unwrap_err().starts_with("DEPENDENCIES:"));
        let p = approved(&ws, &pid, &old, &next);
        let result = ws.delete_node(&p).unwrap();
        assert_eq!(result["removed"], json!([old]));
        assert!(ws.node(&pid, &old).is_err());
        let content = ws
            .read(&json!({"project_id":pid,"node_id":source}))
            .unwrap()["content"]
            .as_str()
            .unwrap()
            .to_owned();
        assert!(content.contains(&format!("[場面](novel:{next})")));
        assert!(content.contains(&format!("`[記号](novel:{old})`")));
        let data = crate::research::get(&ws, &pid).unwrap();
        assert_eq!(data["foreshadows"][0]["setup_id"], next);
        assert_eq!(data["knowledge"][0]["node_id"], next);
        assert_eq!(data["knowledge"][0]["review_status"], "needs_review");
        let annotation = crate::annotations::list(&ws, &json!({"project_id":pid})).unwrap();
        assert_eq!(annotation["data"]["items"][0]["node_id"], next);
        assert_eq!(annotation["data"]["items"][0]["exact"], "𠮷");
        assert_eq!(annotation["data"]["items"][0]["status"], "needs_review");
        // Even identical replacement text does not automatically confirm a fact.
        let packet = crate::novel_context::related(
            &ws,
            &pid,
            &[next.clone(), source.clone()],
            Some(&next),
            "",
            &[],
        )
        .unwrap();
        assert!(packet["knowledge"].as_array().unwrap().is_empty());
        assert!(!result["review_task_id"].is_null());
        let root = ws.project(&pid).unwrap();
        assert!(root.join(format!("manuscript/{old}.md")).exists());
    }
    #[test]
    fn source_edits_and_foreign_or_removed_replacements_are_rejected_before_mutation() {
        let (_tmp, ws, pid, old, next, source) = fixture();
        let p = approved(&ws, &pid, &old, &next);
        let d = ws
            .read(&json!({"project_id":pid,"node_id":source}))
            .unwrap();
        ws.write(&json!({"project_id":pid,"node_id":source,"revision":d["revision"],"content":"点検後の変更"})).unwrap();
        assert!(delete(&ws, &p).unwrap_err().starts_with("PREFLIGHT:"));
        assert!(ws.node(&pid, &old).is_ok());
        let mut bad = p.clone();
        bad["replacements"] = json!({(old.clone()):old.clone()});
        assert!(preview(&ws, &bad).unwrap_err().starts_with("PERMISSION:"));
        let other = ws.create("別作品").unwrap()["id"]
            .as_str()
            .unwrap()
            .to_owned();
        let foreign = ws
            .add_node(&json!({"project_id":other,"kind":"scene","title":"別作品の場面"}))
            .unwrap()["id"]
            .clone();
        bad["replacements"] = json!({(old.clone()):foreign});
        assert!(preview(&ws, &bad).unwrap_err().starts_with("NOT_FOUND:"));
        assert!(!pending(&ws, &pid).unwrap());
    }
    #[test]
    fn repeat_request_does_not_rewrite_newer_work_or_duplicate_review_tasks() {
        let (_tmp, ws, pid, old, next, source) = fixture();
        let p = approved(&ws, &pid, &old, &next);
        let first = delete(&ws, &p).unwrap();
        let d = ws
            .read(&json!({"project_id":pid,"node_id":source}))
            .unwrap();
        ws.write(&json!({"project_id":pid,"node_id":source,"revision":d["revision"],"content":"削除が終わった後の新稿"})).unwrap();
        let replay = delete(&ws, &p).unwrap();
        assert_eq!(replay["replayed"], true);
        assert_eq!(replay["review_task_id"], first["review_task_id"]);
        assert_eq!(
            ws.read(&json!({"project_id":pid,"node_id":source}))
                .unwrap()["content"],
            "削除が終わった後の新稿"
        );
        assert_eq!(
            crate::writing_tasks::list(&ws, &json!({"project_id":pid}))
                .unwrap()
                .as_array()
                .unwrap()
                .len(),
            1
        );
        let mut collision = p;
        collision["replacements"] = json!({});
        assert!(delete(&ws, &collision)
            .unwrap_err()
            .starts_with("CONFLICT:"));
    }
    fn reset_to_pending(ws: &Workspace, pid: &str, result: &Value) -> Value {
        let root = ws.project(pid).unwrap();
        let path = receipt_path(&root, result["operation_id"].as_str().unwrap()).unwrap();
        let j = store::bounded_json(&path, store::STORE_LIMIT).unwrap();
        atomic(
            &safe(&root, ".novel/structure.json").unwrap(),
            &milestones::object_read(&root, j["before_structure"].as_str().unwrap()).unwrap(),
        )
        .unwrap();
        for c in j["changes"]
            .as_array()
            .unwrap()
            .iter()
            .chain(j["sidecars"].as_array().unwrap())
        {
            let path = safe(&root, c["path"].as_str().unwrap()).unwrap();
            if let Some(before) = c["before"].as_str() {
                atomic(&path, &milestones::object_read(&root, before).unwrap()).unwrap();
            } else if path.exists() {
                fs::remove_file(path).unwrap();
            }
        }
        let task = safe(
            &root,
            &format!(
                ".novel/writing/tasks/{}.json",
                j["review_task"]["id"].as_str().unwrap()
            ),
        )
        .unwrap();
        if task.exists() {
            fs::remove_file(task).unwrap();
        }
        fs::remove_file(path).unwrap();
        write_json(&safe(&root, PENDING).unwrap(), &j).unwrap();
        j
    }
    #[test]
    fn partial_write_rolls_forward_once_and_external_changes_are_preserved() {
        let (_tmp, ws, pid, old, next, source) = fixture();
        let p = approved(&ws, &pid, &old, &next);
        let result = delete(&ws, &p).unwrap();
        let j = reset_to_pending(&ws, &pid, &result);
        let root = ws.project(&pid).unwrap();
        let c = &j["changes"][0];
        atomic(
            &safe(&root, c["path"].as_str().unwrap()).unwrap(),
            &milestones::object_read(&root, c["after"].as_str().unwrap()).unwrap(),
        )
        .unwrap();
        recover(&ws, &pid).unwrap();
        assert!(!pending(&ws, &pid).unwrap());
        assert!(ws.node(&pid, &old).is_err());
        assert_eq!(
            crate::writing_tasks::list(&ws, &json!({"project_id":pid}))
                .unwrap()
                .as_array()
                .unwrap()
                .len(),
            1
        );
        reset_to_pending(&ws, &pid, &result);
        let path = ws.node(&pid, &source).unwrap()["path"]
            .as_str()
            .unwrap()
            .to_owned();
        atomic(&safe(&root, &path).unwrap(), "外部の大切な編集".as_bytes()).unwrap();
        assert!(recover(&ws, &pid)
            .unwrap_err()
            .starts_with("RECOVERY_CONFLICT:"));
        assert!(pending(&ws, &pid).unwrap());
        assert!(ws.node(&pid, &old).is_ok());
        assert_eq!(
            read_document(&root, &path).unwrap()["content"],
            "外部の大切な編集"
        );
    }
    #[test]
    fn new_dependency_during_pending_and_future_journals_stop_without_deleting() {
        let (_tmp, ws, pid, old, next, _source) = fixture();
        let result = delete(&ws, &approved(&ws, &pid, &old, &next)).unwrap();
        reset_to_pending(&ws, &pid, &result);
        let root = ws.project(&pid).unwrap();
        let aliases = safe(&root, ".novel/writing/aliases.json").unwrap();
        write_json(
            &aliases,
            &json!({"schema_version":1,"items":[{"node_id":old,"names":["新しい別名"]}]}),
        )
        .unwrap();
        assert!(recover(&ws, &pid)
            .unwrap_err()
            .starts_with("RECOVERY_CONFLICT:"));
        assert!(ws.node(&pid, &old).is_ok());
        let path = safe(&root, PENDING).unwrap();
        let mut j = store::bounded_json(&path, store::STORE_LIMIT).unwrap();
        j["schema_version"] = json!(99);
        write_json(&path, &j).unwrap();
        assert!(recover(&ws, &pid).unwrap_err().starts_with("VERSION:"));
        assert!(milestones::gc(&ws, &json!({"project_id":pid}))
            .unwrap_err()
            .starts_with("VERSION:"));
        assert!(path.exists());
    }
    #[test]
    fn existing_scene_card_collision_is_not_merged_implicitly() {
        let (_tmp, ws, pid, old, next, _source) = fixture();
        let mut data = crate::research::get(&ws, &pid).unwrap();
        data["scene_cards"] = json!([{"id":id(),"node_id":old,"title":"古い役割"},{"id":id(),"node_id":next,"title":"既存の役割"}]);
        crate::research::set(
            &ws,
            &json!({"project_id":pid,"revision":data["_revision"],"data":data}),
        )
        .unwrap();
        let p = json!({"project_id":pid,"node_id":old,"replacements":{old.clone():next}});
        assert!(preview(&ws, &p).unwrap_err().starts_with("MERGE_REVIEW:"));
        assert!(ws.node(&pid, &old).is_ok());
    }
}
