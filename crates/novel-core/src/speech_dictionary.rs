use crate::{model::Workspace, storage::*, writing_store as store};
use serde_json::{json, Value};
use std::collections::HashMap;
pub fn get(ws: &Workspace, p: &Value) -> Result<Value> {
    store::read(
        ws,
        &text(p, "project_id")?,
        "pronunciation",
        json!({"schema_version":1,"items":[]}),
    )
}
pub fn set(ws: &Workspace, p: &Value) -> Result<Value> {
    let items = p["items"].as_array().ok_or("SCHEMA: dictionary")?;
    if items.len() > 256 {
        return Err(error("LIMIT", "発音辞書は256語までです"));
    }
    let mut words = HashMap::new();
    for entry in items {
        store::fields(entry, &["text", "reading"])?;
        let word = store::string(entry, "text", 384)?;
        let reading = store::string(entry, "reading", 768)?;
        if word.is_empty()
            || reading.is_empty()
            || word.chars().count() > 128
            || reading.chars().count() > 256
        {
            return Err(error("SCHEMA", "辞書の語と読みを入力してください"));
        }
        if words
            .insert(word, reading)
            .is_some_and(|old| old != reading)
        {
            return Err(error("CONFLICT", "同じ語に異なる読みがあります"));
        }
    }
    store::write(
        ws,
        p,
        "pronunciation",
        &json!({"schema_version":1,"items":items}),
    )
}
