//! Explicit dependency reachability is evidence of a relation, never proof of a contradiction.
use crate::{
    model::Workspace, references, storage::*, story_workspace::Snapshot, writing_store as store,
};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet, VecDeque};

fn load(ws: &Workspace, pid: &str) -> Result<Value> {
    let state = store::read(
        ws,
        pid,
        "change-impact",
        json!({"schema_version":1,"items":[]}),
    )?;
    let rows = state["data"]["items"]
        .as_array()
        .ok_or("SCHEMA: impact items")?;
    if rows.len() > 32 {
        return Err(error("LIMIT", "設定変更は32件までです"));
    }
    let mut ids = HashSet::new();
    for row in rows {
        store::fields(
            row,
            &[
                "id",
                "node_id",
                "before",
                "before_revision",
                "created_at",
                "checks",
                "baseline_paths",
            ],
        )?;
        store::uuid(store::string(row, "id", 36)?)?;
        store::uuid(store::string(row, "node_id", 36)?)?;
        if !ids.insert(row["id"].as_str()) || !row["checks"].is_object() {
            return Err(error("SCHEMA", "設定変更の保存形式"));
        }
        store::string(row, "before", 1024 * 1024)?;
        store::revision(row, "before_revision")?;
        if let Some(paths) = row.get("baseline_paths") {
            let paths = paths.as_object().ok_or("SCHEMA: baseline paths")?;
            if paths.len() > 512 {
                return Err(error("LIMIT", "参照経路の件数"));
            }
            for (id, path) in paths {
                store::uuid(id)?;
                let path = path.as_array().ok_or("SCHEMA: path")?;
                if path.len() > 512 {
                    return Err(error("LIMIT", "参照経路の長さ"));
                }
                for edge in path {
                    store::fields(edge, &["from", "to", "reason"])?;
                    store::uuid(store::string(edge, "from", 36)?)?;
                    store::uuid(store::string(edge, "to", 36)?)?;
                    store::string(edge, "reason", 256)?;
                }
            }
        }
        for (id, check) in row["checks"].as_object().unwrap() {
            store::uuid(id)?;
            store::fields(check, &["token", "note", "checked_at"])?;
            store::revision(check, "token")?;
            store::string(check, "note", 4000)?;
        }
    }
    Ok(state)
}
pub fn list(ws: &Workspace, p: &Value) -> Result<Value> {
    let state = load(ws, &text(p, "project_id")?)?;
    let rows: Vec<_> = state["data"]["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|r| json!({"id":r["id"],"node_id":r["node_id"],"created_at":r["created_at"]}))
        .collect();
    Ok(json!({"revision":state["revision"],"items":rows}))
}
pub fn begin(ws: &Workspace, p: &Value) -> Result<Value> {
    store::fields(
        p,
        &["project_id", "revision", "node_id", "source_revision", "id"],
    )?;
    let pid = text(p, "project_id")?;
    let id = store::string(p, "id", 36)?;
    store::uuid(id)?;
    let nid = store::string(p, "node_id", 36)?;
    let node = ws.node(&pid, nid)?;
    if !matches!(node["kind"].as_str(), Some("character" | "world")) {
        return Err(error("SCHEMA", "人物か世界設定を選んでください"));
    }
    let doc = ws.read(&json!({"project_id":pid,"node_id":nid}))?;
    if doc["revision"] != p["source_revision"] {
        return Err(error("STALE", "設定が変わりました"));
    }
    let before = store::string(&doc, "content", 1024 * 1024)?;
    let mut state = load(ws, &pid)?;
    let items = state["data"]["items"].as_array_mut().unwrap();
    if items.len() >= 32 {
        return Err(error(
            "LIMIT",
            "不要な設定変更を削除してください（32件上限）",
        ));
    }
    if items.iter().any(|r| r["id"] == id) {
        return Err(error("CONFLICT", "設定変更IDが既にあります"));
    }
    let mut item = json!({"id":id,"node_id":nid,"before":before,"before_revision":doc["revision"],"created_at":timestamp(),"checks":{},"baseline_paths":{}});
    let snapshot = Snapshot::load(ws, &pid)?;
    if snapshot.doc(nid)?["revision"] != doc["revision"] {
        return Err(error("STALE", "設定が変わりました"));
    }
    let initial = inspect(&snapshot, &item)?;
    for target in initial["targets"].as_array().unwrap() {
        item["baseline_paths"][target["node_id"].as_str().unwrap()] = target["path"].clone();
    }
    items.push(item);
    store::write(ws, p, "change-impact", &state["data"])?;
    scan(ws, p)
}
pub fn remove(ws: &Workspace, p: &Value) -> Result<Value> {
    let mut state = load(ws, &text(p, "project_id")?)?;
    let id = text(p, "id")?;
    state["data"]["items"]
        .as_array_mut()
        .unwrap()
        .retain(|r| r["id"] != id);
    store::write(ws, p, "change-impact", &state["data"])?;
    list(ws, p)
}
fn row<'a>(state: &'a Value, p: &Value) -> Result<&'a Value> {
    state["data"]["items"]
        .as_array()
        .unwrap()
        .iter()
        .find(|r| r["id"] == p["id"])
        .ok_or_else(|| error("NOT_FOUND", "設定変更の記録がありません"))
}
fn inspect(snapshot: &Snapshot, item: &Value) -> Result<Value> {
    let root = store::string(item, "node_id", 36)?;
    let source = snapshot.doc(root)?;
    let mut reverse: HashMap<String, Vec<(String, String)>> = HashMap::new();
    let mut edges = 0;
    let mut add = |from: &str, to: &str, reason: &str| -> Result<()> {
        if !snapshot.docs.contains_key(to) {
            return Ok(());
        }
        edges += 1;
        if edges > 20000 {
            return Err(error("LIMIT", "点検する参照が2万件を超えました"));
        }
        reverse
            .entry(to.to_string())
            .or_default()
            .push((from.to_string(), reason.to_string()));
        Ok(())
    };
    for (id, doc) in &snapshot.docs {
        for link in references::edges(doc["content"].as_str().unwrap())? {
            add(id, &link.target, "本文の明示リンク")?;
        }
    }
    for card in snapshot.research["scene_cards"]
        .as_array()
        .into_iter()
        .flatten()
    {
        if let Some(from) = card["node_id"]
            .as_str()
            .filter(|id| snapshot.docs.contains_key(*id))
        {
            for (field, reason) in [
                ("pov_id", "場面カードの視点人物"),
                ("character_id", "場面カードの登場人物"),
                ("place_id", "場面カードの場所"),
                ("world_id", "場面カードの世界設定"),
            ] {
                if let Some(to) = card[field].as_str() {
                    add(from, to, reason)?;
                }
            }
        }
    }
    // Keep only one predecessor per visited node. Copying full paths during
    // BFS makes a long chain quadratic even when there are few scene results.
    let mut visited = HashSet::from([root.to_string()]);
    let mut parents: HashMap<String, (String, String)> = HashMap::new();
    let mut queue = VecDeque::from([root.to_string()]);
    while let Some(id) = queue.pop_front() {
        for (dependent, reason) in reverse.get(&id).into_iter().flatten() {
            if !visited.insert(dependent.clone()) {
                continue;
            }
            parents.insert(dependent.clone(), (id.clone(), reason.clone()));
            queue.push_back(dependent.clone());
        }
    }
    let title = snapshot.node(root)?["title"].as_str().unwrap_or("");
    let mut targets = Vec::new();
    let mut candidates = Vec::new();
    for node in &snapshot.nodes {
        if node["kind"] != "scene" {
            continue;
        }
        let id = node["id"].as_str().unwrap();
        let path = if visited.contains(id) {
            let mut path = Vec::new();
            let mut from = id;
            while let Some((to, reason)) = parents.get(from) {
                path.push(json!({"from":from,"to":to,"reason":reason}));
                from = to;
            }
            Some(json!(path))
        } else {
            item["baseline_paths"].get(id).cloned()
        };
        if let Some(path) = path {
            targets.push(json!({"node_id":id,"title":node["title"],"path":path,"path_origin":if visited.contains(id) {"current"} else {"before_change"},"revision":snapshot.docs[id]["revision"],"checked":item["checks"][id]["token"] == snapshot.revision,"last_check":item["checks"][id]}));
        } else if !title.is_empty()
            && snapshot.docs[id]["content"]
                .as_str()
                .unwrap()
                .contains(title)
        {
            candidates.push(json!({"node_id":id,"title":node["title"],"reason":"設定名の文字列一致のみ。依存関係は未確認"}));
        }
    }
    Ok(
        json!({"id":item["id"],"node_id":root,"before":item["before"],"before_revision":item["before_revision"],"after":source["content"],"after_revision":source["revision"],"changed":item["before_revision"] != source["revision"],"token":snapshot.revision,"targets":targets,"candidates":candidates,
        "coverage":{"documents":snapshot.docs.len(),"edges":edges,"complete":true,"semantic_dependencies":"unconfirmed","scope":"作品内の本文明示リンクと場面カード。別名・意味・シリーズ他巻は未探索"}}),
    )
}
pub fn scan(ws: &Workspace, p: &Value) -> Result<Value> {
    let pid = text(p, "project_id")?;
    let state = load(ws, &pid)?;
    let mut result = inspect(&Snapshot::load(ws, &pid)?, row(&state, p)?)?;
    result["revision"] = state["revision"].clone();
    Ok(result)
}
pub fn context(ws: &Workspace, p: &Value) -> Result<Value> {
    let pid = text(p, "project_id")?;
    let state = load(ws, &pid)?;
    let item = row(&state, p)?;
    let snapshot = Snapshot::load(ws, &pid)?;
    let result = inspect(&snapshot, item)?;
    if p["token"] != result["token"] {
        return Err(error("STALE", "点検対象が変わりました。再探索してください"));
    }
    let nid = text(p, "node_id")?;
    if !result["targets"]
        .as_array()
        .unwrap()
        .iter()
        .any(|t| t["node_id"] == nid)
    {
        return Err(error("SCOPE", "影響先の場面を選んでください"));
    }
    // Include the affected scene, explicit path documents, and narrative neighbours.
    let scenes = snapshot.scenes();
    let pos = scenes.iter().position(|id| id == &nid).unwrap();
    let target = result["targets"]
        .as_array()
        .unwrap()
        .iter()
        .find(|t| t["node_id"] == nid)
        .unwrap();
    let mut ids = vec![nid.clone(), text(item, "node_id")?];
    if pos > 0 {
        ids.push(scenes[pos - 1].clone());
    }
    if pos + 1 < scenes.len() {
        ids.push(scenes[pos + 1].clone());
    }
    for edge in target["path"].as_array().unwrap() {
        ids.push(text(edge, "to")?);
    }
    let mut seen = HashSet::new();
    let mut docs = Vec::new();
    let mut bytes = 0;
    for id in ids {
        if !seen.insert(id.clone()) {
            continue;
        }
        let doc = snapshot.doc(&id)?;
        bytes += doc["content"].as_str().unwrap().len();
        if bytes > 1024 * 1024 {
            return Err(error(
                "LIMIT",
                "周辺原稿は1MiBまでです。原文を開いて個別に確認してください",
            ));
        }
        docs.push(json!({"node_id":id,"title":snapshot.node(&id)?["title"],"revision":doc["revision"],"content":doc["content"]}));
    }
    Ok(
        json!({"token":snapshot.revision,"documents":docs,"kind":"author_manual_review","semantic_guarantee":false}),
    )
}
pub fn confirm(ws: &Workspace, p: &Value) -> Result<Value> {
    store::fields(
        p,
        &["project_id", "revision", "id", "node_id", "token", "note"],
    )?;
    // Recompute exactly what the author opened; stale acknowledgements cannot succeed.
    context(ws, p)?;
    let pid = text(p, "project_id")?;
    let mut state = load(ws, &pid)?;
    let nid = text(p, "node_id")?;
    let note = store::string(p, "note", 4000)?;
    if note.trim().is_empty() {
        return Err(error("SCHEMA", "確認結果を記録してください"));
    }
    let item = state["data"]["items"]
        .as_array_mut()
        .unwrap()
        .iter_mut()
        .find(|r| r["id"] == p["id"])
        .ok_or("NOT_FOUND: change")?;
    item["checks"][nid] = json!({"token":p["token"],"note":note,"checked_at":timestamp()});
    store::write(ws, p, "change-impact", &state["data"])?;
    scan(ws, p)
}
