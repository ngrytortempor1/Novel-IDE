//! Authored facts, disclosure and uses. Unknown and stale evidence are not contradictions.
use crate::{model::Workspace, storage::*, story_workspace::Snapshot, writing_store as store};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};

fn array<'a>(value: &'a Value, key: &str, max: usize) -> Result<&'a Vec<Value>> {
    let rows = value[key].as_array().ok_or_else(|| error("SCHEMA", key))?;
    if rows.len() > max {
        return Err(error("LIMIT", key));
    }
    Ok(rows)
}
fn anchor(value: &Value, usage: bool) -> Result<()> {
    store::uuid(store::string(value, "node_id", 36)?)?;
    store::revision(value, "revision")?;
    if usage {
        store::uuid(store::string(value, "id", 36)?)?;
        audience(store::string(value, "audience", 36)?)?;
        let start = value["start"].as_u64().ok_or("SCHEMA: start")?;
        let end = value["end"].as_u64().ok_or("SCHEMA: end")?;
        if end <= start || end > 2 * 1024 * 1024 {
            return Err(error("SCHEMA", "使用箇所の範囲"));
        }
        let quote = store::string(value, "quote", 16000)?;
        if quote.is_empty() {
            return Err(error("SCHEMA", "原文の引用が必要です"));
        }
    }
    Ok(())
}
fn audience(id: &str) -> Result<()> {
    if id == "reader" {
        Ok(())
    } else {
        store::uuid(id)
    }
}
fn validate_fact(fact: &Value) -> Result<()> {
    store::fields(fact, &["id", "text", "reveal", "learns", "uses"])?;
    store::uuid(store::string(fact, "id", 36)?)?;
    if store::string(fact, "text", 4000)?.trim().is_empty() {
        return Err(error("SCHEMA", "事実の説明が必要です"));
    }
    if !fact["reveal"].is_null() {
        store::fields(&fact["reveal"], &["node_id", "revision"])?;
        anchor(&fact["reveal"], false)?;
    }
    let mut characters = HashSet::new();
    for learn in array(fact, "learns", 64)? {
        store::fields(learn, &["character_id", "node_id", "revision"])?;
        store::uuid(store::string(learn, "character_id", 36)?)?;
        if !characters.insert(learn["character_id"].as_str()) {
            return Err(error("SCHEMA", "人物の習得が重複しています"));
        }
        anchor(learn, false)?;
    }
    let mut ids = HashSet::new();
    for usage in array(fact, "uses", 256)? {
        store::fields(
            usage,
            &[
                "id", "audience", "node_id", "revision", "start", "end", "quote",
            ],
        )?;
        anchor(usage, true)?;
        if !ids.insert(usage["id"].as_str()) {
            return Err(error("SCHEMA", "使用IDの重複"));
        }
    }
    Ok(())
}
fn load(ws: &Workspace, pid: &str) -> Result<Value> {
    let state = store::read(
        ws,
        pid,
        "story-knowledge",
        json!({"schema_version":1,"facts":[],"baseline":null}),
    )?;
    let mut ids = HashSet::new();
    for fact in array(&state["data"], "facts", 5)? {
        validate_fact(fact)?;
        if !ids.insert(fact["id"].as_str()) {
            return Err(error("SCHEMA", "事実IDの重複"));
        }
    }
    if !state["data"]["baseline"].is_null() {
        let order = array(&state["data"]["baseline"], "order", 512)?;
        let mut ids = HashSet::new();
        for id in order {
            let id = id.as_str().ok_or("SCHEMA: order")?;
            store::uuid(id)?;
            if !ids.insert(id) {
                return Err(error("SCHEMA", "基準の順序が重複"));
            }
        }
        if let Some(rows) = state["data"]["baseline"].get("checks") {
            let rows = rows.as_array().ok_or("SCHEMA: baseline checks")?;
            if rows.len() > 1280 {
                return Err(error("LIMIT", "基準の判定数"));
            }
            for row in rows {
                anchor(&row["source"], true)?;
                if !matches!(
                    row["status"].as_str(),
                    Some(
                        "needs_review" | "unset" | "before_learning" | "same_scene" | "consistent"
                    )
                ) {
                    return Err(error("SCHEMA", "基準の判定形式"));
                }
            }
        }
    }
    Ok(state)
}
pub fn get(ws: &Workspace, p: &Value) -> Result<Value> {
    load(ws, &text(p, "project_id")?)
}

fn evidence_status(snapshot: &Snapshot, value: &Value) -> &'static str {
    let Some(id) = value["node_id"].as_str() else {
        return "unset";
    };
    let Some(doc) = snapshot.docs.get(id) else {
        return "missing";
    };
    if doc["revision"] != value["revision"] {
        return "stale";
    }
    if value.get("quote").is_some() {
        let start = value["start"].as_u64().unwrap_or(u64::MAX) as usize;
        let end = value["end"].as_u64().unwrap_or(0) as usize;
        if end <= start || value["quote"].as_str().unwrap_or("").chars().count() != end - start {
            return "stale";
        }
        let quote: String = doc["content"]
            .as_str()
            .unwrap()
            .chars()
            .skip(start)
            .take(end - start)
            .collect();
        if quote != value["quote"].as_str().unwrap_or("") {
            return "stale";
        }
    }
    "current"
}
fn validate_current(snapshot: &Snapshot, fact: &Value) -> Result<()> {
    let check = |value: &Value| -> Result<()> {
        let id = store::string(value, "node_id", 36)?;
        if snapshot.node(id)?["kind"] != "scene" {
            return Err(error("SCHEMA", "出典には場面を選んでください"));
        }
        if evidence_status(snapshot, value) != "current" {
            return Err(error(
                "STALE",
                "出典原稿が変わりました。引用を取り直してください",
            ));
        }
        Ok(())
    };
    if !fact["reveal"].is_null() {
        check(&fact["reveal"])?;
    }
    for learn in fact["learns"].as_array().unwrap() {
        check(learn)?;
        if snapshot.node(store::string(learn, "character_id", 36)?)?["kind"] != "character" {
            return Err(error("SCHEMA", "習得者は人物です"));
        }
    }
    for usage in fact["uses"].as_array().unwrap() {
        check(usage)?;
        let a = store::string(usage, "audience", 36)?;
        if a != "reader" && snapshot.node(a)?["kind"] != "character" {
            return Err(error("SCHEMA", "使用者は人物か読者です"));
        }
    }
    Ok(())
}
pub fn save(ws: &Workspace, p: &Value) -> Result<Value> {
    store::fields(p, &["project_id", "revision", "fact"])?;
    let pid = text(p, "project_id")?;
    validate_fact(&p["fact"])?;
    validate_current(&Snapshot::load(ws, &pid)?, &p["fact"])?;
    let mut state = load(ws, &pid)?;
    let facts = state["data"]["facts"].as_array_mut().unwrap();
    if let Some(i) = facts.iter().position(|f| f["id"] == p["fact"]["id"]) {
        facts[i] = p["fact"].clone();
    } else {
        if facts.len() >= 5 {
            return Err(error("LIMIT", "重要な事実は5件までです"));
        }
        facts.push(p["fact"].clone());
    }
    state["data"]["baseline"] = Value::Null;
    store::write(ws, p, "story-knowledge", &state["data"])
}
pub fn remove(ws: &Workspace, p: &Value) -> Result<Value> {
    let mut state = load(ws, &text(p, "project_id")?)?;
    let id = text(p, "id")?;
    state["data"]["facts"]
        .as_array_mut()
        .unwrap()
        .retain(|f| f["id"] != id);
    state["data"]["baseline"] = Value::Null;
    store::write(ws, p, "story-knowledge", &state["data"])
}
pub fn baseline(ws: &Workspace, p: &Value) -> Result<Value> {
    let pid = text(p, "project_id")?;
    let snapshot = Snapshot::load(ws, &pid)?;
    if p["token"] != snapshot.revision {
        return Err(error("STALE", "基準にする原稿が変わりました"));
    }
    let mut state = load(ws, &pid)?;
    state["data"]["baseline"] = json!({"order":snapshot.scenes(),"checks":checks(&snapshot,state["data"]["facts"].as_array().unwrap(),&snapshot.scenes()),"source_token":snapshot.revision,"created_at":timestamp()});
    store::write(ws, p, "story-knowledge", &state["data"])
}
fn event<'a>(fact: &'a Value, who: &str) -> Option<&'a Value> {
    if who == "reader" {
        (!fact["reveal"].is_null()).then_some(&fact["reveal"])
    } else {
        fact["learns"]
            .as_array()
            .unwrap()
            .iter()
            .find(|l| l["character_id"] == who)
    }
}
/// Existing AI reviews receive only current, granted evidence known before the
/// focus scene. No focus or an ungranted POV fails closed; never fall back to a
/// more knowledgeable reader when a character is the review's viewpoint.
pub(crate) fn review_facts(
    ws: &Workspace,
    pid: &str,
    focus: Option<&str>,
    pov: Option<&str>,
    positions: &HashMap<&str, usize>,
    allowed: &HashSet<&str>,
) -> Result<Vec<Value>> {
    let Some(focus) = focus.filter(|id| allowed.contains(id)) else {
        return Ok(vec![]);
    };
    if ws.node(pid, focus)?["kind"] != "scene" {
        return Ok(vec![]);
    }
    let Some(cutoff) = positions.get(focus) else {
        return Ok(vec![]);
    };
    let who = pov.unwrap_or("reader");
    if who != "reader" && !allowed.contains(who) {
        return Ok(vec![]);
    }
    if who != "reader"
        && !ws
            .node(pid, who)
            .ok()
            .is_some_and(|node| node["kind"] == "character")
    {
        return Ok(vec![]);
    }
    let state = load(ws, pid)?;
    let mut rows = Vec::new();
    for fact in state["data"]["facts"].as_array().unwrap() {
        let Some(e) = event(fact, who) else {
            continue;
        };
        let nid = e["node_id"].as_str().unwrap();
        if !allowed.contains(nid) || positions.get(nid).is_none_or(|pos| pos >= cutoff) {
            continue;
        }
        let node = ws.node(pid, nid)?;
        if node["kind"] != "scene" {
            continue;
        }
        if document_revision(
            &ws.project(pid)?,
            node["path"].as_str().ok_or("SCHEMA: path")?,
        )? != e["revision"]
        {
            continue;
        }
        rows.push(json!({"id":fact["id"],"text":fact["text"],"kind":if who == "reader" {"reader"} else {"character"},"character_id":pov,"node_id":nid,"revision":e["revision"],"fact_revision":state["revision"],"authored":true,"position":"scene_start"}));
    }
    Ok(rows)
}
fn checks(snapshot: &Snapshot, facts: &[Value], order: &[String]) -> Vec<Value> {
    let positions: HashMap<_, _> = order
        .iter()
        .enumerate()
        .map(|(i, id)| (id.as_str(), i))
        .collect();
    let mut rows = Vec::new();
    for fact in facts {
        for usage in fact["uses"].as_array().unwrap() {
            let who = usage["audience"].as_str().unwrap();
            let learned = event(fact, who);
            let up = positions.get(usage["node_id"].as_str().unwrap()).copied();
            let lp = learned.and_then(|l| positions.get(l["node_id"].as_str().unwrap()).copied());
            let status = if (who != "reader" && snapshot.node(who).is_err())
                || evidence_status(snapshot, usage) != "current"
                || learned.is_some_and(|e| evidence_status(snapshot, e) != "current")
                || up.is_none()
            {
                "needs_review"
            } else if learned.is_none() {
                "unset"
            } else {
                match (lp, up) {
                    (Some(learn), Some(usage)) if learn > usage => "before_learning",
                    // No invented within-scene ordering.
                    (Some(learn), Some(usage)) if learn == usage => "same_scene",
                    (Some(_), Some(_)) => "consistent",
                    _ => "needs_review",
                }
            };
            rows.push(json!({"fact_id":fact["id"],"use_id":usage["id"],"audience":who,"status":status,"source":usage,"learned_at":learned,"use_position":up,"learn_position":lp}));
        }
    }
    rows
}
pub fn inspect(ws: &Workspace, p: &Value) -> Result<Value> {
    let pid = text(p, "project_id")?;
    let state = load(ws, &pid)?;
    let snapshot = Snapshot::load(ws, &pid)?;
    let facts = state["data"]["facts"].as_array().unwrap();
    let order = snapshot.scenes();
    let current = checks(&snapshot, facts, &order);
    let mut movements = Vec::new();
    let mut previous = Value::Null;
    if let Some(old) = state["data"]["baseline"]["order"].as_array() {
        let old: Vec<String> = old
            .iter()
            .map(|s| s.as_str().unwrap().to_string())
            .collect();
        previous = state["data"]["baseline"]
            .get("checks")
            .cloned()
            .unwrap_or_else(|| json!(checks(&snapshot, facts, &old)));
        for fact in facts {
            let events = std::iter::once(("reader", &fact["reveal"])).chain(
                fact["learns"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .map(|l| (l["character_id"].as_str().unwrap(), l)),
            );
            for (who, e) in events {
                if e.is_null() {
                    continue;
                }
                let before = old.iter().position(|id| e["node_id"] == *id);
                let after = order.iter().position(|id| e["node_id"] == *id);
                if before != after {
                    movements.push(json!({"fact_id":fact["id"],"audience":who,"node_id":e["node_id"],"before":before,"after":after}));
                }
            }
        }
    }
    Ok(
        json!({"revision":state["revision"],"token":snapshot.revision,"checks":current,"previous_checks":previous,"movements":movements,"has_baseline":!state["data"]["baseline"].is_null(),"order":order,"granularity":"scene"}),
    )
}
/// Filter in Core before returning any fact text. This does not grant external callers access.
pub fn view(ws: &Workspace, p: &Value) -> Result<Value> {
    let pid = text(p, "project_id")?;
    let who = store::string(p, "audience", 36)?;
    audience(who)?;
    let snapshot = Snapshot::load(ws, &pid)?;
    if who != "reader" && snapshot.node(who)?["kind"] != "character" {
        return Err(error("SCHEMA", "人物を選んでください"));
    }
    let order = snapshot.scenes();
    let nid = text(p, "node_id")?;
    let cutoff = order
        .iter()
        .position(|id| id == &nid)
        .ok_or("SCHEMA: 場面を選んでください")?;
    let state = load(ws, &pid)?;
    let mut known = Vec::new();
    let mut unknown = 0;
    for fact in state["data"]["facts"].as_array().unwrap() {
        let evidence = event(fact, who);
        // Same-scene evidence has no intra-scene position; exclude it conservatively.
        let visible = evidence.is_some_and(|e| {
            evidence_status(&snapshot, e) == "current"
                && order
                    .iter()
                    .position(|id| e["node_id"] == *id)
                    .is_some_and(|pos| pos < cutoff)
        });
        if visible {
            known.push(json!({"id":fact["id"],"text":fact["text"],"evidence":evidence}));
        } else {
            unknown += 1;
        }
    }
    Ok(
        json!({"known":known,"unknown_count":unknown,"token":snapshot.revision,"position":"場面開始時点"}),
    )
}
