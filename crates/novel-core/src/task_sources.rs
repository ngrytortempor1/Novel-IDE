//! Author-selected source revisions per task step. No manuscript mutation or AI grant.
use crate::{
    model::Workspace, research, source_clips, storage::*, writing_store as store, writing_tasks,
};
use serde_json::{json, Value};
use std::collections::HashSet;

fn task(ws: &Workspace, p: &Value) -> Result<Value> {
    let state = writing_tasks::get(ws, p)?;
    if state["data"].is_null() {
        return Err(error("NOT_FOUND", "工程がありません"));
    }
    if state["data"]["id"] != p["task_id"] || state["data"]["project_id"] != p["project_id"] {
        return Err(error("SCHEMA", "工程の所有者が異なります"));
    }
    Ok(state)
}
fn name(p: &Value) -> Result<String> {
    let tid = store::string(p, "task_id", 36)?;
    store::uuid(tid)?;
    Ok(format!("task-sources/{tid}"))
}
fn load(ws: &Workspace, p: &Value) -> Result<Value> {
    let state = store::read(
        ws,
        &text(p, "project_id")?,
        &name(p)?,
        json!({"schema_version":1,"project_id":p["project_id"],"task_id":p["task_id"],"generation":0,"steps":[],"operations":[]}),
    )?;
    let data = &state["data"];
    store::fields(
        data,
        &[
            "schema_version",
            "project_id",
            "task_id",
            "generation",
            "steps",
            "operations",
        ],
    )?;
    if data["generation"].as_u64().is_none() {
        return Err(error("SCHEMA", "資料参照の世代"));
    }
    if data["project_id"] != p["project_id"] || data["task_id"] != p["task_id"] {
        return Err(error("SCHEMA", "資料参照の所有者が異なります"));
    }
    let steps = data["steps"].as_array().ok_or("SCHEMA: source steps")?;
    let operations = data["operations"]
        .as_array()
        .ok_or("SCHEMA: source operations")?;
    if steps.len() > 128 || operations.len() > 64 {
        return Err(error("LIMIT", "工程の資料参照上限"));
    }
    let mut step_ids = HashSet::new();
    for step in steps {
        store::fields(step, &["step_id", "sources"])?;
        let sid = store::string(step, "step_id", 36)?;
        store::uuid(sid)?;
        if !step_ids.insert(sid) {
            return Err(error("SCHEMA", "参照手順の重複"));
        }
        validate_refs(&step["sources"])?;
    }
    let mut ids = HashSet::new();
    for op in operations {
        store::fields(op, &["id", "digest"])?;
        let id = store::string(op, "id", 36)?;
        store::uuid(id)?;
        store::revision(op, "digest")?;
        if !ids.insert(id) {
            return Err(error("SCHEMA", "資料参照操作の重複"));
        }
    }
    Ok(state)
}
fn validate_refs(value: &Value) -> Result<()> {
    let refs = value.as_array().ok_or("SCHEMA: sources")?;
    if refs.len() > 32 {
        return Err(error("LIMIT", "1手順の参照資料は32件までです"));
    }
    let mut unique = HashSet::new();
    for row in refs {
        store::fields(row, &["source_id", "source_revision"])?;
        let id = store::string(row, "source_id", 36)?;
        store::uuid(id)?;
        store::revision(row, "source_revision")?;
        if !unique.insert(id) {
            return Err(error("SCHEMA", "参照資料の重複"));
        }
    }
    Ok(())
}
fn find_source<'a>(data: &'a Value, sid: &str) -> Result<Option<&'a Value>> {
    store::uuid(sid)?;
    let mut found = data["sources"]
        .as_array()
        .ok_or("SCHEMA: sources")?
        .iter()
        .filter(|s| s["id"] == sid);
    let result = found.next();
    if found.next().is_some() {
        return Err(error("SCHEMA", "資料IDが重複しています"));
    }
    Ok(result)
}
/// Hash the exact record and, for a saved Reader article, its actual bytes.
/// Arbitrary asset paths from a source record are never opened here.
fn material(ws: &Workspace, pid: &str, source: &Value) -> Result<(String, Option<String>)> {
    source_clips::validate_record(source)?;
    let mut markdown = None;
    if source["source_type"] == "web_article" && source.get("asset").is_some() {
        let sid = store::string(source, "id", 36)?;
        store::uuid(sid)?;
        let relative = format!("assets/web/{sid}.md");
        if source["asset"] != relative {
            return Err(error("PATH", "記事本文の保存先が異なります"));
        }
        let bytes = store::bounded_bytes(&safe(&ws.project(pid)?, &relative)?, 2 * 1024 * 1024)?;
        markdown = Some(String::from_utf8(bytes).map_err(|_| error("SCHEMA", "記事本文のUTF-8"))?);
    }
    let digest = hash(
        &serde_json::to_vec(
            &json!({"record":source,"article_hash":markdown.as_ref().map(|s|hash(s.as_bytes()))}),
        )
        .map_err(|_| error("SCHEMA", "資料の版"))?,
    );
    Ok((digest, markdown))
}
fn label(source: &Value, revision: &str) -> Value {
    json!({"source_id":source["id"],"source_revision":revision,
        "title":source["title"].as_str().unwrap_or("無題の資料"),"url":source["url"].as_str().unwrap_or(""),
        "kind":source["source_type"].as_str().unwrap_or("note")})
}
pub fn catalog(ws: &Workspace, p: &Value) -> Result<Value> {
    store::fields(
        p,
        &[
            "project_id",
            "query",
            "offset",
            "limit",
            "research_revision",
        ],
    )?;
    let pid = text(p, "project_id")?;
    let data = research::get(ws, &pid)?;
    let offset = p["offset"]
        .as_u64()
        .filter(|n| *n <= 5000)
        .ok_or("SCHEMA: offset")? as usize;
    let limit = p["limit"]
        .as_u64()
        .filter(|n| (1..=16).contains(n))
        .ok_or("SCHEMA: limit")? as usize;
    let query = store::string(p, "query", 256)?.to_lowercase();
    if (offset > 0 || p.get("research_revision").is_some())
        && p["research_revision"] != data["_revision"]
    {
        return Err(error(
            "STALE",
            "資料一覧が変わりました。先頭から再取得してください",
        ));
    }
    let matches: Vec<_> = data["sources"]
        .as_array()
        .ok_or("SCHEMA: sources")?
        .iter()
        .filter(|s| {
            ["title", "url", "id"]
                .iter()
                .any(|k| s[*k].as_str().unwrap_or("").to_lowercase().contains(&query))
        })
        .collect();
    let mut rows = Vec::new();
    for source in matches.iter().skip(offset).take(limit) {
        let sid = store::string(source, "id", 36)?;
        find_source(&data, sid)?;
        let (revision, _) = material(ws, &pid, source)?;
        rows.push(label(source, &revision));
    }
    Ok(
        json!({"research_revision":data["_revision"],"items":rows,"total":matches.len(),"offset":offset}),
    )
}
pub fn get(ws: &Workspace, p: &Value) -> Result<Value> {
    store::fields(p, &["project_id", "task_id", "step_id"])?;
    let sid = store::string(p, "step_id", 36)?;
    store::uuid(sid)?;
    let task = task(ws, p)?;
    let state = load(ws, p)?;
    let data = research::get(ws, &text(p, "project_id")?)?;
    let mut references = Vec::new();
    if let Some(step) = state["data"]["steps"]
        .as_array()
        .unwrap()
        .iter()
        .find(|s| s["step_id"] == sid)
    {
        for row in step["sources"].as_array().unwrap() {
            let source = find_source(&data, store::string(row, "source_id", 36)?)?;
            let mut entry = row.clone();
            entry["current"] = json!(false);
            entry["title"] = json!("削除された資料");
            entry["url"] = json!("");
            if let Some(source) = source {
                entry["title"] = label(source, "")["title"].clone();
                entry["url"] = label(source, "")["url"].clone();
                if let Ok((revision, _)) = material(ws, &text(p, "project_id")?, source) {
                    entry["current"] = json!(row["source_revision"] == revision);
                }
            }
            references.push(entry);
        }
    }
    let steps: Vec<_> = task["data"]["steps"]
        .as_array()
        .ok_or("SCHEMA: task steps")?
        .iter()
        .map(|s| json!({"id":s["id"],"title":s["title"],"state":s["state"]}))
        .collect();
    let step = steps.iter().find(|s| s["id"] == sid);
    let active = matches!(
        task["data"]["state"].as_str(),
        Some("pending" | "running" | "waiting" | "interrupted" | "stale")
    ) && step
        .is_some_and(|s| matches!(s["state"].as_str(), Some("pending" | "running")));
    Ok(
        json!({"revision":state["revision"],"task_revision":task["revision"],"task_id":p["task_id"],
        "task_state":task["data"]["state"],"step_id":sid,"step_active":active,"steps":steps,"references":references}),
    )
}
pub fn update(ws: &Workspace, p: &Value) -> Result<Value> {
    store::fields(
        p,
        &[
            "project_id",
            "task_id",
            "step_id",
            "revision",
            "task_revision",
            "operation_id",
            "sources",
        ],
    )?;
    let operation_id = store::string(p, "operation_id", 36)?;
    store::uuid(operation_id)?;
    let sid = store::string(p, "step_id", 36)?;
    store::uuid(sid)?;
    validate_refs(&p["sources"])?;
    let mut payload = p.clone();
    payload.as_object_mut().unwrap().remove("revision");
    let digest = hash(&serde_json::to_vec(&payload).map_err(|_| error("SCHEMA", "資料参照操作"))?);
    let mut state = load(ws, p)?;
    let request =
        json!({"project_id":p["project_id"],"task_id":p["task_id"],"step_id":p["step_id"]});
    if let Some(op) = state["data"]["operations"]
        .as_array()
        .unwrap()
        .iter()
        .find(|op| op["id"] == operation_id)
    {
        if op["digest"] != digest {
            return Err(error("CONFLICT", "操作IDが別の資料参照に使われています"));
        }
        let mut reply = get(ws, &request)?;
        reply["replayed"] = json!(true);
        return Ok(reply);
    }
    if state["revision"] != p["revision"] {
        return Err(error("CONFLICT", "工程の資料参照が変更されています"));
    }
    let before = get(ws, &request)?;
    if before["task_revision"] != p["task_revision"] {
        return Err(error("CONFLICT", "工程が変更されています"));
    }
    let requested = p["sources"].as_array().unwrap();
    let existed = |row: &Value| {
        before["references"].as_array().unwrap().iter().any(|old| {
            old["source_id"] == row["source_id"] && old["source_revision"] == row["source_revision"]
        })
    };
    let clearing = requested.is_empty();
    if !requested.iter().all(existed) && before["step_active"] != true {
        return Err(error(
            "STATE",
            "終了・変更された手順には参照を追加できません",
        ));
    }
    let data = research::get(ws, &text(p, "project_id")?)?;
    for row in p["sources"].as_array().unwrap() {
        // Removing another reference does not silently accept a stale retained
        // revision. It stays stale in get(), and cannot protect current caches.
        if existed(row) {
            continue;
        }
        let source = find_source(&data, store::string(row, "source_id", 36)?)?
            .ok_or("NOT_FOUND: 参照資料")?;
        let (revision, _) = material(ws, &text(p, "project_id")?, source)?;
        if row["source_revision"] != revision {
            return Err(error(
                "STALE",
                "参照資料が変わっています。原文を確認してください",
            ));
        }
    }
    let steps = state["data"]["steps"].as_array_mut().unwrap();
    steps.retain(|s| s["step_id"] != sid);
    if !clearing {
        if steps.len() >= 128 {
            return Err(error("LIMIT", "工程の参照記録上限"));
        }
        steps.push(json!({"step_id":sid,"sources":p["sources"]}));
    }
    state["data"]["generation"] = json!(state["data"]["generation"]
        .as_u64()
        .unwrap()
        .checked_add(1)
        .ok_or("LIMIT: source generation")?);
    let ops = state["data"]["operations"].as_array_mut().unwrap();
    // Lost replies can replay the last 64 receipts. Older requests still fail
    // CAS, since every committed generation has a distinct revision.
    if ops.len() >= 64 {
        ops.remove(0);
    }
    ops.push(json!({"id":operation_id,"digest":digest}));
    store::write(ws, p, &name(p)?, &state["data"])?;
    let mut reply = get(ws, &request)?;
    reply["replayed"] = json!(false);
    Ok(reply)
}
pub fn read(ws: &Workspace, p: &Value) -> Result<Value> {
    store::fields(p, &["project_id", "source_id", "source_revision"])?;
    let pid = text(p, "project_id")?;
    let expected = store::revision(p, "source_revision")?;
    let data = research::get(ws, &pid)?;
    let source =
        find_source(&data, store::string(p, "source_id", 36)?)?.ok_or("NOT_FOUND: 参照資料")?;
    let (revision, markdown) = material(ws, &pid, source)?;
    if revision != expected {
        return Err(error("STALE", "資料の版が変わっています"));
    }
    Ok(json!({"source":source,"source_revision":revision,"markdown":markdown}))
}
pub fn check(ws: &Workspace, p: &Value) -> Result<Value> {
    let material = read(ws, p)?;
    Ok(label(
        &material["source"],
        store::string(&material, "source_revision", 64)?,
    ))
}
