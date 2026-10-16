//! A story pins its chosen premises; the growing library is never an automatic override.
use crate::{library, model::Workspace, storage::*, writing_store as store};
use serde_json::{json, Value};
use std::{
    collections::{HashMap, HashSet},
    fs,
};

pub fn get(ws: &Workspace, p: &Value) -> Result<Value> {
    let pid = text(p, "project_id")?;
    store::read(
        ws,
        &pid,
        "world-branch",
        json!({"schema_version":1,"library_id":null,"mode":"original","boundary":"","premises":[],"parent":null}),
    )
}
pub fn save(ws: &Workspace, p: &Value) -> Result<Value> {
    let pid = text(p, "project_id")?;
    let old = get(ws, p)?;
    let mut data = p["data"].clone();
    if data["schema_version"] != 1 {
        return Err(error("VERSION", "世界観の分岐形式"));
    }
    let lid = text(&data, "library_id")?;
    library::location(ws, &json!({"library_id":lid}))?;
    if !["original", "if", "au"].contains(&data["mode"].as_str().unwrap_or("")) {
        return Err(error("SCHEMA", "世界観の分岐種類"));
    }
    if data["boundary"].as_str().is_none_or(|s| s.len() > 4096) {
        return Err(error("SCHEMA", "分岐点"));
    }
    let premises = data["premises"].as_array_mut().ok_or("SCHEMA: premises")?;
    if premises.len() > 32 {
        return Err(error("LIMIT", "重要な前提は32件までです"));
    }
    let mut ids = HashSet::new();
    for premise in premises {
        let id = text(premise, "id")?;
        store::uuid(&id)?;
        if !ids.insert(id) {
            return Err(error("SCHEMA", "前提IDの重複"));
        }
        let _ = store::string(premise, "text", 8192)?;
        if !["adopted", "override", "reference"].contains(&premise["kind"].as_str().unwrap_or("")) {
            return Err(error("SCHEMA", "前提の扱い"));
        }
        // Existing pins are immutable. A new explicit adoption reads the actual current note.
        if let Some(nid) = premise["note_id"].as_str() {
            let prior = old["data"]["premises"].as_array().and_then(|rows| {
                rows.iter()
                    .find(|r| r["id"] == premise["id"] && r["note_id"] == premise["note_id"])
            });
            if let Some(prior) = prior.filter(|r| {
                old["data"]["library_id"] == lid
                    && r["source_revision"] == premise["source_revision"]
            }) {
                premise["snapshot"] = prior["snapshot"].clone();
            } else {
                let note = library::note_read(ws, &json!({"library_id":lid,"note_id":nid}))?;
                if premise["source_revision"] != note["revision"] {
                    return Err(error("STALE", "採用する資料の版を確認してください"));
                }
                let mut snapshot = note["data"].clone();
                let content = snapshot["content"].as_str().unwrap_or("");
                if content.len() > 65536 {
                    return Err(error("LIMIT", "固定するノートは64 KiBまでです"));
                }
                let mut evidence = vec![];
                for sid in snapshot["sources"].as_array().into_iter().flatten() {
                    let source =
                        library::source_read(ws, &json!({"library_id":lid,"source_id":sid}))?;
                    evidence.push(json!({"id":sid,"url":source["url"],"title":source["title"],"content_hash":source["content_hash"]}));
                }
                snapshot["evidence"] = json!(evidence);
                premise["snapshot"] = snapshot;
            }
        } else {
            premise
                .as_object_mut()
                .ok_or("SCHEMA: premise")?
                .remove("snapshot");
        }
    }
    data["parent"] = old["data"]["parent"].clone();
    store::write(
        ws,
        &json!({"project_id":pid,"revision":p["revision"]}),
        "world-branch",
        &data,
    )
}
pub fn compare(ws: &Workspace, p: &Value) -> Result<Value> {
    let branch = get(ws, p)?;
    let mut items = vec![];
    if let Some(lid) = branch["data"]["library_id"].as_str() {
        for premise in branch["data"]["premises"].as_array().into_iter().flatten() {
            if let Some(nid) = premise["note_id"].as_str() {
                let current = library::note_read(ws, &json!({"library_id":lid,"note_id":nid}));
                items.push(match current{Ok(note)=>json!({"id":premise["id"],"changed":premise["source_revision"]!=note["revision"],"before":premise["snapshot"],"current":note}),Err(e)=>json!({"id":premise["id"],"unavailable":e,"before":premise["snapshot"]})});
            }
        }
    }
    Ok(json!({"branch":branch,"items":items}))
}
pub fn context(ws: &Workspace, p: &Value) -> Result<Value> {
    let branch = get(ws, p)?;
    let data = &branch["data"];
    let mut premises = vec![];
    let mut bytes = 0;
    for row in data["premises"].as_array().into_iter().flatten() {
        let entry = json!({"id":row["id"],"kind":row["kind"],"text":row["text"],"note_id":row["note_id"],"source_revision":row["source_revision"],"source_title":row["snapshot"]["title"],"evidence":row["snapshot"]["evidence"]});
        bytes += serde_json::to_vec(&entry).map_err(|e| e.to_string())?.len();
        if bytes > 24 * 1024 {
            return Err(error(
                "LIMIT",
                "採用設定がAI文脈の上限を超えます。重要な前提を絞ってください",
            ));
        }
        premises.push(entry);
    }
    Ok(
        json!({"library_id":data["library_id"],"mode":data["mode"],"boundary":data["boundary"],"premises":premises,"revision":branch["revision"],"policy":"作品の採用設定を優先する。参考資料・異説・推測は別に示し、原作との差だけで修正を要求しない。"}),
    )
}
pub fn fork(ws: &Workspace, p: &Value) -> Result<Value> {
    let op = text(p, "operation_id")?;
    store::uuid(&op)?;
    let stage = safe(&ws.root, &format!(".world-forks/{op}"))?;
    fs::create_dir_all(&stage).map_err(|e| e.to_string())?;
    let receipt = safe(&stage, "receipt.json")?;
    let fingerprint = hash(
        serde_json::to_string(p)
            .map_err(|e| e.to_string())?
            .as_bytes(),
    );
    if receipt.exists() {
        let r = read_json(&receipt)?;
        if r["fingerprint"] != fingerprint {
            return Err(error("CONFLICT", "分岐操作IDの再利用"));
        }
        let pid = text(&r, "project_id")?;
        let target = safe(&ws.root, &format!("projects/{pid}"))?;
        if !target.exists() {
            fs::rename(safe(&stage, &format!("projects/{pid}"))?, &target)
                .map_err(|e| e.to_string())?;
        }
        return Ok(r);
    }
    let pid = text(p, "project_id")?;
    let branch = get(ws, p)?;
    if p["revision"] != branch["revision"] {
        return Err(error("CONFLICT", "分岐元の設定が変わりました"));
    }
    let structure = ws.structure(&pid)?;
    let ordered = ws.ordered(&pid)?;
    let nodes = &ordered;
    let requested = p["node_ids"].as_array().ok_or("SCHEMA: node_ids")?;
    let mut chosen: HashSet<String> = HashSet::new();
    for nid in requested {
        let nid = nid.as_str().ok_or("SCHEMA: node_id")?;
        let _ = ws.node(&pid, nid)?;
        chosen.insert(nid.into());
    }
    // Copy descendants and ancestors to retain the selected manuscript's structure.
    loop {
        let before = chosen.len();
        for node in nodes {
            if chosen.contains(node["parent"].as_str().unwrap_or("")) {
                chosen.insert(text(node, "id")?);
            }
        }
        if before == chosen.len() {
            break;
        }
    }
    loop {
        let before = chosen.len();
        for node in nodes {
            if chosen.contains(node["id"].as_str().unwrap_or("")) {
                if let Some(parent) = node["parent"].as_str().filter(|s| !s.is_empty()) {
                    chosen.insert(parent.into());
                }
            }
        }
        if before == chosen.len() {
            break;
        }
    }
    let mut docs = vec![];
    let mut total = 0;
    for node in nodes
        .iter()
        .filter(|n| chosen.contains(n["id"].as_str().unwrap_or("")))
    {
        let doc = ws.read(&json!({"project_id":pid,"node_id":node["id"]}))?;
        total += doc["content"].as_str().unwrap_or("").len();
        if total > 32 * 1024 * 1024 {
            return Err(error("LIMIT", "分岐する原稿は32 MiBまでです"));
        }
        docs.push((node.clone(), doc));
    }
    for (_, doc) in &docs {
        for edge in crate::references::edges(&text(doc, "content")?)? {
            if !chosen.contains(&edge.target) {
                return Err(error(
                    "DEPENDENCIES",
                    "原稿が参照する文書も複製対象に選択してください",
                ));
            }
        }
    }
    let metadata = crate::metadata::get(ws, &json!({"project_id":pid}))?;
    let aliases = crate::references::aliases_get(ws, &json!({"project_id":pid}))?;
    let series = crate::series::bindings(ws, &json!({"project_id":pid}))?;
    let research = crate::research::get(ws, &pid)?;
    let mut frozen_series = vec![];
    for binding in series["data"]["items"]
        .as_array()
        .ok_or("SCHEMA: 共通設定")?
    {
        let view = crate::series::view(
            ws,
            &json!({"project_id":pid,"series_id":binding["series_id"],"entity_id":binding["entity_id"]}),
        )?;
        let bytes = serde_json::to_vec_pretty(&view["base"]).map_err(|e| e.to_string())?;
        let rev = store::revision(binding, "entity_revision")?;
        if hash(&bytes) != rev {
            return Err(error("HASH", "分岐元の共通設定の版"));
        }
        total += bytes.len();
        frozen_series.push((rev, bytes));
    }
    let staging = Workspace::new(&stage)?;
    let project = staging.create(store::string(p, "name", 500)?)?;
    let newpid = text(&project, "id")?;
    let mut mapping: HashMap<String, String> = HashMap::new();
    let mut pending = docs.clone();
    while !pending.is_empty() {
        let before = pending.len();
        let mut next = vec![];
        for (node, doc) in pending {
            let parent = node["parent"].as_str().unwrap_or("");
            if !parent.is_empty() && !mapping.contains_key(parent) {
                next.push((node, doc));
                continue;
            }
            let added=staging.add_node(&json!({"project_id":newpid,"kind":node["kind"],"title":node["title"],"parent":mapping.get(parent).cloned().unwrap_or_default(),"content":doc["content"]}))?;
            staging.update_node(&json!({"project_id":newpid,"node_id":added["id"],"status":node["status"],"memo":node["memo"],"order":node["order"]}))?;
            mapping.insert(text(&node, "id")?, text(&added, "id")?);
        }
        if next.len() == before {
            return Err(error("SCHEMA", "分岐元の階層に循環があります"));
        }
        pending = next;
    }
    for (node, doc) in &docs {
        let newid = &mapping[&text(node, "id")?];
        let content = crate::references::replace_targets(&text(doc, "content")?, &mapping)?;
        let current = staging.read(&json!({"project_id":newpid,"node_id":newid}))?;
        staging.write(&json!({"project_id":newpid,"node_id":newid,"revision":current["revision"],"content":content}))?;
    }
    // Relative assets remain usable in an independently editable child story.
    let oldroot = ws.project(&pid)?;
    let newroot = staging.project(&newpid)?;
    let mut child_metadata = crate::metadata::schema_set(
        &staging,
        &json!({"project_id":newpid,"revision":"","fields":metadata["data"]["fields"]}),
    )?;
    for (old, new) in &mapping {
        if let Some(values) = metadata["data"]["values"].get(old) {
            child_metadata = crate::metadata::update(
                &staging,
                &json!({"project_id":newpid,"node_id":new,"revision":child_metadata["revision"],"values":values}),
            )?;
        }
    }
    let mut child_aliases =
        crate::references::aliases_get(&staging, &json!({"project_id":newpid}))?;
    for item in aliases["data"]["items"].as_array().ok_or("SCHEMA: 別名")? {
        if let Some(new) = item["node_id"].as_str().and_then(|id| mapping.get(id)) {
            child_aliases = crate::references::aliases_update(
                &staging,
                &json!({"project_id":newpid,"node_id":new,"revision":child_aliases["revision"],"names":item["names"]}),
            )?;
        }
    }
    store::write(
        &staging,
        &json!({"project_id":newpid,"revision":""}),
        "series",
        &series["data"],
    )?;
    for (rev, bytes) in &frozen_series {
        atomic(
            &safe(&newroot, &format!(".novel/series-cache/{rev}.json"))?,
            bytes,
        )?;
    }
    let mut child_research = crate::research::get(&staging, &newpid)?;
    let mut cards = vec![];
    for card in research["scene_cards"]
        .as_array()
        .ok_or("SCHEMA: 場面カード")?
    {
        if !card["node_id"]
            .as_str()
            .is_some_and(|nid| mapping.contains_key(nid))
        {
            continue;
        }
        let mut card = card.clone();
        card["id"] = json!(id());
        for field in [
            "node_id",
            "pov_id",
            "from",
            "to",
            "setup_id",
            "payoff_id",
            "character_id",
        ] {
            if let Some(old) = card[field].as_str().filter(|s| !s.is_empty()) {
                card[field] = json!(mapping.get(old).ok_or_else(|| error(
                    "DEPENDENCIES",
                    "場面カードが参照する人物・文書も複製対象に選択してください"
                ))?);
            }
        }
        cards.push(card);
    }
    child_research["scene_cards"] = json!(cards);
    crate::research::set(
        &staging,
        &json!({"project_id":newpid,"revision":child_research["_revision"],"data":child_research}),
    )?;
    for entry in walkdir::WalkDir::new(safe(&oldroot, "assets")?).follow_links(false) {
        let entry = entry.map_err(|e| e.to_string())?;
        if is_link(&fs::symlink_metadata(entry.path()).map_err(|e| e.to_string())?) {
            return Err(error("PATH", "分岐元の添付にリンクがあります"));
        }
        if entry.file_type().is_file() {
            let rel = entry
                .path()
                .strip_prefix(&oldroot)
                .map_err(|e| e.to_string())?
                .to_string_lossy()
                .replace('\\', "/");
            let bytes = store::bounded_bytes(entry.path(), 50 * 1024 * 1024)?;
            total += bytes.len();
            if total > 128 * 1024 * 1024 {
                return Err(error("LIMIT", "分岐の添付容量上限"));
            }
            atomic(&safe(&newroot, &rel)?, &bytes)?;
        }
    }
    let mut data = branch["data"].clone();
    data["parent"] =
        json!({"project_id":pid,"branch_revision":branch["revision"],"node_mapping":mapping});
    store::write(
        &staging,
        &json!({"project_id":newpid,"revision":""}),
        "world-branch",
        &data,
    )?;
    // Validate the source snapshot again before publishing the staged project.
    if ws.structure(&pid)?["_revision"] != structure["_revision"]
        || get(ws, p)?["revision"] != branch["revision"]
        || crate::metadata::get(ws, &json!({"project_id":pid}))?["revision"] != metadata["revision"]
        || crate::references::aliases_get(ws, &json!({"project_id":pid}))?["revision"]
            != aliases["revision"]
        || crate::series::bindings(ws, &json!({"project_id":pid}))?["revision"]
            != series["revision"]
        || crate::research::get(ws, &pid)?["_revision"] != research["_revision"]
    {
        return Err(error("CONFLICT", "分岐中に元作品が変わりました"));
    }
    for (node, doc) in docs {
        if ws.read(&json!({"project_id":pid,"node_id":node["id"]}))?["revision"] != doc["revision"]
        {
            return Err(error("CONFLICT", "分岐中に原稿が変わりました"));
        }
    }
    let result = json!({"schema_version":1,"project_id":newpid,"id":newpid,"name":project["name"],"fingerprint":fingerprint,"node_mapping":mapping});
    write_json(&receipt, &result)?;
    fs::rename(
        staging.project(&newpid)?,
        safe(&ws.root, &format!("projects/{newpid}"))?,
    )
    .map_err(|e| e.to_string())?;
    Ok(result)
}

// Authors can explicitly create a local setting document to use existing scene links/impact tools.
pub fn setting(ws: &Workspace, p: &Value) -> Result<Value> {
    let pid = text(p, "project_id")?;
    let branch = get(ws, p)?;
    if branch["revision"] != p["revision"] {
        return Err(error("CONFLICT", "作品の前提が変わりました"));
    }
    let mut body = format!(
        "# この作品の世界観\n\n分岐: {}\n\n{}\n",
        branch["data"]["mode"].as_str().unwrap_or("original"),
        branch["data"]["boundary"].as_str().unwrap_or("")
    );
    for premise in branch["data"]["premises"].as_array().into_iter().flatten() {
        body.push_str(&format!(
            "\n## {}\n\n{}\n",
            premise["kind"].as_str().unwrap_or("adopted"),
            premise["text"].as_str().unwrap_or("")
        ));
        if let Some(nid) = premise["note_id"].as_str() {
            body.push_str(&format!(
                "\n出典: library:{nid} / {}\n",
                premise["source_revision"].as_str().unwrap_or("")
            ));
        }
    }
    ws.add_node(&json!({"project_id":pid,"title":"この作品の世界観（採用設定）","kind":"world","content":body}))
}
