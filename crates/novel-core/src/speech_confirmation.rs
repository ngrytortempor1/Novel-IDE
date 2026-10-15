//! Only Main supplies playback completion. UI can read confirmations but cannot
//! manufacture a successful audio run by calling the write RPC through preload.
use crate::{model::Workspace, speech_dictionary, storage::*, writing_store as store};
use serde_json::{json, Value};

fn load(ws: &Workspace, p: &Value) -> Result<Value> {
    let s = store::read(
        ws,
        &text(p, "project_id")?,
        "speech-confirmations",
        json!({"schema_version":1,"items":[]}),
    )?;
    let rows = s["data"]["items"]
        .as_array()
        .ok_or("SCHEMA: speech confirmations")?;
    if rows.len() > 10000 {
        return Err(error("LIMIT", "音声確認の件数上限"));
    }
    let mut nodes = std::collections::HashSet::new();
    for r in rows {
        store::fields(
            r,
            &[
                "node_id",
                "body_revision",
                "dictionary_revision",
                "operation_id",
                "voice",
                "rate",
                "confirmed_at",
                "range_unit",
                "start",
                "end",
            ],
        )?;
        for key in ["node_id", "operation_id"] {
            store::uuid(store::string(r, key, 36)?)?;
        }
        if !nodes.insert(text(r, "node_id")?) {
            return Err(error("SCHEMA", "音声確認の文書が重複しています"));
        }
        store::revision(r, "body_revision")?;
        if r["dictionary_revision"] != "" {
            store::revision(r, "dictionary_revision")?;
        }
        store::string(r, "voice", 1024)?;
        if r["rate"].as_i64().is_none_or(|n| !(-10..=10).contains(&n))
            || r["confirmed_at"].as_u64().is_none()
            || r["range_unit"] != "codepoint"
            || r["start"] != 0
            || r["end"].as_u64().is_none()
        {
            return Err(error("SCHEMA", "音声確認の記録"));
        }
    }
    Ok(s)
}
pub fn record(ws: &Workspace, p: &Value) -> Result<Value> {
    store::fields(
        p,
        &[
            "project_id",
            "revision",
            "node_id",
            "body_revision",
            "dictionary_revision",
            "operation_id",
            "voice",
            "rate",
            "start",
            "end",
        ],
    )?;
    let mut s = load(ws, p)?;
    if p["revision"] != s["revision"] {
        return Err(error("CONFLICT", "音声確認の記録が更新されています"));
    }
    let rows = s["data"]["items"]
        .as_array_mut()
        .ok_or("SCHEMA: confirmations")?;
    let previous = rows.iter().position(|r| r["node_id"] == p["node_id"]);
    if let Some(i) = previous {
        if rows[i]["operation_id"] == p["operation_id"] {
            for key in [
                "body_revision",
                "dictionary_revision",
                "voice",
                "rate",
                "start",
                "end",
            ] {
                if rows[i][key] != p[key] {
                    return Err(error("CONFLICT", "音声確認IDが別の内容に使われています"));
                }
            }
            return Ok(json!({"record":rows[i],"replayed":true}));
        }
    }
    store::uuid(store::string(p, "operation_id", 36)?)?;
    let doc = ws.read(p)?;
    if doc["revision"] != p["body_revision"]
        || speech_dictionary::get(ws, p)?["revision"] != p["dictionary_revision"]
    {
        return Err(error(
            "STALE",
            "音声確認後に本文または発音辞書が変更されています",
        ));
    }
    let end = doc["content"]
        .as_str()
        .ok_or("SCHEMA: content")?
        .chars()
        .count();
    if p["start"] != 0 || p["end"].as_u64() != Some(end as u64) {
        return Err(error("RANGE", "音声確認には全文の再生が必要です"));
    }
    let voice = store::string(p, "voice", 1024)?;
    let rate = p["rate"]
        .as_i64()
        .filter(|n| (-10..=10).contains(n))
        .ok_or("SCHEMA: rate")?;
    let row = json!({"node_id":p["node_id"],"body_revision":p["body_revision"],"dictionary_revision":p["dictionary_revision"],
        "operation_id":p["operation_id"],"voice":voice,"rate":rate,"confirmed_at":timestamp(),"range_unit":"codepoint","start":0,"end":end});
    if let Some(i) = previous {
        rows[i] = row.clone();
    } else {
        if rows.len() >= 10000 {
            return Err(error("LIMIT", "音声確認の件数上限"));
        }
        rows.push(row.clone());
    }
    store::write(ws, p, "speech-confirmations", &s["data"])?;
    Ok(json!({"record":row,"replayed":false}))
}
pub fn list(ws: &Workspace, p: &Value) -> Result<Value> {
    let state = load(ws, p)?;
    let offset = p["offset"].as_u64().unwrap_or(0) as usize;
    if offset > 10000 {
        return Err(error("RANGE", "音声確認のページ"));
    }
    let structure = ws.structure(&text(p, "project_id")?)?;
    let dictionary = speech_dictionary::get(ws, p)?;
    let rows = state["data"]["items"]
        .as_array()
        .ok_or("SCHEMA: confirmations")?;
    let mut out = Vec::new();
    for r in rows.iter().skip(offset).take(50) {
        let node = structure["nodes"]
            .as_array()
            .ok_or("SCHEMA: nodes")?
            .iter()
            .find(|n| n["id"] == r["node_id"]);
        let current = if let Some(n) = node {
            Some(document_revision(
                &ws.project(&text(p, "project_id")?)?,
                n["path"].as_str().ok_or("SCHEMA: path")?,
            )?)
        } else {
            None
        };
        let mut row = r.clone();
        row["title"] = node
            .map(|n| n["title"].clone())
            .unwrap_or(json!("削除された文書"));
        row["state"] = json!(if node.is_none() {
            "missing"
        } else if current.as_deref() != r["body_revision"].as_str() {
            "body_changed"
        } else if dictionary["revision"] != r["dictionary_revision"] {
            "dictionary_changed"
        } else {
            "confirmed"
        });
        out.push(row);
    }
    Ok(
        json!({"revision":state["revision"],"items":out,"total":rows.len(),"offset":offset,"next_offset":if offset+50<rows.len(){Some(offset+50)}else{None}}),
    )
}
