//! Typed extension suggestions. Only the native author's decision can commit a
//! prepared sidecar. A durable journal binds that decision to one exact version.
use crate::{
    extension_projection::{self, Scope},
    model::Workspace,
    storage::*,
    writing_store as store,
};
use serde_json::{json, Value};
use std::{
    collections::{HashMap, HashSet},
    fs,
    path::PathBuf,
};
pub const KINDS: [&str; 6] = [
    "annotation",
    "task",
    "link",
    "metadata",
    "memory",
    "snippet",
];
const LIMIT: usize = 6_000_000;
fn dir(ws: &Workspace, pid: &str) -> Result<PathBuf> {
    safe(&ws.project(pid)?, ".novel/extension-proposals")
}
fn file(ws: &Workspace, pid: &str, id: &str) -> Result<PathBuf> {
    store::uuid(id)?;
    safe(&dir(ws, pid)?, &format!("{id}.json"))
}
fn journal(ws: &Workspace, pid: &str) -> Result<PathBuf> {
    safe(&ws.project(pid)?, ".novel/extension-proposal-pending.json")
}
pub fn pending(ws: &Workspace, pid: &str) -> Result<bool> {
    Ok(journal(ws, pid)?.exists())
}
fn target(kind: &str, id: &str) -> Result<String> {
    Ok(match kind {
        "annotation" => ".novel/writing/annotations.json".into(),
        "task" => format!(".novel/writing/tasks/{id}.json"),
        "link" => ".novel/research.json".into(),
        "metadata" => ".novel/writing/metadata.json".into(),
        "memory" => ".novel/writing/memory.json".into(),
        "snippet" => "snippets/user.json".into(),
        _ => return Err(error("SCHEMA", "提案の種類")),
    })
}
fn bytes(value: &Value) -> Result<Vec<u8>> {
    serde_json::to_vec_pretty(value).map_err(|e| e.to_string())
}
fn digest(value: &Value) -> Result<String> {
    Ok(hash(&serde_json::to_vec(value).map_err(|e| e.to_string())?))
}
fn current(ws: &Workspace, pid: &str, path: &str) -> Result<String> {
    let path = safe(&ws.project(pid)?, path)?;
    Ok(if path.exists() {
        hash(&store::bounded_bytes(&path, LIMIT)?)
    } else {
        String::new()
    })
}
fn load(ws: &Workspace, pid: &str, id: &str) -> Result<(Value, String)> {
    let raw = store::bounded_bytes(&file(ws, pid, id)?, LIMIT)?;
    let record: Value = serde_json::from_slice(&raw)
        .map_err(|_| error("SCHEMA", "拡張の提案が壊れています。記録を保持します"))?;
    store::fields(
        &record,
        &[
            "schema_version",
            "proposal",
            "digest",
            "status",
            "prepared",
            "decided_at",
            "decision_id",
            "interrupted_revision",
            "receipt_reserve",
        ],
    )?;
    let proposal = &record["proposal"];
    store::fields(
        proposal,
        &[
            "schema_version",
            "id",
            "project_id",
            "plugin_id",
            "plugin_version",
            "publisher",
            "grant_id",
            "scope_fingerprint",
            "kind",
            "request_digest",
            "payload",
            "input_versions",
            "reason",
            "preview",
            "sources",
            "target",
            "before_revision",
            "prepared_revision",
            "created_at",
        ],
    )?;
    if record["schema_version"] != 1 || proposal["schema_version"] != 1 {
        return Err(error("VERSION", "未対応の拡張提案を保持しています"));
    }
    if proposal["id"] != id
        || proposal["project_id"] != pid
        || record["digest"].as_str() != Some(digest(proposal)?.as_str())
        || proposal["target"] != target(store::string(proposal, "kind", 32)?, id)?
    {
        return Err(error("HASH", "拡張の提案・変更先の照合が一致しません"));
    }
    store::revision(proposal, "prepared_revision")?;
    store::revision(proposal, "request_digest")?;
    store::revision(proposal, "scope_fingerprint")?;
    store::string(proposal, "plugin_id", 100)?;
    store::string(proposal, "plugin_version", 100)?;
    store::string(proposal, "publisher", 500)?;
    store::string(proposal, "reason", 4000)?;
    let changes = proposal["preview"]
        .as_array()
        .ok_or("SCHEMA: proposal preview")?;
    if changes.len() > 10 {
        return Err(error("LIMIT", "提案の比較項目"));
    }
    for item in changes {
        store::fields(item, &["label", "before", "after"])?;
        store::string(item, "label", 512)?;
        store::string(item, "before", 100000)?;
        store::string(item, "after", 100000)?;
    }
    let sources = proposal["sources"]
        .as_array()
        .ok_or("SCHEMA: proposal sources")?;
    if sources.len() > 500 {
        return Err(error("LIMIT", "提案の出典"));
    }
    for source in sources {
        store::fields(source, &["node_id", "title", "revision"])?;
        store::uuid(store::string(source, "node_id", 36)?)?;
        store::string(source, "title", 10000)?;
        store::revision(source, "revision")?;
    }
    if !matches!(
        record["status"].as_str(),
        Some("pending" | "applied" | "rejected" | "interrupted")
    ) {
        return Err(error("SCHEMA", "拡張の提案の状態"));
    }
    if record["status"] == "pending" || record["status"] == "interrupted" {
        if !record["prepared"].is_object()
            || hash(&bytes(&record["prepared"])?) != proposal["prepared_revision"]
        {
            return Err(error("HASH", "提案の登録内容を照合できません"));
        }
    } else if !record["prepared"].is_null() {
        return Err(error("SCHEMA", "完了した提案の記録"));
    }
    Ok((record, hash(&raw)))
}
fn save(
    ws: &Workspace,
    pid: &str,
    id: &str,
    value: &Value,
    revision: Option<&str>,
) -> Result<String> {
    let path = file(ws, pid, id)?;
    let raw = bytes(value)?;
    if raw.len() > LIMIT {
        return Err(error("LIMIT", "提案の容量上限"));
    }
    let old = current(ws, pid, &format!(".novel/extension-proposals/{id}.json"))?;
    if revision != Some(old.as_str()) && !(revision.is_none() && old.is_empty()) {
        return Err(error("CONFLICT", "提案が更新されています"));
    }
    let mut total = raw.len() as u64;
    let folder = dir(ws, pid)?;
    let mut entries = 0;
    if folder.is_dir() {
        for (count, entry) in fs::read_dir(&folder)
            .map_err(|e| e.to_string())?
            .enumerate()
        {
            entries += 1;
            if count >= 1000 {
                return Err(error("LIMIT", "拡張提案は作品内1000件までです"));
            }
            let entry = entry.map_err(|e| e.to_string())?;
            let name = entry.file_name().to_string_lossy().to_string();
            let key = name.strip_suffix(".json").ok_or("SCHEMA: proposal file")?;
            store::uuid(key)?;
            if key != id {
                let metadata = fs::metadata(safe(&folder, &name)?).map_err(|e| e.to_string())?;
                if !metadata.is_file() {
                    return Err(error("PATH", "提案の保存形式"));
                }
                total = total.saturating_add(metadata.len());
            }
        }
    }
    if old.is_empty() && entries >= 1000 {
        return Err(error("LIMIT", "拡張提案は作品内1000件までです"));
    }
    if total > 32 * 1024 * 1024 {
        return Err(error(
            "LIMIT",
            "拡張提案は作品内合計32MiBまでです。既存の提案を確認してください",
        ));
    }
    if current(ws, pid, &format!(".novel/extension-proposals/{id}.json"))? != old {
        return Err(error("CONFLICT", "保存準備中に提案が変わりました"));
    }
    atomic(&path, &raw)?;
    Ok(hash(&raw))
}
fn permit(scope: &Scope, kind: &str) -> Result<()> {
    if !scope.proposal_kinds.iter().any(|k| k == kind) {
        return Err(error("PERMISSION", "この種類の提案は承認していません"));
    }
    Ok(())
}
fn baseline(ws: &Workspace, pid: &str, kind: &str) -> Result<Value> {
    match kind {
        "annotation" => crate::annotations::list(ws, &json!({"project_id":pid})),
        "task" => Ok(json!({"data":null,"revision":""})),
        "link" => {
            let mut data = crate::research::get(ws, pid)?;
            let revision = data["_revision"].clone();
            data.as_object_mut()
                .ok_or("SCHEMA: research")?
                .remove("_revision");
            Ok(json!({"data":data,"revision":revision}))
        }
        "metadata" => crate::metadata::get(ws, &json!({"project_id":pid})),
        "memory" => crate::writing_memory::list(ws, &json!({"project_id":pid})),
        "snippet" => crate::snippets::read(ws, pid),
        _ => Err(error("SCHEMA", "提案の種類")),
    }
}
fn text(value: &Value) -> String {
    match value {
        Value::Null => String::new(),
        Value::String(s) => s.clone(),
        _ => serde_json::to_string_pretty(value).unwrap_or_default(),
    }
}
fn change(label: &str, before: &Value, after: &Value) -> Value {
    json!({"label":label,"before":text(before),"after":text(after)})
}
fn node(scope: &Scope, id: &str, affected: &mut HashSet<String>) -> Result<()> {
    store::uuid(id)?;
    if !scope.ids.contains(id) {
        return Err(error(
            "PERMISSION",
            "提案の文書が共有範囲・開示位置の外です",
        ));
    }
    affected.insert(id.to_owned());
    Ok(())
}
fn node_list(scope: &Scope, ids: &Value, affected: &mut HashSet<String>) -> Result<()> {
    let ids = ids.as_array().ok_or("SCHEMA: scope")?;
    if ids.is_empty() || ids.len() > 500 {
        return Err(error("LIMIT", "1提案の対象は1から500文書です"));
    }
    let mut seen = HashSet::new();
    for id in ids {
        let id = id.as_str().ok_or("SCHEMA: node")?;
        if !seen.insert(id) {
            return Err(error("SCHEMA", "対象文書の重複"));
        }
        node(scope, id, affected)?;
    }
    Ok(())
}
fn prepare(
    ws: &Workspace,
    scope: &Scope,
    args: &Value,
    base: &Value,
    id: &str,
) -> Result<(Value, Vec<Value>, HashSet<String>)> {
    let kind = store::string(args, "kind", 32)?;
    let value = &args["payload"];
    let pid = &scope.pid;
    let mut affected = HashSet::new();
    let mut preview = vec![];
    let data = match kind {
        "annotation" => {
            store::fields(
                value,
                &[
                    "node_id",
                    "body_revision",
                    "range_unit",
                    "start",
                    "end",
                    "exact",
                    "note",
                ],
            )?;
            node(scope, store::string(value, "node_id", 36)?, &mut affected)?;
            if base["data"]["items"]
                .as_array()
                .ok_or("SCHEMA: annotations")?
                .iter()
                .any(|row| row["id"] == id)
            {
                return Err(error("CONFLICT", "同じ注釈が既にあります"));
            }
            let mut a = value.clone();
            a["id"] = json!(id);
            let data = crate::annotations::prepare_upsert(
                ws,
                &json!({"project_id":pid,"revision":base["revision"],"annotation":a}),
            )?;
            preview.push(change("引用", &Value::Null, &a["exact"]));
            preview.push(change("注釈", &Value::Null, &a["note"]));
            preview.push(change(
                "位置の単位と範囲",
                &Value::Null,
                &json!({"unit":a["range_unit"],"start":a["start"],"end":a["end"]}),
            ));
            data
        }
        "task" => {
            store::fields(value, &["scope", "goal", "steps"])?;
            node_list(scope, &value["scope"], &mut affected)?;
            preview.push(change("作業の目的", &Value::Null, &value["goal"]));
            preview.push(change("手順", &Value::Null, &value["steps"]));
            crate::writing_tasks::prepare_plan(
                ws,
                &json!({"project_id":pid,"task_id":id,"scope":value["scope"],"goal":value["goal"],"steps":value["steps"]}),
            )?
        }
        "metadata" => {
            store::fields(value, &["node_id", "field_id", "value"])?;
            let nid = store::string(value, "node_id", 36)?;
            node(scope, nid, &mut affected)?;
            let fid = store::string(value, "field_id", 36)?;
            store::uuid(fid)?;
            if !scope.records["metadata"]
                .as_array()
                .is_some_and(|rows| rows.contains(&json!(fid)))
            {
                return Err(error("PERMISSION", "承認した項目以外は提案できません"));
            }
            if value.get("value").is_none() {
                return Err(error("SCHEMA", "項目の値がありません"));
            }
            let field = base["data"]["fields"]
                .as_array()
                .ok_or("SCHEMA: fields")?
                .iter()
                .find(|f| f["id"] == fid)
                .ok_or("NOT_FOUND: field")?;
            let mut values = base["data"]["values"][nid]
                .as_object()
                .cloned()
                .unwrap_or_default();
            values.insert(fid.to_owned(), value["value"].clone());
            preview.push(change(
                field["name"].as_str().unwrap_or("項目"),
                &base["data"]["values"][nid][fid],
                &value["value"],
            ));
            crate::metadata::prepare_update(
                ws,
                &json!({"project_id":pid,"revision":base["revision"],"node_id":nid,"values":values}),
            )?
        }
        "memory" => {
            store::fields(value, &["kind", "value", "scope", "source_refs"])?;
            node_list(scope, &value["scope"], &mut affected)?;
            for r in value["source_refs"]
                .as_array()
                .ok_or("SCHEMA: source refs")?
            {
                node(scope, store::string(r, "node_id", 36)?, &mut affected)?;
            }
            let mut entry = value.clone();
            entry["id"] = json!(id);
            preview.push(change("方針の種類", &Value::Null, &value["kind"]));
            preview.push(change(
                "候補の内容（採用は別途確認）",
                &Value::Null,
                &value["value"],
            ));
            crate::writing_memory::prepare_propose(
                ws,
                &json!({"project_id":pid,"revision":base["revision"],"entry":entry}),
            )?
        }
        "snippet" => {
            store::fields(
                value,
                &["name", "prefix", "body", "description", "favorite"],
            )?;
            let name = store::string(value, "name", 512)?;
            let mut item = value.clone();
            item.as_object_mut()
                .ok_or("SCHEMA: snippet")?
                .remove("name");
            let mut data = base["data"].clone();
            if !data.is_object() {
                return Err(error("SCHEMA", "スニペット"));
            }
            data[name] = item.clone();
            crate::snippets::validate(&data)?;
            for (key, label) in [
                ("prefix", "呼出語"),
                ("body", "挿入する本文"),
                ("description", "説明"),
                ("favorite", "お気に入り"),
            ] {
                preview.push(change(label, &base["data"][name][key], &item[key]));
            }
            preview.insert(0, change("スニペット名", &Value::Null, &json!(name)));
            data
        }
        "link" => {
            store::fields(value, &["target", "from", "to", "label", "note"])?;
            let from = store::string(value, "from", 200)?;
            let to = store::string(value, "to", 200)?;
            if from == to {
                return Err(error("SCHEMA", "同じ項目への関連"));
            }
            store::string(value, "label", 1000)?;
            let collection = match value["target"].as_str() {
                Some("relationship") => {
                    node(scope, from, &mut affected)?;
                    node(scope, to, &mut affected)?;
                    "relationships"
                }
                Some("card") => {
                    if value.get("note").is_some() {
                        return Err(error("SCHEMA", "構成カード間の関連はラベルのみです"));
                    }
                    for key in [from, to] {
                        let card = base["data"]["cards"]
                            .as_array()
                            .ok_or("SCHEMA: cards")?
                            .iter()
                            .find(|c| c["id"] == key)
                            .ok_or("NOT_FOUND: card")?;
                        if let Some(nid) = card["node_id"].as_str().filter(|s| !s.is_empty()) {
                            node(scope, nid, &mut affected)?;
                        } else if !scope.records["research"]
                            .as_array()
                            .is_some_and(|rows| rows.contains(&json!(format!("cards:{key}"))))
                        {
                            return Err(error("PERMISSION", "承認していない構成カードです"));
                        }
                    }
                    "links"
                }
                _ => return Err(error("SCHEMA", "関連の種類")),
            };
            let mut record = json!({"id":id,"from":from,"to":to,"label":value["label"]});
            if let Some(note) = value.get("note") {
                store::string(value, "note", 16384)?;
                record["note"] = note.clone();
            }
            let mut data = base["data"].clone();
            let rows = data[collection].as_array_mut().ok_or("SCHEMA: links")?;
            if rows.iter().any(|row| row["id"] == id) {
                return Err(error("CONFLICT", "関連IDが既にあります"));
            }
            rows.push(record.clone());
            preview.push(change("関連付け", &Value::Null, &record));
            crate::research::prepare_set(
                ws,
                &json!({"project_id":pid,"revision":base["revision"],"data":data}),
            )?
        }
        _ => return Err(error("SCHEMA", "提案の種類")),
    };
    Ok((data, preview, affected))
}
fn source_check(
    ws: &Workspace,
    scope: &Scope,
    sources: &Value,
    required: &HashSet<String>,
) -> Result<Vec<Value>> {
    let map = sources
        .as_object()
        .ok_or("SCHEMA: input source revisions")?;
    if map.len() > 500 || required.iter().any(|id| !map.contains_key(id)) {
        return Err(error("EVIDENCE", "対象文書すべての入力版が必要です"));
    }
    for (nid, revision) in map {
        if !scope.ids.contains(nid) {
            return Err(error("PERMISSION", "出典が共有範囲外です"));
        }
        store::uuid(nid)?;
        store::revision(&json!({"revision":revision}), "revision")?;
    }
    let mut checked = HashMap::new();
    let mut used = 0;
    for (nid, revision) in map {
        if crate::extension_projection::scoped_revision(ws, scope, nid, &mut checked, &mut used)?
            .as_str()
            != revision.as_str().ok_or("SCHEMA: source revision")?
        {
            return Err(error("CONFLICT", "提案の出典が更新されています"));
        }
    }
    Ok(map.iter().map(|(id,revision)|json!({"node_id":id,"title":scope.nodes.iter().find(|n|n["id"]==id.as_str()).map(|n|n["title"].clone()).unwrap_or(Value::Null),"revision":revision})).collect())
}
fn receipt(record: &Value, replayed: bool) -> Value {
    json!({"proposal_id":record["proposal"]["id"],"proposal_digest":record["digest"],"kind":record["proposal"]["kind"],"status":record["status"],"replayed":replayed})
}
fn validate_prepared(ws: &Workspace, record: &Value) -> Result<()> {
    let proposal = &record["proposal"];
    let pid = store::string(proposal, "project_id", 36)?;
    let id = store::string(proposal, "id", 36)?;
    let kind = store::string(proposal, "kind", 32)?;
    let structure = ws.structure(pid)?;
    let sources = proposal["input_versions"]["source_revisions"]
        .as_object()
        .ok_or("SCHEMA: proposal sources")?;
    let ids: HashSet<String> = sources.keys().cloned().collect();
    let nodes = structure["nodes"]
        .as_array()
        .ok_or("SCHEMA: nodes")?
        .iter()
        .filter(|n| n["id"].as_str().is_some_and(|id| ids.contains(id)))
        .cloned()
        .collect();
    // Permissions were checked before author approval. For recovery, reconstruct
    // only the data necessary to revalidate the exact typed delta, without
    // granting the extension a new session or a broader readable scope.
    let scope = Scope {
        pid: pid.to_owned(),
        grant_id: proposal["grant_id"].as_str().unwrap_or("").to_owned(),
        fingerprint: proposal["scope_fingerprint"]
            .as_str()
            .unwrap_or("")
            .to_owned(),
        nodes,
        ids: ids.clone(),
        permitted: ids,
        missing: vec![],
        domains: vec![],
        proposal_kinds: vec![kind.to_owned()],
        disclosure: json!({}),
        structure_revision: structure["_revision"].clone(),
        records: json!({"metadata":[proposal["payload"]["field_id"]],"research":[format!("cards:{}",proposal["payload"]["from"].as_str().unwrap_or("")),format!("cards:{}",proposal["payload"]["to"].as_str().unwrap_or(""))]}),
    };
    let base = baseline(ws, pid, kind)?;
    if base["revision"] != proposal["input_versions"]["store_revision"] {
        return Err(error("CONFLICT", "確認した登録先の版が変わりました"));
    }
    let args = json!({"kind":kind,"payload":proposal["payload"]});
    let (mut data, preview, required) = prepare(ws, &scope, &args, &base, id)?;
    let current_sources = source_check(
        ws,
        &scope,
        &proposal["input_versions"]["source_revisions"],
        &required,
    )?;
    if json!(current_sources) != proposal["sources"] || json!(preview) != proposal["preview"] {
        return Err(error("HASH", "表示した提案・出典と登録内容が一致しません"));
    }
    if kind == "task" {
        data["created_at"] = record["prepared"]["created_at"].clone();
        let rows = record["prepared"]["steps"]
            .as_array()
            .ok_or("SCHEMA: steps")?;
        let mut seen = HashSet::new();
        if rows.len() != data["steps"].as_array().ok_or("SCHEMA: steps")?.len()
            || record["prepared"]["created_at"].as_u64().is_none()
        {
            return Err(error("SCHEMA", "工程の手順数・作成時刻"));
        }
        for (index, row) in rows.iter().enumerate() {
            let step = store::string(row, "id", 36)?;
            store::uuid(step)?;
            if !seen.insert(step) {
                return Err(error("SCHEMA", "手順IDの重複"));
            }
            data["steps"][index]["id"] = json!(step);
        }
    } else if kind == "memory" {
        let recorded = record["prepared"]["items"]
            .as_array()
            .ok_or("SCHEMA: memory")?
            .iter()
            .find(|row| row["id"] == id)
            .ok_or("SCHEMA: candidate")?;
        if recorded["created_at"].as_u64().is_none() {
            return Err(error("SCHEMA", "方針候補の作成時刻"));
        }
        let rows = data["items"].as_array_mut().ok_or("SCHEMA: memory")?;
        let row = rows
            .iter_mut()
            .find(|row| row["id"] == id)
            .ok_or("SCHEMA: candidate")?;
        row["created_at"] = recorded["created_at"].clone();
    }
    if data != record["prepared"] {
        return Err(error(
            "HASH",
            "提案以外の変更が登録内容に含まれています。記録を保持して停止します",
        ));
    }
    Ok(())
}
pub fn plugin_call(
    ws: &Workspace,
    m: &Value,
    scope: &Scope,
    method: &str,
    args: &Value,
) -> Result<Value> {
    if !m["capabilities"]
        .as_array()
        .is_some_and(|caps| caps.contains(&json!("bridge.propose")))
    {
        return Err(error("PERMISSION", "提案を登録する権限がありません"));
    }
    if method == "bridge.proposal.baseline" {
        store::fields(
            args,
            &["project_id", "grant_id", "scope_fingerprint", "kind"],
        )?;
        let kind = store::string(args, "kind", 32)?;
        permit(scope, kind)?;
        return Ok(
            json!({"structure_revision":scope.structure_revision,"store_revision":baseline(ws,&scope.pid,kind)?["revision"],"scope_fingerprint":scope.fingerprint}),
        );
    }
    store::fields(
        args,
        &[
            "project_id",
            "grant_id",
            "scope_fingerprint",
            "operation_id",
            "kind",
            "payload",
            "input_versions",
            "reason",
        ],
    )?;
    let id = store::string(args, "operation_id", 36)?;
    store::uuid(id)?;
    let kind = store::string(args, "kind", 32)?;
    permit(scope, kind)?;
    store::string(args, "reason", 4000)?;
    let request_digest = digest(
        &json!({"plugin_id":m["plugin_id"],"scope":scope.fingerprint,"kind":kind,"payload":args["payload"],"input_versions":args["input_versions"],"reason":args["reason"]}),
    )?;
    if file(ws, &scope.pid, id)?.exists() {
        let (record, _) = load(ws, &scope.pid, id)?;
        if record["proposal"]["request_digest"] != request_digest {
            return Err(error("CONFLICT", "同じ操作IDが別の提案に使われています"));
        }
        return Ok(receipt(&record, true));
    }
    let versions = &args["input_versions"];
    store::fields(
        versions,
        &["structure_revision", "store_revision", "source_revisions"],
    )?;
    if versions["structure_revision"] != scope.structure_revision {
        return Err(error("STALE", "提案の構成版が変わりました"));
    }
    let base = baseline(ws, &scope.pid, kind)?;
    let file_before = current(ws, &scope.pid, &target(kind, id)?)?;
    if versions["store_revision"] != base["revision"] {
        return Err(error("CONFLICT", "提案先の版が変わりました"));
    }
    source_check(ws, scope, &versions["source_revisions"], &HashSet::new())?;
    let (prepared, preview, required) = prepare(ws, scope, args, &base, id)?;
    if kind == "annotation" {
        let nid = store::string(&args["payload"], "node_id", 36)?;
        let row = prepared["items"]
            .as_array()
            .ok_or("SCHEMA: annotations")?
            .iter()
            .find(|row| row["id"] == id)
            .ok_or("SCHEMA: annotation")?;
        if row["body_revision"] != versions["source_revisions"][nid] {
            return Err(error("EVIDENCE", "引用の版と入力版が一致しません"));
        }
    }
    if kind == "task" {
        for (nid, revision) in prepared["source_revisions"]
            .as_object()
            .ok_or("SCHEMA: task sources")?
        {
            if revision != &versions["source_revisions"][nid] {
                return Err(error("EVIDENCE", "工程の出典と入力版が一致しません"));
            }
        }
    }
    if kind == "memory" {
        for r in args["payload"]["source_refs"]
            .as_array()
            .ok_or("SCHEMA: memory sources")?
        {
            let nid = store::string(r, "node_id", 36)?;
            if r["revision"] != versions["source_revisions"][nid] {
                return Err(error("EVIDENCE", "方針候補の出典と入力版が一致しません"));
            }
        }
    }
    let sources = source_check(ws, scope, &versions["source_revisions"], &required)?;
    let prepared_bytes = bytes(&prepared)?;
    let native_limit = if kind == "link" {
        5_000_000
    } else if kind == "snippet" {
        1_000_000
    } else {
        store::STORE_LIMIT
    };
    if prepared_bytes.len() > native_limit {
        return Err(error("LIMIT", "提案先の容量上限"));
    }
    if baseline(ws, &scope.pid, kind)?["revision"] != base["revision"]
        || current(ws, &scope.pid, &target(kind, id)?)? != file_before
        || ws.structure(&scope.pid)?["_revision"] != scope.structure_revision
    {
        return Err(error("STALE", "提案の準備中に入力が変わりました"));
    }
    source_check(ws, scope, &versions["source_revisions"], &required)?;
    let proposal = json!({"schema_version":1,"id":id,"project_id":scope.pid,"plugin_id":m["plugin_id"],"plugin_version":m["version"],"publisher":m["publisher"],"grant_id":scope.grant_id,"scope_fingerprint":scope.fingerprint,"kind":kind,
        "request_digest":request_digest,"payload":args["payload"],"input_versions":versions,"reason":args["reason"],"preview":preview,"sources":sources,"target":target(kind,id)?,"before_revision":file_before,"prepared_revision":hash(&prepared_bytes),"created_at":timestamp()});
    // Reserve completion metadata before accepting a proposal. Finishing a
    // minimal snippet must not exceed quota after its sidecar was committed.
    let record = json!({"schema_version":1,"digest":digest(&proposal)?,"proposal":proposal,"status":"pending","prepared":prepared,"receipt_reserve":" ".repeat(256)});
    save(ws, &scope.pid, id, &record, None)?;
    Ok(receipt(&record, false))
}
pub fn list(ws: &Workspace, p: &Value) -> Result<Value> {
    let pid = store::string(p, "project_id", 36)?;
    let offset = p["offset"].as_u64().unwrap_or(0) as usize;
    let limit = p["limit"].as_u64().unwrap_or(20) as usize;
    if limit == 0 || limit > 50 {
        return Err(error("LIMIT", "提案一覧の件数"));
    }
    let folder = dir(ws, pid)?;
    let mut names = vec![];
    if folder.is_dir() {
        for (count, entry) in fs::read_dir(&folder)
            .map_err(|e| e.to_string())?
            .enumerate()
        {
            if count >= 1000 {
                return Err(error("LIMIT", "提案の件数"));
            }
            let name = entry
                .map_err(|e| e.to_string())?
                .file_name()
                .to_string_lossy()
                .to_string();
            let key = name
                .strip_suffix(".json")
                .ok_or("SCHEMA: proposal filename")?;
            store::uuid(key)?;
            names.push(key.to_owned());
        }
    }
    names.sort();
    let mut rows = vec![];
    let mut state = vec![];
    for id in &names {
        let (record, revision) = load(ws, pid, id)?;
        state.push(json!({"id":id,"revision":revision}));
        let proposal = &record["proposal"];
        rows.push(json!({"id":id,"kind":proposal["kind"],"plugin_id":proposal["plugin_id"],"reason":proposal["reason"],"created_at":proposal["created_at"],"status":record["status"],"proposal_digest":record["digest"]}));
    }
    let revision = digest(&json!(state))?;
    if (offset > 0 || p.get("revision").is_some())
        && p["revision"].as_str() != Some(revision.as_str())
    {
        return Err(error("STALE", "提案一覧が変わりました"));
    }
    rows.sort_by_key(|row| {
        (
            std::cmp::Reverse(row["created_at"].as_u64().unwrap_or(0)),
            row["id"].as_str().unwrap_or("").to_owned(),
        )
    });
    let total = rows.len();
    let items: Vec<_> = rows.into_iter().skip(offset).take(limit).collect();
    Ok(
        json!({"items":items,"revision":revision,"total":total,"offset":offset,"next_offset":if offset+items.len()<total{Some(offset+items.len())}else{None},"recovery":recovery(ws,pid)?}),
    )
}
pub fn get(ws: &Workspace, p: &Value) -> Result<Value> {
    let pid = store::string(p, "project_id", 36)?;
    let (record, revision) = load(ws, pid, store::string(p, "proposal_id", 36)?)?;
    Ok(
        json!({"proposal":record["proposal"],"digest":record["digest"],"status":record["status"],"revision":revision,"recovery":recovery(ws,pid)?}),
    )
}
pub fn recovery(ws: &Workspace, pid: &str) -> Result<Value> {
    let path = journal(ws, pid)?;
    if !path.exists() {
        return Ok(Value::Null);
    }
    let state = store::bounded_json(&path, 4096)?;
    store::fields(
        &state,
        &[
            "schema_version",
            "project_id",
            "proposal_id",
            "proposal_digest",
            "decision_id",
        ],
    )?;
    if state["schema_version"] != 1 || state["project_id"] != pid {
        return Err(error(
            "VERSION",
            "未対応の拡張提案の復旧記録を保持しています",
        ));
    }
    let id = store::string(&state, "proposal_id", 36)?;
    store::uuid(id)?;
    store::uuid(store::string(&state, "decision_id", 36)?)?;
    let (record, _) = load(ws, pid, id)?;
    if state["proposal_digest"] != record["digest"] {
        return Err(error("HASH", "承認した提案と復旧記録が一致しません"));
    }
    let proposal = &record["proposal"];
    Ok(
        json!({"proposal_id":id,"proposal_digest":record["digest"],"decision_id":state["decision_id"],"before_revision":proposal["before_revision"],"after_revision":proposal["prepared_revision"],"current_revision":current(ws,pid,store::string(proposal,"target",200)?)?,"status":record["status"]}),
    )
}
pub fn recover(ws: &Workspace, pid: &str) -> Result<()> {
    let info = recovery(ws, pid)?;
    if info.is_null() {
        return Ok(());
    }
    let id = store::string(&info, "proposal_id", 36)?;
    let (mut record, revision) = load(ws, pid, id)?;
    if record["status"] != "pending" {
        fs::remove_file(journal(ws, pid)?).map_err(|e| e.to_string())?;
        return Ok(());
    }
    let proposal = &record["proposal"];
    let actual = info["current_revision"]
        .as_str()
        .ok_or("SCHEMA: current revision")?;
    if info["current_revision"] != proposal["prepared_revision"] {
        if info["current_revision"] != proposal["before_revision"] {
            return Err(error("RECOVERY_REQUIRED","拡張提案の登録中に別の保存がありました。提案の確認画面で現在の内容を保持して中断できます"));
        }
        if ws.structure(pid)?["_revision"] != proposal["input_versions"]["structure_revision"] {
            return Err(error(
                "RECOVERY_REQUIRED",
                "登録前に構成が変わりました。拡張提案の確認画面で中断してください",
            ));
        }
        validate_prepared(ws, &record)?;
        let target = store::string(proposal, "target", 200)?;
        if proposal["kind"] == "link" {
            let old = crate::research::get(ws, pid)?;
            snapshot(
                &ws.project(pid)?,
                "research",
                &serde_json::to_string(&old).map_err(|e| e.to_string())?,
            )?;
        }
        if current(ws, pid, target)? != actual {
            return Err(error("CONFLICT", "登録直前に保存内容が変わりました"));
        }
        atomic(
            &safe(&ws.project(pid)?, target)?,
            &bytes(&record["prepared"])?,
        )?;
    }
    record["status"] = json!("applied");
    record["receipt_reserve"] = Value::Null;
    record["prepared"] = Value::Null;
    record["decided_at"] = json!(timestamp());
    record["decision_id"] = info["decision_id"].clone();
    save(ws, pid, id, &record, Some(&revision))?;
    fs::remove_file(journal(ws, pid)?).map_err(|e| e.to_string())?;
    Ok(())
}
pub fn decide(ws: &Workspace, p: &Value, manifests: &HashMap<String, Value>) -> Result<Value> {
    if p["approved"] != true {
        return Err(error("APPROVAL", "著者による提案の確認が必要です"));
    }
    let pid = store::string(p, "project_id", 36)?;
    let id = store::string(p, "proposal_id", 36)?;
    let (mut record, revision) = load(ws, pid, id)?;
    if p["proposal_digest"] != record["digest"] {
        return Err(error("APPROVAL", "表示した提案と承認内容が一致しません"));
    }
    let decision = store::string(p, "decision", 16)?;
    if !["apply", "reject"].contains(&decision) {
        return Err(error("SCHEMA", "提案の判断"));
    }
    if record["status"] != "pending" {
        if (record["status"] == "applied" && decision == "apply")
            || (record["status"] == "rejected" && decision == "reject")
        {
            return Ok(receipt(&record, true));
        }
        return Err(error("STATE", "この提案は確認済みか中断しています"));
    }
    if p["revision"].as_str() != Some(revision.as_str()) {
        return Err(error("CONFLICT", "確認中に提案が変わりました"));
    }
    if decision == "reject" {
        record["status"] = json!("rejected");
        record["receipt_reserve"] = Value::Null;
        record["prepared"] = Value::Null;
        record["decided_at"] = json!(timestamp());
        save(ws, pid, id, &record, Some(&revision))?;
        return Ok(receipt(&record, false));
    }
    let proposal = &record["proposal"];
    let manifest = manifests
        .get(store::string(proposal, "plugin_id", 100)?)
        .ok_or("PERMISSION: 拡張の共有範囲を再承認してください")?;
    if manifest["version"] != proposal["plugin_version"] {
        return Err(error(
            "PERMISSION",
            "拡張の版が変わりました。提案を作り直してください",
        ));
    }
    if !manifest["capabilities"]
        .as_array()
        .is_some_and(|caps| caps.contains(&json!("bridge.propose")))
    {
        return Err(error("PERMISSION", "拡張の提案権限がありません"));
    }
    let scope = extension_projection::scope(
        ws,
        manifest,
        &json!({"project_id":pid,"grant_id":manifest["_grant"]["id"],"scope_fingerprint":proposal["scope_fingerprint"]}),
    )?;
    permit(&scope, store::string(proposal, "kind", 32)?)?;
    if ws.structure(pid)?["_revision"] != proposal["input_versions"]["structure_revision"]
        || current(ws, pid, store::string(proposal, "target", 200)?)? != proposal["before_revision"]
    {
        return Err(error(
            "CONFLICT",
            "入力や登録先が変わりました。拡張から提案を作り直してください",
        ));
    }
    let required = proposal["sources"]
        .as_array()
        .ok_or("SCHEMA: proposal sources")?
        .iter()
        .map(|source| {
            source["node_id"]
                .as_str()
                .ok_or("SCHEMA: source")
                .map(str::to_owned)
        })
        .collect::<std::result::Result<HashSet<_>, _>>()?;
    source_check(
        ws,
        &scope,
        &proposal["input_versions"]["source_revisions"],
        &required,
    )?;
    validate_prepared(ws, &record)?;
    if pending(ws, pid)? {
        return Err(error(
            "RECOVERY_REQUIRED",
            "先の提案の登録を確認してください",
        ));
    }
    write_json(
        &journal(ws, pid)?,
        &json!({"schema_version":1,"project_id":pid,"proposal_id":id,"proposal_digest":record["digest"],"decision_id":crate::storage::id()}),
    )?;
    recover(ws, pid)?;
    let (done, _) = load(ws, pid, id)?;
    Ok(receipt(&done, false))
}
pub fn interrupt(ws: &Workspace, p: &Value) -> Result<Value> {
    if p["approved"] != true {
        return Err(error(
            "APPROVAL",
            "現在の保存内容を保持して中断することを確認してください",
        ));
    }
    let pid = store::string(p, "project_id", 36)?;
    let info = recovery(ws, pid)?;
    if info.is_null()
        || info["proposal_id"] != p["proposal_id"]
        || info["proposal_digest"] != p["proposal_digest"]
        || info["current_revision"] != p["current_revision"]
    {
        return Err(error("CONFLICT", "復旧の表示を読み直してください"));
    }
    let id = store::string(&info, "proposal_id", 36)?;
    let (mut record, revision) = load(ws, pid, id)?;
    if record["status"] == "pending" {
        record["status"] = json!("interrupted");
        record["receipt_reserve"] = Value::Null;
        record["decided_at"] = json!(timestamp());
        record["interrupted_revision"] = info["current_revision"].clone();
        save(ws, pid, id, &record, Some(&revision))?;
    }
    fs::remove_file(journal(ws, pid)?).map_err(|e| e.to_string())?;
    Ok(receipt(&record, false))
}
