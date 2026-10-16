use crate::{model::Workspace, storage::*};
use serde_json::{json, Value};
use std::collections::HashSet;
use std::fs;
use std::io::Read;

const REFERENCE_FIELDS: [&str; 7] = [
    "node_id",
    "from",
    "to",
    "setup_id",
    "payoff_id",
    "character_id",
    "pov_id",
];

// Shape validation permits strings or absent fields; absent/null IDs cannot
// retain references. Keep all tuples rather than overwriting duplicate IDs.
struct RetainedReferences<'a>(HashSet<(&'a str, &'a str, &'a str, Option<&'a str>)>);
impl<'a> RetainedReferences<'a> {
    fn new(old: &'a Value) -> Self {
        let mut references = HashSet::new();
        for key in ["cards", "events", "scene_cards"] {
            for item in old[key].as_array().into_iter().flatten() {
                if let Some(id) = item["id"].as_str() {
                    for field in REFERENCE_FIELDS {
                        references.insert((key, id, field, item[field].as_str()));
                    }
                }
            }
        }
        Self(references)
    }
    fn contains(&self, key: &str, item: &Value, field: &str) -> bool {
        item["id"]
            .as_str()
            .is_some_and(|id| self.0.contains(&(key, id, field, item[field].as_str())))
    }
}

fn planning_defaults(data: &mut Value) {
    if let Some(obj) = data.as_object_mut() {
        for key in ["cards", "links", "scene_cards", "knowledge"] {
            obj.entry(key).or_insert_with(|| json!([]));
        }
    }
}
pub fn get(ws: &Workspace, pid: &str) -> Result<Value> {
    let file = safe(&ws.project(pid)?, ".novel/research.json")?;
    let exists = file.exists();
    let bytes = if exists {
        if fs::metadata(&file).map_err(|e| e.to_string())?.len() > 5_000_000 {
            return Err(error("LIMIT", "資料メタデータサイズ"));
        }
        let mut bytes = vec![];
        fs::File::open(&file)
            .map_err(|e| e.to_string())?
            .take(5_000_001)
            .read_to_end(&mut bytes)
            .map_err(|e| e.to_string())?;
        bytes
    } else {
        vec![]
    };
    if bytes.len() > 5_000_000 {
        return Err(error("LIMIT", "資料メタデータサイズ"));
    }
    let mut data = if exists {
        serde_json::from_slice(&bytes).map_err(|_| error("SCHEMA", "資料形式"))?
    } else {
        json!({"events":[],"relationships":[],"foreshadows":[],"sources":[],"summaries":[]})
    };
    planning_defaults(&mut data);
    validate_shape(&data)?;
    data["_revision"] = json!(hash(&bytes));
    Ok(data)
}
pub fn set(ws: &Workspace, p: &Value) -> Result<Value> {
    let data = prepare_set(ws, p)?;
    let pid = text(p, "project_id")?;
    let root = ws.project(&pid)?;
    let old = get(ws, &pid)?;
    if old["_revision"] != p["revision"] {
        return Err(error("CONFLICT", "資料メタデータが更新されています"));
    }
    snapshot(
        &root,
        "research",
        &serde_json::to_string(&old).map_err(|e| e.to_string())?,
    )?;
    write_json(&safe(&root, ".novel/research.json")?, &data)?;
    get(ws, &pid)
}
pub(crate) fn prepare_set(ws: &Workspace, p: &Value) -> Result<Value> {
    let pid = text(p, "project_id")?;
    let root = ws.project(&pid)?;
    let old = get(ws, &pid)?;
    if p["revision"] != old["_revision"] {
        return Err(error("CONFLICT", "資料メタデータが更新されています"));
    }
    let mut data = p["data"].clone();
    // Older clients need not send the new collections; preserve stored boards.
    if let Some(obj) = data.as_object_mut() {
        for key in ["cards", "links", "scene_cards", "knowledge"] {
            obj.entry(key).or_insert_with(|| old[key].clone());
        }
    }
    validate_shape(&data)?;
    if !data.is_object() {
        return Err(error("SCHEMA", "資料形式"));
    }
    if data["events"].as_array().is_some_and(|items| {
        items.iter().any(|item| {
            item.as_object()
                .is_some_and(|obj| obj.keys().any(|key| key.starts_with("timeline_")))
        })
    }) {
        crate::timeline::validate(data["events"].as_array().unwrap())?;
    }
    let nodes = ws.structure(&pid)?;
    let node_ids: HashSet<&str> = nodes["nodes"]
        .as_array()
        .unwrap()
        .iter()
        .map(|n| n["id"].as_str().unwrap())
        .collect();
    let scene_ids: HashSet<&str> = nodes["nodes"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|n| n["kind"] == "scene")
        .map(|n| n["id"].as_str().unwrap())
        .collect();
    let references = RetainedReferences::new(&old);
    let mut scene_nodes = HashSet::new();
    for card in data["scene_cards"]
        .as_array()
        .ok_or("SCHEMA: scene_cards")?
    {
        if !scene_nodes.insert(card["node_id"].as_str().unwrap_or("")) {
            return Err(error("SCHEMA", "同じシーンの場面カードは一つです"));
        }
        let retained_missing = !card["node_id"]
            .as_str()
            .is_some_and(|id| node_ids.contains(id))
            && references.contains("scene_cards", card, "node_id");
        if !retained_missing
            && !card["node_id"]
                .as_str()
                .is_some_and(|id| scene_ids.contains(id))
        {
            return Err(error("SCHEMA", "場面カードの対象はシーンです"));
        }
    }
    let valid = |v: &Value| -> bool { v.as_str().is_some_and(|id| node_ids.contains(id)) };
    for key in [
        "events",
        "relationships",
        "foreshadows",
        "sources",
        "summaries",
        "cards",
        "scene_cards",
        "knowledge",
    ] {
        let items = data[key].as_array().ok_or("SCHEMA: research list")?;
        if items.len() > 5000 {
            return Err(error("LIMIT", "資料項目数"));
        }
        for item in items {
            if !item.is_object() {
                return Err(error("SCHEMA", "資料項目"));
            }
            for (field, value) in item.as_object().unwrap() {
                if REFERENCE_FIELDS.contains(&field.as_str())
                    && !value.as_str().unwrap_or("").is_empty()
                    && !valid(value)
                {
                    let retained = matches!(key, "cards" | "events" | "scene_cards")
                        && references.contains(key, item, field);
                    if !retained {
                        return Err(error("NOT_FOUND", "資料が参照する文書がありません"));
                    }
                }
            }
            if key == "sources" {
                if let Some(url) = item["url"].as_str().filter(|s| !s.is_empty()) {
                    if !(url.starts_with("https://") || url.starts_with("http://"))
                        || url.len() > 4096
                    {
                        return Err(error("SCHEMA", "Web資料URLはHTTP(S)のみです"));
                    }
                }
                if let Some(asset) = item["asset"].as_str().filter(|s| !s.is_empty()) {
                    if !asset.starts_with("assets/") || !safe(&root, asset)?.is_file() {
                        return Err(error("PATH", "添付資料が見つかりません"));
                    }
                }
                if let Some(a) = item["annotations"].as_array() {
                    if a.len() > 5000 {
                        return Err(error("LIMIT", "注釈数"));
                    }
                }
            }
            if key == "summaries"
                && (!valid(&item["node_id"])
                    || item["revision"].as_str().is_none()
                    || item["text"].as_str().is_none())
            {
                return Err(error("SCHEMA", "要約の出典・版・本文が必要です"));
            }
            let retained_scene = key == "scene_cards" && references.contains(key, item, "node_id");
            if matches!(key, "scene_cards" | "knowledge")
                && !valid(&item["node_id"])
                && !retained_scene
            {
                return Err(error("SCHEMA", "場面カード・知識の出典が必要です"));
            }
            if key == "knowledge"
                && (!item["text"].is_string()
                    || !matches!(
                        item["kind"].as_str(),
                        Some("world" | "reader" | "character")
                    )
                    || item["revision"].as_str().is_none_or(|s| s.len() != 64)
                    || (item["kind"] == "character" && !valid(&item["character_id"])))
            {
                return Err(error("SCHEMA", "知識の分類・本文・出典版・人物が必要です"));
            }
            if key == "events" {
                if let Some(order) = item["order"].as_str().filter(|s| !s.trim().is_empty()) {
                    if !order
                        .trim()
                        .parse::<f64>()
                        .is_ok_and(|n| n.is_finite() && n.abs() <= 1e9)
                    {
                        return Err(error("SCHEMA", "時系列の順序は有限の数値です"));
                    }
                }
            }
        }
    }
    if serde_json::to_vec_pretty(&data)
        .map_err(|e| e.to_string())?
        .len()
        > 5_000_000
    {
        return Err(error("LIMIT", "資料メタデータサイズ"));
    }
    data.as_object_mut().unwrap().remove("_revision");
    Ok(data)
}
pub(crate) fn validate_shape(data: &Value) -> Result<()> {
    if !data.is_object() {
        return Err(error("SCHEMA", "資料形式"));
    }
    for key in [
        "events",
        "relationships",
        "foreshadows",
        "sources",
        "summaries",
        "scene_cards",
        "knowledge",
    ] {
        let items = data[key].as_array().ok_or("SCHEMA: research list")?;
        if items.len() > 5000 {
            return Err(error("LIMIT", "資料項目数"));
        }
        for item in items {
            let obj = item.as_object().ok_or("SCHEMA: research item")?;
            for (field, value) in obj {
                if field != "annotations"
                    && (!value.is_string()
                        || value.as_str().unwrap().len()
                            > if key == "sources" && field == "selector_json" {
                                400000
                            } else {
                                100000
                            })
                {
                    return Err(error("SCHEMA", "資料テキスト形式"));
                }
            }
            if key == "sources" {
                crate::source_clips::validate_record(item)?;
            }
            if let Some(value) = obj.get("annotations") {
                let annotations = value.as_array().ok_or("SCHEMA: annotations")?;
                if annotations.len() > 5000 {
                    return Err(error("LIMIT", "注釈数"));
                }
                for a in annotations {
                    if !a.is_object()
                        || !a["page"]
                            .as_u64()
                            .is_some_and(|p| (1..=100000).contains(&p))
                    {
                        return Err(error("SCHEMA", "注釈ページ"));
                    }
                    for field in ["quote", "note"] {
                        if a.get(field).is_some_and(|v| !v.is_string()) {
                            return Err(error("SCHEMA", "注釈本文"));
                        }
                    }
                }
            }
        }
    }
    validate_planning(data)?;
    Ok(())
}

fn validate_planning(data: &Value) -> Result<()> {
    let cards = data["cards"].as_array().ok_or("SCHEMA: cards")?;
    let links = data["links"].as_array().ok_or("SCHEMA: links")?;
    if cards.len() > 1000 || links.len() > 2000 {
        return Err(error("LIMIT", "付箋は1000枚、接続は2000本までです"));
    }
    let mut ids = HashSet::new();
    for card in cards {
        let obj = card.as_object().ok_or("SCHEMA: card")?;
        let id = card["id"].as_str().ok_or("SCHEMA: card id")?;
        if uuid::Uuid::parse_str(id).is_err() || !ids.insert(id) {
            return Err(error("SCHEMA", "付箋IDの形式・重複"));
        }
        if !matches!(card["kind"].as_str(), Some("note" | "node"))
            || !matches!(
                card["color"].as_str(),
                Some("yellow" | "pink" | "blue" | "green")
            )
            || !card["title"]
                .as_str()
                .is_some_and(|s| !s.trim().is_empty() && s.len() <= 600)
            || card["text"].as_str().is_none_or(|s| s.len() > 16000)
            || !card["node_id"].is_string()
        {
            return Err(error("SCHEMA", "付箋・ノードの形式"));
        }
        for (key, value) in obj {
            if matches!(key.as_str(), "x" | "y") {
                if value.as_u64().is_none_or(|v| v > 3800) {
                    return Err(error("SCHEMA", "ボード座標"));
                }
            } else if !["id", "kind", "title", "text", "node_id", "color"].contains(&key.as_str()) {
                return Err(error("SCHEMA", "不明な付箋属性"));
            }
        }
        if card["x"].as_u64().is_none() || card["y"].as_u64().is_none() {
            return Err(error("SCHEMA", "ボード座標が必要です"));
        }
    }
    let mut edge_ids = HashSet::new();
    for edge in links {
        let obj = edge.as_object().ok_or("SCHEMA: link")?;
        let id = edge["id"].as_str().ok_or("SCHEMA: link id")?;
        if uuid::Uuid::parse_str(id).is_err()
            || !edge_ids.insert(id)
            || obj
                .keys()
                .any(|k| !["id", "from", "to", "label"].contains(&k.as_str()))
            || !edge["from"].as_str().is_some_and(|id| ids.contains(id))
            || !edge["to"].as_str().is_some_and(|id| ids.contains(id))
            || edge["from"] == edge["to"]
            || edge["label"].as_str().is_none_or(|s| s.len() > 600)
        {
            return Err(error("SCHEMA", "ノードの接続先・ラベル"));
        }
    }
    Ok(())
}

#[cfg(test)]
mod algorithm_tests {
    use super::*;
    #[test]
    fn retained_reference_tuples_preserve_duplicates_missing_and_empty_ids() {
        let old = json!({"cards":[{"id":"duplicate","node_id":"deleted-a"},{"id":"duplicate","node_id":"deleted-b"}],"events":[{"id":"","from":"a","to":"b"},{"node_id":"a"}],"scene_cards":[{"id":"same","node_id":"a"},{"id":"same","node_id":"b"},{"id":"missing-field"}]});
        let index = RetainedReferences::new(&old);
        for collection in ["cards", "events", "scene_cards", "knowledge"] {
            for id in [
                None,
                Some(""),
                Some("duplicate"),
                Some("same"),
                Some("missing-field"),
            ] {
                for field in REFERENCE_FIELDS {
                    for value in [
                        None,
                        Some(""),
                        Some("a"),
                        Some("b"),
                        Some("deleted-a"),
                        Some("deleted-b"),
                    ] {
                        let mut item = json!({});
                        if let Some(id) = id {
                            item["id"] = json!(id);
                        }
                        if let Some(value) = value {
                            item[field] = json!(value);
                        }
                        let expected = old[collection].as_array().is_some_and(|rows| {
                            rows.iter().any(|prior| {
                                !item["id"].is_null()
                                    && prior["id"] == item["id"]
                                    && prior[field] == item[field]
                            })
                        });
                        assert_eq!(
                            index.contains(collection, &item, field),
                            expected,
                            "{collection}: {item}"
                        );
                    }
                }
            }
        }
    }
}
