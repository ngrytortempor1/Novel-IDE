//! Author-owned revision records. Reports are immutable, version-bound evidence;
//! reading them later never grants permission to apply old manuscript content.
use crate::{
    annotations, bridge, milestones, model::Workspace, storage::*, task_artifacts, writing_memory,
    writing_store as store, writing_tasks,
};
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashSet};

fn validate_ui(data: &Value) -> Result<()> {
    store::fields(data, &["schema_version", "items"])?;
    if data["schema_version"] != 1 {
        return Err(error("VERSION", "推敲表示の未対応版です"));
    }
    let items = data["items"].as_array().ok_or("SCHEMA: review decisions")?;
    if items.len() > 1000 {
        return Err(error("LIMIT", "推敲の表示記録は1000件までです"));
    }
    let mut keys = HashSet::new();
    for item in items {
        store::fields(item, &["key", "basis", "state"])?;
        let key = store::string(item, "key", 200)?;
        store::string(item, "basis", 200)?;
        if key.is_empty()
            || !keys.insert(key)
            || !matches!(
                item["state"].as_str(),
                Some("pending" | "held" | "resolved")
            )
        {
            return Err(error("SCHEMA", "推敲の表示記録"));
        }
    }
    Ok(())
}
pub fn ui_get(ws: &Workspace, p: &Value) -> Result<Value> {
    let result = store::read(
        ws,
        &text(p, "project_id")?,
        "revision-ui",
        json!({"schema_version":1,"items":[]}),
    )?;
    validate_ui(&result["data"])?;
    Ok(result)
}
pub fn ui_set(ws: &Workspace, p: &Value) -> Result<Value> {
    store::fields(p, &["project_id", "revision", "data", "source_revisions"])?;
    ui_get(ws, p)?;
    validate_ui(&p["data"])?;
    bridge::check_sources(ws, p)?;
    store::write(ws, p, "revision-ui", &p["data"])
}

fn report_name(p: &Value) -> Result<String> {
    let id = store::string(p, "report_id", 36)?;
    store::uuid(id)?;
    Ok(format!("revision-report.{id}"))
}
fn digest(v: &Value) -> Result<String> {
    Ok(hash(&serde_json::to_vec(v).map_err(|e| e.to_string())?))
}
fn unique_ids<'a>(p: &'a Value, key: &str, max: usize) -> Result<Vec<&'a str>> {
    let values = p[key].as_array().ok_or_else(|| error("SCHEMA", key))?;
    if values.len() > max {
        return Err(error("LIMIT", key));
    }
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for v in values {
        let id = v.as_str().ok_or("SCHEMA: ID")?;
        store::uuid(id)?;
        if !seen.insert(id) {
            return Err(error("SCHEMA", "IDが重複しています"));
        }
        out.push(id);
    }
    Ok(out)
}
/// Linear, codepoint-safe enclosing change span. It is deliberately labelled as
/// one enclosing span rather than misrepresented as a minimal edit distance.
fn change_span(before: &str, after: &str) -> Result<Value> {
    let mut prefix_points = 0;
    let mut before_start = 0;
    let mut after_start = 0;
    for (a, b) in before.chars().zip(after.chars()) {
        if a != b {
            break;
        }
        prefix_points += 1;
        before_start += a.len_utf8();
        after_start += b.len_utf8();
    }
    let mut before_end = before.len();
    let mut after_end = after.len();
    for (a, b) in before[before_start..]
        .chars()
        .rev()
        .zip(after[after_start..].chars().rev())
    {
        if a != b {
            break;
        }
        before_end -= a.len_utf8();
        after_end -= b.len_utf8();
    }
    if (before_end - before_start) + (after_end - after_start) > 512 * 1024 {
        return Err(error(
            "LIMIT",
            "比較票の変更範囲は合計512 KiBまでです。文書を分けて比較してください",
        ));
    }
    Ok(
        json!({"kind":"enclosing_span","range_unit":"codepoint","start":prefix_points,
        "before_end":prefix_points+before[before_start..before_end].chars().count(),
        "after_end":prefix_points+after[after_start..after_end].chars().count(),
        "before":&before[before_start..before_end],"after":&after[after_start..after_end],
        "prefix":before[..before_start].chars().rev().take(80).collect::<Vec<_>>().into_iter().rev().collect::<String>(),
        "suffix":before[before_end..].chars().take(80).collect::<String>()}),
    )
}
fn report_preview(ws: &Workspace, p: &Value) -> Result<Value> {
    let pid = text(p, "project_id")?;
    let structure = ws.structure(&pid)?;
    let node = ws.node(&pid, &text(p, "node_id")?)?;
    let old = milestones::read(ws, p)?;
    let current = ws.read(p)?;
    let listed = milestones::list(ws, p)?;
    let milestone = listed
        .as_array()
        .ok_or("SCHEMA: milestones")?
        .iter()
        .find(|m| m["id"] == p["milestone_id"])
        .ok_or("NOT_FOUND: milestone")?;
    if p["body_revision"] != current["revision"] || p["milestone_revision"] != milestone["revision"]
    {
        return Err(error(
            "STALE",
            "比較対象の版が変わりました。比較を開き直してください",
        ));
    }
    let before = old["content"].as_str().ok_or("SCHEMA: before")?;
    let after = current["content"].as_str().ok_or("SCHEMA: after")?;
    let reason = store::string(p, "reason", 16384)?;
    if reason.trim().is_empty() {
        return Err(error("SCHEMA", "採用理由を記入してください"));
    }
    let mut sources = serde_json::Map::new();
    sources.insert(text(p, "node_id")?, current["revision"].clone());
    let mut settings = Vec::new();
    for id in unique_ids(p, "setting_ids", 32)? {
        let n = ws.node(&pid, id)?;
        if !matches!(
            n["kind"].as_str(),
            Some("character" | "location" | "world" | "term" | "note")
        ) {
            return Err(error(
                "SCHEMA",
                "設定として人物・場所・世界観・用語・メモを選んでください",
            ));
        }
        let d = ws.read(&json!({"project_id":pid,"node_id":id}))?;
        let content = d["content"].as_str().ok_or("SCHEMA: setting")?;
        settings.push(json!({"node_id":id,"title":n["title"],"revision":d["revision"],
            "excerpt":content.chars().take(2048).collect::<String>(),"excerpt_only":content.chars().count()>2048}));
        sources.insert(id.to_owned(), d["revision"].clone());
    }
    let snapshot = annotations::list(ws, p)?;
    let mut evidence = Vec::new();
    for id in unique_ids(p, "annotation_ids", 32)? {
        let a = snapshot["data"]["items"]
            .as_array()
            .ok_or("SCHEMA: annotations")?
            .iter()
            .find(|a| a["id"] == id)
            .ok_or("NOT_FOUND: annotation")?;
        if a["node_id"] != p["node_id"] {
            return Err(error("PERMISSION", "比較する文書の注釈を選んでください"));
        }
        let content = if a["body_revision"] == current["revision"] {
            after
        } else if a["body_revision"] == old["revision"] {
            before
        } else {
            return Err(error(
                "STALE",
                "根拠の注釈が比較する2版と一致しません。注釈を再確認してください",
            ));
        };
        let start = a["start"].as_u64().ok_or("SCHEMA: start")? as usize;
        let end = a["end"].as_u64().ok_or("SCHEMA: end")? as usize;
        if end > content.chars().count()
            || content
                .chars()
                .skip(start)
                .take(end - start)
                .collect::<String>()
                != a["exact"]
        {
            return Err(error("STALE", "根拠の引用が比較対象と一致しません"));
        }
        evidence.push(a.clone());
    }
    let data = json!({"schema_version":1,"kind":"revision_report","node_id":p["node_id"],"title":node["title"],
        "milestone_id":p["milestone_id"],"milestone_name":milestone["name"],"milestone_revision":milestone["revision"],
        "before_revision":old["revision"],"after_revision":current["revision"],"change":change_span(before,after)?,
        "reason":reason,"settings":settings,"evidence":evidence,"annotations_revision":snapshot["revision"],
        "structure_revision":structure["_revision"],"source_revisions":sources});
    if serde_json::to_vec(&data).map_err(|e| e.to_string())?.len() > 1024 * 1024 {
        return Err(error(
            "LIMIT",
            "比較票は1 MiBまでです。根拠を絞ってください",
        ));
    }
    bridge::check_sources(ws, &json!({"project_id":pid,"source_revisions":sources}))?;
    if ws.structure(&pid)?["_revision"] != structure["_revision"]
        || annotations::list(ws, p)?["revision"] != snapshot["revision"]
        || milestones::list(ws, p)?
            .as_array()
            .ok_or("SCHEMA: milestones")?
            .iter()
            .find(|m| m["id"] == p["milestone_id"])
            .map(|m| &m["revision"])
            != Some(&milestone["revision"])
    {
        return Err(error(
            "STALE",
            "比較票の作成中に構成・注釈・固定版が変わりました",
        ));
    }
    Ok(json!({"digest":digest(&data)?,"data":data}))
}
pub fn preview(ws: &Workspace, p: &Value) -> Result<Value> {
    report_preview(ws, p)
}
fn validate_report(r: &Value) -> Result<()> {
    store::fields(
        r,
        &[
            "schema_version",
            "kind",
            "node_id",
            "title",
            "milestone_id",
            "milestone_name",
            "milestone_revision",
            "before_revision",
            "after_revision",
            "change",
            "reason",
            "settings",
            "evidence",
            "annotations_revision",
            "structure_revision",
            "source_revisions",
            "id",
            "request_digest",
            "created_at",
            "_operations",
        ],
    )?;
    for key in ["node_id", "milestone_id", "id"] {
        store::uuid(store::string(r, key, 36)?)?;
    }
    for key in [
        "milestone_revision",
        "before_revision",
        "after_revision",
        "structure_revision",
        "request_digest",
    ] {
        store::revision(r, key)?;
    }
    for (key, max) in [("title", 4096), ("milestone_name", 256), ("reason", 16384)] {
        store::string(r, key, max)?;
    }
    if r["kind"] != "revision_report" || r["created_at"].as_u64().is_none() {
        return Err(error("SCHEMA", "比較票の形式"));
    }
    let c = &r["change"];
    store::fields(
        c,
        &[
            "kind",
            "range_unit",
            "start",
            "before_end",
            "after_end",
            "before",
            "after",
            "prefix",
            "suffix",
        ],
    )?;
    if c["kind"] != "enclosing_span" || c["range_unit"] != "codepoint" {
        return Err(error("SCHEMA", "比較票の位置単位"));
    }
    let start = c["start"].as_u64().ok_or("SCHEMA: change start")?;
    for (end, text) in [("before_end", "before"), ("after_end", "after")] {
        let content = store::string(c, text, 512 * 1024)?;
        if c[end].as_u64() != Some(start + content.chars().count() as u64) {
            return Err(error("SCHEMA", "比較票の変更範囲"));
        }
    }
    for key in ["prefix", "suffix"] {
        store::string(c, key, 1024)?;
    }
    let settings = r["settings"].as_array().ok_or("SCHEMA: settings")?;
    let evidence = r["evidence"].as_array().ok_or("SCHEMA: evidence")?;
    if settings.len() > 32 || evidence.len() > 32 {
        return Err(error("LIMIT", "比較票の根拠件数"));
    }
    for s in settings {
        store::fields(
            s,
            &["node_id", "title", "revision", "excerpt", "excerpt_only"],
        )?;
        store::uuid(store::string(s, "node_id", 36)?)?;
        store::revision(s, "revision")?;
        store::string(s, "title", 4096)?;
        store::string(s, "excerpt", 8192)?;
        if !s["excerpt_only"].is_boolean() {
            return Err(error("SCHEMA", "設定の抜粋"));
        }
    }
    for a in evidence {
        for key in ["id", "node_id"] {
            store::uuid(store::string(a, key, 36)?)?;
        }
        store::revision(a, "body_revision")?;
        store::string(a, "exact", 65536)?;
        store::string(a, "note", 16384)?;
        if a["range_unit"] != "codepoint"
            || a["start"].as_u64().is_none()
            || a["end"].as_u64().is_none()
            || a["start"].as_u64() > a["end"].as_u64()
        {
            return Err(error("SCHEMA", "比較票の注釈"));
        }
    }
    Ok(())
}
pub fn save_report(ws: &Workspace, p: &Value) -> Result<Value> {
    let name = report_name(p)?;
    let request = digest(p)?;
    let state = bridge::get(ws, &json!({"project_id":p["project_id"],"namespace":name}))?;
    if state["revision"] != "" {
        if state["data"]["request_digest"] != request {
            return Err(error("CONFLICT", "比較票IDが別の内容に使われています"));
        }
        return Ok(json!({"report_id":p["report_id"],"replayed":true}));
    }
    let mut preview = report_preview(ws, p)?;
    if preview["digest"] != p["preview_digest"] {
        return Err(error(
            "STALE",
            "比較票の内容が変わりました。再確認してください",
        ));
    }
    preview["data"]["id"] = p["report_id"].clone();
    preview["data"]["request_digest"] = json!(request);
    preview["data"]["created_at"] = json!(timestamp());
    validate_report(&preview["data"])?;
    bridge::set(
        ws,
        &json!({"project_id":p["project_id"],"namespace":name,"revision":"",
        "operation_id":p["report_id"],"data":preview["data"],"source_revisions":preview["data"]["source_revisions"]}),
    )?;
    Ok(json!({"report_id":p["report_id"],"replayed":false}))
}
pub fn read_report(ws: &Workspace, p: &Value) -> Result<Value> {
    let s = bridge::get(
        ws,
        &json!({"project_id":p["project_id"],"namespace":report_name(p)?}),
    )?;
    if s["revision"] == "" {
        return Err(error("NOT_FOUND", "比較票"));
    }
    if s["data"]["kind"] != "revision_report" || s["data"]["id"] != p["report_id"] {
        return Err(error(
            "SCHEMA",
            "比較票の記録が不正です。元の記録を保持します",
        ));
    }
    validate_report(&s["data"])?;
    Ok(s["data"].clone())
}
pub fn reports(ws: &Workspace, p: &Value) -> Result<Value> {
    let names = bridge::list(ws, p)?;
    let mut rows = Vec::new();
    for name in names.as_array().ok_or("SCHEMA: namespaces")? {
        let Some(id) = name
            .as_str()
            .and_then(|n| n.strip_prefix("revision-report."))
        else {
            continue;
        };
        let r = read_report(ws, &json!({"project_id":p["project_id"],"report_id":id}))?;
        rows.push(json!({"id":r["id"],"title":r["title"],"node_id":r["node_id"],"milestone_id":r["milestone_id"],"created_at":r["created_at"]}));
    }
    rows.sort_by_key(|v| std::cmp::Reverse(v["created_at"].as_u64().unwrap_or(0)));
    Ok(json!(rows))
}

pub fn progress_snapshot(ws: &Workspace, p: &Value) -> Result<Value> {
    let a = annotations::list(ws, p)?;
    let tasks = writing_tasks::list(ws, p)?;
    let items = a["data"]["items"].as_array().ok_or("SCHEMA: annotations")?;
    Ok(
        json!({"annotations_revision":a["revision"],"tasks_digest":digest(&tasks)?,
        "resolved":items.iter().filter(|a|a["status"]=="resolved").map(|a|a["id"].clone()).collect::<Vec<_>>(),
        "held":items.iter().filter(|a|a["status"]=="needs_review").map(|a|a["id"].clone()).collect::<Vec<_>>(),
        "open":items.iter().filter(|a|a["status"]=="open"||a["status"]=="updated").count(),
        "labels":items.iter().filter(|a|a["status"]=="resolved"||a["status"]=="needs_review").map(|a|json!({"id":a["id"],"node_id":a["node_id"],"note":a["note"].as_str().unwrap_or("").chars().take(100).collect::<String>()})).collect::<Vec<_>>(),
        "done_tasks":tasks.as_array().ok_or("SCHEMA: tasks")?.iter().filter(|t|t["state"]=="done").map(|t|json!({"id":t["id"],"goal":t["goal"]})).collect::<Vec<_>>() }),
    )
}
pub fn record_progress(ws: &Workspace, p: &Value) -> Result<Value> {
    let op = store::string(p, "operation_id", 36)?;
    store::uuid(op)?;
    let name = format!("revision-day.{op}");
    let request = digest(p)?;
    let prior = bridge::get(ws, &json!({"project_id":p["project_id"],"namespace":name}))?;
    if prior["revision"] != "" {
        if prior["data"]["request_digest"] != request {
            return Err(error("CONFLICT", "進捗記録IDが別の内容に使われています"));
        }
        return Ok(prior["data"].clone());
    }
    let snapshot = progress_snapshot(ws, p)?;
    if snapshot["annotations_revision"] != p["annotations_revision"]
        || snapshot["tasks_digest"] != p["tasks_digest"]
    {
        return Err(error(
            "STALE",
            "注釈・工程が更新されています。完了条件を再確認してください",
        ));
    }
    let condition = store::string(p, "condition", 8192)?;
    if condition.trim().is_empty() {
        return Err(error("SCHEMA", "改稿の完了条件を記入してください"));
    }
    let mut resolved = Vec::new();
    let mut held = Vec::new();
    let mut tasks = Vec::new();
    for (key, available, out) in [
        ("resolved_ids", "resolved", &mut resolved),
        ("held_ids", "held", &mut held),
    ] {
        for id in unique_ids(p, key, 128)? {
            if !snapshot[available]
                .as_array()
                .ok_or("SCHEMA: annotations")?
                .contains(&json!(id))
            {
                return Err(error("STALE", "確認した注釈の状態が一致しません"));
            }
            out.push(json!(id));
        }
    }
    for id in unique_ids(p, "task_ids", 128)? {
        let row = snapshot["done_tasks"]
            .as_array()
            .ok_or("SCHEMA: tasks")?
            .iter()
            .find(|t| t["id"] == id)
            .ok_or("STALE: 完了工程")?;
        tasks.push(row["id"].clone());
    }
    let goals = crate::writing_progress::goals_get(ws, p)?;
    let timezone = goals["data"]["timezone"]
        .as_str()
        .ok_or("SCHEMA: timezone")?;
    let tz = timezone
        .parse::<chrono_tz::Tz>()
        .map_err(|_| error("SCHEMA", "タイムゾーン"))?;
    let now = chrono::Utc::now();
    let data = json!({"schema_version":1,"kind":"revision_day","id":op,"created_at":now.timestamp_millis(),
        "local_date":now.with_timezone(&tz).format("%Y-%m-%d").to_string(),"timezone":timezone,
        "condition":condition,"condition_met":p["condition_met"].as_bool().ok_or("SCHEMA: condition_met")?,
        "resolved_ids":resolved,"held_ids":held,"task_ids":tasks,"annotations_revision":snapshot["annotations_revision"],
        "tasks_digest":snapshot["tasks_digest"],"request_digest":request});
    bridge::set(
        ws,
        &json!({"project_id":p["project_id"],"namespace":name,"revision":"","operation_id":op,"source_revisions":{},"data":data}),
    )?;
    Ok(data)
}
fn validate_day(r: &Value) -> Result<()> {
    store::fields(
        r,
        &[
            "schema_version",
            "kind",
            "id",
            "created_at",
            "local_date",
            "timezone",
            "condition",
            "condition_met",
            "resolved_ids",
            "held_ids",
            "task_ids",
            "annotations_revision",
            "tasks_digest",
            "request_digest",
            "_operations",
        ],
    )?;
    if r["kind"] != "revision_day"
        || r["created_at"].as_i64().is_none()
        || !r["condition_met"].is_boolean()
    {
        return Err(error("SCHEMA", "改稿の日別記録"));
    }
    store::uuid(store::string(r, "id", 36)?)?;
    store::string(r, "condition", 8192)?;
    store::string(r, "timezone", 128)?
        .parse::<chrono_tz::Tz>()
        .map_err(|_| error("SCHEMA", "改稿記録のタイムゾーン"))?;
    for key in ["resolved_ids", "held_ids", "task_ids"] {
        unique_ids(r, key, 128)?;
    }
    for key in ["tasks_digest", "request_digest"] {
        store::revision(r, key)?;
    }
    Ok(())
}
pub fn progress_days(ws: &Workspace, p: &Value) -> Result<Value> {
    let selected_date = p["local_date"].as_str();
    if let Some(date) = selected_date {
        chrono::NaiveDate::parse_from_str(date, "%Y-%m-%d").map_err(|_| error("SCHEMA", "日付"))?;
    }
    let offset = p["offset"].as_u64().unwrap_or(0) as usize;
    if offset > 1000 || (offset > 0 && selected_date.is_none()) {
        return Err(error("RANGE", "日別記録のページ"));
    }
    let names = bridge::list(ws, p)?;
    type Day = (
        HashSet<String>,
        HashSet<String>,
        HashSet<String>,
        Vec<Value>,
    );
    let mut days: BTreeMap<String, Day> = BTreeMap::new();
    for name in names.as_array().ok_or("SCHEMA: namespaces")? {
        let Some(id) = name.as_str().and_then(|n| n.strip_prefix("revision-day.")) else {
            continue;
        };
        store::uuid(id)?;
        let r = bridge::get(ws, &json!({"project_id":p["project_id"],"namespace":name}))?["data"]
            .clone();
        if r["kind"] != "revision_day" || r["id"] != id {
            return Err(error("SCHEMA", "改稿の進捗記録を確認できません"));
        }
        validate_day(&r)?;
        let date = store::string(&r, "local_date", 10)?.to_owned();
        chrono::NaiveDate::parse_from_str(&date, "%Y-%m-%d")
            .map_err(|_| error("SCHEMA", "進捗の日付"))?;
        if selected_date.is_some_and(|wanted| wanted != date) {
            continue;
        }
        let day = days.entry(date).or_default();
        for (key, target) in [
            ("resolved_ids", &mut day.0),
            ("held_ids", &mut day.1),
            ("task_ids", &mut day.2),
        ] {
            for id in unique_ids(&r, key, 128)? {
                target.insert(id.to_owned());
            }
        }
        day.3.push(json!({"id":r["id"],"created_at":r["created_at"],"condition":r["condition"],"condition_met":r["condition_met"],"timezone":r["timezone"]}));
    }
    Ok(json!(days.into_iter().rev().take(60).map(|(date,mut day)| {
        day.3.sort_by_key(|r|std::cmp::Reverse(r["created_at"].as_i64().unwrap_or(0)));
        let total=day.3.len();
        let records:Vec<_>=day.3.into_iter().skip(offset).take(20).collect();
        json!({"local_date":date,"resolved_count":day.0.len(),"held_count":day.1.len(),"task_count":day.2.len(),
            "records":records,"record_total":total,"offset":offset})
    }).collect::<Vec<_>>()))
}

/// B069: compare author-selected findings from distinct, durably completed runs.
/// Agreement/disagreement is not inferred, voted on, or automatically accepted.
pub fn disagreement_preview(ws: &Workspace, p: &Value) -> Result<Value> {
    let pid = text(p, "project_id")?;
    let node_id = text(p, "node_id")?;
    let reason = store::string(p, "reason", 2048)?;
    if reason.trim().is_empty() {
        return Err(error("SCHEMA", "採否理由を記入してください"));
    }
    let refs = p["findings"].as_array().ok_or("SCHEMA: findings")?;
    if refs.len() != 2 {
        return Err(error("SCHEMA", "独立した2件の指摘を選んでください"));
    }
    let current = ws.read(p)?;
    if current["revision"] != p["body_revision"] {
        return Err(error("STALE", "原文が更新されています"));
    }
    let content = current["content"].as_str().ok_or("SCHEMA: content")?;
    let length = content.chars().count();
    let mut runs = HashSet::new();
    let mut comparisons = Vec::new();
    let mut ranges: Vec<Vec<(usize, usize)>> = Vec::new();
    let mut sources = serde_json::Map::new();
    for r in refs {
        store::fields(
            r,
            &["task_id", "artifact_id", "run_id", "finding_id", "decision"],
        )?;
        for key in ["task_id", "artifact_id", "run_id", "finding_id"] {
            store::uuid(store::string(r, key, 36)?)?;
        }
        if !runs.insert(text(r, "run_id")?) {
            return Err(error("SCHEMA", "異なる実行のレビューを選んでください"));
        }
        if !matches!(r["decision"].as_str(), Some("adopt" | "reject" | "hold")) {
            return Err(error("SCHEMA", "指摘の採否"));
        }
        let task = writing_tasks::get(ws, &json!({"project_id":pid,"task_id":r["task_id"]}))?;
        let key = format!("complete:{}", text(r, "run_id")?);
        if !task["data"]["results"]
            .as_array()
            .ok_or("SCHEMA: review receipts")?
            .iter()
            .any(|receipt| {
                receipt["kind"] == "review"
                    && receipt["key"] == key
                    && receipt["reference"] == r["artifact_id"]
            })
        {
            return Err(error(
                "PERMISSION",
                "完了した独立レビューの受領記録を確認できません",
            ));
        }
        let params = json!({"project_id":pid,"task_id":r["task_id"],"node_ids":task["data"]["scope"],"artifact_id":r["artifact_id"]});
        let metadata = task_artifacts::describe(ws, &params)?;
        if metadata["kind"] != "findings" {
            return Err(error("SCHEMA", "指摘の成果物を選んでください"));
        }
        let count = metadata["page_count"]
            .as_u64()
            .filter(|n| *n <= 128)
            .ok_or("LIMIT: review pages")?;
        let mut items = Vec::new();
        for page in 0..count {
            let mut query = params.clone();
            query["page"] = json!(page);
            let result = task_artifacts::read_page(ws, &query)?;
            items.extend(
                result["items"]
                    .as_array()
                    .ok_or("SCHEMA: findings page")?
                    .iter()
                    .cloned(),
            );
        }
        let finding = items
            .iter()
            .find(|i| i["kind"] == "finding" && i["id"] == r["finding_id"])
            .ok_or("NOT_FOUND: finding")?;
        let evidence_ids = finding["evidence_ids"]
            .as_array()
            .ok_or("SCHEMA: finding evidence")?;
        let mut positions = Vec::new();
        for id in evidence_ids {
            let evidence = items
                .iter()
                .find(|i| i["kind"] == "evidence" && i["source"]["evidence_id"] == *id)
                .ok_or("NOT_FOUND: evidence")?;
            let s = &evidence["source"];
            if s["run_id"] != r["run_id"] || s["range_unit"] != "codepoint" {
                return Err(error("PERMISSION", "指摘の根拠は別の実行・位置単位です"));
            }
            let nid = store::string(s, "node_id", 36)?;
            store::uuid(nid)?;
            store::revision(s, "revision")?;
            if let Some(old) = sources.insert(nid.to_owned(), s["revision"].clone()) {
                if old != s["revision"] {
                    return Err(error("STALE", "指摘が異なる本文版を参照しています"));
                }
            }
            if nid == node_id && s["revision"] == current["revision"] {
                let start = s["start"].as_u64().ok_or("SCHEMA: start")? as usize;
                let end = s["end"].as_u64().ok_or("SCHEMA: end")? as usize;
                if start >= end || end > length {
                    return Err(error("RANGE", "指摘の根拠範囲"));
                }
                positions.push((start, end));
            }
        }
        if sources.len() > 32 {
            return Err(error("LIMIT", "比較の出典は32文書までです"));
        }
        if positions.is_empty() {
            return Err(error(
                "STALE",
                "選んだ原文に現在版の根拠がある指摘を選んでください",
            ));
        }
        ranges.push(positions);
        let uncertainty = items
            .iter()
            .find(|i| i["kind"] == "finding_note" && i["id"] == r["finding_id"])
            .map(|i| i["uncertainty"].clone())
            .unwrap_or(json!(""));
        let action = items
            .iter()
            .find(|i| i["kind"] == "finding_action" && i["id"] == r["finding_id"])
            .map(|i| i["suggested_action"].clone())
            .unwrap_or(json!(""));
        comparisons.push(json!({"reference":r,"claim":finding["claim"],"uncertainty":uncertainty,"suggested_action":action}));
    }
    let shared = ranges[0]
        .iter()
        .find_map(|a| {
            ranges[1].iter().find_map(|b| {
                let start = a.0.max(b.0);
                let end = a.1.min(b.1);
                (start < end).then_some((start, end))
            })
        })
        .ok_or("RANGE: 同じ原文範囲を参照する指摘を選んでください")?;
    let excerpt_end = shared.1.min(shared.0 + 8192);
    bridge::check_sources(ws, &json!({"project_id":pid,"source_revisions":sources}))?;
    let memory = writing_memory::list(ws, p)?;
    let data = json!({"node_id":node_id,"body_revision":current["revision"],"start":shared.0,"end":excerpt_end,"range_unit":"codepoint","excerpt_only":excerpt_end<shared.1,
        "exact":content.chars().skip(shared.0).take(excerpt_end-shared.0).collect::<String>(),"comparisons":comparisons,
        "reason":reason,"memory_revision":memory["revision"],"source_revisions":sources});
    Ok(json!({"digest":digest(&data)?,"data":data}))
}
pub fn disagreement_propose(ws: &Workspace, p: &Value) -> Result<Value> {
    let mid = store::string(p, "memory_id", 36)?;
    store::uuid(mid)?;
    let request = digest(p)?;
    // The request fingerprint lives in the candidate text with its source IDs;
    // retrying after a lost response does not create a second candidate.
    let marker = format!("比較記録 {} / {}", mid, request);
    let existing = writing_memory::list(ws, p)?;
    if let Some(old) = existing["data"]["items"]
        .as_array()
        .ok_or("SCHEMA: memory")?
        .iter()
        .find(|m| m["id"] == mid)
    {
        if !old["value"].as_str().unwrap_or("").ends_with(&marker) {
            return Err(error("CONFLICT", "記憶候補IDが別の内容に使われています"));
        }
        return Ok(json!({"memory_id":mid,"replayed":true}));
    }
    let preview = disagreement_preview(ws, p)?;
    if preview["digest"] != p["preview_digest"] {
        return Err(error("STALE", "比較した指摘または記憶が更新されました"));
    }
    let d = &preview["data"];
    let mut value = format!(
        "独立レビューを比較した著者の判断\n原文 {} / {} / {}–{}（コードポイント）\n",
        text(p, "node_id")?,
        text(p, "body_revision")?,
        d["start"],
        d["end"]
    );
    for c in d["comparisons"].as_array().ok_or("SCHEMA: comparisons")? {
        let label = match c["reference"]["decision"].as_str() {
            Some("adopt") => "採用",
            Some("reject") => "却下",
            _ => "保留",
        };
        value.push_str(&format!(
            "{}：{}（指摘 {} / 実行 {} / 成果物 {}、指摘は冒頭512文字の抜粋）\n",
            label,
            c["claim"]
                .as_str()
                .ok_or("SCHEMA: claim")?
                .chars()
                .take(512)
                .collect::<String>(),
            text(&c["reference"], "finding_id")?,
            text(&c["reference"], "run_id")?,
            text(&c["reference"], "artifact_id")?
        ));
    }
    value.push_str(&format!("採否理由：{}\n{}", text(p, "reason")?, marker));
    if value.len() > 8192 {
        return Err(error(
            "LIMIT",
            "記憶候補は8 KiBまでです。採否理由を短くしてください",
        ));
    }
    let refs: Vec<Value> = d["source_revisions"]
        .as_object()
        .ok_or("SCHEMA: sources")?
        .iter()
        .map(|(id, rev)| json!({"node_id":id,"revision":rev}))
        .collect();
    writing_memory::propose(
        ws,
        &json!({"project_id":p["project_id"],"revision":d["memory_revision"],"entry":{
        "id":mid,"kind":"decision","value":value,"scope":[p["node_id"]],"source_refs":refs}}),
    )?;
    Ok(json!({"memory_id":mid,"replayed":false}))
}
