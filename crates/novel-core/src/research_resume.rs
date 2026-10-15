//! A saved citation and its continuation target outlive the browser process.
//! Reading a bookmark never resumes AI or repeats any manuscript mutation.
use crate::{
    model::Workspace, research, source_clips, storage::*, writing_store as store, writing_tasks,
};
use serde_json::{json, Value};
use std::collections::HashSet;

const MAX_ITEMS: usize = 256;
fn load(ws: &Workspace, pid: &str) -> Result<Value> {
    let state = store::read(
        ws,
        pid,
        "research-resume",
        json!({"schema_version":1,"project_id":pid,"items":[]}),
    )?;
    if state["data"]["project_id"] != pid {
        return Err(error("SCHEMA", "取材再開票の作品が異なります"));
    }
    let items = state["data"]["items"]
        .as_array()
        .ok_or("SCHEMA: research resume")?;
    if items.len() > MAX_ITEMS {
        return Err(error("LIMIT", "取材再開票は256件までです"));
    }
    let mut ids = HashSet::new();
    for item in items {
        store::fields(
            item,
            &[
                "id",
                "source_id",
                "source_hash",
                "url",
                "title",
                "task_id",
                "status",
                "created_at",
            ],
        )?;
        let id = store::string(item, "id", 36)?;
        store::uuid(id)?;
        if !ids.insert(id) {
            return Err(error("SCHEMA", "取材再開票IDの重複"));
        }
        store::uuid(store::string(item, "source_id", 36)?)?;
        store::revision(item, "source_hash")?;
        store::string(item, "url", 4096)?;
        store::string(item, "title", 512)?;
        if !item["task_id"].is_null() {
            store::uuid(store::string(item, "task_id", 36)?)?;
        }
        if !matches!(item["status"].as_str(), Some("paused" | "done"))
            || item["created_at"].as_u64().is_none()
        {
            return Err(error("SCHEMA", "取材再開票の状態・日時"));
        }
    }
    Ok(state)
}

fn current_source<'a>(research: &'a Value, source_id: &str) -> Result<&'a Value> {
    research["sources"]
        .as_array()
        .ok_or("SCHEMA: sources")?
        .iter()
        .find(|s| s["id"] == source_id)
        .ok_or_else(|| error("NOT_FOUND", "保存済みの引用がありません"))
}
fn source_matches(research: &Value, item: &Value) -> Result<bool> {
    let id = store::string(item, "source_id", 36)?;
    let Ok(source) = current_source(research, id) else {
        return Ok(false);
    };
    source_clips::validate_record(source)?;
    Ok(source["content_hash"] == item["source_hash"] && source["url"] == item["url"])
}

pub fn list(ws: &Workspace, p: &Value) -> Result<Value> {
    let pid = text(p, "project_id")?;
    let state = load(ws, &pid)?;
    let research = research::get(ws, &pid)?;
    let filter = p["task_id"].as_str();
    if let Some(id) = filter {
        store::uuid(id)?;
    }
    let mut items = Vec::new();
    for item in state["data"]["items"].as_array().unwrap() {
        if filter.is_some_and(|id| item["task_id"] != id) {
            continue;
        }
        let mut row = item.clone();
        row["source_current"] = json!(source_matches(&research, item)?);
        items.push(row);
    }
    items.sort_by_key(|i| std::cmp::Reverse(i["created_at"].as_u64().unwrap_or(0)));
    Ok(json!({"revision":state["revision"],"items":items}))
}

pub fn get(ws: &Workspace, p: &Value) -> Result<Value> {
    let pid = text(p, "project_id")?;
    let id = store::string(p, "id", 36)?;
    store::uuid(id)?;
    let state = load(ws, &pid)?;
    let item = state["data"]["items"]
        .as_array()
        .unwrap()
        .iter()
        .find(|i| i["id"] == id)
        .ok_or("NOT_FOUND: 取材再開票")?;
    let research = research::get(ws, &pid)?;
    if !source_matches(&research, item)? {
        return Err(error(
            "STALE",
            "引用資料が変更・削除されています。資料一覧で確認してください",
        ));
    }
    let source = current_source(&research, store::string(item, "source_id", 36)?)?;
    Ok(json!({"revision":state["revision"],"item":item,
        "source":{"quote":source["quote"],"content_hash":source["content_hash"],"source_type":source["source_type"],"retrieved_at":source["retrieved_at"]}}))
}

pub fn create(ws: &Workspace, p: &Value) -> Result<Value> {
    store::fields(
        p,
        &[
            "project_id",
            "revision",
            "research_revision",
            "id",
            "source_id",
            "task_id",
        ],
    )?;
    let pid = text(p, "project_id")?;
    let id = store::string(p, "id", 36)?;
    store::uuid(id)?;
    let sid = store::string(p, "source_id", 36)?;
    store::uuid(sid)?;
    let mut state = load(ws, &pid)?;
    if let Some(existing) = state["data"]["items"]
        .as_array()
        .unwrap()
        .iter()
        .find(|i| i["id"] == id)
    {
        if existing["source_id"] != sid || existing["task_id"] != p["task_id"] {
            return Err(error("CONFLICT", "再開票IDが別の取材に使われています"));
        }
        // Exactly the same operation may be acknowledged again after a lost reply.
        // get() still checks whether its saved citation is current before closing.
        let mut reply = get(ws, p)?;
        reply["replayed"] = json!(true);
        return Ok(reply);
    }
    if p["revision"] != state["revision"] {
        return Err(error("CONFLICT", "再開票一覧が更新されています"));
    }
    if let Some(tid) = p["task_id"].as_str() {
        store::uuid(tid)?;
        let task = writing_tasks::get(ws, &json!({"project_id":pid,"task_id":tid}))?;
        if task["data"].is_null()
            || matches!(task["data"]["state"].as_str(), Some("done" | "cancelled"))
        {
            return Err(error(
                "STATE",
                "次の工程に使う未終了の作業を選択してください",
            ));
        }
    } else if !p["task_id"].is_null() {
        return Err(error("SCHEMA", "作業ID"));
    }
    let research = research::get(ws, &pid)?;
    if research["_revision"] != p["research_revision"] {
        return Err(error("CONFLICT", "引用資料が更新されています"));
    }
    let source = current_source(&research, sid)?;
    source_clips::validate_record(source)?;
    store::revision(source, "content_hash")?;
    let items = state["data"]["items"].as_array_mut().unwrap();
    if items.len() >= MAX_ITEMS {
        return Err(error("LIMIT", "取材再開票は256件までです"));
    }
    items.push(json!({"id":id,"source_id":sid,"source_hash":source["content_hash"],"url":source["url"],"title":source["title"],
        "task_id":p["task_id"],"status":"paused","created_at":timestamp()}));
    store::write(ws, p, "research-resume", &state["data"])?;
    let mut reply = get(ws, p)?;
    reply["replayed"] = json!(false);
    Ok(reply)
}

pub fn finish(ws: &Workspace, p: &Value) -> Result<Value> {
    store::fields(p, &["project_id", "id", "revision", "completed"])?;
    let pid = text(p, "project_id")?;
    let id = store::string(p, "id", 36)?;
    store::uuid(id)?;
    let completed = p["completed"].as_bool().ok_or("SCHEMA: completed")?;
    let mut state = load(ws, &pid)?;
    let item = state["data"]["items"]
        .as_array_mut()
        .unwrap()
        .iter_mut()
        .find(|i| i["id"] == id)
        .ok_or("NOT_FOUND: 取材再開票")?;
    item["status"] = json!(if completed { "done" } else { "paused" });
    store::write(ws, p, "research-resume", &state["data"])?;
    list(ws, p)
}
