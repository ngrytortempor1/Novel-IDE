use crate::{model::Workspace, storage::*, writing_store as store};
use serde_json::{json, Value};

fn load(ws: &Workspace, pid: &str) -> Result<Value> {
    let s = store::read(
        ws,
        pid,
        "annotations",
        json!({"schema_version":1,"items":[]}),
    )?;
    if s["data"]["schema_version"] != 1 {
        return Err(error("VERSION", "注釈の未対応版です。元の記録を保持します"));
    }
    let items = s["data"]["items"].as_array().ok_or("SCHEMA: annotations")?;
    if items.len() > 10000 {
        return Err(error("LIMIT", "注釈の件数上限"));
    }
    let mut ids = std::collections::HashSet::new();
    for a in items {
        let id = store::string(a, "id", 36)?;
        store::uuid(id)?;
        if !ids.insert(id) {
            return Err(error("SCHEMA", "注釈IDの重複"));
        }
        store::uuid(store::string(a, "node_id", 36)?)?;
        store::revision(a, "body_revision")?;
        for (key, limit) in [
            ("exact", 65536),
            ("prefix", 512),
            ("suffix", 512),
            ("note", 16384),
        ] {
            store::string(a, key, limit)?;
        }
        if a["range_unit"] != "codepoint"
            || a["start"].as_u64().is_none()
            || a["end"].as_u64().is_none()
            || a["start"].as_u64() > a["end"].as_u64()
            || !matches!(
                a["status"].as_str(),
                Some("open" | "resolved" | "updated" | "needs_review")
            )
        {
            return Err(error("SCHEMA", "注釈の位置・状態が不正です"));
        }
    }
    Ok(s)
}
pub fn list(ws: &Workspace, p: &Value) -> Result<Value> {
    load(ws, &text(p, "project_id")?)
}
fn offset(text: &str, n: usize, unit: &str) -> Result<usize> {
    if unit == "utf8" {
        return if text.is_char_boundary(n) {
            Ok(n)
        } else {
            Err(error("RANGE", "UTF-8 の文字境界ではありません"))
        };
    }
    let mut count = 0;
    for (byte, c) in text.char_indices() {
        if count == n {
            return Ok(byte);
        }
        count += if unit == "utf16" { c.len_utf16() } else { 1 };
        if count > n {
            return Err(error("RANGE", "サロゲートの途中は選択できません"));
        }
    }
    if count == n {
        Ok(text.len())
    } else {
        Err(error("RANGE", "本文の範囲外です"))
    }
}
fn normalize(ws: &Workspace, pid: &str, a: &Value) -> Result<Value> {
    let nid = store::string(a, "node_id", 36)?;
    let doc = ws.read(&json!({"project_id":pid,"node_id":nid}))?;
    normalize_document(&doc, a, None)
}
fn normalize_document(
    doc: &Value,
    a: &Value,
    mapping: Option<&std::collections::HashMap<usize, usize>>,
) -> Result<Value> {
    store::fields(
        a,
        &[
            "id",
            "node_id",
            "body_revision",
            "eol",
            "range_unit",
            "start",
            "end",
            "exact",
            "prefix",
            "suffix",
            "status",
            "note",
        ],
    )?;
    store::uuid(store::string(a, "id", 36)?)?;
    let nid = store::string(a, "node_id", 36)?;
    if store::revision(a, "body_revision")? != doc["revision"].as_str().unwrap() {
        return Err(error(
            "CONFLICT",
            "本文が更新されています。選択し直してください",
        ));
    }
    let unit = store::string(a, "range_unit", 16)?;
    if !["codepoint", "utf16", "utf8"].contains(&unit) {
        return Err(error("SCHEMA", "位置の単位が不正です"));
    }
    let content = doc["content"].as_str().unwrap();
    let start = a["start"].as_u64().ok_or("RANGE: start")? as usize;
    let end = a["end"].as_u64().ok_or("RANGE: end")? as usize;
    if start > end {
        return Err(error("RANGE", "選択の終点が始点より前です"));
    }
    let (s, e) = if let Some(map) = mapping {
        (
            *map.get(&start).ok_or("RANGE: start")?,
            *map.get(&end).ok_or("RANGE: end")?,
        )
    } else {
        (offset(content, start, unit)?, offset(content, end, unit)?)
    };
    let exact = &content[s..e];
    if exact.len() > 65536 || store::string(a, "exact", 65536)? != exact {
        return Err(error("CONFLICT", "選択範囲と引用が一致しません"));
    }
    store::string(a, "note", 16384)?;
    let prefix: String = content[..s]
        .chars()
        .rev()
        .take(32)
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
        .collect();
    let suffix: String = content[e..].chars().take(32).collect();
    Ok(
        json!({"id":a["id"],"node_id":nid,"body_revision":doc["revision"],"eol":doc["eol"],"range_unit":"codepoint",
        "start":if unit=="codepoint"{start}else{content[..s].chars().count()},"end":if unit=="codepoint"{end}else{content[..e].chars().count()},"exact":exact,"prefix":prefix,"suffix":suffix,
        "status":"open","note":a["note"]}),
    )
}
pub fn upsert(ws: &Workspace, p: &Value) -> Result<Value> {
    let data = prepare_upsert(ws, p)?;
    store::write(ws, p, "annotations", &data)
}
pub(crate) fn prepare_upsert(ws: &Workspace, p: &Value) -> Result<Value> {
    let pid = text(p, "project_id")?;
    let mut snapshot = load(ws, &pid)?;
    if p.get("revision").is_some() && p["revision"] != snapshot["revision"] {
        return Err(error("CONFLICT", "注釈が更新されています"));
    }
    let a = normalize(ws, &pid, &p["annotation"])?;
    let items = snapshot["data"]["items"]
        .as_array_mut()
        .ok_or("SCHEMA: annotations")?;
    if let Some(old) = items.iter_mut().find(|v| v["id"] == a["id"]) {
        *old = a;
    } else {
        if items.len() >= 10000 {
            return Err(error("LIMIT", "注釈は 10,000 件までです"));
        }
        items.push(a);
    }
    Ok(snapshot["data"].clone())
}
pub fn resolve(ws: &Workspace, p: &Value) -> Result<Value> {
    let mut snapshot = load(ws, &text(p, "project_id")?)?;
    let aid = text(p, "annotation_id")?;
    let a = snapshot["data"]["items"]
        .as_array_mut()
        .ok_or("SCHEMA: annotations")?
        .iter_mut()
        .find(|v| v["id"].as_str() == Some(&aid))
        .ok_or("NOT_FOUND: annotation")?;
    a["status"] = json!(if p["resolved"].as_bool().ok_or("SCHEMA: resolved")? {
        "resolved"
    } else {
        "open"
    });
    store::write(ws, p, "annotations", &snapshot["data"])
}
/// Read-only relocation. Never silently commits a new anchor after external changes.
pub fn locate(ws: &Workspace, p: &Value) -> Result<Value> {
    let snapshot = load(ws, &text(p, "project_id")?)?;
    let aid = text(p, "annotation_id")?;
    let a = snapshot["data"]["items"]
        .as_array()
        .ok_or("SCHEMA: annotations")?
        .iter()
        .find(|v| v["id"].as_str() == Some(&aid))
        .ok_or("NOT_FOUND: annotation")?;
    let doc = ws.read(&json!({"project_id":p["project_id"],"node_id":a["node_id"]}))?;
    if a["body_revision"] == doc["revision"] && a["status"] != "needs_review" {
        return Ok(
            json!({"status":"current","annotation":a,"revision":snapshot["revision"],"body_revision":doc["revision"],"candidates":[]}),
        );
    }
    let c = doc["content"].as_str().unwrap();
    let exact = store::string(a, "exact", 65536)?;
    let pre = store::string(a, "prefix", 512)?;
    let post = store::string(a, "suffix", 512)?;
    if exact.is_empty() {
        return Ok(
            json!({"status":"needs_review","reason":"空の位置は外部編集後に再選択してください","annotation":a,"revision":snapshot["revision"],"body_revision":doc["revision"],"candidates":[]}),
        );
    }
    // One bounded scan, including overlapping matches; offsets are codepoints.
    // Context agreement is a hint for the author, never automatic relocation.
    let mut candidates = Vec::new();
    let mut cursor = 0;
    let mut point = 0;
    let mut truncated = false;
    while let Some(relative) = c[cursor..].find(exact) {
        let s = cursor + relative;
        point += c[cursor..s].chars().count();
        if candidates.len() == 20 {
            truncated = true;
            break;
        }
        let e = s + exact.len();
        let prefix: String = c[..s]
            .chars()
            .rev()
            .take(32)
            .collect::<Vec<_>>()
            .into_iter()
            .rev()
            .collect();
        let suffix: String = c[e..].chars().take(32).collect();
        candidates.push(json!({"start":point,"end":point+exact.chars().count(),"body_revision":doc["revision"],"prefix":prefix,"suffix":suffix,"context_match":c[..s].ends_with(pre)&&c[e..].starts_with(post)}));
        cursor = s + c[s..].chars().next().ok_or("RANGE: annotation")?.len_utf8();
        point += 1;
    }
    let confident: Vec<_> = candidates
        .iter()
        .filter(|v| v["context_match"] == true)
        .collect();
    let candidate = if !truncated && confident.len() == 1 {
        confident[0].clone()
    } else {
        Value::Null
    };
    Ok(
        json!({"status":"needs_review","candidate":candidate,"candidates":candidates,"truncated":truncated,
        "reason":"元の引用・版と現在の候補を確認し、再配置または保留を選んでください",
        "annotation":a,"revision":snapshot["revision"],"body_revision":doc["revision"]}),
    )
}

/// B068: explicit author confirmation. CAS protects both the reviewed annotation
/// and the new saved anchor; keeping an unresolved note never changes its quote.
pub fn reanchor(ws: &Workspace, p: &Value) -> Result<Value> {
    store::fields(
        p,
        &[
            "project_id",
            "revision",
            "annotation_id",
            "body_revision",
            "start",
            "end",
            "exact",
        ],
    )?;
    let pid = text(p, "project_id")?;
    let mut snapshot = load(ws, &pid)?;
    if p["revision"] != snapshot["revision"] {
        return Err(error(
            "CONFLICT",
            "注釈が変わりました。救済候補を再読込してください",
        ));
    }
    let items = snapshot["data"]["items"]
        .as_array_mut()
        .ok_or("SCHEMA: annotations")?;
    let item = items
        .iter_mut()
        .find(|v| v["id"] == p["annotation_id"])
        .ok_or("NOT_FOUND: annotation")?;
    let input = json!({"id":item["id"],"node_id":item["node_id"],"body_revision":p["body_revision"],
        "range_unit":"codepoint","start":p["start"],"end":p["end"],"exact":p["exact"],"note":item["note"]});
    *item = normalize(ws, &pid, &input)?;
    store::write(ws, p, "annotations", &snapshot["data"])
}
pub fn defer(ws: &Workspace, p: &Value) -> Result<Value> {
    store::fields(p, &["project_id", "revision", "annotation_id"])?;
    let mut snapshot = load(ws, &text(p, "project_id")?)?;
    let item = snapshot["data"]["items"]
        .as_array_mut()
        .ok_or("SCHEMA: annotations")?
        .iter_mut()
        .find(|v| v["id"] == p["annotation_id"])
        .ok_or("NOT_FOUND: annotation")?;
    item["status"] = json!("needs_review");
    store::write(ws, p, "annotations", &snapshot["data"])
}
pub fn track(ws: &Workspace, p: &Value) -> Result<Value> {
    let pid = text(p, "project_id")?;
    let nid = text(p, "node_id")?;
    let doc = ws.read(p)?;
    if doc["revision"] != p["body_revision"] {
        return Err(error("CONFLICT", "注釈の追従先の本文が更新されています"));
    }
    let mut state = load(ws, &pid)?;
    let updates = p["anchors"].as_array().ok_or("SCHEMA: anchors")?;
    if updates.len() > 10000 {
        return Err(error("LIMIT", "注釈の追従件数の上限"));
    }
    let points: std::collections::BTreeSet<usize> = updates
        .iter()
        .flat_map(|a| {
            [
                a["start"].as_u64().map(|n| n as usize),
                a["end"].as_u64().map(|n| n as usize),
            ]
        })
        .flatten()
        .collect();
    let mut mapping = std::collections::HashMap::new();
    let content = doc["content"].as_str().ok_or("SCHEMA: content")?;
    let mut next = points.iter().copied().peekable();
    let mut count = 0;
    for (byte, _) in content.char_indices() {
        if next.peek() == Some(&count) {
            mapping.insert(count, byte);
            next.next();
        }
        count += 1;
    }
    if next.peek() == Some(&count) {
        mapping.insert(count, content.len());
    }
    let positions: std::collections::HashMap<String, usize> = state["data"]["items"]
        .as_array()
        .ok_or("SCHEMA: annotations")?
        .iter()
        .enumerate()
        .filter_map(|(i, a)| a["id"].as_str().map(|id| (id.to_owned(), i)))
        .collect();
    for a in updates {
        store::fields(a, &["id", "start", "end", "exact", "changed", "deleted"])?;
        let id = text(a, "id")?;
        let index = *positions.get(&id).ok_or("NOT_FOUND: 注釈")?;
        let item = &mut state["data"]["items"][index];
        if item["node_id"].as_str() != Some(&nid) {
            return Err(error("PERMISSION", "別文書の注釈です"));
        }
        if a["deleted"].as_bool().ok_or("SCHEMA: deleted")? {
            item["status"] = json!("needs_review");
            continue;
        }
        let input = json!({"id":id,"node_id":nid,"body_revision":p["body_revision"],"range_unit":"codepoint","start":a["start"],"end":a["end"],"exact":a["exact"],"note":item["note"]});
        let mut next = normalize_document(&doc, &input, Some(&mapping))?;
        next["status"] = if a["changed"].as_bool().ok_or("SCHEMA: changed")? {
            json!("updated")
        } else {
            item["status"].clone()
        };
        *item = next;
    }
    store::write(ws, p, "annotations", &state["data"])
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn offset_units_reject_split_surrogate_and_crlf_preserved() {
        let s = "𠮷é\r\n猫";
        assert_eq!(offset(s, 2, "utf16").unwrap(), 4);
        assert!(offset(s, 1, "utf16").is_err());
        assert_eq!(offset(s, 5, "codepoint").unwrap(), 9);
        assert!(offset(s, 1, "utf8").is_err());
    }
    #[test]
    fn external_duplicate_anchor_needs_review_and_cas() {
        let d = tempfile::tempdir().unwrap();
        let ws = Workspace::new(d.path()).unwrap();
        let pid = ws.create("作品").unwrap()["id"]
            .as_str()
            .unwrap()
            .to_owned();
        let n = ws
            .add_node(&json!({"project_id":pid,"kind":"scene","title":"場面","content":"猫"}))
            .unwrap();
        let nid = n["id"].as_str().unwrap();
        let doc = ws.read(&json!({"project_id":pid,"node_id":nid})).unwrap();
        let p = json!({"project_id":pid,"revision":"","annotation":{"id":id(),"node_id":nid,"body_revision":doc["revision"],"range_unit":"codepoint","start":0,"end":1,"exact":"猫","note":"確認"}});
        let result = upsert(&ws, &p).unwrap();
        assert!(upsert(&ws, &p).unwrap_err().starts_with("CONFLICT"));
        ws.write(
            &json!({"project_id":pid,"node_id":nid,"revision":doc["revision"],"content":"猫猫"}),
        )
        .unwrap();
        assert_eq!(
            locate(
                &ws,
                &json!({"project_id":pid,"annotation_id":result["data"]["items"][0]["id"]})
            )
            .unwrap()["status"],
            "needs_review"
        );
    }
}
