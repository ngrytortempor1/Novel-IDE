//! B001: author-owned scene choice and view profile. No AI run is resumed here.
use crate::{model::Workspace, storage::*, writing_store as store};
use chrono::{NaiveDate, Utc};
use serde_json::{json, Value};
use std::{
    collections::{HashMap, HashSet},
    fs,
};
fn sha(value: &Value) -> Result<String> {
    Ok(hash(&serde_json::to_vec(value).map_err(|e| e.to_string())?))
}
fn state(ws: &Workspace, pid: &str) -> Result<Value> {
    let result = store::read(
        ws,
        pid,
        "today-desk",
        json!({"schema_version":1,"selection":null,"operation_id":null,"request_digest":null}),
    )?;
    store::fields(
        &result["data"],
        &[
            "schema_version",
            "selection",
            "operation_id",
            "request_digest",
        ],
    )?;
    if !result["data"]["selection"].is_null() {
        let row = &result["data"]["selection"];
        store::fields(
            row,
            &[
                "profile",
                "source_revisions",
                "structure_revision",
                "goals_revision",
                "task_revision",
                "saved_at",
                "local_date",
            ],
        )?;
        profile(&row["profile"])?;
        store::revision(row, "structure_revision")?;
        let date = store::string(row, "local_date", 10)?;
        if NaiveDate::parse_from_str(date, "%Y-%m-%d").is_err()
            || row["saved_at"].as_u64().is_none()
        {
            return Err(error("SCHEMA", "保存した作業机の日付・時刻"));
        }
        let goal_revision = store::string(row, "goals_revision", 64)?;
        if !goal_revision.is_empty() {
            store::revision(row, "goals_revision")?;
        }
        if row["profile"]["task_id"].is_string() {
            store::revision(row, "task_revision")?;
        } else if !row["task_revision"].is_null() {
            return Err(error("SCHEMA", "保存した作業の版"));
        }
        store::uuid(store::string(&result["data"], "operation_id", 36)?)?;
        store::revision(&result["data"], "request_digest")?;
        let sources = row["source_revisions"]
            .as_object()
            .ok_or("SCHEMA: desk sources")?;
        let ids = view_ids(&row["profile"])?;
        if sources.len() != ids.len() || ids.iter().any(|id| !sources.contains_key(id)) {
            return Err(error("SCHEMA", "保存した作業机の文書と版が一致しません"));
        }
        for revision in sources.values() {
            store::revision(&json!({"revision":revision}), "revision")?;
        }
    }
    Ok(result)
}
fn profile(value: &Value) -> Result<()> {
    store::fields(
        value,
        &[
            "node_id",
            "reference_ids",
            "task_id",
            "focus",
            "show_task",
            "theme",
            "font_size",
            "wrap",
            "line_numbers",
            "workbench",
        ],
    )?;
    store::uuid(store::string(value, "node_id", 36)?)?;
    let ids = view_ids(value)?;
    if ids.len() > 8 {
        return Err(error("LIMIT", "作業机は原稿と参照を合わせて8文書までです"));
    }
    if let Some(task) = value["task_id"].as_str() {
        store::uuid(task)?;
    } else if !value["task_id"].is_null() {
        return Err(error("SCHEMA", "作業のID"));
    }
    for key in ["focus", "show_task", "wrap", "line_numbers"] {
        if !value[key].is_boolean() {
            return Err(error("SCHEMA", "作業机の表示設定"));
        }
    }
    if !matches!(value["theme"].as_str(), Some("dark" | "light"))
        || !value["font_size"]
            .as_u64()
            .is_some_and(|n| (10..=40).contains(&n))
    {
        return Err(error("SCHEMA", "作業机のテーマ・文字サイズ"));
    }
    if let Some(workbench) = value.get("workbench") {
        workbench_profile(workbench)?;
    }
    Ok(())
}
fn workbench_profile(value: &Value) -> Result<()> {
    store::fields(value, &["workflow", "layout"])?;
    if !matches!(
        value["workflow"].as_str(),
        Some("manual" | "draft" | "reference" | "revision")
    ) {
        return Err(error("SCHEMA", "作業机の工程"));
    }
    let layout = &value["layout"];
    let booleans = [
        "sidebar",
        "bottom",
        "aiVisible",
        "split",
        "preview",
        "writingOpen",
        "focusMode",
        "deskFocus",
        "referenceVisible",
    ];
    store::fields(
        layout,
        &[
            "sidebar",
            "bottom",
            "aiVisible",
            "split",
            "preview",
            "writingOpen",
            "reviewOpen",
            "planningDocked",
            "focusMode",
            "deskFocus",
            "referenceVisible",
            "panel",
            "sidebarWidth",
            "assistantWidth",
            "ui",
        ],
    )?;
    if !matches!(
        layout["panel"].as_str(),
        Some("explorer" | "search" | "snippets" | "export" | "plugins" | "settings" | "research")
    ) {
        return Err(error("SCHEMA", "作業机のサイドパネル"));
    }
    for key in ["reviewOpen", "planningDocked"] {
        if layout.get(key).is_some_and(|v| !v.is_boolean()) {
            return Err(error("SCHEMA", "作業机の補助パネル"));
        }
    }
    if booleans.iter().any(|key| !layout[key].is_boolean())
        || ["sidebarWidth", "assistantWidth"].iter().any(|key| {
            !layout[key]
                .as_f64()
                .is_some_and(|n| (240.0..=460.0).contains(&n))
        })
    {
        return Err(error("SCHEMA", "作業机の配置"));
    }
    let ui = &layout["ui"];
    store::fields(
        ui,
        &[
            "accent",
            "density",
            "editorFont",
            "lineHeight",
            "assistantPosition",
            "toolbar",
            "proseWidth",
            "textFocus",
            "typewriter",
            "progressVisible",
            "navigationLabels",
            "commandHints",
            "reduceMotion",
            "toolbarItems",
            "custom",
        ],
    )?;
    for (key, allowed) in [
        ("accent", &["violet", "blue", "green", "amber"][..]),
        ("density", &["comfortable", "compact"][..]),
        ("editorFont", &["serif", "sans", "mono"][..]),
        ("assistantPosition", &["left", "right"][..]),
        ("proseWidth", &["legacy", "32", "40", "48", "fluid"][..]),
        ("textFocus", &["none", "paragraph", "sentence"][..]),
    ] {
        if !ui[key].as_str().is_some_and(|s| allowed.contains(&s)) {
            return Err(error("SCHEMA", "作業机の表示形式"));
        }
    }
    let tools = [
        "snippet",
        "bold",
        "italic",
        "dialogue",
        "link",
        "selectionSnippet",
        "ruby",
        "annotation",
        "consult",
    ];
    for key in [
        "progressVisible",
        "navigationLabels",
        "commandHints",
        "reduceMotion",
    ] {
        if ui.get(key).is_some_and(|v| !v.is_boolean()) {
            return Err(error("SCHEMA", "作業机の表示設定"));
        }
    }
    if !ui["toolbar"].is_boolean()
        || !ui["typewriter"].is_boolean()
        || !ui["lineHeight"]
            .as_f64()
            .is_some_and(|n| (1.4..=2.6).contains(&n))
        || !ui["toolbarItems"].as_array().is_some_and(|items| {
            items.len() <= 9
                && items
                    .iter()
                    .all(|v| v.as_str().is_some_and(|s| tools.contains(&s)))
        })
    {
        return Err(error("SCHEMA", "作業机の本文表示"));
    }
    if let Some(custom) = ui.get("custom") {
        custom_ui_profile(custom)?;
    }
    Ok(())
}

// Keep the stored desk profile compatible with normalized renderer UI settings.
// CSS is author-owned data; it is never executed by Core or granted to WASM.
fn custom_ui_profile(value: &Value) -> Result<()> {
    store::fields(
        value,
        &[
            "enabled",
            "colors",
            "fontFamily",
            "fontSize",
            "editorFontFamily",
            "radius",
            "sidebarPosition",
            "navigation",
            "css",
        ],
    )?;
    if !value["enabled"].is_boolean()
        || !value["fontSize"]
            .as_u64()
            .is_some_and(|n| (10..=20).contains(&n))
        || !value["radius"].as_u64().is_some_and(|n| n <= 24)
        || !matches!(value["sidebarPosition"].as_str(), Some("left" | "right"))
        || !value["css"]
            .as_str()
            .is_some_and(|s| s.encode_utf16().count() <= 32768)
    {
        return Err(error("SCHEMA", "作業机のカスタムUI設定"));
    }
    for key in ["fontFamily", "editorFontFamily"] {
        if !value[key].as_str().is_some_and(|s| {
            s.encode_utf16().count() <= 256
                && !s.contains(['{', '}', ';', '<', '>', '\\', '\r', '\n'])
        }) {
            return Err(error("SCHEMA", "作業机のカスタム書体"));
        }
    }
    store::fields(&value["colors"], &["dark", "light"])?;
    for theme in ["dark", "light"] {
        let colors = &value["colors"][theme];
        store::fields(
            colors,
            &[
                "bg",
                "surface",
                "sidebar",
                "raised",
                "line",
                "text",
                "muted",
                "accent",
                "accent-bg",
                "hover",
                "danger",
                "green",
            ],
        )?;
        if !colors.as_object().is_some_and(|map| {
            map.values().all(|color| {
                color.as_str().is_some_and(|s| {
                    matches!(s.len(), 4 | 7)
                        && s.starts_with('#')
                        && s.as_bytes()[1..].iter().all(u8::is_ascii_hexdigit)
                })
            })
        }) {
            return Err(error("SCHEMA", "作業机のカスタム配色"));
        }
    }
    let navigation = value["navigation"]
        .as_array()
        .ok_or("SCHEMA: 作業机のナビゲーション")?;
    if navigation.len() > 6 {
        return Err(error("SCHEMA", "作業机のナビゲーション件数"));
    }
    let mut seen = HashSet::new();
    for item in navigation {
        store::fields(item, &["id", "label", "visible"])?;
        let id = item["id"]
            .as_str()
            .ok_or("SCHEMA: 作業机のナビゲーションID")?;
        if ![
            "explorer", "search", "snippets", "export", "plugins", "research",
        ]
        .contains(&id)
            || !seen.insert(id)
            || !item["visible"].is_boolean()
            || !item["label"]
                .as_str()
                .is_some_and(|s| !s.trim().is_empty() && s.encode_utf16().count() <= 40)
        {
            return Err(error("SCHEMA", "作業机のナビゲーション項目"));
        }
    }
    Ok(())
}
fn view_ids(value: &Value) -> Result<Vec<String>> {
    let main = store::string(value, "node_id", 36)?;
    store::uuid(main)?;
    let mut ids = vec![main.to_owned()];
    let mut seen = HashSet::from([main.to_owned()]);
    let refs = value["reference_ids"]
        .as_array()
        .ok_or("SCHEMA: desk references")?;
    if refs.len() > 7 {
        return Err(error("LIMIT", "参照文書は7件までです"));
    }
    for id in refs {
        let id = id.as_str().ok_or("SCHEMA: reference ID")?;
        store::uuid(id)?;
        if !seen.insert(id.to_owned()) {
            return Err(error("SCHEMA", "原稿と参照文書の重複"));
        }
        ids.push(id.to_owned());
    }
    Ok(ids)
}
struct Snapshot {
    nodes: Vec<Value>,
    tasks: HashMap<String, Value>,
    task_versions: Value,
    goals: Value,
    structure_revision: Value,
    date: String,
    days: Option<i64>,
    revision: String,
}
fn snapshot(ws: &Workspace, pid: &str) -> Result<Snapshot> {
    let structure = ws.structure(pid)?;
    let nodes = crate::model::ordered_nodes(structure["nodes"].as_array().ok_or("SCHEMA: nodes")?);
    let goals = crate::writing_progress::goals_get(ws, &json!({"project_id":pid}))?;
    for key in ["daily_target", "project_target"] {
        if goals["data"][key].as_u64().is_none_or(|n| n > 100_000_000) {
            return Err(error("SCHEMA", "作品の目標値を確認してください"));
        }
    }
    let timezone = store::string(&goals["data"], "timezone", 128)?
        .parse::<chrono_tz::Tz>()
        .map_err(|_| error("SCHEMA", "目標のタイムゾーンを確認してください"))?;
    let today = Utc::now().with_timezone(&timezone).date_naive();
    let days = if goals["data"]["deadline"].is_null() {
        None
    } else {
        Some(
            (NaiveDate::parse_from_str(store::string(&goals["data"], "deadline", 10)?, "%Y-%m-%d")
                .map_err(|_| error("SCHEMA", "締切を確認してください"))?
                - today)
                .num_days(),
        )
    };
    let folder = safe(&ws.project(pid)?, ".novel/writing/tasks")?;
    let mut names = vec![];
    let mut size = 0u64;
    if folder.is_dir() {
        for (count, entry) in fs::read_dir(&folder)
            .map_err(|e| e.to_string())?
            .enumerate()
        {
            if count >= 512 {
                return Err(error("LIMIT", "作業フォルダーの件数を確認してください"));
            }
            let name = entry
                .map_err(|e| e.to_string())?
                .file_name()
                .to_string_lossy()
                .to_string();
            let Some(id) = name.strip_suffix(".json") else {
                continue;
            };
            store::uuid(id)?;
            size = size.saturating_add(
                fs::metadata(safe(&folder, &name)?)
                    .map_err(|e| e.to_string())?
                    .len(),
            );
            if size > 32 * 1024 * 1024 || names.len() >= 256 {
                return Err(error(
                    "LIMIT",
                    "今日の候補で点検する作業は256件・32MiBまでです",
                ));
            }
            names.push(id.to_owned());
        }
    }
    names.sort();
    let mut tasks = HashMap::new();
    let mut versions = serde_json::Map::new();
    for id in names {
        let result = crate::writing_tasks::get(ws, &json!({"project_id":pid,"task_id":id}))?;
        if result["data"].is_null() {
            return Err(error("STALE", "候補の取得中に作業が移動しました"));
        }
        let data = &result["data"];
        store::string(data, "goal", 65536)?;
        let ids = data["scope"].as_array().ok_or("SCHEMA: task scope")?;
        if ids.is_empty() || ids.len() > 10000 {
            return Err(error("LIMIT", "作業の対象数"));
        }
        let mut seen = HashSet::new();
        for node in ids {
            let nid = node.as_str().ok_or("SCHEMA: task node")?;
            store::uuid(nid)?;
            if !seen.insert(nid) {
                return Err(error("SCHEMA", "作業範囲の重複"));
            }
        }
        if !matches!(
            data["state"].as_str(),
            Some(
                "pending" | "running" | "waiting" | "done" | "cancelled" | "stale" | "interrupted"
            )
        ) {
            return Err(error("SCHEMA", "作業の状態を確認してください"));
        }
        versions.insert(id.clone(), result["revision"].clone());
        tasks.insert(id,json!({"scope":ids,"goal":data["goal"].as_str().unwrap_or("").chars().take(512).collect::<String>(),"state":data["state"],"question":if data["question"].is_null(){Value::Null}else{json!(true)}}));
    }
    let task_versions = Value::Object(versions);
    let date = today.to_string();
    let revision = sha(
        &json!({"structure":structure["_revision"],"goals":goals["revision"],"tasks":task_versions,"date":date}),
    )?;
    Ok(Snapshot {
        nodes,
        tasks,
        task_versions,
        goals,
        structure_revision: structure["_revision"].clone(),
        date,
        days,
        revision,
    })
}
fn task_summary(id: &str, value: &Value, revision: &Value) -> Value {
    json!({"id":id,"goal":value["goal"],"state":value["state"],"has_question":!value["question"].is_null(),"revision":revision,"scope_count":value["scope"].as_array().map(Vec::len).unwrap_or(0),"scope_ids":value["scope"].as_array().map(|ids|ids.iter().take(8).cloned().collect::<Vec<_>>()).unwrap_or_default()})
}
fn unfinished(task: &Value) -> bool {
    task["state"] != "done" && task["state"] != "cancelled"
}
pub fn candidates(ws: &Workspace, p: &Value) -> Result<Value> {
    store::fields(p, &["project_id", "offset", "limit", "revision", "query"])?;
    let pid = store::string(p, "project_id", 36)?;
    let snap = snapshot(ws, pid)?;
    let offset = p["offset"].as_u64().unwrap_or(0) as usize;
    let limit = p["limit"].as_u64().unwrap_or(20) as usize;
    if limit == 0 || limit > 50 || offset > 100000 {
        return Err(error("LIMIT", "候補は50件ずつ取得してください"));
    }
    let query = p["query"].as_str().unwrap_or("");
    if query.len() > 1000 {
        return Err(error("LIMIT", "候補の検索文字数"));
    }
    let revision = sha(&json!({"snapshot":snap.revision,"query":query}))?;
    if (offset > 0 || p.get("revision").is_some())
        && p["revision"].as_str() != Some(revision.as_str())
    {
        return Err(error(
            "STALE",
            "候補の作業・締切・構成が変わりました。最初から読み直してください",
        ));
    }
    let mut by_node: HashMap<String, (usize, usize, usize, Vec<String>)> = HashMap::new();
    let mut task_ids: Vec<_> = snap.tasks.keys().cloned().collect();
    task_ids.sort_by_key(|id| {
        let task = &snap.tasks[id];
        let first = if snap.days.is_some_and(|days| days <= 7) {
            "waiting"
        } else {
            "running"
        };
        (
            if task["state"] == first {
                0
            } else if matches!(task["state"].as_str(), Some("waiting" | "running")) {
                1
            } else {
                2
            },
            id.clone(),
        )
    });
    let known: HashSet<_> = snap
        .nodes
        .iter()
        .filter_map(|node| node["id"].as_str())
        .collect();
    let mut missing = 0;
    for tid in &task_ids {
        let task = &snap.tasks[tid];
        if !unfinished(task) {
            continue;
        }
        for id in task["scope"].as_array().ok_or("SCHEMA: task scope")? {
            let id = id.as_str().ok_or("SCHEMA: node")?;
            if !known.contains(id) {
                missing += 1;
                continue;
            }
            let entry = by_node.entry(id.to_owned()).or_default();
            entry.0 += 1;
            if task["state"] == "waiting" {
                entry.1 += 1;
            }
            if task["state"] == "running" {
                entry.2 += 1;
            }
            if entry.3.len() < 8 {
                entry.3.push(tid.clone());
            }
        }
    }
    let urgent = snap.days.is_some_and(|days| days <= 7);
    let mut rows = vec![];
    for (index, node) in snap.nodes.iter().enumerate() {
        if node["kind"] != "scene" || !node["title"].as_str().unwrap_or("").contains(query) {
            continue;
        }
        let counts = by_node.get(node["id"].as_str().unwrap_or(""));
        let (count, waiting, running) = counts.map(|c| (c.0, c.1, c.2)).unwrap_or_default();
        let tasks: Vec<_> = counts
            .map(|c| {
                c.3.iter()
                    .map(|id| task_summary(id, &snap.tasks[id], &snap.task_versions[id]))
                    .collect()
            })
            .unwrap_or_default();
        let reason = if urgent && count > 0 {
            "締切が近いため未完了の作業を優先"
        } else if running > 0 {
            "進行中の作業があります"
        } else if waiting > 0 {
            "著者の回答を待つ作業があります"
        } else if count > 0 {
            "未完了の作業があります"
        } else {
            "物語順の場面から選べます"
        };
        let rank = (
            if if urgent { count > 0 } else { running > 0 } {
                0
            } else {
                1
            },
            if waiting > 0 { 0 } else { 1 },
            std::cmp::Reverse(count),
            index,
        );
        rows.push((rank,json!({"node_id":node["id"],"title":node["title"],"status":node["status"],"story_index":index,"task_count":count,"waiting_count":waiting,"tasks":tasks,"tasks_omitted":count.saturating_sub(tasks.len()),"reason":reason})));
    }
    rows.sort_by_key(|(rank, _)| *rank);
    let total = rows.len();
    let items: Vec<_> = rows
        .into_iter()
        .skip(offset)
        .take(limit)
        .map(|(_, row)| row)
        .collect();
    Ok(
        json!({"items":items,"revision":revision,"data_revision":snap.revision,"total":total,"offset":offset,"next_offset":if offset+items.len()<total{Some(offset+items.len())}else{None},
        "goals":snap.goals["data"],"goals_revision":snap.goals["revision"],"local_date":snap.date,"days_remaining":snap.days,"urgent":urgent,"missing_task_references":missing}),
    )
}
fn source_versions(
    ws: &Workspace,
    pid: &str,
    nodes: &[Value],
    ids: &[String],
    allow_missing: bool,
) -> Result<Value> {
    let root = ws.project(pid)?;
    let mut map = serde_json::Map::new();
    let mut used = 0u64;
    for id in ids {
        let Some(node) = nodes.iter().find(|node| node["id"] == *id) else {
            if allow_missing {
                map.insert(id.clone(), Value::Null);
                continue;
            }
            return Err(error("NOT_FOUND", "選んだ文書が構成にありません"));
        };
        let name = store::string(node, "path", 4096)?;
        let path = safe(&root, name)?;
        if !path.is_file() {
            if allow_missing {
                map.insert(id.clone(), Value::Null);
                continue;
            }
            return Err(error("NOT_FOUND", "選んだ原稿ファイルがありません"));
        }
        used = used.saturating_add(fs::metadata(&path).map_err(|e| e.to_string())?.len());
        if used > 128 * 1024 * 1024 {
            return Err(error("LIMIT", "作業机で確認する文書は合計128MiBまでです"));
        }
        map.insert(id.clone(), json!(document_revision(&root, name)?));
    }
    Ok(Value::Object(map))
}
fn validation(ws: &Workspace, pid: &str, snap: &Snapshot, saved: &Value) -> Result<Value> {
    let selection = &saved["data"]["selection"];
    if selection.is_null() {
        return Ok(Value::Null);
    }
    let profile = &selection["profile"];
    let current = source_versions(ws, pid, &snap.nodes, &view_ids(profile)?, true)?;
    let mut documents = vec![];
    for id in view_ids(profile)? {
        let revision = &current[&id];
        let old = &selection["source_revisions"][&id];
        let state = if revision.is_null() {
            "missing"
        } else if revision != old {
            "changed"
        } else {
            "same"
        };
        documents.push(json!({"node_id":id,"title":snap.nodes.iter().find(|n|n["id"]==id).map(|n|n["title"].clone()).unwrap_or_else(||json!("構成にない文書")),"state":state,"before_revision":old,"current_revision":revision}));
    }
    let task = profile["task_id"].as_str();
    let task_revision = task
        .map(|id| snap.task_versions[id].clone())
        .unwrap_or(Value::Null);
    let task_changed = task_revision != selection["task_revision"];
    let structure_changed = snap.structure_revision != selection["structure_revision"];
    let goals_changed = snap.goals["revision"] != selection["goals_revision"];
    let unavailable = documents.iter().any(|d| d["state"] == "missing");
    let changed = task_changed
        || structure_changed
        || goals_changed
        || documents.iter().any(|d| d["state"] != "same")
        || selection["local_date"] != snap.date;
    let revision = sha(
        &json!({"saved":saved["revision"],"documents":documents,"snapshot":snap.revision,"task":task_revision}),
    )?;
    Ok(
        json!({"documents":documents,"task_changed":task_changed,"task_missing":task.is_some_and(|id|!snap.tasks.contains_key(id)),"structure_changed":structure_changed,"goals_changed":goals_changed,"different_day":selection["local_date"]!=snap.date,"has_changes":changed,"unavailable":unavailable,"revision":revision,"current_sources":current}),
    )
}
pub fn saved(ws: &Workspace, p: &Value) -> Result<Value> {
    store::fields(p, &["project_id"])?;
    let pid = store::string(p, "project_id", 36)?;
    let value = state(ws, pid)?;
    let snap = snapshot(ws, pid)?;
    Ok(
        json!({"selection":value["data"]["selection"],"revision":value["revision"],"validation":validation(ws,pid,&snap,&value)?}),
    )
}
pub fn save(ws: &Workspace, p: &Value) -> Result<Value> {
    store::fields(
        p,
        &[
            "project_id",
            "revision",
            "operation_id",
            "data_revision",
            "profile",
            "restore_from_revision",
            "validation_revision",
            "acknowledge_changes",
        ],
    )?;
    let pid = store::string(p, "project_id", 36)?;
    let operation = store::string(p, "operation_id", 36)?;
    store::uuid(operation)?;
    profile(&p["profile"])?;
    let request_digest = sha(
        &json!({"profile":p["profile"],"data_revision":p["data_revision"],"restore_from_revision":p["restore_from_revision"],"validation_revision":p["validation_revision"],"acknowledge_changes":p["acknowledge_changes"]}),
    )?;
    let existing = state(ws, pid)?;
    if existing["data"]["operation_id"] == operation {
        if existing["data"]["request_digest"] != request_digest {
            return Err(error("CONFLICT", "同じ操作IDが別の作業机に使われています"));
        }
        return Ok(
            json!({"selection":existing["data"]["selection"],"revision":existing["revision"],"replayed":true}),
        );
    }
    if p["revision"] != existing["revision"] {
        return Err(error(
            "CONFLICT",
            "別の作業机が保存されています。読み直してください",
        ));
    }
    let snap = snapshot(ws, pid)?;
    if p["data_revision"].as_str() != Some(snap.revision.as_str()) {
        return Err(error(
            "STALE",
            "場面候補・締切・作業が変わりました。候補を読み直してください",
        ));
    }
    let restoring = p.get("restore_from_revision").is_some();
    let mut checked = Value::Null;
    if restoring {
        if existing["data"]["selection"].is_null()
            || p["restore_from_revision"] != existing["revision"]
            || p["profile"] != existing["data"]["selection"]["profile"]
        {
            return Err(error("CONFLICT", "保存した作業机が変わりました"));
        }
        checked = validation(ws, pid, &snap, &existing)?;
        if checked["unavailable"] == true || checked["task_missing"] == true {
            return Err(error(
                "NOT_FOUND",
                "保存した机の文書や作業がありません。現在の候補から選び直してください",
            ));
        }
        if checked["revision"] != p["validation_revision"] {
            return Err(error(
                "STALE",
                "保存した机の確認後に変更があります。もう一度確認してください",
            ));
        }
        if checked["has_changes"] == true && p["acknowledge_changes"] != true {
            return Err(error(
                "APPROVAL",
                "変更箇所を確認して現在版を開くことを選んでください",
            ));
        }
    }
    let main = store::string(&p["profile"], "node_id", 36)?;
    if !snap
        .nodes
        .iter()
        .any(|n| n["id"] == main && n["kind"] == "scene")
    {
        return Err(error(
            "SCHEMA",
            "執筆する原稿は現在の場面から選んでください",
        ));
    }
    let task_revision = if let Some(id) = p["profile"]["task_id"].as_str() {
        let task = snap
            .tasks
            .get(id)
            .ok_or("NOT_FOUND: 作業が見つかりません")?;
        if !task["scope"]
            .as_array()
            .is_some_and(|ids| ids.contains(&json!(main)))
            || (!restoring && !unfinished(task))
        {
            return Err(error("STATE", "選んだ場面の未完了作業から選んでください"));
        }
        snap.task_versions[id].clone()
    } else {
        Value::Null
    };
    let ids = view_ids(&p["profile"])?;
    let sources = source_versions(ws, pid, &snap.nodes, &ids, false)?;
    if restoring && sources != checked["current_sources"] {
        return Err(error("STALE", "開く準備中に原稿が変わりました"));
    }
    let selection = json!({"profile":p["profile"],"source_revisions":sources,"structure_revision":snap.structure_revision,"goals_revision":snap.goals["revision"],"task_revision":task_revision,"saved_at":timestamp(),"local_date":snap.date});
    if snapshot(ws, pid)?.revision != snap.revision
        || source_versions(ws, pid, &snap.nodes, &ids, false)? != sources
    {
        return Err(error("STALE", "作業机の準備中に原稿や作業が変わりました"));
    }
    let result = store::write(
        ws,
        p,
        "today-desk",
        &json!({"schema_version":1,"selection":selection,"operation_id":operation,"request_digest":request_digest}),
    )?;
    Ok(
        json!({"selection":result["data"]["selection"],"revision":result["revision"],"replayed":false}),
    )
}
