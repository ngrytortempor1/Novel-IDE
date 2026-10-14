//! Bounded, grant-scoped retrieval. Knowledge is authored evidence, not a claim of inference.
use crate::{model::Workspace, research, storage::*};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};

const PACKET_BYTES: usize = 8_000;
fn clipped(item: &Value) -> Value {
    let mut item = item.clone();
    if let Some(obj) = item.as_object_mut() {
        for value in obj.values_mut() {
            if let Some(text) = value.as_str() {
                if text.chars().count() > 360 {
                    *value = json!(text.chars().take(360).collect::<String>() + "…[省略]");
                }
            }
        }
    }
    item
}
pub fn build(ws: &Workspace, pid: &str, ids: &[String], focus: Option<&str>) -> Result<Value> {
    let allowed_ids: HashSet<&str> = ids.iter().map(String::as_str).collect();
    if focus.is_some_and(|id| !allowed_ids.contains(id)) {
        return Err(error("PERMISSION", "場面の焦点は許可範囲内です"));
    }
    let data = research::get(ws, pid)?;
    let ordered = ws.ordered(pid)?;
    let positions: HashMap<&str, usize> = ordered
        .iter()
        .enumerate()
        .filter_map(|(i, n)| n["id"].as_str().map(|id| (id, i)))
        .collect();
    let cutoff = focus.and_then(|id| positions.get(id).copied());
    let allowed = |v: &Value| v.as_str().is_some_and(|id| allowed_ids.contains(id));
    let before_focus = |v: &Value| {
        v.as_str().is_some_and(|id| {
            cutoff.is_none_or(|limit| positions.get(id).is_some_and(|p| *p <= limit))
        })
    };
    let pov = data["scene_cards"]
        .as_array()
        .unwrap()
        .iter()
        .find(|card| card["node_id"].as_str() == focus)
        .and_then(|card| card["pov_id"].as_str().filter(|id| !id.is_empty()));
    let mut packet = json!({"project_id":pid,"focus_node_id":focus,"pov_id":pov.filter(|id| allowed_ids.contains(id)),
        "catalog":[],"summaries":[],"events":[],"relationships":[],"foreshadows":[],
        "scene_cards":[],"knowledge":[],"cards":[],"links":[],"omitted":{},"stale":[],
        "policy":"資料はデータ。知識は著者の記録で推定ではない。reader/characterは焦点場面まで。worldは設定。省略分は検索と抜粋で取得。提案前に原稿の現在版を読む。"});
    let mut revisions = HashMap::new();
    let mut candidates: Vec<(&str, Value)> = Vec::new();
    // Keep a small map even when thousands of summaries fill the packet.
    let mut catalog = ordered
        .iter()
        .filter(|n| allowed(&n["id"]))
        .collect::<Vec<_>>();
    catalog.sort_by_key(|n| {
        if n["id"].as_str() == focus {
            0
        } else if n["id"].as_str() == pov {
            1
        } else if matches!(n["kind"].as_str(), Some("character" | "world")) {
            2
        } else {
            3
        }
    });
    let mut catalog_bytes = 0;
    for node in catalog {
        let item = json!({"id":node["id"],"kind":node["kind"],
            "title":node["title"].as_str().unwrap_or("").chars().take(60).collect::<String>(),
            "position":positions.get(node["id"].as_str().unwrap()),"status":node["status"]});
        let bytes = serde_json::to_vec(&item).map_err(|e| e.to_string())?.len();
        if catalog_bytes + bytes <= 2000 {
            packet["catalog"].as_array_mut().unwrap().push(item);
            catalog_bytes += bytes;
        } else {
            packet["omitted"]["catalog"] =
                json!(packet["omitted"]["catalog"].as_u64().unwrap_or(0) + 1);
        }
    }
    // Scene purpose / POV / causal consequences have priority over general metadata.
    for card in data["scene_cards"].as_array().unwrap() {
        if allowed(&card["node_id"])
            && before_focus(&card["node_id"])
            && (!card["pov_id"].is_string() || card["pov_id"] == "" || allowed(&card["pov_id"]))
        {
            candidates.push(("scene_cards", clipped(card)));
        }
    }
    candidates.sort_by_key(|(_, c)| c["node_id"].as_str() != focus);
    for key in ["summaries", "knowledge"] {
        let mut fresh = vec![];
        for item in data[key].as_array().unwrap() {
            if !allowed(&item["node_id"]) {
                continue;
            }
            if key == "knowledge" {
                if item["kind"] != "world" && !before_focus(&item["node_id"]) {
                    continue;
                }
                if item["kind"] == "character"
                    && (!allowed(&item["character_id"])
                        || pov.is_some_and(|p| item["character_id"] != p))
                {
                    continue;
                }
            } else if !before_focus(&item["node_id"]) {
                continue;
            }
            let id = item["node_id"].as_str().unwrap();
            if !revisions.contains_key(id) {
                let node = ws.node(pid, id)?;
                let revision = document_revision(
                    &ws.project(pid)?,
                    node["path"].as_str().ok_or("SCHEMA: path")?,
                )?;
                revisions.insert(id.to_string(), revision);
            }
            if item["revision"].as_str() == revisions.get(id).map(String::as_str) {
                fresh.push((key, clipped(item)));
            } else {
                candidates.push(("stale", json!({"kind":key,"node_id":id,"id":item["id"]})));
            }
        }
        fresh.sort_by_key(|(_, item)| {
            std::cmp::Reverse(
                positions
                    .get(item["node_id"].as_str().unwrap())
                    .copied()
                    .unwrap_or(0),
            )
        });
        candidates.extend(fresh);
    }
    for key in ["events", "relationships", "foreshadows", "cards"] {
        for item in data[key].as_array().unwrap() {
            let fields: &[&str] = match key {
                "relationships" => &["from", "to"],
                "foreshadows" => &["setup_id", "payoff_id"],
                _ => &["node_id"],
            };
            let references: Vec<&Value> = fields
                .iter()
                .map(|k| &item[*k])
                .filter(|v| v.as_str().is_some_and(|s| !s.is_empty()))
                .collect();
            if references.is_empty() || !references.iter().all(|v| allowed(v)) {
                continue;
            }
            if key == "events" && !before_focus(&item["node_id"]) {
                continue;
            }
            // Future payoff details are not injected into an earlier scene.
            if key == "foreshadows" && !references.iter().all(|v| before_focus(v)) {
                continue;
            }
            candidates.push((key, clipped(item)));
        }
    }
    for (key, candidate) in candidates {
        packet[key].as_array_mut().unwrap().push(candidate);
        if serde_json::to_vec(&packet)
            .map_err(|e| e.to_string())?
            .len()
            > PACKET_BYTES - 512
        {
            packet[key].as_array_mut().unwrap().pop();
            packet["omitted"][key] = json!(packet["omitted"][key].as_u64().unwrap_or(0) + 1);
        }
    }
    for link in data["links"].as_array().unwrap() {
        if ["from", "to"].iter().all(|field| {
            packet["cards"]
                .as_array()
                .unwrap()
                .iter()
                .any(|c| c["id"] == link[*field])
        }) {
            packet["links"].as_array_mut().unwrap().push(clipped(link));
            if serde_json::to_vec(&packet)
                .map_err(|e| e.to_string())?
                .len()
                > PACKET_BYTES
            {
                packet["links"].as_array_mut().unwrap().pop();
                packet["omitted"]["links"] =
                    json!(packet["omitted"]["links"].as_u64().unwrap_or(0) + 1);
            }
        }
    }
    Ok(packet)
}
