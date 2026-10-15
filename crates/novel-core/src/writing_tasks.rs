use crate::{model::Workspace, storage::*, writing_store as store};
use serde_json::{json, Value};
use std::{collections::HashSet, fs};
fn name(p: &Value) -> Result<String> {
    let tid = text(p, "task_id")?;
    store::uuid(&tid)?;
    Ok(format!("tasks/{tid}"))
}
pub fn get(ws: &Workspace, p: &Value) -> Result<Value> {
    store::read(ws, &text(p, "project_id")?, &name(p)?, Value::Null)
}
pub fn fingerprint(ids: &[Value]) -> Result<String> {
    let mut nodes: Vec<&str> = ids
        .iter()
        .map(|v| v.as_str().ok_or("SCHEMA: scope".to_owned()))
        .collect::<Result<_>>()?;
    nodes.sort_unstable();
    nodes.dedup();
    Ok(hash(nodes.join("\n").as_bytes()))
}
/// Validate and prepare without committing, so native compound operations can
/// include a task in their own recovery journal before changing any manuscript.
pub(crate) fn prepare_plan(ws: &Workspace, p: &Value) -> Result<Value> {
    let pid = text(p, "project_id")?;
    let tid = text(p, "task_id")?;
    store::uuid(&tid)?;
    if !get(ws, p)?["data"].is_null() {
        return Err(error("CONFLICT", "同じタスクが既に存在します"));
    }
    let goal = store::string(p, "goal", 65536)?;
    if goal.trim().is_empty() {
        return Err(error("SCHEMA", "作業の目的を入力してください"));
    }
    let scope = p["scope"].as_array().ok_or("SCHEMA: scope")?;
    if scope.is_empty() || scope.len() > 10000 {
        return Err(error("LIMIT", "作業範囲を指定してください"));
    }
    let mut unique = HashSet::new();
    let mut sources = serde_json::Map::new();
    for n in scope {
        let nid = n.as_str().ok_or("SCHEMA: node")?;
        if !unique.insert(nid) {
            return Err(error("SCHEMA", "作業範囲の重複"));
        }
        let d = ws.read(&json!({"project_id":pid,"node_id":nid}))?;
        sources.insert(nid.to_owned(), d["revision"].clone());
    }
    if let Some(sid) = p["parent_session_id"].as_str() {
        store::uuid(sid)?;
    }
    let steps = p["steps"].as_array().ok_or("SCHEMA: steps")?;
    if steps.is_empty() || steps.len() > 32 {
        return Err(error("LIMIT", "手順は1から32件までです"));
    }
    let mut rows = Vec::new();
    for title in steps {
        let title = title
            .as_str()
            .filter(|s| !s.is_empty() && s.len() <= 512)
            .ok_or("SCHEMA: step")?;
        rows.push(json!({"id":id(),"title":title,"state":"pending","evidence_refs":[]}));
    }
    let folder = safe(&ws.project(&pid)?, ".novel/writing/tasks")?;
    if folder.is_dir()
        && fs::read_dir(folder)
            .map_err(|e| e.to_string())?
            .filter_map(|e| e.ok())
            .count()
            >= 256
    {
        return Err(error("LIMIT", "作業記録は256件までです"));
    }
    let data = json!({"schema_version":1,"id":tid,"project_id":pid,"goal":goal,"scope":scope,"scope_fingerprint":fingerprint(scope)?,"source_revisions":sources,
        "parent_session_id":p["parent_session_id"],"steps":rows,"state":"pending","question":null,"answers":[],"operations":[],"budget":{"turns":0,"tools":0,"wall_ms":0},"created_at":timestamp()});
    Ok(data)
}
pub fn plan(ws: &Workspace, p: &Value) -> Result<Value> {
    let data = prepare_plan(ws, p)?;
    store::write(
        ws,
        &json!({"project_id":text(p,"project_id")?,"revision":""}),
        &name(p)?,
        &data,
    )
}
pub fn list(ws: &Workspace, p: &Value) -> Result<Value> {
    let root = ws.project(&text(p, "project_id")?)?;
    let dir = safe(&root, ".novel/writing/tasks")?;
    let mut rows = Vec::new();
    if dir.is_dir() {
        for e in fs::read_dir(dir).map_err(|e| e.to_string())? {
            let e = e.map_err(|e| e.to_string())?;
            let id = e
                .path()
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or("")
                .to_owned();
            if store::uuid(&id).is_err() {
                continue;
            }
            let s = get(ws, &json!({"project_id":p["project_id"],"task_id":id}))?;
            rows.push(json!({"id":id,"goal":s["data"]["goal"],"state":s["data"]["state"],"budget":s["data"]["budget"],"created_at":s["data"]["created_at"]}));
            if rows.len() > 256 {
                return Err(error("LIMIT", "作業件数の上限"));
            }
        }
    }
    rows.sort_by_key(|v| {
        (
            std::cmp::Reverse(v["created_at"].as_u64().unwrap_or(0)),
            v["id"].as_str().unwrap_or("").to_owned(),
        )
    });
    Ok(json!(rows))
}
fn save(ws: &Workspace, p: &Value, state: Value) -> Result<Value> {
    store::write(ws, p, &name(p)?, &state)
}
pub fn resume(ws: &Workspace, p: &Value) -> Result<Value> {
    let mut state = get(ws, p)?["data"].clone();
    if state.is_null() {
        return Err(error("NOT_FOUND", "作業がありません"));
    }
    if state["state"] == "waiting" {
        return Err(error("WAITING", "著者の回答を待っています"));
    }
    if state["state"] == "done" || state["state"] == "cancelled" {
        return Err(error("STATE", "終了した作業は再開できません"));
    }
    let budget = &state["budget"];
    if budget["turns"].as_u64().unwrap_or(10) >= 10
        || budget["tools"].as_u64().unwrap_or(32) >= 32
        || budget["wall_ms"].as_u64().unwrap_or(120000) >= 120000
    {
        return Err(error("BUDGET", "作業全体の予算に達しています"));
    }
    let mut changed = false;
    if let Some(ids) = p["node_ids"].as_array() {
        let original: HashSet<_> = state["scope"]
            .as_array()
            .ok_or("SCHEMA: scope")?
            .iter()
            .filter_map(Value::as_str)
            .collect();
        if ids.is_empty()
            || ids.len() > 10000
            || ids
                .iter()
                .any(|v| v.as_str().is_none_or(|id| !original.contains(id)))
        {
            return Err(error(
                "PERMISSION",
                "再開時に作業の許可範囲を広げることはできません",
            ));
        }
        let fingerprint = fingerprint(ids)?;
        changed = state["scope_fingerprint"].as_str() != Some(&fingerprint);
        let retained: HashSet<_> = ids.iter().filter_map(Value::as_str).collect();
        state["source_revisions"]
            .as_object_mut()
            .ok_or("SCHEMA: sources")?
            .retain(|id, _| retained.contains(id.as_str()));
        state["scope"] = json!(ids);
        state["scope_fingerprint"] = json!(fingerprint);
    }
    let sources = state["source_revisions"]
        .as_object_mut()
        .ok_or("SCHEMA: sources")?;
    for (nid, rev) in sources {
        let d = ws.read(&json!({"project_id":p["project_id"],"node_id":nid}))?;
        if d["revision"] != *rev {
            *rev = d["revision"].clone();
            changed = true;
        }
    }
    for step in state["steps"].as_array_mut().ok_or("SCHEMA: steps")? {
        if step["state"] == "running" || (changed && step["state"] == "done") {
            step["state"] = json!("stale");
        }
    }
    state["state"] = json!("pending");
    state["last_resumed_at"] = json!(timestamp());
    state["requires_new_grant"] = json!(true);
    save(ws, p, state)
}
pub fn update(ws: &Workspace, p: &Value) -> Result<Value> {
    let mut state = get(ws, p)?["data"].clone();
    if state.is_null() {
        return Err(error("NOT_FOUND", "作業がありません"));
    }
    let change = &p["change"];
    store::fields(
        change,
        &[
            "step_id",
            "state",
            "evidence_refs",
            "budget_delta",
            "operation_id",
        ],
    )?;
    if matches!(
        state["state"].as_str(),
        Some("waiting" | "done" | "cancelled")
    ) {
        return Err(error("STATE", "現在の作業状態では更新できません"));
    }
    let op = store::string(change, "operation_id", 36)?;
    store::uuid(op)?;
    if state["operations"]
        .as_array()
        .ok_or("SCHEMA: operations")?
        .iter()
        .any(|v| v.as_str() == Some(op))
    {
        return get(ws, p);
    }
    let delta = &change["budget_delta"];
    store::fields(delta, &["turns", "tools", "wall_ms"])?;
    for (key, limit) in [("turns", 10), ("tools", 32), ("wall_ms", 120000)] {
        let value = state["budget"][key]
            .as_u64()
            .ok_or("SCHEMA: budget")?
            .checked_add(delta[key].as_u64().ok_or("SCHEMA: budget_delta")?)
            .ok_or("BUDGET: overflow")?;
        if value > limit {
            return Err(error("BUDGET", "作業全体の予算を超えています"));
        }
        state["budget"][key] = json!(value);
    }
    let sid = text(change, "step_id")?;
    let next = text(change, "state")?;
    if !["pending", "running", "done", "stale"].contains(&next.as_str()) {
        return Err(error("SCHEMA", "手順の状態"));
    }
    let refs = change["evidence_refs"]
        .as_array()
        .ok_or("SCHEMA: evidence_refs")?;
    if refs.len() > 64
        || refs
            .iter()
            .any(|v| v.as_str().is_none_or(|s| s.len() > 128))
    {
        return Err(error("SCHEMA", "根拠参照"));
    }
    if next == "done" && refs.is_empty() {
        return Err(error(
            "EVIDENCE",
            "手順を終えるには取得・指摘・提案の根拠が必要です",
        ));
    }
    let step = state["steps"]
        .as_array_mut()
        .ok_or("SCHEMA: steps")?
        .iter_mut()
        .find(|v| v["id"].as_str() == Some(&sid))
        .ok_or("NOT_FOUND: step")?;
    if step["kind"] == "author_review" {
        return Err(error(
            "PERMISSION",
            "著者の確認はAIの手順更新では完了できません",
        ));
    }
    step["state"] = json!(next);
    step["evidence_refs"] = json!(refs);
    state["operations"].as_array_mut().unwrap().push(json!(op));
    if state["operations"].as_array().unwrap().len() > 256 {
        return Err(error("LIMIT", "操作記録の上限"));
    }
    state["state"] = json!(if state["steps"]
        .as_array()
        .unwrap()
        .iter()
        .all(|v| v["state"] == "done")
    {
        "done"
    } else {
        "running"
    });
    save(ws, p, state)
}
pub fn ask(ws: &Workspace, p: &Value) -> Result<Value> {
    let mut s = get(ws, p)?["data"].clone();
    if s.is_null() {
        return Err(error("NOT_FOUND", "作業がありません"));
    }
    if matches!(s["state"].as_str(), Some("waiting" | "done" | "cancelled")) {
        return Err(error("STATE", "質問を追加できません"));
    }
    let q = &p["question"];
    store::fields(q, &["id", "question", "options", "reason"])?;
    store::uuid(store::string(q, "id", 36)?)?;
    store::string(q, "question", 4096)?;
    store::string(q, "reason", 2048)?;
    let options = q["options"].as_array().ok_or("SCHEMA: options")?;
    if options.len() > 8
        || options
            .iter()
            .any(|v| v.as_str().is_none_or(|s| s.len() > 512))
    {
        return Err(error("SCHEMA", "質問の選択肢"));
    }
    let mut question = q.clone();
    question["source_revisions"] = s["source_revisions"].clone();
    question["scope_fingerprint"] = s["scope_fingerprint"].clone();
    s["question"] = question;
    s["state"] = json!("waiting");
    save(ws, p, s)
}
pub fn answer(ws: &Workspace, p: &Value) -> Result<Value> {
    let mut s = get(ws, p)?["data"].clone();
    if s.is_null() {
        return Err(error("NOT_FOUND", "作業がありません"));
    }
    let aid = text(p, "answer_id")?;
    store::uuid(&aid)?;
    if s["answers"]
        .as_array()
        .ok_or("SCHEMA: answers")?
        .iter()
        .any(|a| a["id"].as_str() == Some(&aid))
    {
        return get(ws, p);
    }
    if s["state"] != "waiting" || s["question"]["id"] != p["question_id"] {
        return Err(error("STATE", "この質問は終了しています"));
    }
    let value = store::string(p, "answer", 4096)?;
    if value.trim().is_empty() {
        return Err(error("SCHEMA", "回答を入力してください"));
    }
    let record =
        json!({"id":aid,"question_id":p["question_id"],"answer":value,"answered_at":timestamp()});
    if s["answers"].as_array().ok_or("SCHEMA: answers")?.len() >= 64 {
        return Err(error("LIMIT", "著者への質問は作業あたり64件までです"));
    }
    s["answers"].as_array_mut().unwrap().push(record);
    s["question"] = Value::Null;
    s["state"] = json!("pending");
    s["requires_new_grant"] = json!(true);
    save(ws, p, s)
}
pub fn cancel(ws: &Workspace, p: &Value) -> Result<Value> {
    let mut s = get(ws, p)?["data"].clone();
    if s.is_null() {
        return Err(error("NOT_FOUND", "作業がありません"));
    }
    s["state"] = json!("cancelled");
    s["question"] = Value::Null;
    save(ws, p, s)
}
/// Main writes durable result receipts before acknowledging a tool. No grant or
/// budget is stored in a receipt; resume always validates the new run separately.
pub fn record(ws: &Workspace, p: &Value) -> Result<Value> {
    let mut s = get(ws, p)?["data"].clone();
    if s.is_null() {
        return Err(error("NOT_FOUND", "作業がありません"));
    }
    if matches!(s["state"].as_str(), Some("done" | "cancelled")) {
        return Err(error("STATE", "終了した作業です"));
    }
    let receipt = &p["receipt"];
    store::fields(receipt, &["id", "kind", "key", "reference", "step_index"])?;
    store::uuid(store::string(receipt, "id", 36)?)?;
    let kind = store::string(receipt, "kind", 32)?;
    if !["read", "findings", "proposal", "review", "memory"].contains(&kind) {
        return Err(error("SCHEMA", "作業結果の種類"));
    }
    store::string(receipt, "key", 128)?;
    store::string(receipt, "reference", 128)?;
    if s["results"].is_null() {
        s["results"] = json!([]);
    }
    let results = s["results"].as_array_mut().ok_or("SCHEMA: results")?;
    if results
        .iter()
        .any(|r| r["key"] == receipt["key"] && r["kind"] == receipt["kind"])
    {
        return get(ws, p);
    }
    if results.len() >= 128 {
        return Err(error("LIMIT", "作業結果は128件までです"));
    }
    results.push(receipt.clone());
    if let Some(index) = receipt["step_index"].as_u64() {
        let steps = s["steps"].as_array_mut().ok_or("SCHEMA: steps")?;
        // The last step is the author's comparison. A model cannot complete it.
        if index as usize >= steps.len().saturating_sub(1) {
            return Err(error("PERMISSION", "著者の確認は自動完了できません"));
        }
        let step = &mut steps[index as usize];
        step["state"] = json!("done");
        step["evidence_refs"] = json!([receipt["reference"]]);
    }
    save(ws, p, s)
}
pub fn declare(ws: &Workspace, p: &Value) -> Result<Value> {
    let mut s = get(ws, p)?["data"].clone();
    if s.is_null() {
        return Err(error("NOT_FOUND", "作業がありません"));
    }
    if matches!(s["state"].as_str(), Some("waiting" | "done" | "cancelled")) {
        return Err(error("STATE", "現在の作業では手順を変更できません"));
    }
    let steps = p["steps"].as_array().ok_or("SCHEMA: steps")?;
    if steps.is_empty() || steps.len() > 31 {
        return Err(error("LIMIT", "AIの手順は1から31件までです"));
    }
    let allowed: HashSet<_> = s["scope"]
        .as_array()
        .ok_or("SCHEMA: scope")?
        .iter()
        .filter_map(Value::as_str)
        .collect();
    let mut rows = s["steps"]
        .as_array()
        .ok_or("SCHEMA: steps")?
        .iter()
        .take(s["steps"].as_array().unwrap().len().saturating_sub(1))
        .filter(|step| step["state"] == "done" || step["state"] == "stale")
        .cloned()
        .collect::<Vec<_>>();
    for step in steps {
        store::fields(step, &["title", "kind", "node_ids"])?;
        store::string(step, "title", 512)?;
        if !matches!(step["kind"].as_str(), Some("read" | "verify" | "propose")) {
            return Err(error("SCHEMA", "作業手順の種類"));
        }
        let ids = step["node_ids"].as_array().ok_or("SCHEMA: step nodes")?;
        if ids.is_empty()
            || ids.len() > 32
            || ids
                .iter()
                .any(|v| v.as_str().is_none_or(|id| !allowed.contains(id)))
        {
            return Err(error("PERMISSION", "手順の対象は作業の許可範囲内です"));
        }
        rows.push(json!({"id":id(),"title":step["title"],"kind":step["kind"],"node_ids":ids,"state":"pending","evidence_refs":[]}));
    }
    if rows.len() > 31 {
        return Err(error("LIMIT", "完了・再確認の手順を含め32件までです"));
    }
    let mut author = s["steps"]
        .as_array()
        .unwrap()
        .last()
        .cloned()
        .ok_or("SCHEMA: author step")?;
    author["kind"] = json!("author_review");
    rows.push(author);
    s["steps"] = json!(rows);
    s["plan_declared"] = json!(true);
    save(ws, p, s)
}
pub fn finish(ws: &Workspace, p: &Value) -> Result<Value> {
    let mut s = get(ws, p)?["data"].clone();
    if s.is_null() {
        return Err(error("NOT_FOUND", "作業がありません"));
    }
    if matches!(s["state"].as_str(), Some("waiting" | "cancelled")) {
        return Err(error("STATE", "質問への回答または取消を確認してください"));
    }
    if s["leases"]
        .as_array()
        .is_some_and(|ls| ls.iter().any(|l| l["settled"] != true))
    {
        return Err(error(
            "STATE",
            "実行中または精算未確認の作業は終了できません",
        ));
    }
    s["state"] = json!("done");
    s["author_reviewed_at"] = json!(timestamp());
    let last = s["steps"]
        .as_array_mut()
        .ok_or("SCHEMA: steps")?
        .last_mut()
        .ok_or("SCHEMA: steps")?;
    last["state"] = json!("done");
    last["evidence_refs"] = json!(["author_review"]);
    save(ws, p, s)
}
/// Reserve durably before a Host starts. A crashed, un-settled lease remains charged;
/// only a trusted Main's measured settlement can return unused capacity.
pub fn reserve(ws: &Workspace, p: &Value) -> Result<Value> {
    let mut s = get(ws, p)?["data"].clone();
    if s.is_null() {
        return Err(error("NOT_FOUND", "作業がありません"));
    }
    if matches!(s["state"].as_str(), Some("waiting" | "done" | "cancelled")) {
        return Err(error("STATE", "現在の作業状態では実行枠を確保できません"));
    }
    let run = text(p, "run_id")?;
    store::uuid(&run)?;
    let caps = &p["limits"];
    store::fields(caps, &["turns", "tools", "wall_ms"])?;
    if s["leases"].is_null() {
        s["leases"] = json!([]);
    }
    if let Some(old) = s["leases"]
        .as_array()
        .ok_or("SCHEMA: leases")?
        .iter()
        .find(|l| l["run_id"].as_str() == Some(&run))
    {
        if old["limits"] != *caps {
            return Err(error("CONFLICT", "同じ実行IDで異なる予算は指定できません"));
        }
        return get(ws, p);
    }
    for (key, limit) in [("turns", 10), ("tools", 32), ("wall_ms", 120000)] {
        let value = caps[key]
            .as_u64()
            .filter(|n| *n > 0 && *n <= limit)
            .ok_or("SCHEMA: run budget")?;
        let used = s["budget"][key].as_u64().ok_or("SCHEMA: budget")?;
        if used + value > limit {
            return Err(error("BUDGET", "作業全体の予算を超える実行枠です"));
        }
        s["budget"][key] = json!(used + value);
    }
    s["leases"]
        .as_array_mut()
        .unwrap()
        .push(json!({"run_id":run,"limits":caps,"settled":false,"created_at":timestamp()}));
    s["state"] = json!("running");
    save(ws, p, s)
}
pub fn settle(ws: &Workspace, p: &Value) -> Result<Value> {
    let mut s = get(ws, p)?["data"].clone();
    if s.is_null() {
        return Err(error("NOT_FOUND", "作業がありません"));
    }
    let run = text(p, "run_id")?;
    let actual = &p["actual"];
    store::fields(actual, &["turns", "tools", "wall_ms"])?;
    let leases = s["leases"].as_array_mut().ok_or("SCHEMA: leases")?;
    let lease = leases
        .iter_mut()
        .find(|l| l["run_id"].as_str() == Some(&run))
        .ok_or("NOT_FOUND: execution lease")?;
    if lease["settled"] == true {
        if lease["actual"] != *actual {
            return Err(error("CONFLICT", "同じ実行の精算値が異なります"));
        }
        return get(ws, p);
    }
    let caps = lease["limits"].clone();
    for key in ["turns", "tools", "wall_ms"] {
        if actual[key]
            .as_u64()
            .is_none_or(|n| n > caps[key].as_u64().unwrap_or(0))
        {
            return Err(error("BUDGET", "測定値が確保した実行枠を超えています"));
        }
    }
    lease["settled"] = json!(true);
    lease["actual"] = actual.clone();
    for key in ["turns", "tools", "wall_ms"] {
        let used = s["budget"][key].as_u64().ok_or("SCHEMA: budget")?;
        let refund = caps[key].as_u64().unwrap() - actual[key].as_u64().unwrap();
        s["budget"][key] = json!(used.checked_sub(refund).ok_or("SCHEMA: budget underflow")?);
    }
    if p["outcome"] == "interrupted"
        && !matches!(s["state"].as_str(), Some("waiting" | "done" | "cancelled"))
    {
        s["state"] = json!("interrupted");
    }
    save(ws, p, s)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn questions_answers_and_resume_do_not_reset_budget() {
        let d = tempfile::tempdir().unwrap();
        let ws = Workspace::new(d.path()).unwrap();
        let pid = ws.create("作業").unwrap()["id"].clone();
        let nid = ws
            .add_node(&json!({"project_id":pid,"kind":"scene","title":"場面","content":"猫"}))
            .unwrap()["id"]
            .clone();
        let tid = id();
        let params = json!({"project_id":pid,"task_id":tid,"scope":[nid],"goal":"点検","steps":["取得","提案"]});
        let s = plan(&ws, &params).unwrap();
        let mut p = json!({"project_id":pid,"task_id":tid,"revision":s["revision"],"change":{"operation_id":id(),"step_id":s["data"]["steps"][0]["id"],"state":"running","evidence_refs":[],"budget_delta":{"turns":3,"tools":8,"wall_ms":5000}}});
        let s = update(&ws, &p).unwrap();
        p["revision"] = s["revision"].clone();
        let qid = id();
        p["question"] = json!({"id":qid,"question":"読者も知っていますか","reason":"開示の確認","options":["はい","いいえ"]});
        let s = ask(&ws, &p).unwrap();
        p["revision"] = s["revision"].clone();
        assert!(resume(&ws, &p).unwrap_err().starts_with("WAITING"));
        p["answer_id"] = json!(id());
        p["question_id"] = json!(qid);
        p["answer"] = json!("いいえ");
        let s = answer(&ws, &p).unwrap();
        p["revision"] = s["revision"].clone();
        let s = resume(&ws, &p).unwrap();
        assert_eq!(s["data"]["budget"]["turns"], 3);
        assert_eq!(s["data"]["steps"][0]["state"], "stale");
    }
}
