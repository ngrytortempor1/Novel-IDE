//! Author-reviewed structural edits. A bounded, durable before/after journal
//! rolls forward after interruption and also supplies a revision-checked undo.
use crate::{
    model::{validate_structure, Workspace},
    references,
    storage::*,
    writing_store as store,
};
use serde_json::{json, Value};
use std::{collections::HashMap, fs, path::Path};
const PENDING: &str = ".novel/scene-transform-pending.json";
const LIMIT: usize = 16 * 1024 * 1024;
const SIDECARS: [&str; 5] = [
    ".novel/research.json",
    ".novel/writing/annotations.json",
    ".novel/writing/metadata.json",
    ".novel/writing/aliases.json",
    ".novel/writing/story-knowledge.json",
];
pub fn pending(ws: &Workspace, pid: &str) -> Result<bool> {
    Ok(safe(&ws.project(pid)?, PENDING)?.exists())
}
fn raw(root: &Path, path: &str) -> Result<Option<String>> {
    let path = safe(root, path)?;
    if !path.exists() {
        return Ok(None);
    }
    String::from_utf8(store::bounded_bytes(&path, LIMIT)?)
        .map(Some)
        .map_err(|_| error("ENCODING", "構造編集の対象はUTF-8です"))
}
fn digest(v: &Value) -> Result<String> {
    Ok(hash(&serde_json::to_vec(v).map_err(|e| e.to_string())?))
}
fn read_record(path: &Path) -> Result<Value> {
    let record = store::bounded_json(path, LIMIT)?;
    let mut checked = record.clone();
    checked
        .as_object_mut()
        .ok_or("SCHEMA: 構造編集記録")?
        .remove("digest");
    if record["digest"] != digest(&checked)? {
        return Err(error(
            "HASH",
            "構造編集の復旧記録が変わっています。原稿を保持します",
        ));
    }
    Ok(record)
}
fn record_path(root: &Path, operation: &str) -> Result<std::path::PathBuf> {
    store::uuid(operation)?;
    safe(root, &format!(".novel/scene-transforms/{operation}.json"))
}
fn contains_id(value: &Value, ids: &[&str]) -> bool {
    match value {
        Value::String(s) => ids.contains(&s.as_str()),
        Value::Array(a) => a.iter().any(|v| contains_id(v, ids)),
        Value::Object(m) => m
            .iter()
            .any(|(k, v)| ids.contains(&k.as_str()) || contains_id(v, ids)),
        _ => false,
    }
}
fn add_change(changes: &mut Vec<Value>, path: &str, before: Option<String>, after: String) {
    if before.as_ref() != Some(&after) {
        changes.push(json!({"path":path,"before":before,"after":after}));
    }
}
fn encode(v: &Value) -> Result<String> {
    serde_json::to_string_pretty(v).map_err(|e| e.to_string())
}

fn build(ws: &Workspace, plan: &Value) -> Result<(Value, Value)> {
    let pid = text(plan, "project_id")?;
    let nid = text(plan, "node_id")?;
    let kind = text(plan, "kind")?;
    if !["split", "merge"].contains(&kind.as_str()) {
        return Err(error("SCHEMA", "構造編集の種類"));
    }
    let root = ws.project(&pid)?;
    let mut structure = ws.structure(&pid)?;
    let nodes = structure["nodes"]
        .as_array()
        .ok_or("SCHEMA: nodes")?
        .clone();
    if nodes.len() > 512 {
        return Err(error("LIMIT", "構造編集は512文書までです"));
    }
    let node = nodes
        .iter()
        .find(|n| n["id"] == nid)
        .ok_or("NOT_FOUND: scene")?
        .clone();
    if node["kind"] != "scene"
        || !nodes
            .iter()
            .any(|n| n["id"] == node["parent"] && n["kind"] == "chapter")
    {
        return Err(error("SCHEMA", "章に属する場面を開いてください"));
    }
    let mut siblings: Vec<_> = nodes
        .iter()
        .filter(|n| n["parent"] == node["parent"])
        .cloned()
        .collect();
    siblings.sort_by(|a, b| {
        a["order"]
            .as_f64()
            .unwrap_or(0.0)
            .total_cmp(&b["order"].as_f64().unwrap_or(0.0))
    });
    let index = siblings
        .iter()
        .position(|n| n["id"] == nid)
        .ok_or("NOT_FOUND: sibling")?;
    let mut inputs = serde_json::Map::new();
    let mut docs = HashMap::new();
    let mut bytes = 0;
    for n in &nodes {
        let path = n["path"].as_str().ok_or("SCHEMA: path")?;
        let text = raw(&root, path)?.ok_or("NOT_FOUND: body")?;
        bytes += text.len();
        if bytes > 32 * 1024 * 1024 {
            return Err(error("LIMIT", "構造編集の点検対象は合計32 MiBまでです"));
        }
        inputs.insert(path.into(), json!(hash(text.as_bytes())));
        docs.insert(text_id(n)?, text);
    }
    let before_structure = raw(&root, ".novel/structure.json")?.ok_or("NOT_FOUND: structure")?;
    inputs.insert(
        ".novel/structure.json".into(),
        json!(hash(before_structure.as_bytes())),
    );
    let mut sidecars = HashMap::new();
    for path in SIDECARS {
        let bytes = raw(&root, path)?;
        inputs.insert(
            path.into(),
            bytes
                .as_ref()
                .map(|s| json!(hash(s.as_bytes())))
                .unwrap_or(Value::Null),
        );
        if let Some(bytes) = bytes {
            sidecars.insert(path, bytes);
        }
    }
    let source = &docs[&nid];
    let points: Vec<char> = source.chars().collect();
    let mut changes = vec![];
    let mut after_bodies = HashMap::new();
    let mut mapping = HashMap::new();
    let (other, cut, right_id, summary) = if kind == "split" {
        let cut = plan["point"]
            .as_u64()
            .ok_or("RANGE: カーソル位置を指定してください")? as usize;
        if cut == 0 || cut >= points.len() || (points[cut - 1] == '\r' && points[cut] == '\n') {
            return Err(error(
                "RANGE",
                "本文内の文字境界で分割してください（CRLFの途中は不可）",
            ));
        }
        let title = store::string(plan, "title", 500)?;
        let byte = points[..cut].iter().collect::<String>().len();
        if references::edges(source)?
            .iter()
            .any(|e| e.start < byte && byte < e.end)
            || regex::Regex::new(r"[｜|][^\r\n｜|《》]+《[^\r\n《》]+》")
                .map_err(|e| e.to_string())?
                .find_iter(source)
                .any(|m| m.start() < byte && byte < m.end())
        {
            return Err(error(
                "RANGE",
                "内部リンクやルビの途中では分割できません。前後の本文で分割してください",
            ));
        }
        if title.trim().is_empty() {
            return Err(error("SCHEMA", "新しい場面名が必要です"));
        }
        let new_id = text(plan, "new_id")?;
        store::uuid(&new_id)?;
        if nodes.iter().any(|n| n["id"] == new_id) {
            return Err(error("CONFLICT", "新しい場面IDが使用されています"));
        }
        let mut new = node.clone();
        new["id"] = json!(new_id);
        new["title"] = json!(title);
        new["path"] = json!(format!("manuscript/{new_id}.md"));
        new["memo"] = json!("");
        new["status"] = json!("draft");
        let left: String = points[..cut].iter().collect();
        let right: String = points[cut..].iter().collect();
        after_bodies.insert(nid.clone(), left);
        after_bodies.insert(new_id.clone(), right);
        siblings.insert(index + 1, new.clone());
        structure["nodes"].as_array_mut().unwrap().push(new.clone());
        (
            new,
            cut,
            new_id,
            format!(
                "「{}」を{}文字目で分割",
                node["title"].as_str().unwrap_or(""),
                cut
            ),
        )
    } else {
        let other = siblings
            .get(index + 1)
            .filter(|n| n["kind"] == "scene")
            .ok_or("RANGE: 次に隣接する場面がありません")?
            .clone();
        let right_id = text_id(&other)?;
        let merged = format!("{}\n\n{}", source, docs[&right_id]);
        after_bodies.insert(nid.clone(), merged);
        mapping.insert(right_id.clone(), nid.clone());
        siblings.remove(index + 1);
        structure["nodes"]
            .as_array_mut()
            .unwrap()
            .retain(|n| n["id"] != right_id);
        let summary = format!(
            "「{}」と次の「{}」を結合",
            node["title"].as_str().unwrap_or(""),
            other["title"].as_str().unwrap_or("")
        );
        (other, points.len() + 2, right_id, summary)
    };
    for (i, sibling) in siblings.iter().enumerate() {
        if let Some(n) = structure["nodes"]
            .as_array_mut()
            .unwrap()
            .iter_mut()
            .find(|n| n["id"] == sibling["id"])
        {
            n["order"] = json!((i + 1) * 1000);
        }
    }
    structure.as_object_mut().unwrap().remove("_revision");
    validate_structure(&structure)?;
    for n in &nodes {
        let id = text_id(n)?;
        if kind == "merge" && id == right_id {
            continue;
        }
        let body = after_bodies.get(&id).unwrap_or(&docs[&id]);
        let next = references::replace_targets(body, &mapping)?;
        if next != docs[&id] {
            after_bodies.insert(id, next);
        }
    }
    let affected = if kind == "split" {
        vec![nid.as_str()]
    } else {
        vec![nid.as_str(), right_id.as_str()]
    };
    // Knowledge events without positions cannot be guessed across a split.
    if let Some(s) = sidecars.get(".novel/writing/story-knowledge.json") {
        let mut v = crate::story_knowledge::get(ws, &json!({"project_id":pid}))?["data"].clone();
        for fact in v["facts"].as_array_mut().ok_or("SCHEMA: facts")? {
            if contains_id(&fact["reveal"], &affected) || contains_id(&fact["learns"], &affected) {
                return Err(error("DEPENDENCY","位置を持たない開示・知識の習得登録があります。対応位置を整理してから構造編集してください"));
            }
            for usage in fact["uses"].as_array_mut().ok_or("SCHEMA: uses")? {
                let aid = text(usage, "node_id")?;
                if !(after_bodies.contains_key(&aid) || kind == "merge" && aid == right_id) {
                    continue;
                }
                let old = &docs[&aid];
                let mut start = usage["start"].as_u64().ok_or("RANGE: start")? as usize;
                let mut end = usage["end"].as_u64().ok_or("RANGE: end")? as usize;
                if usage["revision"] != hash(old.as_bytes())
                    || start >= end
                    || old
                        .chars()
                        .skip(start)
                        .take(end - start)
                        .collect::<String>()
                        != usage["quote"]
                {
                    return Err(error(
                        "STALE",
                        "知識の使用箇所の版・引用を再確認してください",
                    ));
                }
                let mut target = aid.clone();
                if kind == "split" && aid == nid {
                    if start < cut && end > cut {
                        return Err(error("DEPENDENCY", "境界をまたぐ知識の使用箇所があります"));
                    }
                    if start >= cut {
                        target = right_id.clone();
                        start -= cut;
                        end -= cut;
                    }
                } else if kind == "merge" && aid == right_id {
                    target = nid.clone();
                    start += cut;
                    end += cut;
                }
                if end > 2 * 1024 * 1024 {
                    return Err(error("LIMIT", "結合後の知識の位置が上限を超えます"));
                }
                let body = &after_bodies[&target];
                usage["node_id"] = json!(target);
                usage["revision"] = json!(hash(body.as_bytes()));
                usage["start"] = json!(start);
                usage["end"] = json!(end);
                usage["quote"] = json!(body
                    .chars()
                    .skip(start)
                    .take(end - start)
                    .collect::<String>());
            }
        }
        v["baseline"] = Value::Null;
        add_change(
            &mut changes,
            ".novel/writing/story-knowledge.json",
            Some(s.clone()),
            encode(&v)?,
        );
    }
    if let Some(s) = sidecars.get(".novel/writing/annotations.json") {
        let mut v: Value = serde_json::from_str(s).map_err(|_| error("SCHEMA", "注釈の形式"))?;
        for a in v["items"].as_array_mut().ok_or("SCHEMA: annotations")? {
            let aid = text(a, "node_id")?;
            if !(after_bodies.contains_key(&aid) || kind == "merge" && aid == right_id) {
                continue;
            }
            let old = &docs[&aid];
            if a["body_revision"] != hash(old.as_bytes()) {
                return Err(error(
                    "STALE",
                    "古い注釈を付け直してから構造編集してください",
                ));
            }
            let mut start = a["start"].as_u64().ok_or("RANGE: start")? as usize;
            let mut end = a["end"].as_u64().ok_or("RANGE: end")? as usize;
            if start > end
                || end > old.chars().count()
                || old
                    .chars()
                    .skip(start)
                    .take(end - start)
                    .collect::<String>()
                    != a["exact"]
            {
                return Err(error("STALE", "注釈と本文の位置が一致しません"));
            }
            let mut target = aid.clone();
            if kind == "split" && aid == nid {
                if start < cut && end > cut {
                    return Err(error(
                        "DEPENDENCY",
                        "境界をまたぐ注釈があります。位置を整理してください",
                    ));
                }
                if start >= cut {
                    target = right_id.clone();
                    start -= cut;
                    end -= cut;
                }
            } else if kind == "merge" && aid == right_id {
                target = nid.clone();
                start += cut;
                end += cut;
            }
            let body = &after_bodies[&target];
            let chars: Vec<_> = body.chars().collect();
            a["node_id"] = json!(target);
            a["start"] = json!(start);
            a["end"] = json!(end);
            a["body_revision"] = json!(hash(body.as_bytes()));
            a["exact"] = json!(chars[start..end].iter().collect::<String>());
            a["prefix"] = json!(chars[start.saturating_sub(32)..start]
                .iter()
                .collect::<String>());
            a["suffix"] = json!(chars[end..(end + 32).min(chars.len())]
                .iter()
                .collect::<String>());
        }
        add_change(
            &mut changes,
            ".novel/writing/annotations.json",
            Some(s.clone()),
            encode(&v)?,
        );
    }
    for path in [
        ".novel/writing/metadata.json",
        ".novel/writing/aliases.json",
    ] {
        if let Some(s) = sidecars.get(path) {
            let mut v: Value =
                serde_json::from_str(s).map_err(|_| error("SCHEMA", "項目・別名の形式"))?;
            if path.ends_with("metadata.json") {
                if kind == "split" {
                    if let Some(values) = v["values"].get(&nid).cloned() {
                        v["values"][&right_id] = values;
                    }
                } else if let Some(values) = v["values"]
                    .get(&right_id)
                    .and_then(Value::as_object)
                    .cloned()
                {
                    if v["values"].get(&nid).is_none() {
                        v["values"][&nid] = json!({});
                    }
                    for (k, value) in values {
                        if v["values"][&nid].get(&k).is_some_and(|old| old != &value) {
                            return Err(error(
                                "DEPENDENCY",
                                "結合する場面の項目に異なる値があります。先に値をそろえてください",
                            ));
                        }
                        v["values"][&nid][k] = value;
                    }
                    v["values"]
                        .as_object_mut()
                        .ok_or("SCHEMA: values")?
                        .remove(&right_id);
                }
            } else if kind == "merge" {
                let items = v["items"].as_array_mut().ok_or("SCHEMA: aliases")?;
                let extra = items.iter().find(|a| a["node_id"] == right_id).cloned();
                items.retain(|a| a["node_id"] != right_id);
                if let Some(mut extra) = extra {
                    extra["node_id"] = json!(nid);
                    if let Some(left) = items.iter_mut().find(|a| a["node_id"] == nid) {
                        for name in extra["names"].as_array().ok_or("SCHEMA: names")? {
                            if !left["names"].as_array().unwrap().contains(name) {
                                left["names"].as_array_mut().unwrap().push(name.clone());
                            }
                        }
                        if left["names"].as_array().unwrap().len() > 32 {
                            return Err(error("LIMIT", "結合後の別名は32件までです"));
                        }
                    } else {
                        items.push(extra);
                    }
                }
            }
            add_change(&mut changes, path, Some(s.clone()), encode(&v)?);
        }
    }
    if let Some(s) = sidecars.get(".novel/research.json") {
        let mut v = crate::research::get(ws, &pid)?;
        v.as_object_mut().unwrap().remove("_revision");
        let cards = v["scene_cards"]
            .as_array_mut()
            .ok_or("SCHEMA: scene cards")?;
        if cards.iter().filter(|c| c["node_id"] == nid).count() > 1
            || cards.iter().filter(|c| c["node_id"] == right_id).count() > 1
        {
            return Err(error(
                "DEPENDENCY",
                "同じ場面に複数のカードがあります。先に内容を整理してください",
            ));
        }
        let left = cards.iter().find(|c| c["node_id"] == nid).cloned();
        let right = cards.iter().find(|c| c["node_id"] == right_id).cloned();
        if kind == "split" {
            if let Some(mut card) = left {
                card["id"] = json!(right_id);
                card["node_id"] = json!(right_id);
                for f in ["title", "conflict", "turn", "consequence", "text"] {
                    card[f] = json!("");
                }
                cards.push(card);
            }
        } else if let Some(mut r) = right {
            if let Some(l) = cards.iter_mut().find(|c| c["node_id"] == nid) {
                for f in ["pov_id", "place_id", "world_id"] {
                    if !l[f].as_str().unwrap_or("").is_empty()
                        && !r[f].as_str().unwrap_or("").is_empty()
                        && l[f] != r[f]
                    {
                        return Err(error(
                            "DEPENDENCY",
                            "結合する場面の視点・場所・世界設定が異なります。先にそろえてください",
                        ));
                    }
                    if l[f].as_str().unwrap_or("").is_empty()
                        && !r[f].as_str().unwrap_or("").is_empty()
                    {
                        l[f] = r[f].clone();
                    }
                }
                for f in ["title", "conflict", "turn", "consequence", "text"] {
                    let a = l[f].as_str().unwrap_or("");
                    let b = r[f].as_str().unwrap_or("");
                    l[f] = json!(if a.is_empty() {
                        b.to_owned()
                    } else if b.is_empty() {
                        a.to_owned()
                    } else {
                        format!("{a}\n\n（結合元）{b}")
                    });
                }
            } else {
                r["node_id"] = json!(nid);
                cards.push(r);
            }
            cards.retain(|c| c["node_id"] != right_id);
        }
        if kind == "merge" {
            replace_ids(&mut v, &right_id, &nid);
        }
        crate::research::validate_shape(&v)?;
        add_change(
            &mut changes,
            ".novel/research.json",
            Some(s.clone()),
            encode(&v)?,
        );
    }
    for n in &nodes {
        let id = text_id(n)?;
        let before = &docs[&id];
        if kind == "merge" && id == right_id {
            continue;
        }
        let body = after_bodies.get(&id).unwrap_or(before);
        let after = references::replace_targets(body, &mapping)?;
        add_change(
            &mut changes,
            n["path"].as_str().unwrap(),
            Some(before.clone()),
            after,
        );
    }
    if kind == "split" {
        let path = other["path"].as_str().unwrap();
        if raw(&root, path)?.is_some() {
            return Err(error("CONFLICT", "分割先ファイルが存在します"));
        }
        add_change(&mut changes, path, None, after_bodies[&right_id].clone());
    }
    // Commit the structure last. Original manuscript files of merged nodes are
    // retained, so the receipt and undo never depend on deleted content.
    add_change(
        &mut changes,
        ".novel/structure.json",
        Some(before_structure),
        encode(&structure)?,
    );
    let payload = json!({"plan":plan,"inputs":inputs,"changes":changes});
    if serde_json::to_vec(&payload)
        .map_err(|e| e.to_string())?
        .len()
        > LIMIT
    {
        return Err(error("LIMIT", "構造編集の復旧記録は16 MiBまでです"));
    }
    let left_tail: String = source
        .chars()
        .take(if kind == "split" { cut } else { points.len() })
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
        .take(120)
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
        .collect();
    let right_head: String = if kind == "split" {
        points[cut..].iter().take(120).collect()
    } else {
        docs[&right_id].chars().take(120).collect()
    };
    Ok((
        payload,
        json!({"summary":summary,"boundary":{"left_tail":left_tail,"right_head":right_head},"scene_summary":"元の目的・視点を保持。結合元の目的等は追記し、分割先は視点のみ継承。","effects":[format!("本文・構成・関連情報 {}ファイルを変更",changes.len()),"注釈の範囲と版、正式リンク、項目、別名を照合・移管します。","固定版・過去の改稿と進捗記録は履歴として保持します。結合元の原稿ファイルも復旧用に保持します。"]}),
    ))
}
fn text_id(n: &Value) -> Result<String> {
    text(n, "id")
}
fn replace_ids(v: &mut Value, old: &str, new: &str) {
    match v {
        Value::String(s) if s == old => *s = new.into(),
        Value::Array(a) => {
            for x in a {
                replace_ids(x, old, new)
            }
        }
        Value::Object(m) => {
            for x in m.values_mut() {
                replace_ids(x, old, new)
            }
        }
        _ => (),
    }
}
pub fn preview(ws: &Workspace, p: &Value) -> Result<Value> {
    let mut plan = p.clone();
    plan["new_id"] = json!(id());
    let (payload, mut view) = build(ws, &plan)?;
    view["plan"] = plan;
    view["token"] = json!(digest(&payload)?);
    Ok(view)
}
fn validate_changes(root: &Path, j: &Value) -> Result<()> {
    if j["schema_version"] != 1 {
        return Err(error("VERSION", "未対応の構造編集記録を保持しています"));
    }
    store::uuid(store::string(j, "operation_id", 36)?)?;
    let changes = j["changes"].as_array().ok_or("SCHEMA: changes")?;
    if changes.len() > 520 {
        return Err(error("LIMIT", "構造編集の変更件数"));
    }
    let structure = changes
        .iter()
        .find(|c| c["path"] == ".novel/structure.json")
        .ok_or("SCHEMA: 構造の変更記録がありません")?;
    let mut documents = std::collections::HashSet::new();
    for field in ["before", "after"] {
        let s: Value = serde_json::from_str(structure[field].as_str().ok_or("SCHEMA: structure")?)
            .map_err(|_| error("SCHEMA", "構造編集の構成"))?;
        validate_structure(&s)?;
        for n in s["nodes"].as_array().unwrap() {
            documents.insert(text(n, "path")?);
        }
    }
    let mut seen = std::collections::HashSet::new();
    for c in changes {
        let path = store::string(c, "path", 4096)?;
        safe(root, path)?;
        if !seen.insert(path)
            || !(SIDECARS.contains(&path)
                || path == ".novel/structure.json"
                || documents.contains(path))
        {
            return Err(error("PATH", "構造編集の変更先"));
        }
        let before = c["before"].as_str();
        let after = c["after"].as_str().ok_or("SCHEMA: after")?;
        let now = raw(root, path)?;
        if now.as_deref() != before && now.as_deref() != Some(after) {
            return Err(error(
                "CONFLICT",
                "構造編集の途中に外部変更がありました。復旧記録と原稿を保持して停止します",
            ));
        }
    }
    if let Some(inputs) = j["inputs"].as_object() {
        for (path, expected) in inputs {
            let current = raw(root, path)?;
            let revision = current
                .as_ref()
                .map(|s| json!(hash(s.as_bytes())))
                .unwrap_or(Value::Null);
            let committed = changes
                .iter()
                .any(|c| c["path"] == *path && c["after"].as_str() == current.as_deref());
            if &revision != expected && !committed {
                return Err(error(
                    "CONFLICT",
                    "点検した原稿・関連情報が変更されています。復旧記録を保持します",
                ));
            }
        }
    }
    Ok(())
}
pub fn recover(ws: &Workspace, pid: &str) -> Result<()> {
    let root = ws.project(pid)?;
    let path = safe(&root, PENDING)?;
    if !path.exists() {
        return Ok(());
    }
    let j = read_record(&path)?;
    if j["project_id"] != pid {
        return Err(error("SCHEMA", "構造編集の作品ID"));
    }
    validate_changes(&root, &j)?;
    for c in j["changes"].as_array().unwrap() {
        let path = text(c, "path")?;
        let after = text(c, "after")?;
        if raw(&root, &path)?.as_deref() != Some(&after) {
            atomic(&safe(&root, &path)?, after.as_bytes())?;
        }
    }
    write_json(&record_path(&root, &text(&j, "operation_id")?)?, &j)?;
    fs::remove_file(path).map_err(|e| e.to_string())?;
    Ok(())
}
pub fn apply(ws: &Workspace, p: &Value) -> Result<Value> {
    let pid = text(p, "project_id")?;
    let operation = text(p, "operation_id")?;
    let root = ws.project(&pid)?;
    let path = record_path(&root, &operation)?;
    if path.exists() {
        let old = read_record(&path)?;
        if old["token"] != p["token"] {
            return Err(error("CONFLICT", "構造編集の操作IDが再利用されました"));
        }
        return Ok(json!({"operation_id":operation,"node_id":old["node_id"],"replayed":true}));
    }
    if p["plan"]["project_id"] != pid {
        return Err(error("PERMISSION", "構造編集の作品が異なります"));
    }
    let (payload, _) = build(ws, &p["plan"])?;
    if p["token"] != digest(&payload)? {
        return Err(error(
            "CONFLICT",
            "確認後に本文・構成・関連が変更されました。影響を再確認してください",
        ));
    }
    commit(
        ws,
        &pid,
        &operation,
        json!({"schema_version":1,"project_id":pid,"operation_id":operation,"node_id":p["plan"]["node_id"],"token":p["token"],"inputs":payload["inputs"],"changes":payload["changes"],"created_at":timestamp()}),
    )?;
    Ok(json!({"operation_id":operation,"node_id":p["plan"]["node_id"]}))
}
fn commit(ws: &Workspace, pid: &str, operation: &str, mut j: Value) -> Result<()> {
    let root = ws.project(pid)?;
    j["digest"] = json!(digest(&j)?);
    let encoded = serde_json::to_vec_pretty(&j).map_err(|e| e.to_string())?;
    if encoded.len() > LIMIT {
        return Err(error("LIMIT", "構造編集の復旧記録は16 MiBまでです"));
    }
    let dir = safe(&root, ".novel/scene-transforms")?;
    if dir.is_dir() {
        let mut bytes = 0;
        let mut count = 0;
        for entry in fs::read_dir(dir).map_err(|e| e.to_string())? {
            let entry = entry.map_err(|e| e.to_string())?;
            bytes += entry.metadata().map_err(|e| e.to_string())?.len();
            count += 1;
        }
        if count >= 1024 || bytes + encoded.len() as u64 > 128 * 1024 * 1024 {
            return Err(error("LIMIT", "構造編集の復旧記録の上限です"));
        }
    }
    store::uuid(operation)?;
    validate_changes(&root, &j)?;
    atomic(&safe(&root, PENDING)?, &encoded)?;
    recover(ws, pid)
}
pub fn list(ws: &Workspace, p: &Value) -> Result<Value> {
    let root = ws.project(&text(p, "project_id")?)?;
    let dir = safe(&root, ".novel/scene-transforms")?;
    let mut rows = vec![];
    if dir.is_dir() {
        for (i, entry) in fs::read_dir(dir).map_err(|e| e.to_string())?.enumerate() {
            if i >= 1024 {
                return Err(error("LIMIT", "構造編集の記録上限"));
            }
            let name = entry
                .map_err(|e| e.to_string())?
                .file_name()
                .to_string_lossy()
                .to_string();
            let op = name.strip_suffix(".json").ok_or("SCHEMA: receipt")?;
            let r = read_record(&record_path(&root, op)?)?;
            if r["undo_of"].is_null() {
                rows.push(
                    json!({"operation_id":op,"node_id":r["node_id"],"created_at":r["created_at"]}),
                );
            }
        }
    }
    rows.sort_by_key(|r| std::cmp::Reverse(r["created_at"].as_u64().unwrap_or(0)));
    Ok(json!({"items":rows}))
}
pub fn undo(ws: &Workspace, p: &Value) -> Result<Value> {
    let pid = text(p, "project_id")?;
    let operation = text(p, "operation_id")?;
    let root = ws.project(&pid)?;
    let old = read_record(&record_path(&root, &operation)?)?;
    let undo_hash = hash(format!("{operation}:undo").as_bytes());
    let undo_id = uuid::Uuid::parse_str(&undo_hash[..32])
        .map_err(|_| error("SCHEMA", "復元ID"))?
        .to_string();
    if record_path(&root, &undo_id)?.exists() {
        return Ok(json!({"operation_id":undo_id,"node_id":old["node_id"],"replayed":true}));
    }
    let mut changes = vec![];
    for c in old["changes"].as_array().ok_or("SCHEMA: changes")? {
        let path = text(c, "path")?;
        if raw(&root, &path)?.as_deref() != c["after"].as_str() {
            return Err(error(
                "CONFLICT",
                "構造編集後に変更されています。元に戻す前に記録を確認してください",
            ));
        }
        // New files remain recoverable even after their node leaves the tree.
        if let Some(before) = c["before"].as_str() {
            changes.push(json!({"path":path,"before":c["after"],"after":before}));
        }
    }
    commit(
        ws,
        &pid,
        &undo_id,
        json!({"schema_version":1,"project_id":pid,"operation_id":undo_id,"node_id":old["node_id"],"token":old["token"],"undo_of":operation,"changes":changes,"created_at":timestamp()}),
    )?;
    Ok(json!({"operation_id":undo_id,"node_id":old["node_id"]}))
}
