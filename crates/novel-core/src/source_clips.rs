use crate::{model::Workspace, research, storage::*, writing_store as store};
use serde_json::{json, Value};
use std::fs;
pub fn validate_record(record: &Value) -> Result<()> {
    if record.get("selector_json").is_none() && record.get("content_hash").is_none() {
        return Ok(());
    }
    let quote = store::string(record, "quote", 65536)?;
    if store::revision(record, "content_hash")? != hash(quote.as_bytes()) {
        return Err(error("HASH", "保存済み引用の内容とhashが一致しません"));
    }
    let selector: Value = serde_json::from_str(store::string(record, "selector_json", 400000)?)
        .map_err(|_| error("SCHEMA", "引用位置の形式"))?;
    if selector != json!({"type":"TextQuoteSelector","exact":quote}) {
        return Err(error("SCHEMA", "引用と選択位置が一致しません"));
    }
    if !matches!(
        record["source_type"].as_str(),
        Some("web_quote" | "web_article")
    ) {
        return Err(error("SCHEMA", "引用資料の種類"));
    }
    store::string(record, "retrieved_at", 20)?
        .parse::<u64>()
        .map_err(|_| error("SCHEMA", "引用資料の取得時刻"))?;
    Ok(())
}
/// A multi-step save/pause can retry after the citation commit but before the
/// bookmark commit. Only byte-equivalent saved material is reusable.
pub fn ensure(ws: &Workspace, p: &Value) -> Result<Value> {
    store::fields(p, &["project_id", "revision", "source", "markdown"])?;
    let pid = text(p, "project_id")?;
    let source = &p["source"];
    store::fields(
        source,
        &[
            "id",
            "url",
            "title",
            "retrieved_at",
            "quote",
            "selector",
            "content_hash",
            "source_type",
        ],
    )?;
    if p.get("markdown").is_some() && !p["markdown"].is_string() {
        return Err(error("SCHEMA", "記事本文"));
    }
    let sid = store::string(source, "id", 36)?;
    store::uuid(sid)?;
    let data = research::get(ws, &pid)?;
    let existing = data["sources"]
        .as_array()
        .ok_or("SCHEMA: sources")?
        .iter()
        .find(|s| s["id"] == sid);
    let Some(existing) = existing else {
        return create(ws, p);
    };
    validate_record(existing)?;
    let retrieved = source["retrieved_at"]
        .as_u64()
        .ok_or("SCHEMA: retrieved_at")?
        .to_string();
    let selector: Value = serde_json::from_str(store::string(existing, "selector_json", 400000)?)
        .map_err(|_| error("SCHEMA", "引用位置"))?;
    if ["id", "url", "title", "quote", "content_hash", "source_type"]
        .iter()
        .any(|key| source[*key] != existing[*key])
        || existing["retrieved_at"] != retrieved
        || source["selector"] != selector
    {
        return Err(error(
            "CONFLICT",
            "保存済みの引用と再試行の内容が異なります",
        ));
    }
    if let Some(markdown) = p["markdown"].as_str() {
        if markdown.len() > 2 * 1024 * 1024 {
            return Err(error("LIMIT", "記事は2 MiBまでです"));
        }
        let asset = format!("assets/web/{sid}.md");
        if existing["asset"] != asset
            || store::bounded_bytes(&safe(&ws.project(&pid)?, &asset)?, 2 * 1024 * 1024)?
                != markdown.as_bytes()
        {
            return Err(error("CONFLICT", "保存済みの記事本文が異なります"));
        }
    } else if existing.get("asset").is_some() {
        return Err(error("CONFLICT", "記事本文の保存を確認できません"));
    }
    Ok(data)
}
pub fn create(ws: &Workspace, p: &Value) -> Result<Value> {
    let pid = text(p, "project_id")?;
    let mut data = research::get(ws, &pid)?;
    if data["_revision"] != p["revision"] {
        return Err(error(
            "CONFLICT",
            "資料が変更されています。取り込みを確認し直してください",
        ));
    }
    let source = &p["source"];
    store::fields(
        source,
        &[
            "id",
            "url",
            "title",
            "retrieved_at",
            "quote",
            "selector",
            "content_hash",
            "source_type",
        ],
    )?;
    let sid = store::string(source, "id", 36)?;
    store::uuid(sid)?;
    let url = store::string(source, "url", 4096)?;
    if !url.starts_with("http://") && !url.starts_with("https://") {
        return Err(error("SCHEMA", "HTTP(S)資料のみです"));
    }
    store::string(source, "title", 512)?;
    let quote = store::string(source, "quote", 65536)?;
    if store::revision(source, "content_hash")? != hash(quote.as_bytes()) {
        return Err(error("HASH", "引用の内容が一致しません"));
    }
    if source["selector"] != json!({"type":"TextQuoteSelector","exact":quote}) {
        return Err(error("SCHEMA", "引用位置の形式"));
    }
    if !matches!(
        source["source_type"].as_str(),
        Some("web_quote" | "web_article")
    ) {
        return Err(error("SCHEMA", "資料の種類"));
    }
    let retrieved_at = source["retrieved_at"]
        .as_u64()
        .ok_or("SCHEMA: retrieved_at")?;
    let root = ws.project(&pid)?;
    let mut record = json!({"id":sid,"url":url,"title":source["title"],"retrieved_at":retrieved_at.to_string(),"quote":quote,
        "selector_json":serde_json::to_string(&source["selector"]).map_err(|e|e.to_string())?,"content_hash":source["content_hash"],"source_type":source["source_type"]});
    let sources = data["sources"].as_array_mut().ok_or("SCHEMA: sources")?;
    if sources.iter().any(|v| v["id"].as_str() == Some(sid)) {
        return Err(error("CONFLICT", "同じ取り込みが保存済みです"));
    }
    if let Some(markdown) = p["markdown"].as_str() {
        if markdown.len() > 2 * 1024 * 1024 {
            return Err(error("LIMIT", "記事は2 MiBまでです"));
        }
        let dir = safe(&root, "assets/web")?;
        let mut total = markdown.len() as u64;
        if dir.is_dir() {
            for e in fs::read_dir(dir).map_err(|e| e.to_string())? {
                let e = e.map_err(|e| e.to_string())?;
                let m = fs::symlink_metadata(e.path()).map_err(|e| e.to_string())?;
                if is_link(&m) {
                    return Err(error("PATH", "記事へのリンクは禁止です"));
                }
                total = total.saturating_add(m.len());
            }
        }
        if total > 64 * 1024 * 1024 {
            return Err(error("LIMIT", "保存記事は作品あたり64 MiBまでです"));
        }
        let asset = format!("assets/web/{sid}.md");
        atomic(&safe(&root, &asset)?, markdown.as_bytes())?;
        record["asset"] = json!(asset);
    }
    sources.push(record);
    research::set(
        ws,
        &json!({"project_id":pid,"revision":p["revision"],"data":data}),
    )
}
