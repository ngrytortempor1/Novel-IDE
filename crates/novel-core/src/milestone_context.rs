//! Immutable companion data for manuscript milestones. Only project-owned,
//! allowlisted records are captured; application settings and credentials are not.
use crate::{milestones, model::Workspace, storage::*, writing_store as store};
use serde_json::{json, Value};
use std::{
    collections::{BTreeMap, HashMap, HashSet},
    path::Path,
};

const SECTIONS: [(&str, &str); 9] = [
    ("research", ".novel/research.json"),
    ("metadata", ".novel/writing/metadata.json"),
    ("aliases", ".novel/writing/aliases.json"),
    ("series", ".novel/writing/series.json"),
    ("memory", ".novel/writing/memory.json"),
    ("pronunciation", ".novel/writing/pronunciation.json"),
    ("annotations", ".novel/writing/annotations.json"),
    ("goals", ".novel/writing/goals.json"),
    ("policy", ".novel/writing/policy.json"),
];
const TOTAL_LIMIT: usize = 24 * 1024 * 1024;

fn display(value: &Value, titles: &BTreeMap<String, String>) -> String {
    fn label(key: &str) -> &str {
        match key {
            "items" => "記録",
            "name" => "名前",
            "title" => "見出し",
            "note" | "memo" => "メモ",
            "from" => "関係の元",
            "to" => "関係の先",
            "character_id" => "人物",
            "node_id" => "文書",
            "pov_id" => "視点人物",
            "relationships" => "人物関係",
            "events" => "出来事",
            "cards" => "構成カード",
            "links" => "関連線",
            "scene_cards" => "場面カード",
            "knowledge" => "知識と開示",
            "foreshadows" => "伏線",
            "setup_id" => "仕込みの場面",
            "payoff_id" => "回収の場面",
            "sources" => "出典",
            "summaries" => "要約",
            "content" | "text" => "内容",
            "reason" => "理由",
            "purpose" => "目的",
            "result" => "結果",
            "status" | "state" => "状態",
            "exact" => "引用",
            "prefix" => "直前の文",
            "suffix" => "直後の文",
            "body_revision" => "注釈を付けた本文の版",
            "scope" => "対象",
            "names" => "別名",
            "entity_name" => "共通設定の名前",
            "series_name" => "シリーズ",
            "entity_revision" => "参照版",
            "overrides" => "この巻での変更",
            "value" | "values" => "設定内容",
            "fields" => "項目",
            "collections" => "文書の絞り込み",
            "start" => "開始位置",
            "end" => "終了位置",
            "date" => "日付",
            "precision" => "日付の精度",
            "kind" | "type" => "種類",
            "id" => "記録番号",
            "reading" => "読み",
            "surface" => "表記",
            "deadline" => "締め切り",
            _ => key,
        }
    }
    fn walk(value: &Value, depth: usize, titles: &BTreeMap<String, String>, out: &mut String) {
        if out.len() > 8 * 1024 * 1024 {
            return;
        }
        if depth > 20 {
            out.push_str("（深い階層は省略）\n");
            return;
        }
        match value {
            Value::Object(map) => {
                for (key, value) in map {
                    if out.len() > 8 * 1024 * 1024 {
                        break;
                    }
                    if ["schema_version", "_revision"].contains(&key.as_str()) {
                        continue;
                    }
                    out.push_str(&"  ".repeat(depth));
                    out.push_str(label(key));
                    out.push('：');
                    if value.is_object() || value.is_array() {
                        out.push('\n');
                    }
                    walk(value, depth + 1, titles, out);
                }
            }
            Value::Array(items) => {
                if items.is_empty() {
                    out.push_str(&"  ".repeat(depth));
                    out.push_str("なし\n");
                }
                for (i, item) in items.iter().enumerate() {
                    if out.len() > 8 * 1024 * 1024 {
                        break;
                    }
                    out.push_str(&"  ".repeat(depth));
                    out.push_str(&format!("{}. ", i + 1));
                    if item.is_object() || item.is_array() {
                        out.push('\n');
                    }
                    walk(item, depth + 1, titles, out);
                }
            }
            Value::String(s) => {
                out.push_str(titles.get(s).map(String::as_str).unwrap_or(s));
                out.push('\n');
            }
            Value::Null => out.push_str("未設定\n"),
            Value::Bool(b) => out.push_str(if *b { "はい\n" } else { "いいえ\n" }),
            _ => {
                out.push_str(&value.to_string());
                out.push('\n');
            }
        }
    }
    let mut out = String::new();
    walk(value, 0, titles, &mut out);
    if out.len() > 8 * 1024 * 1024 {
        out.push_str("\n（表示の容量上限です。保存した情報の本体は保持されています。）\n");
    }
    out
}

fn titles(structure: &Value) -> BTreeMap<String, String> {
    structure["nodes"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|n| {
            Some((
                n["id"].as_str()?.to_owned(),
                n["title"].as_str()?.to_owned(),
            ))
        })
        .collect()
}

fn section_path(key: &str) -> Result<String> {
    if let Some((_, path)) = SECTIONS.iter().find(|(k, _)| *k == key) {
        return Ok((*path).to_owned());
    }
    if let Some(revision) = key.strip_prefix("series-base:") {
        store::revision(&json!({"revision":revision}), "revision")?;
        return Ok(format!(".novel/series-cache/{revision}.json"));
    }
    Err(error("SCHEMA", "固定版の周辺情報の種類"))
}

fn read_section(root: &Path, key: &str) -> Result<Option<Vec<u8>>> {
    let path = safe(root, &section_path(key)?)?;
    if !path.exists() {
        return Ok(None);
    }
    let limit = if key == "research" {
        5_000_000
    } else {
        store::STORE_LIMIT
    };
    let bytes = store::bounded_bytes(&path, limit)?;
    let value: Value = serde_json::from_slice(&bytes)
        .map_err(|_| error("SCHEMA", "周辺情報が破損しています。元の記録を保持します"))?;
    if !value.is_object()
        || (key != "research" && !key.starts_with("series-base:") && value["schema_version"] != 1)
    {
        return Err(error(
            "VERSION",
            "未対応の周辺情報です。元の記録を保持します",
        ));
    }
    if let Some(revision) = key.strip_prefix("series-base:") {
        if hash(&bytes) != revision {
            return Err(error("HASH", "固定参照した共通設定が破損しています"));
        }
    }
    Ok(Some(bytes))
}

/// Keep absent records explicitly: creating a new record after capture is a change.
pub fn capture(root: &Path, usage: &mut u64) -> Result<Value> {
    let mut files = BTreeMap::new();
    let mut bytes_used = 0usize;
    for (key, _) in SECTIONS {
        let bytes = read_section(root, key)?;
        if key == "series" {
            if let Some(ref bytes) = bytes {
                let data: Value = serde_json::from_slice(bytes).map_err(|e| e.to_string())?;
                let items = data["items"].as_array().ok_or("SCHEMA: series items")?;
                if items.len() > 1024 {
                    return Err(error("LIMIT", "共通設定の固定参照件数"));
                }
                for binding in items {
                    let rev = store::revision(binding, "entity_revision")?;
                    let base_key = format!("series-base:{rev}");
                    if files.contains_key(&base_key) {
                        continue;
                    }
                    let base = read_section(root, &base_key)?
                        .ok_or("NOT_FOUND: 固定参照した共通設定の実体がありません")?;
                    bytes_used = bytes_used.saturating_add(base.len());
                    if bytes_used > TOTAL_LIMIT {
                        return Err(error("LIMIT", "周辺情報の固定版容量"));
                    }
                    let content_hash = milestones::reserve_object(root, &base, usage)?;
                    files.insert(
                        base_key,
                        json!({"content_hash":content_hash,"bytes":base.len()}),
                    );
                }
            }
        }
        let entry = if let Some(bytes) = bytes {
            bytes_used = bytes_used.saturating_add(bytes.len());
            if bytes_used > TOTAL_LIMIT {
                return Err(error("LIMIT", "周辺情報の固定版容量"));
            }
            json!({"content_hash":milestones::reserve_object(root, &bytes, usage)?,"bytes":bytes.len()})
        } else {
            json!({"content_hash":null,"bytes":0})
        };
        files.insert(key.to_owned(), entry);
    }
    Ok(json!({"schema_version":1,"files":files}))
}

fn files(context: &Value) -> Result<&serde_json::Map<String, Value>> {
    if context["schema_version"] != 1 {
        return Err(error("VERSION", "未対応の周辺情報の固定版です"));
    }
    let files = context["files"]
        .as_object()
        .ok_or("SCHEMA: context files")?;
    if files.len() > 1033 {
        return Err(error("LIMIT", "周辺情報の固定版件数"));
    }
    if SECTIONS.iter().any(|(key, _)| !files.contains_key(*key)) {
        return Err(error("SCHEMA", "固定版の周辺情報に不足があります"));
    }
    let mut total = 0u64;
    for (key, entry) in files {
        section_path(key)?;
        if !entry["content_hash"].is_null() {
            store::revision(entry, "content_hash")?;
        }
        if let Some(revision) = key.strip_prefix("series-base:") {
            if entry["content_hash"].as_str() != Some(revision) {
                return Err(error("HASH", "共通設定の参照版"));
            }
        }
        let bytes = entry["bytes"].as_u64().ok_or("SCHEMA: context bytes")?;
        total = total.saturating_add(bytes);
        if bytes > 5_000_000
            || (entry["content_hash"].is_null() && bytes != 0)
            || total > TOTAL_LIMIT as u64
        {
            return Err(error("LIMIT", "周辺情報の固定版容量"));
        }
    }
    Ok(files)
}

pub(crate) fn validate(context: &Value) -> Result<()> {
    files(context).map(|_| ())
}

pub fn recheck(root: &Path, context: &Value) -> Result<()> {
    for (key, entry) in files(context)? {
        let now = read_section(root, key)?.map(|bytes| hash(&bytes));
        if now.as_deref() != entry["content_hash"].as_str() {
            return Err(error(
                "CONFLICT",
                "固定版の作成中に周辺情報が変更されました",
            ));
        }
    }
    Ok(())
}

pub fn differences(root: &Path, context: &Value) -> Result<Vec<Value>> {
    let mut out = vec![];
    for (key, entry) in files(context)? {
        // The historical base remains available from immutable objects, even if
        // a later cleanup removed its cache. Never substitute a newer base.
        let now = read_section(root, key)?;
        let revision = now.as_ref().map(|bytes| hash(bytes));
        out.push(json!({"section":key,"captured_revision":entry["content_hash"],
            "current_revision":revision,"changed":revision.as_deref()!=entry["content_hash"].as_str(),
            "captured_bytes":entry["bytes"],"current_bytes":now.as_ref().map(Vec::len).unwrap_or(0)}));
    }
    Ok(out)
}

pub fn read(ws: &Workspace, p: &Value) -> Result<Value> {
    let m = milestones::manifest(ws, p)?;
    let context = &m["context"];
    if context.is_null() {
        return Ok(json!({"available":false,"reason":"legacy_milestone","sections":[]}));
    }
    let root = ws.project(&text(p, "project_id")?)?;
    let sections = differences(&root, context)?;
    let Some(key) = p["section"].as_str() else {
        return Ok(json!({"available":true,"sections":sections}));
    };
    let entries = files(context)?;
    let entry = entries.get(key).ok_or("NOT_FOUND: 固定版の周辺情報")?;
    let captured = match entry["content_hash"].as_str() {
        Some(h) => Some(milestones::object_read(&root, h)?),
        None => None,
    };
    let current = read_section(&root, key)?;
    let offset = p["offset"].as_u64().unwrap_or(0) as usize;
    let limit = p["limit"].as_u64().unwrap_or(4000) as usize;
    if limit == 0 || limit > 16000 {
        return Err(error("LIMIT", "比較表示の文字数"));
    }
    fn page(
        bytes: Option<Vec<u8>>,
        offset: usize,
        limit: usize,
        titles: &BTreeMap<String, String>,
    ) -> Result<Value> {
        let Some(bytes) = bytes else {
            return Ok(json!({"exists":false,"text":"","total":0}));
        };
        let revision = hash(&bytes);
        let value: Value =
            serde_json::from_slice(&bytes).map_err(|_| error("SCHEMA", "固定版の周辺情報"))?;
        let text = display(&value, titles);
        let total = text.chars().count();
        Ok(
            json!({"exists":true,"revision":revision,"text":text.chars().skip(offset).take(limit).collect::<String>(),"total":total}),
        )
    }
    let old_structure: Value = serde_json::from_slice(&milestones::object_read(
        &root,
        &store::revision(&m, "structure_hash")?,
    )?)
    .map_err(|_| error("SCHEMA", "固定版の構成"))?;
    let now_structure = ws.structure(&text(p, "project_id")?)?;
    Ok(
        json!({"available":true,"section":key,"offset":offset,"limit":limit,
        "captured":page(captured,offset,limit,&titles(&old_structure))?,"current":page(current,offset,limit,&titles(&now_structure))?}),
    )
}

/// The digest binds an author-reviewed restore to current documents and context.
/// A later edit invalidates it rather than accepting a stale preflight result.
pub fn preflight(ws: &Workspace, p: &Value) -> Result<Value> {
    let pid = text(p, "project_id")?;
    let root = ws.project(&pid)?;
    let m = milestones::manifest(ws, p)?;
    let structure = ws.structure(&pid)?;
    let target_structure: Value = serde_json::from_slice(&milestones::object_read(
        &root,
        store::revision(&m, "structure_hash")?.as_str(),
    )?)
    .map_err(|_| error("SCHEMA", "固定版の構成"))?;
    crate::model::validate_structure(&target_structure)?;
    let target_nodes: HashMap<_, _> = target_structure["nodes"]
        .as_array()
        .ok_or("SCHEMA: nodes")?
        .iter()
        .filter_map(|n| Some((n["id"].as_str()?, n)))
        .collect();
    let current_nodes: HashMap<_, _> = structure["nodes"]
        .as_array()
        .ok_or("SCHEMA: nodes")?
        .iter()
        .filter_map(|n| Some((n["id"].as_str()?, n)))
        .collect();
    let mut documents = vec![];
    for d in m["documents"].as_array().ok_or("SCHEMA: documents")? {
        let nid = store::string(d, "node_id", 36)?;
        store::uuid(nid)?;
        let target = target_nodes.get(nid).ok_or("SCHEMA: milestone node")?;
        if target["path"] != d["path"] {
            return Err(error("SCHEMA", "固定版のパスが一致しません"));
        }
        let current = match current_nodes.get(nid) {
            Some(n) => Some(document_revision(
                &root,
                n["path"].as_str().ok_or("SCHEMA: path")?,
            )?),
            None => None,
        };
        // Deletion keeps manuscript files. Bind their current bytes to the
        // reviewed preflight even though their nodes are absent from structure.
        let path = target["path"].as_str().ok_or("SCHEMA: path")?;
        let retained = if !current_nodes.contains_key(nid) && safe(&root, path)?.exists() {
            Some(document_revision(&root, path)?)
        } else {
            None
        };
        documents.push(
            json!({"node_id":nid,"current_revision":current,"target_revision":d["content_hash"],
            "retained_revision":retained,"changed":current.as_deref()!=d["content_hash"].as_str()}),
        );
    }
    let annotations = crate::annotations::list(ws, &json!({"project_id":pid}))?;
    let context = if m["context"].is_null() {
        vec![]
    } else {
        differences(&root, &m["context"])?
    };
    let target_ids: HashSet<_> = target_structure["nodes"]
        .as_array()
        .ok_or("SCHEMA: nodes")?
        .iter()
        .filter_map(|n| n["id"].as_str())
        .collect();
    let removed: Vec<_> = if m["kind"] == "document" {
        vec![]
    } else {
        structure["nodes"].as_array().ok_or("SCHEMA: nodes")?.iter()
            .filter(|n| !target_ids.contains(n["id"].as_str().unwrap_or("")))
            .map(|n| Ok(json!({"id":n["id"],"title":n["title"],"revision":document_revision(&root,n["path"].as_str().ok_or("SCHEMA: path")?)?})))
            .collect::<Result<Vec<Value>>>()?
    };
    let removed_ids: HashSet<_> = removed.iter().filter_map(|n| n["id"].as_str()).collect();
    let changed_ids: HashSet<_> = documents
        .iter()
        .filter(|d| d["changed"] == true)
        .filter_map(|d| d["node_id"].as_str())
        .collect();
    let affected: Vec<_> = annotations["data"]["items"]
        .as_array()
        .ok_or("SCHEMA: annotations")?
        .iter()
        .filter(|a| {
            changed_ids.contains(a["node_id"].as_str().unwrap_or(""))
                || removed_ids.contains(a["node_id"].as_str().unwrap_or(""))
        })
        .map(|a| json!({"id":a["id"],"node_id":a["node_id"],"status":a["status"]}))
        .collect();
    // A manual follow-up can include existing documents that survive the restore.
    // Newly recovered documents are shown in the impact list, then opened normally.
    let mut review_nodes: Vec<_> = structure["nodes"]
        .as_array()
        .ok_or("SCHEMA: nodes")?
        .iter()
        .filter(|n| !removed_ids.contains(n["id"].as_str().unwrap_or("")))
        .filter(|n| {
            changed_ids.contains(n["id"].as_str().unwrap_or(""))
                || context.iter().any(|c| c["changed"] == true)
        })
        .map(|n| n["id"].clone())
        .collect();
    // Local setting text can change without changing the structure or any
    // sidecar. Include its current revision in the preflight, too. A document
    // milestone does not imply it captured every surrounding setting document.
    let captured_documents: HashMap<_, _> = m["documents"]
        .as_array()
        .ok_or("SCHEMA: documents")?
        .iter()
        .filter_map(|d| Some((d["node_id"].as_str()?, &d["content_hash"])))
        .collect();
    let mut setting_documents = vec![];
    for node in structure["nodes"].as_array().ok_or("SCHEMA: nodes")? {
        if !matches!(node["kind"].as_str(), Some("character" | "world" | "term")) {
            continue;
        }
        let nid = node["id"].as_str().ok_or("SCHEMA: node_id")?;
        let revision = document_revision(&root, node["path"].as_str().ok_or("SCHEMA: path")?)?;
        setting_documents.push(json!({"node_id":nid,"title":node["title"],"current_revision":revision,
            "captured_revision":captured_documents.get(nid),"captured":captured_documents.contains_key(nid)}));
    }
    let mut review_ids: HashSet<String> = review_nodes
        .iter()
        .filter_map(Value::as_str)
        .map(str::to_owned)
        .collect();
    for setting in &setting_documents {
        let nid = setting["node_id"].as_str().ok_or("SCHEMA: setting node")?;
        if !removed_ids.contains(nid)
            && setting["captured_revision"] != setting["current_revision"]
            && review_ids.insert(nid.to_owned())
        {
            review_nodes.push(json!(nid));
        }
    }
    let mut result = json!({"milestone_id":m["id"],"manifest_revision":hash(&serde_json::to_vec(&m).map_err(|e| e.to_string())?),
        "structure_revision":structure["_revision"],"documents":documents,"annotations_revision":annotations["revision"],
        "affected_annotations":affected,"removed_nodes":removed,"context":context,"context_available":!m["context"].is_null(),
        "context_will_be_restored":false,"review_node_ids":review_nodes,"setting_documents":setting_documents});
    result["revision"] = json!(hash(
        &serde_json::to_vec(&result).map_err(|e| e.to_string())?
    ));
    Ok(result)
}

/// Compare records by their explicit ID. Records without one are matched only
/// by exact content, never by guessed person names or similar prose.
pub fn changes(ws: &Workspace, p: &Value) -> Result<Value> {
    let group = store::string(p, "group", 32)?;
    if ![
        "relationships",
        "events",
        "scene_cards",
        "knowledge",
        "cards",
        "links",
        "foreshadows",
    ]
    .contains(&group)
    {
        return Err(error("SCHEMA", "比較する情報の種類"));
    }
    let m = milestones::manifest(ws, p)?;
    if m["context"].is_null() {
        return Ok(json!({"available":false,"items":[],"total":0}));
    }
    let entries = files(&m["context"])?;
    let root = ws.project(&text(p, "project_id")?)?;
    let old_bytes = entries["research"]["content_hash"]
        .as_str()
        .map(|h| milestones::object_read(&root, h))
        .transpose()?;
    let now_bytes = read_section(&root, "research")?;
    let old_structure: Value = serde_json::from_slice(&milestones::object_read(
        &root,
        &store::revision(&m, "structure_hash")?,
    )?)
    .map_err(|_| error("SCHEMA", "固定版の構成"))?;
    let now_structure = ws.structure(&text(p, "project_id")?)?;
    let old_titles = titles(&old_structure);
    let now_titles = titles(&now_structure);
    let revision = hash(&serde_json::to_vec(&json!({"milestone":m,"captured":entries["research"]["content_hash"],
        "current":now_bytes.as_ref().map(|b| hash(b)),"structure":now_structure["_revision"],"group":group})).map_err(|e|e.to_string())?);
    let offset = p["offset"].as_u64().unwrap_or(0) as usize;
    let limit = p["limit"].as_u64().unwrap_or(20) as usize;
    if limit == 0 || limit > 50 {
        return Err(error("LIMIT", "比較する件数"));
    }
    if (offset > 0 || p.get("comparison_revision").is_some())
        && p["comparison_revision"].as_str() != Some(&revision)
    {
        return Err(error(
            "STALE",
            "比較中に構成や資料が変わりました。最初のページから再確認してください",
        ));
    }
    fn records(bytes: Option<Vec<u8>>, group: &str) -> Result<BTreeMap<String, Value>> {
        let mut out = BTreeMap::new();
        let mut occurrences = HashMap::new();
        let Some(bytes) = bytes else {
            return Ok(out);
        };
        let data: Value =
            serde_json::from_slice(&bytes).map_err(|_| error("SCHEMA", "構成の固定版"))?;
        let Some(items) = data.get(group) else {
            return Ok(out);
        };
        let items = items.as_array().ok_or("SCHEMA: comparison items")?;
        if items.len() > 5000 {
            return Err(error("LIMIT", "比較する記録の上限"));
        }
        for row in items {
            let key = match row["id"].as_str() {
                Some(id) => {
                    // Legacy research records have stable string IDs, whereas
                    // manuscript IDs are UUIDs. Preserve that schema boundary.
                    format!("id:{}", hash(id.as_bytes()))
                }
                None => {
                    let digest = hash(&serde_json::to_vec(row).map_err(|e| e.to_string())?);
                    let count = occurrences.entry(digest.clone()).or_insert(0usize);
                    *count += 1;
                    format!("content:{digest}:{count}")
                }
            };
            if out.insert(key, row.clone()).is_some() {
                return Err(error("SCHEMA", "比較対象のIDが重複しています"));
            }
        }
        Ok(out)
    }
    let old = records(old_bytes, group)?;
    let now = records(now_bytes, group)?;
    let keys: std::collections::BTreeSet<_> = old.keys().chain(now.keys()).collect();
    let changed: Vec<_> = keys
        .into_iter()
        .filter(|key| old.get(*key) != now.get(*key))
        .collect();
    let mut rows = vec![];
    for key in changed.iter().skip(offset).take(limit) {
        let before = old.get(*key);
        let after = now.get(*key);
        let mut ids = std::collections::BTreeSet::new();
        for item in [before, after].into_iter().flatten() {
            for field in [
                "node_id",
                "character_id",
                "pov_id",
                "from",
                "to",
                "setup_id",
                "payoff_id",
            ] {
                if let Some(id) = item[field]
                    .as_str()
                    .filter(|id| old_titles.contains_key(*id) || now_titles.contains_key(*id))
                {
                    ids.insert(id);
                }
            }
        }
        fn excerpt(value: Option<&Value>, titles: &BTreeMap<String, String>) -> Value {
            let text = value.map(|v| display(v, titles)).unwrap_or_default();
            json!({"text":text.chars().take(1200).collect::<String>(),"truncated":text.chars().count()>1200})
        }
        let nodes: Vec<_> = ids.into_iter().map(|id| json!({"id":id,"title":now_titles.get(id).or_else(||old_titles.get(id)),"exists":now_titles.contains_key(id)})).collect();
        rows.push(json!({"key":key,"change":if before.is_none(){"added"}else if after.is_none(){"removed"}else{"updated"},
            "captured":excerpt(before,&old_titles),"current":excerpt(after,&now_titles),"nodes":nodes}));
    }
    Ok(
        json!({"available":true,"revision":revision,"group":group,"items":rows,"offset":offset,"total":changed.len(),
        "next_offset":if offset.saturating_add(limit)<changed.len(){Some(offset+limit)}else{None}}),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn fixture() -> (tempfile::TempDir, Workspace, String, String) {
        let tmp = tempfile::tempdir().unwrap();
        let ws = Workspace::new(tmp.path()).unwrap();
        let pid = ws.create("周辺情報の固定").unwrap()["id"]
            .as_str()
            .unwrap()
            .to_owned();
        let nid = ws.add_node(&json!({"project_id":pid,"kind":"scene","title":"出会い","content":"猫と𠮷野が会う。"}))
            .unwrap()["id"].as_str().unwrap().to_owned();
        (tmp, ws, pid, nid)
    }
    fn capture(ws: &Workspace, pid: &str) -> Value {
        let s = ws.structure(pid).unwrap();
        let revisions: serde_json::Map<String, Value> = s["nodes"]
            .as_array()
            .unwrap()
            .iter()
            .map(|n| {
                let d = ws
                    .read(&json!({"project_id":pid,"node_id":n["id"]}))
                    .unwrap();
                (n["id"].as_str().unwrap().to_owned(), d["revision"].clone())
            })
            .collect();
        json!({"project_id":pid,"structure_revision":s["_revision"],"document_revisions":revisions,"name":"関係の変化前"})
    }

    #[test]
    fn frozen_series_content_survives_cache_removal_and_new_bindings() {
        let (_tmp, ws, pid, _) = fixture();
        let root = ws.project(&pid).unwrap();
        let base =
            serde_json::to_vec_pretty(&json!({"name":"𠮷野","rule":"猫の声が聞こえる"})).unwrap();
        let revision = hash(&base);
        let path = safe(&root, &format!(".novel/series-cache/{revision}.json")).unwrap();
        atomic(&path, &base).unwrap();
        write_json(
            &safe(&root, ".novel/writing/series.json").unwrap(),
            &json!({"schema_version":1,"items":[{
            "series_id":id(),"entity_id":id(),"entity_revision":revision,"overrides":{}}]}),
        )
        .unwrap();
        let m = milestones::create(&ws, &capture(&ws, &pid)).unwrap();
        write_json(
            &safe(&root, ".novel/writing/series.json").unwrap(),
            &json!({"schema_version":1,"items":[]}),
        )
        .unwrap();
        fs::remove_file(&path).unwrap();
        let p = json!({"project_id":pid,"milestone_id":m["id"],"section":format!("series-base:{revision}"),"limit":16000});
        let result = read(&ws, &p).unwrap();
        assert!(result["captured"]["text"]
            .as_str()
            .unwrap()
            .contains("猫の声が聞こえる"));
        assert_eq!(result["captured"]["revision"], revision);
        assert_eq!(result["current"]["exists"], false);
        let overview = read(&ws, &json!({"project_id":pid,"milestone_id":m["id"]})).unwrap();
        assert!(overview["sections"]
            .as_array()
            .unwrap()
            .iter()
            .any(|s| s["section"] == "series" && s["changed"] == true));
    }

    #[test]
    fn optimistic_capture_checks_creation_of_previously_absent_records() {
        let (_tmp, ws, pid, _) = fixture();
        let root = ws.project(&pid).unwrap();
        let mut usage = 0;
        let c = super::capture(&root, &mut usage).unwrap();
        write_json(
            &safe(&root, ".novel/writing/aliases.json").unwrap(),
            &json!({"schema_version":1,"items":[]}),
        )
        .unwrap();
        assert!(recheck(&root, &c).unwrap_err().starts_with("CONFLICT:"));
    }

    #[test]
    fn relationship_diff_uses_stable_ids_and_rejects_changed_pagination() {
        let (_tmp, ws, pid, nid) = fixture();
        let root = ws.project(&pid).unwrap();
        let mut research = crate::research::get(&ws, &pid).unwrap();
        research.as_object_mut().unwrap().remove("_revision");
        let relation = "legacy-relationship";
        research["relationships"] = json!([{"id":relation,"from":nid,"to":nid,"note":"出会う前"}]);
        write_json(&safe(&root, ".novel/research.json").unwrap(), &research).unwrap();
        let m = milestones::create(&ws, &capture(&ws, &pid)).unwrap();
        research["relationships"][0]["note"] = json!("出会った後");
        write_json(&safe(&root, ".novel/research.json").unwrap(), &research).unwrap();
        let p = json!({"project_id":pid,"milestone_id":m["id"],"group":"relationships","limit":1});
        let diff = changes(&ws, &p).unwrap();
        assert_eq!(diff["total"], 1);
        assert_eq!(diff["items"][0]["change"], "updated");
        assert_eq!(diff["items"][0]["nodes"][0]["id"], nid);
        assert!(diff["items"][0]["captured"]["text"]
            .as_str()
            .unwrap()
            .contains("出会う前"));
        assert!(diff["items"][0]["current"]["text"]
            .as_str()
            .unwrap()
            .contains("出会った後"));
        ws.update_node(&json!({"project_id":pid,"node_id":nid,"title":"出会いを再構成"}))
            .unwrap();
        let mut next = p;
        next["offset"] = json!(1);
        next["comparison_revision"] = diff["revision"].clone();
        assert!(changes(&ws, &next).unwrap_err().starts_with("STALE:"));
    }

    #[test]
    fn future_data_is_preserved_and_not_captured_as_supported() {
        let (_tmp, ws, pid, _) = fixture();
        let root = ws.project(&pid).unwrap();
        let path = safe(&root, ".novel/writing/metadata.json").unwrap();
        let future = b"{\"schema_version\":88,\"new_field\":true}";
        atomic(&path, future).unwrap();
        assert!(milestones::create(&ws, &capture(&ws, &pid))
            .unwrap_err()
            .starts_with("VERSION:"));
        assert_eq!(fs::read(&path).unwrap(), future);
        assert!(milestones::list(&ws, &json!({"project_id":pid}))
            .unwrap()
            .as_array()
            .unwrap()
            .is_empty());
    }

    #[test]
    fn editing_local_setting_text_invalidates_preflight_without_sidecar_changes() {
        let (_tmp, ws, pid, nid) = fixture();
        let setting = ws.add_node(&json!({"project_id":pid,"kind":"character","title":"猫の設定","content":"海を知らない"})).unwrap();
        let mut params = capture(&ws, &pid);
        params["node_id"] = json!(nid);
        let m = milestones::create(&ws, &params).unwrap();
        let mut restore = capture(&ws, &pid);
        restore["milestone_id"] = m["id"].clone();
        let before = preflight(&ws, &restore).unwrap();
        assert!(before["setting_documents"]
            .as_array()
            .unwrap()
            .iter()
            .any(|d| d["node_id"] == setting["id"] && d["captured"] == false));
        assert!(before["review_node_ids"]
            .as_array()
            .unwrap()
            .contains(&setting["id"]));
        restore["preflight_revision"] = before["revision"].clone();
        let current = ws
            .read(&json!({"project_id":pid,"node_id":setting["id"]}))
            .unwrap();
        ws.write(&json!({"project_id":pid,"node_id":setting["id"],"revision":current["revision"],"content":"海を知っている"})).unwrap();
        assert_ne!(
            preflight(&ws, &restore).unwrap()["revision"],
            before["revision"]
        );
        assert!(milestones::restore(&ws, &restore)
            .unwrap_err()
            .starts_with("PREFLIGHT:"));
    }

    #[test]
    fn restore_requires_current_preflight_and_durably_creates_selected_followup() {
        let (_tmp, ws, pid, nid) = fixture();
        let m = milestones::create(&ws, &capture(&ws, &pid)).unwrap();
        let d = ws.read(&json!({"project_id":pid,"node_id":nid})).unwrap();
        ws.write(&json!({"project_id":pid,"node_id":nid,"revision":d["revision"],"content":"改稿後の猫。"})).unwrap();
        let mut p = capture(&ws, &pid);
        p["operation_id"] = json!(id());
        p["milestone_id"] = m["id"].clone();
        assert!(milestones::restore(&ws, &p)
            .unwrap_err()
            .starts_with("PREFLIGHT:"));
        p["preflight_revision"] = preflight(&ws, &p).unwrap()["revision"].clone();
        let root = ws.project(&pid).unwrap();
        write_json(
            &safe(&root, ".novel/writing/aliases.json").unwrap(),
            &json!({"schema_version":1,"items":[]}),
        )
        .unwrap();
        assert!(milestones::restore(&ws, &p)
            .unwrap_err()
            .starts_with("PREFLIGHT:"));
        assert_eq!(
            ws.read(&json!({"project_id":pid,"node_id":nid})).unwrap()["content"],
            "改稿後の猫。"
        );
        p["preflight_revision"] = preflight(&ws, &p).unwrap()["revision"].clone();
        p["recheck_node_ids"] = json!([nid]);
        let restored = milestones::restore(&ws, &p).unwrap();
        let task = crate::writing_tasks::get(
            &ws,
            &json!({"project_id":pid,"task_id":restored["review_task_id"]}),
        )
        .unwrap();
        assert_eq!(task["data"]["scope"], json!([nid]));
        assert_eq!(
            task["data"]["source_revisions"][&nid],
            m["documents"]
                .as_array()
                .unwrap()
                .iter()
                .find(|d| d["node_id"] == nid)
                .unwrap()["content_hash"]
        );
        assert_eq!(task["data"]["state"], "pending");
        let current = ws.read(&json!({"project_id":pid,"node_id":nid})).unwrap();
        ws.write(&json!({"project_id":pid,"node_id":nid,"revision":current["revision"],"content":"復元完了後の新しい執筆"})).unwrap();
        assert_eq!(milestones::restore(&ws, &p).unwrap()["replayed"], true);
        assert_eq!(
            ws.read(&json!({"project_id":pid,"node_id":nid})).unwrap()["content"],
            "復元完了後の新しい執筆"
        );
        let mut collision = p.clone();
        collision["recheck_node_ids"] = json!([]);
        assert!(milestones::restore(&ws, &collision)
            .unwrap_err()
            .starts_with("CONFLICT:"));
        assert!(safe(&root, ".novel/writing/aliases.json").unwrap().exists());
        milestones::recover(&ws, &json!({"project_id":pid})).unwrap();
        assert_eq!(
            crate::writing_tasks::list(&ws, &json!({"project_id":pid}))
                .unwrap()
                .as_array()
                .unwrap()
                .len(),
            1
        );
    }

    #[test]
    fn restore_receipt_keeps_historical_context_after_milestone_is_unpinned() {
        let (_tmp, ws, pid, nid) = fixture();
        let root = ws.project(&pid).unwrap();
        let memory_path = safe(&root, ".novel/writing/memory.json").unwrap();
        write_json(
            &memory_path,
            &json!({"schema_version":1,"items":[],"note":"初稿の方針"}),
        )
        .unwrap();
        let m = milestones::create(&ws, &capture(&ws, &pid)).unwrap();
        let context_hash = m["context"]["files"]["memory"]["content_hash"]
            .as_str()
            .unwrap()
            .to_owned();
        write_json(
            &memory_path,
            &json!({"schema_version":1,"items":[],"note":"改稿の方針"}),
        )
        .unwrap();
        let current = ws.read(&json!({"project_id":pid,"node_id":nid})).unwrap();
        ws.write(&json!({"project_id":pid,"node_id":nid,"revision":current["revision"],"content":"改稿"})).unwrap();
        let mut params = capture(&ws, &pid);
        params["milestone_id"] = m["id"].clone();
        params["preflight_revision"] = preflight(&ws, &params).unwrap()["revision"].clone();
        milestones::restore(&ws, &params).unwrap();
        let listed = milestones::list(&ws, &json!({"project_id":pid})).unwrap();
        milestones::unpin(
            &ws,
            &json!({"project_id":pid,"milestone_id":m["id"],"revision":listed[0]["revision"]}),
        )
        .unwrap();
        let object = safe(&root, &format!(".novel/objects/{context_hash}")).unwrap();
        fs::File::options()
            .write(true)
            .open(&object)
            .unwrap()
            .set_times(fs::FileTimes::new().set_modified(
                std::time::SystemTime::now() - std::time::Duration::from_secs(172800),
            ))
            .unwrap();
        milestones::gc(&ws, &json!({"project_id":pid})).unwrap();
        assert!(object.exists());
        assert!(
            String::from_utf8(milestones::object_read(&root, &context_hash).unwrap())
                .unwrap()
                .contains("初稿の方針")
        );
    }

    #[test]
    fn corrupt_context_manifest_blocks_gc_and_legacy_comparison_reports_unknown() {
        let (_tmp, ws, pid, _) = fixture();
        let mut m = milestones::create(&ws, &capture(&ws, &pid)).unwrap();
        let root = ws.project(&pid).unwrap();
        let path = safe(
            &root,
            &format!(".novel/milestones/{}.json", m["id"].as_str().unwrap()),
        )
        .unwrap();
        m["context"]["schema_version"] = json!(99);
        write_json(&path, &m).unwrap();
        assert!(milestones::gc(&ws, &json!({"project_id":pid}))
            .unwrap_err()
            .starts_with("VERSION:"));
        m.as_object_mut().unwrap().remove("context");
        write_json(&path, &m).unwrap();
        assert_eq!(
            read(&ws, &json!({"project_id":pid,"milestone_id":m["id"]})).unwrap()["available"],
            false
        );
    }
}
