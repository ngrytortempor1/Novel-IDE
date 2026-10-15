//! Incident metadata only. Draft bodies stay in the existing recovery journal;
//! neither capture nor inspection applies a draft, settles a lease, or grants AI.
use crate::{
    model::Workspace, recovery, sessions, storage::*, writing_store as store, writing_tasks,
};
use serde_json::{json, Value};
use std::collections::HashSet;

fn load(ws: &Workspace) -> Result<Value> {
    let path = safe(&ws.root, "runtime-resume.json")?;
    if !path.exists() {
        return Ok(json!({"data":{"schema_version":1,"items":[]},"revision":""}));
    }
    let bytes = store::bounded_bytes(&path, 1024 * 1024)?;
    let data: Value = serde_json::from_slice(&bytes).map_err(|_| {
        error(
            "SCHEMA",
            "保護停止の再開票が破損しています。元の記録を保持します",
        )
    })?;
    if data["schema_version"] != 1 {
        return Err(error("VERSION", "未対応の保護停止再開票です"));
    }
    let items = data["items"].as_array().ok_or("SCHEMA: resume items")?;
    if items.len() > 8 {
        return Err(error("LIMIT", "保護停止の再開票は8件までです"));
    }
    let mut ids = HashSet::new();
    for item in items {
        store::fields(
            item,
            &[
                "id",
                "time",
                "acknowledged",
                "drafts",
                "stage",
                "proposals",
                "omitted",
                "partial",
                "composing",
            ],
        )?;
        let id = store::string(item, "id", 36)?;
        store::uuid(id)?;
        if !ids.insert(id)
            || item["acknowledged"].as_bool().is_none()
            || item["time"].as_u64().is_none()
            || item["partial"].as_bool().is_none()
            || item["composing"].as_bool().is_none()
            || item["omitted"].as_u64().is_none_or(|v| v > 10000)
            || item["drafts"].as_array().is_none_or(|a| a.len() > 64)
            || item["proposals"].as_array().is_none_or(|a| a.len() > 32)
        {
            return Err(error("SCHEMA", "保護停止再開票の形式"));
        }
        for d in item["drafts"].as_array().unwrap() {
            store::fields(
                d,
                &[
                    "project_id",
                    "node_id",
                    "base_revision",
                    "recovery_revision",
                    "status",
                    "verified",
                ],
            )?;
            validate_draft(d)?;
            if d["verified"].as_bool().is_none() {
                return Err(error("SCHEMA", "退避の照合状態"));
            }
        }
        if !item["stage"].is_null() {
            store::fields(
                &item["stage"],
                &[
                    "project_id",
                    "task_id",
                    "session_id",
                    "run_id",
                    "task_revision",
                    "question_id",
                    "steps",
                    "checkpoint_revision",
                ],
            )?;
            store::uuid(store::string(&item["stage"], "project_id", 36)?)?;
            for key in ["task_id", "session_id", "run_id"] {
                if !item["stage"][key].is_null() {
                    store::uuid(store::string(&item["stage"], key, 36)?)?;
                }
            }
            if !item["stage"]["task_revision"].is_null() {
                store::revision(&item["stage"], "task_revision")?;
            }
            if !item["stage"]["checkpoint_revision"].is_null()
                && item["stage"]["checkpoint_revision"] != ""
            {
                store::revision(&item["stage"], "checkpoint_revision")?;
            }
            if !item["stage"]["question_id"].is_null() {
                store::uuid(store::string(&item["stage"], "question_id", 36)?)?;
            }
            if let Some(steps) = item["stage"]["steps"].as_array() {
                if steps.len() > 32 {
                    return Err(error("LIMIT", "工程の上限"));
                }
                for s in steps {
                    store::fields(s, &["id", "state"])?;
                    store::uuid(store::string(s, "id", 36)?)?;
                    store::string(s, "state", 32)?;
                }
            } else if item["stage"].get("steps").is_some() {
                return Err(error("SCHEMA", "工程の状態"));
            }
        }
        for proposal in item["proposals"].as_array().unwrap() {
            store::fields(
                proposal,
                &["id", "project_id", "node_id", "revision", "digest"],
            )?;
            for key in ["id", "project_id", "node_id"] {
                store::uuid(store::string(proposal, key, 36)?)?;
            }
            store::revision(proposal, "revision")?;
            store::revision(proposal, "digest")?;
        }
    }
    Ok(json!({"data":data,"revision":hash(&bytes)}))
}
fn save(ws: &Workspace, data: &Value) -> Result<()> {
    let bytes = serde_json::to_vec(data).map_err(|e| e.to_string())?;
    if bytes.len() > 1024 * 1024 {
        return Err(error("LIMIT", "保護停止再開票の容量上限"));
    }
    atomic(&safe(&ws.root, "runtime-resume.json")?, &bytes)
}
fn validate_draft(d: &Value) -> Result<()> {
    for key in ["project_id", "node_id"] {
        store::uuid(store::string(d, key, 36)?)?;
    }
    store::revision(d, "base_revision")?;
    if !d["recovery_revision"].is_null() {
        store::revision(d, "recovery_revision")?;
    }
    if !matches!(
        d["status"].as_str(),
        Some("saved" | "deferred" | "conflict" | "failed" | "unreviewed")
    ) {
        return Err(error("SCHEMA", "退避状態"));
    }
    Ok(())
}
fn stage(ws: &Workspace, input: &Value) -> Result<Value> {
    if input.is_null() {
        return Ok(Value::Null);
    }
    store::fields(input, &["project_id", "task_id", "session_id", "run_id"])?;
    let pid = store::string(input, "project_id", 36)?;
    store::uuid(pid)?;
    for key in ["task_id", "session_id", "run_id"] {
        if !input[key].is_null() {
            store::uuid(store::string(input, key, 36)?)?;
        }
    }
    let mut out = input.clone();
    if input["task_id"].is_string() {
        match writing_tasks::get(ws, input) {
            Ok(task) if !task["data"].is_null() => {
                out["task_revision"] = task["revision"].clone();
                out["question_id"] = task["data"]["question"]["id"].clone();
                if !out["question_id"].is_null() {
                    store::uuid(store::string(&out, "question_id", 36)?)?;
                }
                let steps = task["data"]["steps"].as_array().ok_or("SCHEMA: steps")?;
                if steps.len() > 32 {
                    return Err(error("LIMIT", "工程の上限"));
                }
                let mut selected = Vec::new();
                for s in steps {
                    let id = store::string(s, "id", 36)?;
                    store::uuid(id)?;
                    let state = store::string(s, "state", 32)?;
                    if ![
                        "pending",
                        "running",
                        "waiting",
                        "done",
                        "cancelled",
                        "stale",
                        "interrupted",
                    ]
                    .contains(&state)
                    {
                        return Err(error("SCHEMA", "工程の状態"));
                    }
                    selected.push(json!({"id":id,"state":state}));
                }
                out["steps"] = json!(selected);
            }
            _ => out["task_revision"] = Value::Null,
        }
    }
    if input["session_id"].is_string() {
        out["checkpoint_revision"] = sessions::checkpoint_revision(ws, input)
            .map(|v| v["revision"].clone())
            .unwrap_or(Value::Null);
    }
    Ok(out)
}

pub fn capture(ws: &Workspace, p: &Value, proposals: &[&Value]) -> Result<Value> {
    store::fields(
        p,
        &["id", "drafts", "stage", "omitted", "partial", "composing"],
    )?;
    let id = store::string(p, "id", 36)?;
    store::uuid(id)?;
    let drafts = p["drafts"].as_array().ok_or("SCHEMA: drafts")?;
    if drafts.len() > 32 || proposals.len() > 32 {
        return Err(error("LIMIT", "再開票の対象件数"));
    }
    let omitted = p["omitted"]
        .as_u64()
        .filter(|v| *v <= 10000)
        .ok_or("SCHEMA: omitted")?;
    let composing = p["composing"].as_bool().ok_or("SCHEMA: composing")?;
    let partial = p["partial"].as_bool().ok_or("SCHEMA: partial")?;
    let mut state = load(ws)?;
    let rows = state["data"]["items"].as_array_mut().unwrap();
    let previous = rows.iter().find(|r| r["id"] == id).cloned();
    if previous.as_ref().is_some_and(|r| r["acknowledged"] == true) {
        return Err(error("STATE", "確認済みの再開票は上書きしません"));
    }
    if previous.is_none() && rows.len() >= 8 {
        if let Some(index) = rows.iter().position(|r| r["acknowledged"] == true) {
            rows.remove(index);
        } else {
            return Err(error(
                "LIMIT",
                "未確認の保護停止再開票が8件あります。確認後に整理してください",
            ));
        }
    }
    let mut selected = previous
        .as_ref()
        .and_then(|r| r["drafts"].as_array())
        .cloned()
        .unwrap_or_default();
    let mut unique = HashSet::new();
    for d in drafts {
        store::fields(
            d,
            &[
                "project_id",
                "node_id",
                "base_revision",
                "recovery_revision",
                "status",
            ],
        )?;
        validate_draft(d)?;
        let key = (text(d, "project_id")?, text(d, "node_id")?);
        if !unique.insert(key) {
            return Err(error("SCHEMA", "退避対象の重複"));
        }
        let mut record = d.clone();
        record["verified"] = json!(
            d["status"] == "saved"
                && recovery::read(ws, d).is_ok_and(|r| r["revision"] == d["recovery_revision"]
                    && r["base_revision"] == d["base_revision"])
        );
        selected
            .retain(|old| old["project_id"] != d["project_id"] || old["node_id"] != d["node_id"]);
        selected.push(record);
    }
    if selected.len() > 64 {
        return Err(error("LIMIT", "退避対象の合計上限"));
    }
    let stage = if let Some(old) = previous.as_ref().filter(|r| !r["stage"].is_null()) {
        old["stage"].clone()
    } else {
        stage(ws, &p["stage"])?
    };
    let proposals = if let Some(old) = &previous {
        old["proposals"].clone()
    } else {
        let mut refs = Vec::new();
        for v in proposals {
            for key in ["id", "project_id", "node_id"] {
                store::uuid(store::string(v, key, 36)?)?;
            }
            store::revision(v, "revision")?;
            store::revision(v, "digest")?;
            refs.push(json!({"id":v["id"],"project_id":v["project_id"],"node_id":v["node_id"],"revision":v["revision"],"digest":v["digest"]}));
        }
        json!(refs)
    };
    let omitted = omitted.max(
        previous
            .as_ref()
            .and_then(|r| r["omitted"].as_u64())
            .unwrap_or(0),
    );
    let partial = partial
        || composing
        || omitted > 0
        || selected.iter().any(|d| d["verified"] != true)
        || (!stage.is_null()
            && ((stage["task_id"].is_string() && !stage["task_revision"].is_string())
                || (stage["session_id"].is_string()
                    && (!stage["checkpoint_revision"].is_string()
                        || stage["checkpoint_revision"] == ""))));
    let ticket = json!({"id":id,"time":previous.as_ref().map(|r| r["time"].clone()).unwrap_or_else(|| json!(timestamp())),
        "acknowledged":false,"drafts":selected,"stage":stage,"proposals":proposals,"omitted":omitted,"partial":partial,"composing":composing});
    rows.retain(|r| r["id"] != id);
    rows.push(ticket);
    save(ws, &state["data"])?;
    list(ws)
}
pub fn list(ws: &Workspace) -> Result<Value> {
    let state = load(ws)?;
    Ok(json!({"revision":state["revision"],"items":state["data"]["items"]}))
}
pub fn inspect(ws: &Workspace, p: &Value, proposals: &[&Value]) -> Result<Value> {
    let id = store::string(p, "id", 36)?;
    store::uuid(id)?;
    let state = load(ws)?;
    let mut ticket = state["data"]["items"]
        .as_array()
        .unwrap()
        .iter()
        .find(|r| r["id"] == id)
        .ok_or("NOT_FOUND: 再開票")?
        .clone();
    for d in ticket["drafts"].as_array_mut().unwrap() {
        let current = ws
            .node(&text(d, "project_id")?, &text(d, "node_id")?)
            .and_then(|n| {
                document_revision(
                    &ws.project(&text(d, "project_id")?)?,
                    n["path"].as_str().ok_or("SCHEMA: path")?,
                )
            });
        d["disk_state"] = json!(match current {
            Ok(rev) if d["base_revision"] == rev => "unchanged",
            Ok(_) => "changed",
            Err(_) => "unavailable",
        });
        d["recovery_state"] = json!(match recovery::read(ws, d) {
            Ok(r) if r["revision"] == d["recovery_revision"] => "same",
            Ok(_) => "changed",
            Err(_) => "unavailable",
        });
    }
    if !ticket["stage"].is_null() {
        let original = ticket["stage"].clone();
        if original["task_id"].is_string() {
            ticket["stage"]["task_state"] = json!(match writing_tasks::get(ws, &original) {
                Ok(r) if r["data"].is_null() || original["task_revision"].is_null() =>
                    "unavailable",
                Ok(r) if r["revision"] == original["task_revision"] => "unchanged",
                Ok(_) => "changed",
                Err(_) => "unavailable",
            });
        }
        if original["session_id"].is_string() {
            ticket["stage"]["checkpoint_state"] =
                json!(match sessions::checkpoint_revision(ws, &original) {
                    Ok(r) if r["revision"] == original["checkpoint_revision"] => "unchanged",
                    Ok(_) => "changed",
                    Err(_) => "unavailable",
                });
        }
    }
    for proposal in ticket["proposals"].as_array_mut().unwrap() {
        let current = ws
            .node(&text(proposal, "project_id")?, &text(proposal, "node_id")?)
            .and_then(|n| {
                document_revision(
                    &ws.project(&text(proposal, "project_id")?)?,
                    n["path"].as_str().ok_or("SCHEMA: path")?,
                )
            });
        proposal["source_state"] = json!(match current {
            Ok(rev) if proposal["revision"] == rev => "unchanged",
            Ok(_) => "changed",
            Err(_) => "unavailable",
        });
        proposal["pending_state"] =
            json!(match proposals.iter().find(|v| v["id"] == proposal["id"]) {
                Some(v) if v["digest"] == proposal["digest"] => "same",
                Some(_) => "changed",
                None => "not_pending",
            });
    }
    Ok(json!({"revision":state["revision"],"ticket":ticket}))
}
pub fn acknowledge(ws: &Workspace, p: &Value) -> Result<Value> {
    store::fields(p, &["id", "revision", "checks"])?;
    let id = store::string(p, "id", 36)?;
    store::uuid(id)?;
    store::fields(
        &p["checks"],
        &["drafts", "revisions", "questions", "proposals"],
    )?;
    if ["drafts", "revisions", "questions", "proposals"]
        .iter()
        .any(|key| p["checks"][*key] != true)
    {
        return Err(error("STATE", "4項目を確認してから再開票を閉じてください"));
    }
    let mut state = load(ws)?;
    if p["revision"] != state["revision"] {
        return Err(error(
            "CONFLICT",
            "再開票が更新されています。再照合してください",
        ));
    }
    let ticket = state["data"]["items"]
        .as_array_mut()
        .unwrap()
        .iter_mut()
        .find(|r| r["id"] == id)
        .ok_or("NOT_FOUND: 再開票")?;
    ticket["acknowledged"] = json!(true);
    save(ws, &state["data"])?;
    list(ws)
}
