use crate::storage::*;
use serde_json::{json, Value};
use std::{fs, io::Read, path::Path};

pub fn get(root: &Path) -> Result<Value> {
    let file = safe(root, "settings.json")?;
    if !file.exists() {
        return Ok(json!({}));
    }
    let mut bytes = vec![];
    fs::File::open(file)
        .map_err(|_| error("IO", "設定を開けません"))?
        .take(1_048_577)
        .read_to_end(&mut bytes)
        .map_err(|_| error("IO", "設定を読み込めません"))?;
    if bytes.len() > 1_048_576 {
        return Err(error("SETTINGS", "設定ファイルが大きすぎます"));
    }
    let value: Value = serde_json::from_slice(&bytes)
        .map_err(|_| error("SETTINGS", "設定ファイルの形式が壊れています"))?;
    if !value.is_object() {
        return Err(error("SETTINGS", "設定ファイルはオブジェクトです"));
    }
    Ok(value)
}

pub fn recover(root: &Path) -> Result<Value> {
    match get(root) {
        Err(e) if e.starts_with("SETTINGS:") => {}
        _ => return Err(error("CONFLICT", "有効な設定は初期化しません")),
    }
    let backup = format!("settings.recovered-{}.json", id());
    fs::rename(safe(root, "settings.json")?, safe(root, &backup)?)
        .map_err(|_| error("IO", "壊れた設定を退避できません"))?;
    write_json(&safe(root, "settings.json")?, &json!({}))?;
    Ok(json!({"backup": backup}))
}
