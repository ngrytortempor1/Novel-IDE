//! SDK projections are not a generic Core RPC proxy. Scope, disclosure and
//! record ownership are checked here even when a caller bypasses the desktop UI.
use crate::{model::Workspace, references::ReferenceIndex, storage::*, writing_store as store};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::{HashMap, HashSet},
    fs,
};
pub const DOMAINS: [&str; 12] = [
    "structure",
    "document",
    "metadata",
    "collections",
    "references",
    "research",
    "series",
    "annotations",
    "progress",
    "tasks",
    "memory",
    "history",
];
const REFS: [&str; 11] = [
    "node_id",
    "from",
    "to",
    "setup_id",
    "payoff_id",
    "character_id",
    "pov_id",
    "place_id",
    "world_id",
    "source_node_id",
    "target_node_id",
];
fn cap(m: &Value, name: &str) -> bool {
    m["capabilities"]
        .as_array()
        .is_some_and(|caps| caps.iter().any(|cap| cap == name))
}
fn strings(value: &Value, max: usize) -> Result<Vec<String>> {
    let rows = value.as_array().ok_or("SCHEMA: scope list")?;
    if rows.len() > max {
        return Err(error("LIMIT", "拡張の承認範囲の上限"));
    }
    let mut ids = HashSet::new();
    let mut out = vec![];
    for row in rows {
        let id = row.as_str().ok_or("SCHEMA: scope item")?;
        if id.len() > 200 || !ids.insert(id) {
            return Err(error("SCHEMA", "承認範囲の重複・項目"));
        }
        out.push(id.to_owned());
    }
    Ok(out)
}
pub fn validate_grant(ws: &Workspace, m: &Value, grant: &Value) -> Result<()> {
    if grant.is_null() {
        return Ok(());
    }
    if !m["api_version"]
        .as_str()
        .is_some_and(|v| v.starts_with("1.1."))
    {
        return Ok(());
    }
    store::fields(
        grant,
        &[
            "id",
            "project_id",
            "node_ids",
            "domains",
            "records",
            "disclosure",
            "proposal_kinds",
        ],
    )?;
    store::uuid(store::string(grant, "id", 36)?)?;
    let pid = store::string(grant, "project_id", 36)?;
    ws.project(pid)?;
    let structure = ws.structure(pid)?;
    let nodes: HashMap<_, _> = structure["nodes"]
        .as_array()
        .ok_or("SCHEMA: nodes")?
        .iter()
        .filter_map(|n| Some((n["id"].as_str()?, n)))
        .collect();
    let ids = strings(&grant["node_ids"], 10000)?;
    for id in &ids {
        store::uuid(id)?;
        if !nodes.contains_key(id.as_str()) {
            return Err(error("NOT_FOUND", "承認する文書がありません"));
        }
    }
    let domains = strings(&grant["domains"], 12)?;
    for domain in domains {
        if !DOMAINS.contains(&domain.as_str())
            || !m["bridge"]["domains"]
                .as_array()
                .is_some_and(|rows| rows.contains(&json!(domain)))
        {
            return Err(error("PERMISSION", "宣言されていない情報の種類です"));
        }
    }
    let kinds = if let Some(value) = grant.get("proposal_kinds") {
        strings(value, 6)?
    } else {
        vec![]
    };
    for kind in kinds {
        if !crate::extension_proposals::KINDS.contains(&kind.as_str())
            || !m["bridge"]["proposals"]
                .as_array()
                .is_some_and(|rows| rows.contains(&json!(kind)))
        {
            return Err(error("PERMISSION", "宣言していない提案の種類です"));
        }
    }
    let records = grant["records"]
        .as_object()
        .ok_or("SCHEMA: approved records")?;
    for (domain, rows) in records {
        if !["metadata", "collections", "research", "series", "progress"].contains(&domain.as_str())
        {
            return Err(error("SCHEMA", "承認レコードの種類"));
        }
        strings(rows, 1000)?;
    }
    store::fields(&grant["disclosure"], &["through_node_id", "pov_id"])?;
    for (key, kind) in [("through_node_id", "scene"), ("pov_id", "character")] {
        if grant["disclosure"].get(key).is_some_and(|v| !v.is_string()) {
            return Err(error("SCHEMA", "開示位置・視点人物のID形式"));
        }
        if let Some(id) = grant["disclosure"][key].as_str() {
            if !ids.iter().any(|n| n == id) || nodes.get(id).is_none_or(|n| n["kind"] != kind) {
                return Err(error(
                    "PERMISSION",
                    "開示位置・視点人物は承認した文書から選んでください",
                ));
            }
        }
    }
    Ok(())
}
pub struct Scope {
    pub pid: String,
    pub grant_id: String,
    pub fingerprint: String,
    pub nodes: Vec<Value>,
    pub ids: HashSet<String>,
    pub permitted: HashSet<String>,
    pub missing: Vec<String>,
    pub domains: Vec<String>,
    pub proposal_kinds: Vec<String>,
    pub records: Value,
    pub disclosure: Value,
    pub structure_revision: Value,
}
pub fn scope(ws: &Workspace, m: &Value, args: &Value) -> Result<Scope> {
    let grant = &m["_grant"];
    let pid = store::string(grant, "project_id", 36)?.to_owned();
    if args["project_id"].as_str() != Some(&pid) || args["grant_id"] != grant["id"] {
        return Err(error(
            "PERMISSION",
            "拡張の作品・承認番号が一致しません。許可を確認し直してください",
        ));
    }
    store::uuid(store::string(grant, "id", 36)?)?;
    let raw = strings(&grant["node_ids"], 10000)?;
    let selected: HashSet<_> = raw.iter().map(String::as_str).collect();
    let structure = ws.structure(&pid)?;
    let ordered =
        crate::model::ordered_nodes(structure["nodes"].as_array().ok_or("SCHEMA: nodes")?);
    let mut cutoff = None;
    if let Some(id) = grant["disclosure"]["through_node_id"].as_str() {
        cutoff = Some(
            ordered
                .iter()
                .position(|n| n["id"] == id)
                .ok_or("STALE_SCOPE: 開示位置の場面がありません。許可を確認し直してください")?,
        );
    }
    if let Some(id) = grant["disclosure"]["pov_id"].as_str() {
        if !ordered
            .iter()
            .any(|n| n["id"] == id && n["kind"] == "character")
        {
            return Err(error(
                "STALE_SCOPE",
                "視点人物がありません。許可を確認し直してください",
            ));
        }
    }
    let existing: HashSet<_> = ordered.iter().filter_map(|n| n["id"].as_str()).collect();
    let missing: Vec<String> = if cutoff.is_none() {
        raw.iter()
            .filter(|id| !existing.contains(id.as_str()))
            .cloned()
            .collect()
    } else {
        vec![]
    };
    let nodes: Vec<_> = ordered
        .iter()
        .enumerate()
        .filter(|(position, n)| {
            selected.contains(n["id"].as_str().unwrap_or(""))
                && (cutoff.is_none_or(|end| *position <= end)
                    || !matches!(n["kind"].as_str(), Some("scene" | "part" | "chapter")))
        })
        .map(|(_, n)| n.clone())
        .collect();
    let ids: HashSet<String> = nodes
        .iter()
        .filter_map(|n| n["id"].as_str().map(str::to_owned))
        .collect();
    let mut permitted = ids.clone();
    permitted.extend(missing.iter().cloned());
    let domains = strings(&grant["domains"], 12)?;
    let proposal_kinds = if let Some(value) = grant.get("proposal_kinds") {
        strings(value, 6)?
    } else {
        vec![]
    };
    let mut canonical = grant.clone();
    canonical["proposal_kinds"] = json!(proposal_kinds);
    canonical
        .as_object_mut()
        .ok_or("SCHEMA: grant")?
        .remove("id");
    for key in ["node_ids", "domains", "proposal_kinds"] {
        canonical[key]
            .as_array_mut()
            .ok_or("SCHEMA: scope")?
            .sort_by_key(Value::to_string);
    }
    for rows in canonical["records"]
        .as_object_mut()
        .ok_or("SCHEMA: records")?
        .values_mut()
    {
        rows.as_array_mut()
            .ok_or("SCHEMA: records")?
            .sort_by_key(Value::to_string);
    }
    // Moving the disclosure anchor can narrow the effective scope without a new
    // activation. Never reuse cached state from the formerly visible documents.
    let mut effective: Vec<_> = permitted.iter().cloned().collect();
    effective.sort();
    canonical["effective_node_ids"] = json!(effective);
    let fingerprint = hash(&serde_json::to_vec(&canonical).map_err(|e| e.to_string())?);
    if args.get("scope_fingerprint").is_some()
        && args["scope_fingerprint"].as_str() != Some(fingerprint.as_str())
    {
        return Err(error(
            "STALE_SCOPE",
            "実行中に共有できる文書が変わりました。実行し直してください",
        ));
    }
    Ok(Scope {
        pid,
        grant_id: grant["id"].as_str().unwrap().to_owned(),
        fingerprint,
        nodes,
        ids,
        permitted,
        missing,
        domains,
        proposal_kinds,
        records: grant["records"].clone(),
        disclosure: grant["disclosure"].clone(),
        structure_revision: structure["_revision"].clone(),
    })
}
fn allowed(scope: &Scope, value: &Value) -> bool {
    value
        .as_str()
        .is_some_and(|id| scope.permitted.contains(id))
}
fn approved(scope: &Scope, domain: &str, id: &str) -> bool {
    scope.records[domain]
        .as_array()
        .is_some_and(|rows| rows.iter().any(|v| v == id))
}
fn all_ids(scope: &Scope, rows: &Value) -> bool {
    rows.as_array()
        .is_some_and(|rows| !rows.is_empty() && rows.iter().all(|id| allowed(scope, id)))
}
fn clean_node(scope: &Scope, node: &Value) -> Value {
    json!({"id":node["id"],"title":node["title"],"kind":node["kind"],"status":node["status"],"memo":node["memo"],"order":node["order"],
        "parent":if allowed(scope,&node["parent"]){node["parent"].clone()}else{json!("")},"parent_omitted":node["parent"]!=""&&!allowed(scope,&node["parent"])})
}
fn linked(scope: &Scope, row: &Value) -> bool {
    let refs: Vec<_> = REFS
        .iter()
        .filter_map(|key| row[*key].as_str().filter(|id| !id.is_empty()))
        .collect();
    !refs.is_empty() && refs.iter().all(|id| scope.permitted.contains(*id))
}
fn document(ws: &Workspace, scope: &Scope, nid: &str) -> Result<Value> {
    if !scope.ids.contains(nid) {
        return Err(error("PERMISSION", "承認した本文・開示位置の範囲外です"));
    }
    let node = scope
        .nodes
        .iter()
        .find(|n| n["id"] == nid)
        .ok_or("NOT_FOUND: document")?;
    read_document(
        &ws.project(&scope.pid)?,
        node["path"].as_str().ok_or("SCHEMA: path")?,
    )
}
fn safe_fields(value: &Value, keys: &[&str]) -> Value {
    let mut out = serde_json::Map::new();
    for key in keys {
        if let Some(value) = value.get(*key) {
            out.insert((*key).to_owned(), value.clone());
        }
    }
    Value::Object(out)
}
pub(crate) fn scoped_revision(
    ws: &Workspace,
    scope: &Scope,
    nid: &str,
    cache: &mut HashMap<String, String>,
    read_bytes: &mut u64,
) -> Result<String> {
    if let Some(revision) = cache.get(nid) {
        return Ok(revision.clone());
    }
    if !scope.ids.contains(nid) {
        return Err(error("PERMISSION", "出典の本文が共有範囲外です"));
    }
    let node = scope
        .nodes
        .iter()
        .find(|node| node["id"] == nid)
        .ok_or("NOT_FOUND: source")?;
    let root = ws.project(&scope.pid)?;
    let name = node["path"].as_str().ok_or("SCHEMA: path")?;
    let size = fs::metadata(safe(&root, name)?)
        .map_err(|e| e.to_string())?
        .len();
    *read_bytes = read_bytes.saturating_add(size);
    if *read_bytes > 128 * 1024 * 1024 {
        return Err(error(
            "LIMIT",
            "出典の点検は1回128MiBまでです。共有する文書を小分けにしてください",
        ));
    }
    let revision = document_revision(&root, name)?;
    cache.insert(nid.to_owned(), revision.clone());
    Ok(revision)
}
struct ProjectionRows {
    count: usize,
    offset: usize,
    limit: usize,
    wanted: Option<String>,
    record: Option<Value>,
    items: Vec<Value>,
    bytes: usize,
    stopped: bool,
    digest: Sha256,
    error: Option<String>,
}
impl ProjectionRows {
    fn new(args: &Value) -> Self {
        Self {
            count: 0,
            offset: args["offset"].as_u64().unwrap_or(0) as usize,
            limit: args["limit"].as_u64().unwrap_or(25) as usize,
            wanted: args["record_token"].as_str().map(str::to_owned),
            record: None,
            items: vec![],
            bytes: 0,
            stopped: false,
            digest: Sha256::new(),
            error: None,
        }
    }
    fn push(&mut self, row: Value) {
        let bytes = match serde_json::to_vec(&row) {
            Ok(value) => value,
            Err(error) => {
                self.error = Some(error.to_string());
                return;
            }
        };
        let token = hash(&bytes);
        self.digest.update(token.as_bytes());
        let index = self.count;
        self.count += 1;
        if let Some(wanted) = &self.wanted {
            if wanted == &token {
                self.record = Some(row);
            }
            return;
        }
        if self.stopped || index < self.offset || index >= self.offset.saturating_add(self.limit) {
            return;
        }
        let mut partial = false;
        let item = json!({"token":token,"value":summary(&row,0,&mut partial),"partial":partial});
        let length = serde_json::to_vec(&item)
            .map(|bytes| bytes.len())
            .unwrap_or(usize::MAX);
        if self.bytes.saturating_add(length) > 180000 {
            if self.items.is_empty() {
                self.items
                    .push(json!({"token":token,"value":null,"partial":true}));
            }
            self.stopped = true;
            return;
        }
        self.bytes += length;
        self.items.push(item);
    }
    fn revision(&self) -> Result<String> {
        if let Some(error) = &self.error {
            return Err(error.clone());
        }
        Ok(format!("{:x}", self.digest.clone().finalize()))
    }
}
fn dataset(
    ws: &Workspace,
    scope: &Scope,
    domain: &str,
    args: &Value,
    refs: &mut ReferenceIndex,
) -> Result<(ProjectionRows, Value)> {
    let pid = &scope.pid;
    let p = json!({"project_id":pid});
    let mut rows = ProjectionRows::new(args);
    let mut store_revision = Value::Null;
    match domain {
        "structure" => {
            for node in &scope.nodes {
                rows.push(clean_node(scope, node));
            }
        }
        "document" => {
            let nid = store::string(args, "node_id", 36)?;
            let doc = document(ws, scope, nid)?;
            rows.push(json!({"node_id":nid,"revision":doc["revision"],"range_unit":"codepoint","content":doc["content"],"eol":doc["eol"]}));
        }
        "metadata" => {
            let state = crate::metadata::get(ws, &p)?;
            store_revision = state["revision"].clone();
            let fields = state["data"]["fields"].as_array().ok_or("SCHEMA: fields")?;
            let selected: HashSet<_> = fields
                .iter()
                .filter(|field| approved(scope, "metadata", field["id"].as_str().unwrap_or("")))
                .filter_map(|field| field["id"].as_str())
                .collect();
            for field in fields
                .iter()
                .filter(|field| selected.contains(field["id"].as_str().unwrap_or("")))
            {
                rows.push(json!({"kind":"field","field":field}));
            }
            for node in &scope.nodes {
                let nid = node["id"].as_str().unwrap();
                if let Some(values) = state["data"]["values"][nid].as_object() {
                    let values: serde_json::Map<_, _> = values
                        .iter()
                        .filter(|(key, _)| selected.contains(key.as_str()))
                        .map(|(k, v)| (k.clone(), v.clone()))
                        .collect();
                    if !values.is_empty() {
                        rows.push(json!({"kind":"values","node_id":nid,"values":values}));
                    }
                }
            }
        }
        "collections" => {
            let state = crate::metadata::get(ws, &p)?;
            store_revision = state["revision"].clone();
            let mut index = crate::metadata::MetadataIndex::default();
            for collection in state["data"]["collections"]
                .as_array()
                .ok_or("SCHEMA: collections")?
            {
                if !approved(
                    scope,
                    "collections",
                    collection["id"].as_str().unwrap_or(""),
                ) {
                    continue;
                }
                let result = index.query(
                    ws,
                    &json!({"project_id":pid,"collection_id":collection["id"]}),
                )?;
                let ids: Vec<_> = result["node_ids"]
                    .as_array()
                    .ok_or("SCHEMA: collection results")?
                    .iter()
                    .filter(|id| allowed(scope, id))
                    .cloned()
                    .collect();
                rows.push(json!({"id":collection["id"],"name":collection["name"],"node_ids":ids}));
            }
        }
        "references" => {
            let nid = store::string(args, "node_id", 36)?;
            if !scope.ids.contains(nid) {
                return Err(error("PERMISSION", "承認範囲外の参照先です"));
            }
            let mut checked = HashMap::new();
            let mut read_bytes = 0;
            let versions=scope.nodes.iter().map(|node|Ok(json!({"id":node["id"],"revision":scoped_revision(ws,scope,node["id"].as_str().ok_or("SCHEMA: ID")?,&mut checked,&mut read_bytes)?}))).collect::<Result<Vec<Value>>>()?;
            let ids: Vec<_> = scope.nodes.iter().map(|n| n["id"].clone()).collect();
            refs.project_backlinks(
                ws,
                &json!({"project_id":pid,"target_id":nid,"node_ids":ids}),
                |row| rows.push(row),
            )?;
            checked.clear();
            read_bytes = 0;
            let current=scope.nodes.iter().map(|node|Ok(json!({"id":node["id"],"revision":scoped_revision(ws,scope,node["id"].as_str().ok_or("SCHEMA: ID")?,&mut checked,&mut read_bytes)?}))).collect::<Result<Vec<Value>>>()?;
            if current != versions {
                return Err(error("STALE", "参照の点検中に本文が変更されました"));
            }
            store_revision = json!(hash(
                &serde_json::to_vec(&versions).map_err(|e| e.to_string())?
            ));
        }
        "research" => {
            let mut checked = HashMap::new();
            let mut read_bytes = 0;
            let data = crate::research::get(ws, pid)?;
            store_revision = data["_revision"].clone();
            let section = store::string(args, "section", 64)?;
            if ![
                "events",
                "relationships",
                "foreshadows",
                "sources",
                "summaries",
                "cards",
                "links",
                "scene_cards",
                "knowledge",
            ]
            .contains(&section)
            {
                return Err(error("SCHEMA", "調査情報の種類"));
            }
            let cards: HashSet<_> = data["cards"]
                .as_array()
                .ok_or("SCHEMA: cards")?
                .iter()
                .filter(|row| {
                    linked(scope, row)
                        || (row["node_id"].as_str().unwrap_or("").is_empty()
                            && approved(
                                scope,
                                "research",
                                &format!("cards:{}", row["id"].as_str().unwrap_or("")),
                            ))
                })
                .filter_map(|row| row["id"].as_str())
                .collect();
            let selected: Vec<_> = data[section]
                .as_array()
                .ok_or("SCHEMA: research rows")?
                .iter()
                .filter(|row| {
                    if section == "links" {
                        return row["from"].as_str().is_some_and(|id| cards.contains(id))
                            && row["to"].as_str().is_some_and(|id| cards.contains(id));
                    }
                    if section == "cards" {
                        return row["id"].as_str().is_some_and(|id| cards.contains(id));
                    }
                    if linked(scope, row) {
                        return true;
                    }
                    let no_refs = REFS
                        .iter()
                        .all(|key| row[*key].as_str().unwrap_or("").is_empty());
                    no_refs
                        && approved(
                            scope,
                            "research",
                            &format!("{section}:{}", row["id"].as_str().unwrap_or("")),
                        )
                })
                .collect();
            let event_ids: HashSet<_> = selected
                .iter()
                .filter_map(|row| row["id"].as_str())
                .collect();
            for item in selected.iter() {
                let mut item = (**item).clone();
                if section == "knowledge"
                    && item["kind"] == "character"
                    && scope.disclosure["pov_id"]
                        .as_str()
                        .is_some_and(|id| item["character_id"] != id)
                {
                    continue;
                }
                if matches!(section, "knowledge" | "summaries") {
                    let nid = item["node_id"]
                        .as_str()
                        .ok_or("SCHEMA: evidence source")?
                        .to_owned();
                    let status = if scope.missing.iter().any(|id| id == &nid) {
                        "missing"
                    } else {
                        let revision =
                            scoped_revision(ws, scope, &nid, &mut checked, &mut read_bytes)?;
                        item["current_source_revision"] = json!(revision);
                        if item["review_status"] == "needs_review" {
                            "needs_review"
                        } else if item["revision"] != revision {
                            "stale"
                        } else {
                            "current"
                        }
                    };
                    item["evidence_state"] = json!(status);
                }
                if section == "events" {
                    if let Some(after) = item["timeline_after"].as_str() {
                        let ids: Vec<String> = serde_json::from_str(after)
                            .map_err(|_| error("SCHEMA", "時系列依存"))?;
                        let visible: Vec<_> = ids
                            .iter()
                            .filter(|id| event_ids.contains(id.as_str()))
                            .collect();
                        item["timeline_after"] =
                            json!(serde_json::to_string(&visible).map_err(|e| e.to_string())?);
                        item["dependencies_omitted"] = json!(visible.len() != ids.len());
                    }
                }
                rows.push(safe_fields(
                    &item,
                    &[
                        "id",
                        "title",
                        "text",
                        "note",
                        "memo",
                        "node_id",
                        "from",
                        "to",
                        "setup_id",
                        "payoff_id",
                        "character_id",
                        "pov_id",
                        "place_id",
                        "world_id",
                        "source_node_id",
                        "target_node_id",
                        "kind",
                        "date",
                        "order",
                        "lane",
                        "timeline_start",
                        "timeline_end",
                        "timeline_calendar",
                        "timeline_precision",
                        "timeline_after",
                        "timeline_open_start",
                        "timeline_open_end",
                        "dependencies_omitted",
                        "revision",
                        "review_status",
                        "evidence_state",
                        "current_source_revision",
                        "intention",
                        "purpose",
                        "conflict",
                        "turn",
                        "consequence",
                        "goal",
                        "result",
                        "color",
                        "x",
                        "y",
                        "label",
                        "url",
                        "source_type",
                        "quote",
                        "retrieved_at",
                        "content_hash",
                        "selector_json",
                        "annotations",
                    ],
                ));
            }
            let mut current = HashMap::new();
            read_bytes = 0;
            for (nid, revision) in &checked {
                if scoped_revision(ws, scope, nid, &mut current, &mut read_bytes)? != *revision {
                    return Err(error("STALE", "出典の照合中に本文が変わりました"));
                }
            }
        }
        "series" => {
            let state = crate::series::bindings(ws, &p)?;
            store_revision = state["revision"].clone();
            for binding in state["data"]["items"].as_array().ok_or("SCHEMA: series")? {
                let key = format!(
                    "{}/{}",
                    binding["series_id"].as_str().unwrap_or(""),
                    binding["entity_id"].as_str().unwrap_or("")
                );
                if approved(scope, "series", &key) {
                    rows.push(crate::series::view(ws,&json!({"project_id":pid,"series_id":binding["series_id"],"entity_id":binding["entity_id"]}))?);
                }
            }
        }
        "annotations" => {
            let state = crate::annotations::list(ws, &p)?;
            store_revision = state["revision"].clone();
            for row in state["data"]["items"]
                .as_array()
                .ok_or("SCHEMA: annotations")?
            {
                if allowed(scope, &row["node_id"]) {
                    rows.push(row.clone());
                }
            }
        }
        "progress" => {
            if approved(scope, "progress", "project-goals") {
                rows.push(
                    json!({"kind":"goals","goals":crate::writing_progress::goals_get(ws,&p)?}),
                );
            }
            let root = ws.project(pid)?;
            let dir = safe(&root, ".novel/progress/operations")?;
            if dir.is_dir() {
                let mut count = 0;
                let mut names = vec![];
                for entry in fs::read_dir(&dir).map_err(|e| e.to_string())? {
                    count += 1;
                    if count > 100000 {
                        return Err(error("LIMIT", "進捗記録の上限"));
                    }
                    names.push(
                        entry
                            .map_err(|e| e.to_string())?
                            .file_name()
                            .to_string_lossy()
                            .to_string(),
                    );
                }
                names.sort();
                for name in names {
                    let Some(op) = name.strip_suffix(".json") else {
                        continue;
                    };
                    store::uuid(op)?;
                    let row = store::bounded_json(&safe(&dir, &name)?, 8192)?;
                    if row["schema_version"] != 1 {
                        return Err(error("VERSION", "未対応の進捗記録"));
                    }
                    if allowed(scope, &row["node_id"]) {
                        rows.push(safe_fields(
                            &row,
                            &[
                                "operation_id",
                                "node_id",
                                "before",
                                "after",
                                "before_characters",
                                "after_characters",
                                "delta",
                                "manuscript",
                                "utc_ms",
                                "timezone",
                                "local_date",
                                "source",
                            ],
                        ));
                    }
                }
            }
        }
        "tasks" => {
            for summary in crate::writing_tasks::list(ws, &p)?
                .as_array()
                .ok_or("SCHEMA: tasks")?
            {
                let task = crate::writing_tasks::get(
                    ws,
                    &json!({"project_id":pid,"task_id":summary["id"]}),
                )?;
                let data = &task["data"];
                if !all_ids(scope, &data["scope"])
                    || !data["source_revisions"]
                        .as_object()
                        .is_some_and(|map| map.keys().all(|id| scope.permitted.contains(id)))
                {
                    continue;
                }
                let value = safe_fields(
                    data,
                    &[
                        "id",
                        "goal",
                        "scope",
                        "scope_fingerprint",
                        "source_revisions",
                        "steps",
                        "state",
                        "question",
                        "answers",
                        "budget",
                        "created_at",
                        "last_resumed_at",
                        "requires_new_grant",
                    ],
                );
                rows.push(json!({"revision":task["revision"],"task":value}));
            }
        }
        "memory" => {
            let state = crate::writing_memory::list(ws, &p)?;
            store_revision = state["revision"].clone();
            for row in state["data"]["items"].as_array().ok_or("SCHEMA: memory")? {
                if !all_ids(scope, &row["scope"])
                    || !row["source_refs"]
                        .as_array()
                        .is_some_and(|refs| refs.iter().all(|r| allowed(scope, &r["node_id"])))
                {
                    continue;
                }
                rows.push(safe_fields(
                    row,
                    &[
                        "id",
                        "kind",
                        "value",
                        "scope",
                        "source_refs",
                        "status",
                        "created_at",
                        "decided_at",
                    ],
                ));
            }
        }
        "history" => {
            let nid = store::string(args, "node_id", 36)?;
            if !scope.permitted.contains(nid) {
                return Err(error("PERMISSION", "承認した文書の履歴ではありません"));
            }
            let root = ws.project(pid)?;
            let dir = safe(&root, &format!(".novel/history/{nid}"))?;
            if let Some(snapshot) = args["snapshot"].as_str() {
                if snapshot.contains('/') || snapshot.contains('\\') || snapshot.len() > 200 {
                    return Err(error("PATH", "履歴の名前"));
                }
                let bytes = store::bounded_bytes(&safe(&dir, snapshot)?, 20_000_000)?;
                let content = String::from_utf8(bytes.clone())
                    .map_err(|_| error("SCHEMA", "履歴の文字コード"))?;
                rows.push(json!({"node_id":nid,"snapshot":snapshot,"revision":hash(&bytes),"content":content,"range_unit":"codepoint"}));
            } else if dir.is_dir() {
                let mut names = vec![];
                for (count, entry) in fs::read_dir(&dir).map_err(|e| e.to_string())?.enumerate() {
                    if count >= 10000 {
                        return Err(error("LIMIT", "履歴の件数上限"));
                    }
                    let name = entry
                        .map_err(|e| e.to_string())?
                        .file_name()
                        .to_string_lossy()
                        .to_string();
                    safe(&dir, &name)?;
                    names.push(name);
                }
                names.sort();
                for name in names {
                    rows.push(json!({"node_id":nid,"snapshot":name}));
                }
            }
        }
        _ => return Err(error("PERMISSION", "未対応の読取り投影です")),
    }
    Ok((rows, store_revision))
}
fn summary(value: &Value, depth: usize, partial: &mut bool) -> Value {
    if depth > 5 {
        *partial = true;
        return json!({"omitted":true});
    }
    match value {
        Value::String(s) if s.chars().count() > 1024 => {
            *partial = true;
            json!(s.chars().take(1024).collect::<String>())
        }
        Value::Array(rows) => {
            if rows.len() > 30 {
                *partial = true;
            }
            json!(rows
                .iter()
                .take(30)
                .map(|v| summary(v, depth + 1, partial))
                .collect::<Vec<_>>())
        }
        Value::Object(map) => {
            if map.len() > 64 {
                *partial = true;
            }
            Value::Object(
                map.iter()
                    .take(64)
                    .map(|(k, v)| (k.clone(), summary(v, depth + 1, partial)))
                    .collect(),
            )
        }
        _ => value.clone(),
    }
}
fn read(ws: &Workspace, scope: &Scope, args: &Value, refs: &mut ReferenceIndex) -> Result<Value> {
    store::fields(
        args,
        &[
            "project_id",
            "grant_id",
            "scope_fingerprint",
            "domain",
            "section",
            "node_id",
            "snapshot",
            "offset",
            "limit",
            "revision",
            "record_token",
            "field",
            "field_offset",
            "field_limit",
        ],
    )?;
    let domain = store::string(args, "domain", 64)?;
    if !scope.domains.iter().any(|allowed| allowed == domain) {
        return Err(error("PERMISSION", "承認していない情報の種類です"));
    }
    let offset = args["offset"].as_u64().unwrap_or(0) as usize;
    let limit = args["limit"].as_u64().unwrap_or(25) as usize;
    if limit == 0 || limit > 50 {
        return Err(error("LIMIT", "読取りは50件ずつです"));
    }
    let (rows, store_revision) = dataset(ws, scope, domain, args, refs)?;
    if ws.structure(&scope.pid)?["_revision"] != scope.structure_revision {
        return Err(error("STALE", "取得中に構成が変更されました"));
    }
    let revision=hash(&serde_json::to_vec(&json!({"domain":domain,"section":args["section"],"scope":scope.fingerprint,"structure_revision":scope.structure_revision,"store_revision":store_revision,"rows":rows.revision()?})).map_err(|e|e.to_string())?);
    if (offset > 0 || args.get("record_token").is_some() || args.get("revision").is_some())
        && args["revision"].as_str() != Some(&revision)
    {
        return Err(error(
            "STALE",
            "取得中に情報が変わりました。最初のページから読み直してください",
        ));
    }
    if let Some(token) = args["record_token"].as_str() {
        let row = rows
            .record
            .as_ref()
            .ok_or("STALE: レコードが変わりました")?;
        let path = args["field"].as_array().ok_or("SCHEMA: field path")?;
        if path.len() > 8 {
            return Err(error("LIMIT", "項目の深さ"));
        }
        let mut value = row;
        for field in path {
            let key = field.as_str().ok_or("SCHEMA: field")?;
            if ["__proto__", "prototype", "constructor"].contains(&key) {
                return Err(error("PERMISSION", "項目名"));
            }
            value = match value {
                Value::Array(values) => values.get(
                    key.parse::<usize>()
                        .map_err(|_| error("SCHEMA", "配列の位置"))?,
                ),
                Value::Object(map) => map.get(key),
                _ => None,
            }
            .ok_or("NOT_FOUND: field")?;
        }
        let start = args["field_offset"].as_u64().unwrap_or(0) as usize;
        let count = args["field_limit"].as_u64().unwrap_or(4096) as usize;
        if count == 0 || count > 4096 {
            return Err(error("LIMIT", "項目読取りの上限"));
        }
        let mut partial = false;
        let (data, total, unit) = match value {
            Value::String(text) => (
                json!(text.chars().skip(start).take(count).collect::<String>()),
                text.chars().count(),
                "codepoint",
            ),
            Value::Array(values) => (
                json!(values
                    .iter()
                    .skip(start)
                    .take(count.min(50))
                    .map(|v| summary(v, 0, &mut partial))
                    .collect::<Vec<_>>()),
                values.len(),
                "item",
            ),
            Value::Object(map) => (
                json!(map
                    .iter()
                    .skip(start)
                    .take(count.min(50))
                    .map(|(key, v)| json!({"key":key,"value":summary(v,0,&mut partial)}))
                    .collect::<Vec<_>>()),
                map.len(),
                "entry",
            ),
            _ => (value.clone(), 1, "scalar"),
        };
        if serde_json::to_vec(&data).map_err(|e| e.to_string())?.len() > 180000 {
            return Err(error("LIMIT", "項目をさらに小さく取得してください"));
        }
        return Ok(
            json!({"grant_id":scope.grant_id,"revision":revision,"record_token":token,"field":path,"offset":start,"limit":if unit=="codepoint"{count}else{count.min(50)},"unit":unit,"total":total,"value":data,"partial":partial}),
        );
    }
    let next = offset.saturating_add(rows.items.len());
    Ok(
        json!({"grant_id":scope.grant_id,"scope_fingerprint":scope.fingerprint,"revision":revision,"store_revision":store_revision,"domain":domain,
        "items":rows.items,"total":rows.count,"offset":offset,"next_offset":if next<rows.count{Some(next)}else{None},"missing_node_ids":scope.missing}),
    )
}
pub fn call(
    ws: &Workspace,
    m: &Value,
    method: &str,
    args: &Value,
    refs: &mut ReferenceIndex,
) -> Result<Value> {
    let required = match method {
        "bridge.read" => "bridge.read",
        "bridge.state.get" | "bridge.state.set" => "bridge.state",
        "bridge.action.check" => "bridge.view",
        "bridge.scope" => "",
        "bridge.propose" | "bridge.proposal.baseline" => "bridge.propose",
        _ => return Err(error("PERMISSION", "未対応の拡張接続です")),
    };
    if (!required.is_empty() && !cap(m, required))
        || !m["api_version"]
            .as_str()
            .is_some_and(|v| v.starts_with("1.1."))
    {
        return Err(error("PERMISSION", "宣言していない拡張能力です"));
    }
    if required.is_empty()
        && !m["capabilities"].as_array().is_some_and(|rows| {
            rows.iter()
                .any(|v| v.as_str().is_some_and(|s| s.starts_with("bridge.")))
        })
    {
        return Err(error("PERMISSION", "拡張接続の宣言がありません"));
    }
    let scope = scope(ws, m, args)?;
    match method {
        "bridge.propose" | "bridge.proposal.baseline" => {
            crate::extension_proposals::plugin_call(ws, m, &scope, method, args)
        }
        "bridge.scope" => {
            store::fields(args, &["project_id", "grant_id", "scope_fingerprint"])?;
            Ok(
                json!({"grant_id":scope.grant_id,"scope_fingerprint":scope.fingerprint,"node_ids":scope.nodes.iter().map(|n|n["id"].clone()).collect::<Vec<_>>(),
            "missing_node_ids":scope.missing,"domains":scope.domains,"proposal_kinds":scope.proposal_kinds,"disclosure":scope.disclosure,"structure_revision":scope.structure_revision,"available":(["bridge.read","bridge.state","bridge.view","bridge.propose"].into_iter().filter(|name|cap(m,name)).collect::<Vec<_>>())}),
            )
        }
        "bridge.read" => read(ws, &scope, args, refs),
        "bridge.action.check" => {
            store::fields(
                args,
                &["project_id", "grant_id", "scope_fingerprint", "node_ids"],
            )?;
            let ids = strings(&args["node_ids"], 500)?;
            if ids.iter().any(|id| !scope.ids.contains(id)) {
                return Err(error(
                    "PERMISSION",
                    "表示操作が承認範囲・開示位置を超えています",
                ));
            }
            Ok(json!({"node_ids":ids,"grant_id":scope.grant_id}))
        }
        _ => {
            let owner = store::string(m, "plugin_id", 100)?;
            let prefix = format!("plugin.{}.", hash(owner.as_bytes()));
            let namespace = format!("{prefix}{}", &scope.fingerprint[..32]);
            let p = json!({"project_id":scope.pid,"namespace":namespace});
            let current = crate::bridge::get(ws, &p)?;
            if current["revision"] != ""
                && (current["data"]["owner"] != owner
                    || current["data"]["scope_fingerprint"] != scope.fingerprint)
            {
                return Err(error("HASH", "拡張の状態の所有者・承認範囲が一致しません"));
            }
            if method == "bridge.state.get" {
                store::fields(args, &["project_id", "grant_id", "scope_fingerprint"])?;
                return Ok(
                    json!({"revision":current["revision"],"data":if current["revision"]==""{json!({})}else{current["data"]["state"].clone()},"scope_fingerprint":scope.fingerprint}),
                );
            }
            store::fields(
                args,
                &[
                    "project_id",
                    "grant_id",
                    "scope_fingerprint",
                    "data",
                    "revision",
                    "operation_id",
                ],
            )?;
            if !args["data"].is_object() {
                return Err(error("SCHEMA", "拡張の状態はオブジェクトです"));
            }
            let saved = crate::bridge::set_plugin(
                ws,
                &json!({"project_id":scope.pid,"namespace":namespace,"revision":args["revision"],"operation_id":args["operation_id"],"source_revisions":{},
                "data":{"schema_version":1,"owner":owner,"scope_fingerprint":scope.fingerprint,"state":args["data"]}}),
                &prefix,
            )?;
            Ok(
                json!({"revision":saved["revision"],"data":saved["data"]["state"],"replayed":saved["replayed"],"scope_fingerprint":scope.fingerprint}),
            )
        }
    }
}
