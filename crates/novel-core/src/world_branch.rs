//! A story pins its chosen premises; the growing library is never an automatic override.
use crate::{library, model::Workspace, storage::*, writing_store as store};
use serde_json::{json, Value};
use std::{
    collections::{HashMap, HashSet},
    fs,
};

pub fn get(ws: &Workspace, p: &Value) -> Result<Value> {
    let pid = text(p, "project_id")?;
    store::read(
        ws,
        &pid,
        "world-branch",
        json!({"schema_version":1,"library_id":null,"mode":"original","boundary":"","premises":[],"parent":null}),
    )
}
pub fn save(ws: &Workspace, p: &Value) -> Result<Value> {
    let pid = text(p, "project_id")?;
    let old = get(ws, p)?;
    let mut data = p["data"].clone();
    if data["schema_version"] != 1 {
        return Err(error("VERSION", "世界観の分岐形式"));
    }
    let lid = text(&data, "library_id")?;
    library::location(ws, &json!({"library_id":lid}))?;
    if !["original", "if", "au"].contains(&data["mode"].as_str().unwrap_or("")) {
        return Err(error("SCHEMA", "世界観の分岐種類"));
    }
    if data["boundary"].as_str().is_none_or(|s| s.len() > 4096) {
        return Err(error("SCHEMA", "分岐点"));
    }
    let premises = data["premises"].as_array_mut().ok_or("SCHEMA: premises")?;
    if premises.len() > 32 {
        return Err(error("LIMIT", "重要な前提は32件までです"));
    }
    let mut ids = HashSet::new();
    for premise in premises {
        let id = text(premise, "id")?;
        store::uuid(&id)?;
        if !ids.insert(id) {
            return Err(error("SCHEMA", "前提IDの重複"));
        }
        let _ = store::string(premise, "text", 8192)?;
        if !["adopted", "override", "reference"].contains(&premise["kind"].as_str().unwrap_or("")) {
            return Err(error("SCHEMA", "前提の扱い"));
        }
        // Existing pins are immutable. A new explicit adoption reads the actual current note.
        if let Some(nid) = premise["note_id"].as_str() {
            let prior = old["data"]["premises"].as_array().and_then(|rows| {
                rows.iter()
                    .find(|r| r["id"] == premise["id"] && r["note_id"] == premise["note_id"])
            });
            if let Some(prior) = prior.filter(|r| {
                old["data"]["library_id"] == lid
                    && r["source_revision"] == premise["source_revision"]
            }) {
                premise["snapshot"] = prior["snapshot"].clone();
            } else {
                let note = library::note_read(ws, &json!({"library_id":lid,"note_id":nid}))?;
                if premise["source_revision"] != note["revision"] {
                    return Err(error("STALE", "採用する資料の版を確認してください"));
                }
                let mut snapshot = note["data"].clone();
                let content = snapshot["content"].as_str().unwrap_or("");
                if content.len() > 65536 {
                    return Err(error("LIMIT", "固定するノートは64 KiBまでです"));
                }
                let mut evidence = vec![];
                for sid in snapshot["sources"].as_array().into_iter().flatten() {
                    let source =
                        library::source_read(ws, &json!({"library_id":lid,"source_id":sid}))?;
                    evidence.push(json!({"id":sid,"url":source["url"],"title":source["title"],"content_hash":source["content_hash"]}));
                }
                snapshot["evidence"] = json!(evidence);
                premise["snapshot"] = snapshot;
            }
        } else {
            premise
                .as_object_mut()
                .ok_or("SCHEMA: premise")?
                .remove("snapshot");
        }
    }
    data["parent"] = old["data"]["parent"].clone();
    store::write(
        ws,
        &json!({"project_id":pid,"revision":p["revision"]}),
        "world-branch",
        &data,
    )
}
pub fn compare(ws: &Workspace, p: &Value) -> Result<Value> {
    let branch = get(ws, p)?;
    let mut items = vec![];
    if let Some(lid) = branch["data"]["library_id"].as_str() {
        for premise in branch["data"]["premises"].as_array().into_iter().flatten() {
            if let Some(nid) = premise["note_id"].as_str() {
                let current = library::note_read(ws, &json!({"library_id":lid,"note_id":nid}));
                items.push(match current{Ok(note)=>json!({"id":premise["id"],"changed":premise["source_revision"]!=note["revision"],"before":premise["snapshot"],"current":note}),Err(e)=>json!({"id":premise["id"],"unavailable":e,"before":premise["snapshot"]})});
            }
        }
    }
    Ok(json!({"branch":branch,"items":items}))
}
pub fn context(ws: &Workspace, p: &Value) -> Result<Value> {
    let branch = get(ws, p)?;
    let data = &branch["data"];
    let mut premises = vec![];
    let mut bytes = 0;
    for row in data["premises"].as_array().into_iter().flatten() {
        let entry = json!({"id":row["id"],"kind":row["kind"],"text":row["text"],"note_id":row["note_id"],"source_revision":row["source_revision"],"source_title":row["snapshot"]["title"],"evidence":row["snapshot"]["evidence"]});
        bytes += serde_json::to_vec(&entry).map_err(|e| e.to_string())?.len();
        if bytes > 24 * 1024 {
            return Err(error(
                "LIMIT",
                "採用設定がAI文脈の上限を超えます。重要な前提を絞ってください",
            ));
        }
        premises.push(entry);
    }
    Ok(
        json!({"library_id":data["library_id"],"mode":data["mode"],"boundary":data["boundary"],"premises":premises,"revision":branch["revision"],"policy":"作品の採用設定を優先する。参考資料・異説・推測は別に示し、原作との差だけで修正を要求しない。"}),
    )
}
const CARD_REF_FIELDS: [&str; 7] = [
    "node_id",
    "pov_id",
    "from",
    "to",
    "setup_id",
    "payoff_id",
    "character_id",
];

struct ResolvedSelection {
    chosen: HashSet<String>,
    docs: Vec<(Value, Value)>,
    total_bytes: usize,
    total_chars: usize,
    auto_added: Vec<Value>,
    missing_dependencies: Vec<Value>,
}

fn expand_hierarchy(
    nodes: &[Value],
    chosen: &mut HashSet<String>,
    reasons: &mut HashMap<String, String>,
) {
    loop {
        let before = chosen.len();
        for node in nodes {
            let parent = node["parent"].as_str().unwrap_or("");
            if !parent.is_empty() && chosen.contains(parent) {
                if let Some(nid) = node["id"].as_str() {
                    if chosen.insert(nid.to_string()) {
                        reasons
                            .entry(nid.to_string())
                            .or_insert_with(|| "階層構造（子文書）".to_string());
                    }
                }
            }
        }
        for node in nodes {
            if let Some(nid) = node["id"].as_str() {
                if chosen.contains(nid) {
                    if let Some(parent) = node["parent"].as_str().filter(|s| !s.is_empty()) {
                        if chosen.insert(parent.to_string()) {
                            reasons
                                .entry(parent.to_string())
                                .or_insert_with(|| "階層構造（親章・部）".to_string());
                        }
                    }
                }
            }
        }
        if chosen.len() == before {
            break;
        }
    }
}

fn resolve_selection(
    ws: &Workspace,
    pid: &str,
    nodes: &[Value],
    research: &Value,
    requested_ids: &[String],
    auto_include_dependencies: bool,
    enforce_limit: bool,
) -> Result<ResolvedSelection> {
    let by_id: HashMap<&str, &Value> = nodes
        .iter()
        .filter_map(|n| n["id"].as_str().map(|id| (id, n)))
        .collect();
    let mut explicit: HashSet<String> = HashSet::new();
    let mut chosen: HashSet<String> = HashSet::new();
    let mut reasons: HashMap<String, String> = HashMap::new();
    for nid in requested_ids {
        let _ = ws.node(pid, nid)?;
        explicit.insert(nid.clone());
        chosen.insert(nid.clone());
    }
    expand_hierarchy(nodes, &mut chosen, &mut reasons);

    let mut read_cache: HashMap<String, Value> = HashMap::new();
    let mut missing_map: HashMap<String, String> = HashMap::new();

    loop {
        let mut newly_found: Vec<(String, String)> = vec![];
        for node in nodes {
            let nid = match node["id"].as_str() {
                Some(id) if chosen.contains(id) => id,
                _ => continue,
            };
            let title = node["title"].as_str().unwrap_or("無題");
            if !read_cache.contains_key(nid) {
                let doc = ws.read(&json!({"project_id": pid, "node_id": nid}))?;
                read_cache.insert(nid.to_string(), doc);
            }
            let content = read_cache[nid]["content"].as_str().unwrap_or("");
            for edge in crate::references::edges(content)? {
                if !chosen.contains(&edge.target) && by_id.contains_key(edge.target.as_str()) {
                    newly_found.push((
                        edge.target,
                        format!("「{title}」の本文リンクから参照"),
                    ));
                }
            }
        }
        for card in research["scene_cards"].as_array().into_iter().flatten() {
            let Some(card_nid) = card["node_id"].as_str() else {
                continue;
            };
            if !chosen.contains(card_nid) {
                continue;
            }
            let card_title = by_id
                .get(card_nid)
                .and_then(|n| n["title"].as_str())
                .unwrap_or("場面");
            for field in CARD_REF_FIELDS {
                if let Some(target) = card[field].as_str().filter(|s| !s.is_empty()) {
                    if !chosen.contains(target) && by_id.contains_key(target) {
                        newly_found.push((
                            target.to_string(),
                            format!("場面カード「{card_title}」から参照"),
                        ));
                    }
                }
            }
        }
        if newly_found.is_empty() {
            break;
        }
        if auto_include_dependencies {
            let before = chosen.len();
            for (target, reason) in newly_found {
                if chosen.insert(target.clone()) {
                    reasons.entry(target).or_insert(reason);
                }
            }
            expand_hierarchy(nodes, &mut chosen, &mut reasons);
            if chosen.len() == before {
                break;
            }
        } else {
            for (target, reason) in newly_found {
                missing_map.entry(target).or_insert(reason);
            }
            break;
        }
    }

    let mut docs = vec![];
    let mut total_bytes = 0usize;
    let mut total_chars = 0usize;
    for node in nodes
        .iter()
        .filter(|n| chosen.contains(n["id"].as_str().unwrap_or("")))
    {
        let nid = text(node, "id")?;
        let doc = match read_cache.remove(&nid) {
            Some(d) => d,
            None => ws.read(&json!({"project_id": pid, "node_id": nid}))?,
        };
        let content = doc["content"].as_str().unwrap_or("");
        total_bytes += content.len();
        total_chars += content.chars().count();
        if enforce_limit && total_bytes > 32 * 1024 * 1024 {
            return Err(error("LIMIT", "分岐する原稿は32 MiBまでです"));
        }
        docs.push((node.clone(), doc));
    }

    let mut auto_added = vec![];
    let mut missing_dependencies = vec![];
    for node in nodes {
        let Some(nid) = node["id"].as_str() else {
            continue;
        };
        if chosen.contains(nid) && !explicit.contains(nid) {
            auto_added.push(json!({
                "id": nid,
                "title": node["title"],
                "kind": node["kind"],
                "reason": reasons.get(nid).cloned().unwrap_or_else(|| "関連項目".to_string()),
            }));
        }
        if let Some(reason) = missing_map.get(nid) {
            missing_dependencies.push(json!({
                "id": nid,
                "title": node["title"],
                "kind": node["kind"],
                "reason": reason,
            }));
        }
    }

    Ok(ResolvedSelection {
        chosen,
        docs,
        total_bytes,
        total_chars,
        auto_added,
        missing_dependencies,
    })
}

pub fn plan(ws: &Workspace, p: &Value) -> Result<Value> {
    let pid = text(p, "project_id")?;
    let ordered = ws.ordered(&pid)?;
    let requested_arr = p["node_ids"].as_array().ok_or("SCHEMA: node_ids")?;
    let mut requested = Vec::with_capacity(requested_arr.len());
    for nid in requested_arr {
        requested.push(nid.as_str().ok_or("SCHEMA: node_id")?.to_string());
    }
    let auto_include = p["auto_include_dependencies"].as_bool().unwrap_or(true);
    let research = crate::research::get(ws, &pid)?;
    let resolved = resolve_selection(ws, &pid, &ordered, &research, &requested, auto_include, false)?;

    let mut scene_count = 0usize;
    let mut reference_count = 0usize;
    let mut resolved_ids = vec![];
    for (node, _) in &resolved.docs {
        let kind = node["kind"].as_str().unwrap_or("");
        if let Some(nid) = node["id"].as_str() {
            resolved_ids.push(nid.to_string());
        }
        if kind == "scene" {
            scene_count += 1;
        } else if !matches!(kind, "part" | "chapter") {
            reference_count += 1;
        }
    }
    let oldroot = ws.project(&pid)?;
    let mut asset_count = 0usize;
    let mut asset_bytes = 0usize;
    if let Ok(assets_dir) = safe(&oldroot, "assets") {
        if assets_dir.exists() {
            for entry in walkdir::WalkDir::new(&assets_dir).follow_links(false).into_iter().flatten() {
                if entry.file_type().is_file() {
                    asset_count += 1;
                    asset_bytes += entry.metadata().map(|m| m.len() as usize).unwrap_or(0);
                }
            }
        }
    }
    let total_bytes = resolved.total_bytes + asset_bytes;
    Ok(json!({
        "selected_ids": requested,
        "resolved_ids": resolved_ids,
        "auto_added": resolved.auto_added,
        "missing_dependencies": resolved.missing_dependencies,
        "summary": {
            "scene_count": scene_count,
            "reference_count": reference_count,
            "total_nodes": resolved.docs.len(),
            "total_chars": resolved.total_chars,
            "total_bytes": total_bytes,
            "asset_count": asset_count,
            "within_limits": resolved.total_bytes <= 32 * 1024 * 1024 && total_bytes <= 128 * 1024 * 1024,
        }
    }))
}

pub fn lineage(ws: &Workspace, p: &Value) -> Result<Value> {
    let pid = text(p, "project_id")?;
    let projects = ws.list()?;
    let list = projects.as_array().ok_or("SCHEMA: projects")?;
    let mut entries: HashMap<String, Value> = HashMap::new();
    for proj in list {
        let Some(id) = proj["id"].as_str() else {
            continue;
        };
        let branch = get(ws, &json!({"project_id": id})).unwrap_or_else(|_| {
            json!({"data": {"mode": "original", "boundary": "", "parent": null}})
        });
        let data = &branch["data"];
        let parent_id = data["parent"]["project_id"].as_str().map(|s| s.to_string());
        let preset = data["parent"]["preset"].as_str().map(|s| s.to_string());
        let mapped_count = data["parent"]["node_mapping"]
            .as_object()
            .map(|m| m.len())
            .unwrap_or(0);
        let scene_count = ws
            .ordered(id)
            .map(|nodes| {
                nodes
                    .iter()
                    .filter(|n| n["kind"].as_str() == Some("scene"))
                    .count()
            })
            .unwrap_or(0);
        entries.insert(
            id.to_string(),
            json!({
                "project_id": id,
                "name": proj["name"].as_str().unwrap_or("無題"),
                "mode": data["mode"].as_str().unwrap_or("original"),
                "boundary": data["boundary"].as_str().unwrap_or(""),
                "parent_project_id": parent_id,
                "preset": preset,
                "scene_count": scene_count,
                "mapped_count": mapped_count,
            }),
        );
    }
    let current = entries
        .get(&pid)
        .cloned()
        .ok_or_else(|| error("NOT_FOUND", "作品が見つかりません"))?;

    let mut ancestors = vec![];
    let mut visited: HashSet<String> = HashSet::from([pid.clone()]);
    let mut cursor = current["parent_project_id"].as_str().map(|s| s.to_string());
    let mut root_id = pid.clone();
    while let Some(parent_id) = cursor {
        if !visited.insert(parent_id.clone()) {
            break;
        }
        root_id = parent_id.clone();
        if let Some(entry) = entries.get(&parent_id) {
            ancestors.push(entry.clone());
            cursor = entry["parent_project_id"].as_str().map(|s| s.to_string());
        } else {
            ancestors.push(json!({
                "project_id": parent_id,
                "name": "（削除または移動された元作品）",
                "mode": "original",
                "boundary": "",
                "parent_project_id": null,
                "missing": true,
                "scene_count": 0,
                "mapped_count": 0,
            }));
            break;
        }
    }
    ancestors.reverse();

    let mut children: Vec<Value> = entries
        .values()
        .filter(|e| e["parent_project_id"].as_str() == Some(pid.as_str()))
        .cloned()
        .collect();
    children.sort_by(|a, b| {
        a["name"]
            .as_str()
            .unwrap_or("")
            .cmp(b["name"].as_str().unwrap_or(""))
    });

    let my_parent = current["parent_project_id"].as_str();
    let mut siblings: Vec<Value> = if let Some(pp) = my_parent {
        entries
            .values()
            .filter(|e| {
                e["parent_project_id"].as_str() == Some(pp)
                    && e["project_id"].as_str() != Some(pid.as_str())
            })
            .cloned()
            .collect()
    } else {
        vec![]
    };
    siblings.sort_by(|a, b| {
        a["name"]
            .as_str()
            .unwrap_or("")
            .cmp(b["name"].as_str().unwrap_or(""))
    });

    Ok(json!({
        "current": current,
        "ancestors": ancestors,
        "children": children,
        "siblings": siblings,
        "root_project_id": root_id,
    }))
}

pub fn diff(ws: &Workspace, p: &Value) -> Result<Value> {
    let pid = text(p, "project_id")?;
    let branch = get(ws, &json!({"project_id": pid}))?;
    let parent = &branch["data"]["parent"];
    let Some(parent_id) = parent["project_id"].as_str() else {
        return Ok(json!({
            "parent_project_id": null,
            "parent_name": null,
            "parent_available": false,
            "items": [],
            "detail": null,
        }));
    };
    let projects = ws.list()?;
    let parent_name = projects
        .as_array()
        .and_then(|arr| arr.iter().find(|x| x["id"].as_str() == Some(parent_id)))
        .and_then(|x| x["name"].as_str())
        .map(|s| s.to_string());
    if parent_name.is_none() {
        return Ok(json!({
            "parent_project_id": parent_id,
            "parent_name": null,
            "parent_available": false,
            "items": [],
            "detail": null,
        }));
    }
    let Some(mapping) = parent["node_mapping"].as_object() else {
        return Ok(json!({
            "parent_project_id": parent_id,
            "parent_name": parent_name,
            "parent_available": true,
            "items": [],
            "detail": null,
        }));
    };
    let child_nodes = ws.ordered(&pid)?;
    let parent_nodes = ws.ordered(parent_id).unwrap_or_default();
    let child_by_id: HashMap<&str, &Value> = child_nodes
        .iter()
        .filter_map(|n| n["id"].as_str().map(|id| (id, n)))
        .collect();
    let parent_by_id: HashMap<&str, &Value> = parent_nodes
        .iter()
        .filter_map(|n| n["id"].as_str().map(|id| (id, n)))
        .collect();
    let child_to_parent: HashMap<&str, &str> = mapping
        .iter()
        .filter_map(|(old_id, new_v)| new_v.as_str().map(|new_id| (new_id, old_id.as_str())))
        .collect();

    let requested_detail = p["node_id"].as_str();
    let mut detail = Value::Null;
    let mut items = vec![];

    for node in &child_nodes {
        let Some(cid) = node["id"].as_str() else {
            continue;
        };
        let kind = node["kind"].as_str().unwrap_or("");
        if matches!(kind, "part" | "chapter") {
            continue;
        }
        let title = node["title"].as_str().unwrap_or("無題");
        let child_doc = ws.read(&json!({"project_id": pid, "node_id": cid}))?;
        let child_text = child_doc["content"].as_str().unwrap_or("");
        let child_chars = child_text.chars().count();
        if let Some(&old_id) = child_to_parent.get(cid) {
            if parent_by_id.contains_key(old_id) {
                let parent_doc = ws.read(&json!({"project_id": parent_id, "node_id": old_id}))?;
                let parent_text = parent_doc["content"].as_str().unwrap_or("");
                let parent_chars = parent_text.chars().count();
                let status = if parent_text == child_text {
                    "unchanged"
                } else {
                    "modified"
                };
                if requested_detail == Some(cid) {
                    detail = json!({
                        "child_node_id": cid,
                        "parent_node_id": old_id,
                        "title": title,
                        "kind": kind,
                        "status": status,
                        "parent_content": parent_text,
                        "child_content": child_text,
                    });
                }
                items.push(json!({
                    "child_node_id": cid,
                    "parent_node_id": old_id,
                    "title": title,
                    "kind": kind,
                    "status": status,
                    "parent_chars": parent_chars,
                    "child_chars": child_chars,
                    "char_delta": (child_chars as i64) - (parent_chars as i64),
                }));
            } else {
                if requested_detail == Some(cid) {
                    detail = json!({
                        "child_node_id": cid,
                        "parent_node_id": old_id,
                        "title": title,
                        "kind": kind,
                        "status": "parent_deleted",
                        "parent_content": "",
                        "child_content": child_text,
                    });
                }
                items.push(json!({
                    "child_node_id": cid,
                    "parent_node_id": old_id,
                    "title": title,
                    "kind": kind,
                    "status": "parent_deleted",
                    "parent_chars": 0,
                    "child_chars": child_chars,
                    "char_delta": child_chars as i64,
                }));
            }
        } else {
            if requested_detail == Some(cid) {
                detail = json!({
                    "child_node_id": cid,
                    "parent_node_id": null,
                    "title": title,
                    "kind": kind,
                    "status": "child_only",
                    "parent_content": "",
                    "child_content": child_text,
                });
            }
            items.push(json!({
                "child_node_id": cid,
                "parent_node_id": null,
                "title": title,
                "kind": kind,
                "status": "child_only",
                "parent_chars": 0,
                "child_chars": child_chars,
                "char_delta": child_chars as i64,
            }));
        }
    }

    for (old_id, new_v) in mapping {
        let Some(new_id) = new_v.as_str() else {
            continue;
        };
        if child_by_id.contains_key(new_id) {
            continue;
        }
        if let Some(pnode) = parent_by_id.get(old_id.as_str()) {
            let kind = pnode["kind"].as_str().unwrap_or("");
            if matches!(kind, "part" | "chapter") {
                continue;
            }
            let pchars = ws
                .read(&json!({"project_id": parent_id, "node_id": old_id}))
                .map(|d| d["content"].as_str().unwrap_or("").chars().count())
                .unwrap_or(0);
            items.push(json!({
                "child_node_id": null,
                "parent_node_id": old_id,
                "title": pnode["title"].as_str().unwrap_or("無題"),
                "kind": kind,
                "status": "child_deleted",
                "parent_chars": pchars,
                "child_chars": 0,
                "char_delta": -(pchars as i64),
            }));
        }
    }

    Ok(json!({
        "parent_project_id": parent_id,
        "parent_name": parent_name,
        "parent_available": true,
        "items": items,
        "detail": detail,
    }))
}

pub fn fork(ws: &Workspace, p: &Value) -> Result<Value> {
    let op = text(p, "operation_id")?;
    store::uuid(&op)?;
    let stage = safe(&ws.root, &format!(".world-forks/{op}"))?;
    fs::create_dir_all(&stage).map_err(|e| e.to_string())?;
    let receipt = safe(&stage, "receipt.json")?;
    let fingerprint = hash(
        serde_json::to_string(p)
            .map_err(|e| e.to_string())?
            .as_bytes(),
    );
    if receipt.exists() {
        let r = read_json(&receipt)?;
        if r["fingerprint"] != fingerprint {
            return Err(error("CONFLICT", "分岐操作IDの再利用"));
        }
        let pid = text(&r, "project_id")?;
        let target = safe(&ws.root, &format!("projects/{pid}"))?;
        if !target.exists() {
            fs::rename(safe(&stage, &format!("projects/{pid}"))?, &target)
                .map_err(|e| e.to_string())?;
        }
        return Ok(r);
    }
    let pid = text(p, "project_id")?;
    let branch = get(ws, p)?;
    if p["revision"] != branch["revision"] {
        return Err(error("CONFLICT", "分岐元の設定が変わりました"));
    }
    let override_mode = match p.get("mode").and_then(|v| v.as_str()) {
        Some(m) => {
            if !["original", "if", "au"].contains(&m) {
                return Err(error("SCHEMA", "世界観の分岐種類"));
            }
            Some(m.to_string())
        }
        None => None,
    };
    let override_boundary = match p.get("boundary").and_then(|v| v.as_str()) {
        Some(b) => {
            if b.len() > 4096 {
                return Err(error("SCHEMA", "分岐点"));
            }
            Some(b.to_string())
        }
        None => None,
    };
    let preset = match p.get("preset").and_then(|v| v.as_str()) {
        Some(s) if s.len() <= 64 => Some(s.to_string()),
        Some(_) => return Err(error("SCHEMA", "分岐プリセット")),
        None => None,
    };
    let auto_include = p["auto_include_dependencies"].as_bool().unwrap_or(false);
    let structure = ws.structure(&pid)?;
    let ordered = ws.ordered(&pid)?;
    let nodes = &ordered;
    let requested_arr = p["node_ids"].as_array().ok_or("SCHEMA: node_ids")?;
    let mut requested = Vec::with_capacity(requested_arr.len());
    for nid in requested_arr {
        requested.push(nid.as_str().ok_or("SCHEMA: node_id")?.to_string());
    }
    let research = crate::research::get(ws, &pid)?;
    let resolved = resolve_selection(ws, &pid, nodes, &research, &requested, auto_include, true)?;
    let chosen = resolved.chosen;
    let docs = resolved.docs;
    let mut total = resolved.total_bytes;
    for (_, doc) in &docs {
        for edge in crate::references::edges(&text(doc, "content")?)? {
            if !chosen.contains(&edge.target) {
                return Err(error(
                    "DEPENDENCIES",
                    "原稿が参照する文書も複製対象に選択してください",
                ));
            }
        }
    }
    let metadata = crate::metadata::get(ws, &json!({"project_id":pid}))?;
    let aliases = crate::references::aliases_get(ws, &json!({"project_id":pid}))?;
    let series = crate::series::bindings(ws, &json!({"project_id":pid}))?;
    let mut frozen_series = vec![];
    for binding in series["data"]["items"]
        .as_array()
        .ok_or("SCHEMA: 共通設定")?
    {
        let view = crate::series::view(
            ws,
            &json!({"project_id":pid,"series_id":binding["series_id"],"entity_id":binding["entity_id"]}),
        )?;
        let bytes = serde_json::to_vec_pretty(&view["base"]).map_err(|e| e.to_string())?;
        let rev = store::revision(binding, "entity_revision")?;
        if hash(&bytes) != rev {
            return Err(error("HASH", "分岐元の共通設定の版"));
        }
        total += bytes.len();
        frozen_series.push((rev, bytes));
    }
    let staging = Workspace::new(&stage)?;
    let project = staging.create(store::string(p, "name", 500)?)?;
    let newpid = text(&project, "id")?;
    let mut mapping: HashMap<String, String> = HashMap::new();
    let mut pending = docs.clone();
    while !pending.is_empty() {
        let before = pending.len();
        let mut next = vec![];
        for (node, doc) in pending {
            let parent = node["parent"].as_str().unwrap_or("");
            if !parent.is_empty() && !mapping.contains_key(parent) {
                next.push((node, doc));
                continue;
            }
            let added=staging.add_node(&json!({"project_id":newpid,"kind":node["kind"],"title":node["title"],"parent":mapping.get(parent).cloned().unwrap_or_default(),"content":doc["content"]}))?;
            staging.update_node(&json!({"project_id":newpid,"node_id":added["id"],"status":node["status"],"memo":node["memo"],"order":node["order"]}))?;
            mapping.insert(text(&node, "id")?, text(&added, "id")?);
        }
        if next.len() == before {
            return Err(error("SCHEMA", "分岐元の階層に循環があります"));
        }
        pending = next;
    }
    for (node, doc) in &docs {
        let newid = &mapping[&text(node, "id")?];
        let content = crate::references::replace_targets(&text(doc, "content")?, &mapping)?;
        let current = staging.read(&json!({"project_id":newpid,"node_id":newid}))?;
        staging.write(&json!({"project_id":newpid,"node_id":newid,"revision":current["revision"],"content":content}))?;
    }
    // Relative assets remain usable in an independently editable child story.
    let oldroot = ws.project(&pid)?;
    let newroot = staging.project(&newpid)?;
    let mut child_metadata = crate::metadata::schema_set(
        &staging,
        &json!({"project_id":newpid,"revision":"","fields":metadata["data"]["fields"]}),
    )?;
    for (old, new) in &mapping {
        if let Some(values) = metadata["data"]["values"].get(old) {
            child_metadata = crate::metadata::update(
                &staging,
                &json!({"project_id":newpid,"node_id":new,"revision":child_metadata["revision"],"values":values}),
            )?;
        }
    }
    let mut child_aliases =
        crate::references::aliases_get(&staging, &json!({"project_id":newpid}))?;
    for item in aliases["data"]["items"].as_array().ok_or("SCHEMA: 別名")? {
        if let Some(new) = item["node_id"].as_str().and_then(|id| mapping.get(id)) {
            child_aliases = crate::references::aliases_update(
                &staging,
                &json!({"project_id":newpid,"node_id":new,"revision":child_aliases["revision"],"names":item["names"]}),
            )?;
        }
    }
    store::write(
        &staging,
        &json!({"project_id":newpid,"revision":""}),
        "series",
        &series["data"],
    )?;
    for (rev, bytes) in &frozen_series {
        atomic(
            &safe(&newroot, &format!(".novel/series-cache/{rev}.json"))?,
            bytes,
        )?;
    }
    let mut child_research = crate::research::get(&staging, &newpid)?;
    let mut cards = vec![];
    for card in research["scene_cards"]
        .as_array()
        .ok_or("SCHEMA: 場面カード")?
    {
        if !card["node_id"]
            .as_str()
            .is_some_and(|nid| mapping.contains_key(nid))
        {
            continue;
        }
        let mut card = card.clone();
        card["id"] = json!(id());
        for field in [
            "node_id",
            "pov_id",
            "from",
            "to",
            "setup_id",
            "payoff_id",
            "character_id",
        ] {
            if let Some(old) = card[field].as_str().filter(|s| !s.is_empty()) {
                card[field] = json!(mapping.get(old).ok_or_else(|| error(
                    "DEPENDENCIES",
                    "場面カードが参照する人物・文書も複製対象に選択してください"
                ))?);
            }
        }
        cards.push(card);
    }
    child_research["scene_cards"] = json!(cards);
    crate::research::set(
        &staging,
        &json!({"project_id":newpid,"revision":child_research["_revision"],"data":child_research}),
    )?;
    for entry in walkdir::WalkDir::new(safe(&oldroot, "assets")?).follow_links(false) {
        let entry = entry.map_err(|e| e.to_string())?;
        if is_link(&fs::symlink_metadata(entry.path()).map_err(|e| e.to_string())?) {
            return Err(error("PATH", "分岐元の添付にリンクがあります"));
        }
        if entry.file_type().is_file() {
            let rel = entry
                .path()
                .strip_prefix(&oldroot)
                .map_err(|e| e.to_string())?
                .to_string_lossy()
                .replace('\\', "/");
            let bytes = store::bounded_bytes(entry.path(), 50 * 1024 * 1024)?;
            total += bytes.len();
            if total > 128 * 1024 * 1024 {
                return Err(error("LIMIT", "分岐の添付容量上限"));
            }
            atomic(&safe(&newroot, &rel)?, &bytes)?;
        }
    }
    let mut data = branch["data"].clone();
    if let Some(m) = override_mode {
        data["mode"] = json!(m);
    }
    if let Some(b) = override_boundary {
        data["boundary"] = json!(b);
    }
    let mut parent_meta = json!({"project_id":pid,"branch_revision":branch["revision"],"node_mapping":mapping});
    if let Some(pr) = preset {
        parent_meta["preset"] = json!(pr);
    }
    data["parent"] = parent_meta;
    store::write(
        &staging,
        &json!({"project_id":newpid,"revision":""}),
        "world-branch",
        &data,
    )?;
    // Validate the source snapshot again before publishing the staged project.
    if ws.structure(&pid)?["_revision"] != structure["_revision"]
        || get(ws, p)?["revision"] != branch["revision"]
        || crate::metadata::get(ws, &json!({"project_id":pid}))?["revision"] != metadata["revision"]
        || crate::references::aliases_get(ws, &json!({"project_id":pid}))?["revision"]
            != aliases["revision"]
        || crate::series::bindings(ws, &json!({"project_id":pid}))?["revision"]
            != series["revision"]
        || crate::research::get(ws, &pid)?["_revision"] != research["_revision"]
    {
        return Err(error("CONFLICT", "分岐中に元作品が変わりました"));
    }
    for (node, doc) in docs {
        if ws.read(&json!({"project_id":pid,"node_id":node["id"]}))?["revision"] != doc["revision"]
        {
            return Err(error("CONFLICT", "分岐中に原稿が変わりました"));
        }
    }
    let result = json!({"schema_version":1,"project_id":newpid,"id":newpid,"name":project["name"],"fingerprint":fingerprint,"node_mapping":mapping});
    write_json(&receipt, &result)?;
    fs::rename(
        staging.project(&newpid)?,
        safe(&ws.root, &format!("projects/{newpid}"))?,
    )
    .map_err(|e| e.to_string())?;
    Ok(result)
}

// Authors can explicitly create a local setting document to use existing scene links/impact tools.
pub fn setting(ws: &Workspace, p: &Value) -> Result<Value> {
    let pid = text(p, "project_id")?;
    let branch = get(ws, p)?;
    if branch["revision"] != p["revision"] {
        return Err(error("CONFLICT", "作品の前提が変わりました"));
    }
    let mut body = format!(
        "# この作品の世界観\n\n分岐: {}\n\n{}\n",
        branch["data"]["mode"].as_str().unwrap_or("original"),
        branch["data"]["boundary"].as_str().unwrap_or("")
    );
    for premise in branch["data"]["premises"].as_array().into_iter().flatten() {
        body.push_str(&format!(
            "\n## {}\n\n{}\n",
            premise["kind"].as_str().unwrap_or("adopted"),
            premise["text"].as_str().unwrap_or("")
        ));
        if let Some(nid) = premise["note_id"].as_str() {
            body.push_str(&format!(
                "\n出典: library:{nid} / {}\n",
                premise["source_revision"].as_str().unwrap_or("")
            ));
        }
    }
    ws.add_node(&json!({"project_id":pid,"title":"この作品の世界観（採用設定）","kind":"world","content":body}))
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn plan_auto_include_lineage_and_diff_work_together() {
        let dir = TempDir::new().unwrap();
        let ws = Workspace::new(dir.path()).unwrap();
        let proj = ws.create("本編".into()).unwrap();
        let pid = text(&proj, "id").unwrap();
        let ch = ws
            .add_node(&json!({"project_id": pid, "kind": "chapter", "title": "第一章", "content": ""}))
            .unwrap();
        let char_node = ws
            .add_node(&json!({"project_id": pid, "kind": "character", "title": "主人公", "content": "性格: 誠実"}))
            .unwrap();
        let cid = text(&char_node, "id").unwrap();
        let s1 = ws
            .add_node(&json!({
                "project_id": pid,
                "kind": "scene",
                "title": "発端",
                "parent": ch["id"],
                "content": format!("最初の場面。[主人公](novel:{cid})")
            }))
            .unwrap();
        let s1_id = text(&s1, "id").unwrap();

        // plan with auto_include_dependencies=true resolves referenced character & parent chapter
        let p_auto = plan(
            &ws,
            &json!({"project_id": pid, "node_ids": [s1_id], "auto_include_dependencies": true}),
        )
        .unwrap();
        assert_eq!(p_auto["summary"]["scene_count"], 1);
        assert_eq!(p_auto["summary"]["reference_count"], 1);
        assert!(p_auto["auto_added"]
            .as_array()
            .unwrap()
            .iter()
            .any(|x| x["id"] == char_node["id"]));

        // plan with auto_include_dependencies=false surfaces missing dependency
        let p_strict = plan(
            &ws,
            &json!({"project_id": pid, "node_ids": [s1_id], "auto_include_dependencies": false}),
        )
        .unwrap();
        assert!(p_strict["missing_dependencies"]
            .as_array()
            .unwrap()
            .iter()
            .any(|x| x["id"] == char_node["id"]));

        // fork with auto_include_dependencies=true + child-only mode/boundary overrides parent untouched
        let op = uuid::Uuid::new_v4().to_string();
        let forked = fork(
            &ws,
            &json!({
                "project_id": pid,
                "operation_id": op,
                "revision": "",
                "name": "本編（IF）",
                "node_ids": [s1_id],
                "mode": "if",
                "boundary": "発端で別ルートへ",
                "preset": "from-here",
                "auto_include_dependencies": true,
            }),
        )
        .unwrap();
        let child_pid = text(&forked, "project_id").unwrap();
        let parent_branch = get(&ws, &json!({"project_id": pid})).unwrap();
        let child_branch = get(&ws, &json!({"project_id": child_pid})).unwrap();
        assert_eq!(parent_branch["data"]["mode"], "original");
        assert_eq!(child_branch["data"]["mode"], "if");
        assert_eq!(child_branch["data"]["boundary"], "発端で別ルートへ");
        assert_eq!(child_branch["data"]["parent"]["preset"], "from-here");

        // lineage reports parent -> child cleanly
        let lin = lineage(&ws, &json!({"project_id": child_pid})).unwrap();
        assert_eq!(lin["root_project_id"], pid);
        assert_eq!(lin["ancestors"][0]["project_id"], pid);
        assert_eq!(lin["current"]["project_id"], child_pid);

        // edit child scene and verify diff detects modified vs unchanged + detail
        let child_s1_id = forked["node_mapping"][&s1_id].as_str().unwrap().to_string();
        let child_doc = ws
            .read(&json!({"project_id": child_pid, "node_id": child_s1_id}))
            .unwrap();
        ws.write(&json!({
            "project_id": child_pid,
            "node_id": child_s1_id,
            "revision": child_doc["revision"],
            "content": "分岐後の書き換えられた場面。"
        }))
        .unwrap();

        let d = diff(&ws, &json!({"project_id": child_pid, "node_id": child_s1_id})).unwrap();
        assert_eq!(d["parent_available"], true);
        let items = d["items"].as_array().unwrap();
        assert_eq!(
            items.iter().find(|x| x["child_node_id"] == child_s1_id).unwrap()["status"],
            "modified"
        );
        let child_cid = forked["node_mapping"][&cid].as_str().unwrap();
        assert_eq!(
            items.iter().find(|x| x["child_node_id"] == child_cid).unwrap()["status"],
            "unchanged"
        );
        assert_eq!(d["detail"]["child_content"], "分岐後の書き換えられた場面。");
    }
}
