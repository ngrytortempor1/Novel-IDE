use crate::{model::Workspace, storage::*, writing_store as store};
use chrono::{DateTime, Utc};
use regex::Regex;
use serde_json::{json, Value};
use std::{collections::BTreeMap, fs, sync::LazyLock};
const WS: &str =
    r"\x09-\x0d\x20\u{a0}\u{1680}\u{2000}-\u{200a}\u{2028}\u{2029}\u{202f}\u{205f}\u{3000}\u{feff}";
static RUBY: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(&format!(
        r"[|｜]([^{}|｜《》]{{1,80}})《[^{}《》]{{1,80}}》",
        WS, WS
    ))
    .unwrap()
});
static HEADING: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?m)^#{1,6}[ \t]+").unwrap());
fn whitespace(c: char) -> bool {
    matches!(c,'\u{0009}'..='\u{000d}'|'\u{0020}'|'\u{00a0}'|'\u{1680}'|'\u{2000}'..='\u{200a}'|'\u{2028}'|'\u{2029}'|'\u{202f}'|'\u{205f}'|'\u{3000}'|'\u{feff}')
}
pub fn characters(s: &str) -> usize {
    let ruby = RUBY.replace_all(s, "$1");
    let content = HEADING.replace_all(&ruby, "");
    content.chars().filter(|c| !whitespace(*c)).count()
}
pub fn goals_get(ws: &Workspace, p: &Value) -> Result<Value> {
    store::read(
        ws,
        &text(p, "project_id")?,
        "goals",
        json!({"schema_version":1,"timezone":"Asia/Tokyo","daily_target":1000,"project_target":100000,"deadline":null}),
    )
}
pub fn goals_set(ws: &Workspace, p: &Value) -> Result<Value> {
    let d = &p["data"];
    store::fields(
        d,
        &[
            "schema_version",
            "timezone",
            "daily_target",
            "project_target",
            "deadline",
        ],
    )?;
    if d["schema_version"] != 1 {
        return Err(error("SCHEMA", "目標の版"));
    }
    store::string(d, "timezone", 128)?
        .parse::<chrono_tz::Tz>()
        .map_err(|_| error("SCHEMA", "IANAタイムゾーンを選んでください"))?;
    for key in ["daily_target", "project_target"] {
        if d[key].as_u64().is_none_or(|n| n > 100_000_000) {
            return Err(error("SCHEMA", "目標は0から1億文字までです"));
        }
    }
    if !d["deadline"].is_null() {
        chrono::NaiveDate::parse_from_str(store::string(d, "deadline", 10)?, "%Y-%m-%d")
            .map_err(|_| error("SCHEMA", "締切は年月日です"))?;
    }
    store::write(ws, p, "goals", d)
}
fn record_path(ws: &Workspace, pid: &str, op: &str) -> Result<std::path::PathBuf> {
    store::uuid(op)?;
    safe(
        &ws.project(pid)?,
        &format!(".novel/progress/operations/{op}.json"),
    )
}
fn local_day(utc_ms: i64, timezone: &str) -> Result<String> {
    let tz = timezone
        .parse::<chrono_tz::Tz>()
        .map_err(|_| error("SCHEMA", "タイムゾーン"))?;
    let date = DateTime::<Utc>::from_timestamp_millis(utc_ms).ok_or("SCHEMA: utc date")?;
    Ok(date.with_timezone(&tz).format("%Y-%m-%d").to_string())
}
/// Milestone journals own their timestamp/timezone and deterministic operation ID.
/// Repeating a roll-forward after a crash cannot count its changes twice.
pub fn restored(
    ws: &Workspace,
    pid: &str,
    journal: &Value,
    change: &Value,
    before: &str,
    after: &str,
) -> Result<()> {
    if before == after {
        return Ok(());
    }
    let h = hash(
        format!(
            "{}{}:{}",
            if journal["kind"] == "node_delete" {
                "node-delete:"
            } else {
                ""
            },
            journal["operation_id"]
                .as_str()
                .ok_or("SCHEMA: restore operation")?,
            change["path"].as_str().ok_or("SCHEMA: path")?
        )
        .as_bytes(),
    );
    let op = uuid::Uuid::parse_str(&h[..32])
        .map_err(|_| error("SCHEMA", "復元操作の識別子"))?
        .to_string();
    let node = ws.structure(pid)?["nodes"]
        .as_array()
        .ok_or("SCHEMA: nodes")?
        .iter()
        .find(|n| n["path"] == change["path"])
        .cloned()
        .ok_or("SCHEMA: restored node")?;
    let utc = journal["created_at"]
        .as_i64()
        .ok_or("SCHEMA: restore date")?;
    let tz = journal["progress_timezone"]
        .as_str()
        .unwrap_or("Asia/Tokyo");
    let record = json!({"schema_version":1,"operation_id":op,"node_id":node["id"],"path":change["path"],"before":hash(before.as_bytes()),"after":hash(after.as_bytes()),
        "before_characters":characters(before),"after_characters":characters(after),"delta":characters(after) as i64-characters(before) as i64,
        "manuscript":matches!(node["kind"].as_str(),Some("part"|"chapter"|"scene")),"utc_ms":utc,"timezone":tz,"local_date":local_day(utc,tz)?,"source":if journal["kind"]=="node_delete"{"node_delete_dependencies"}else{"milestone_restore"}});
    let path = record_path(ws, pid, &op)?;
    if path.exists() {
        if store::bounded_json(&path, 8192)? != record {
            return Err(error("CONFLICT", "復元の進捗記録が競合しています"));
        }
    } else {
        write_json(&path, &record)?;
    }
    Ok(())
}
/// Prepare before the body commit. Returning a saved result makes retries idempotent.
pub fn prepare(ws: &Workspace, p: &Value, old: &str, new: &str) -> Result<(String, Option<Value>)> {
    let pid = text(p, "project_id")?;
    recover(ws, &pid)?;
    let op = p["operation_id"]
        .as_str()
        .map(str::to_owned)
        .unwrap_or_else(id);
    store::uuid(&op)?;
    let before = hash(old.as_bytes());
    let after = hash(new.as_bytes());
    let path = record_path(ws, &pid, &op)?;
    if path.exists() {
        let r = store::bounded_json(&path, 8192)?;
        if r["node_id"] != p["node_id"]
            || r["after"].as_str() != Some(&after)
            || r["before"] != p["revision"]
        {
            return Err(error("CONFLICT", "同じ保存IDで異なる原稿は保存できません"));
        }
        if before != after {
            return Err(error("CONFLICT", "前回の保存は完了していますが、その後に本文が変更されています。現在版と比較してください"));
        }
        return Ok((
            op.clone(),
            Some(
                json!({"revision":r["after"],"saved_at":r["utc_ms"],"operation_id":op,"replayed":true}),
            ),
        ));
    }
    if p["revision"].as_str() != Some(&before) {
        return Err(error("CONFLICT", "原稿が外部で変更されています"));
    }
    let goals = goals_get(ws, &json!({"project_id":pid}))?;
    let timezone = goals["data"]["timezone"]
        .as_str()
        .ok_or("SCHEMA: timezone")?;
    let _tz = timezone
        .parse::<chrono_tz::Tz>()
        .map_err(|_| error("SCHEMA", "タイムゾーン"))?;
    let now = Utc::now();
    let node = ws.node(&pid, &text(p, "node_id")?)?;
    let before_characters = characters(old);
    let after_characters = characters(new);
    let record = json!({"schema_version":1,"operation_id":op,"node_id":p["node_id"],"path":node["path"],"before":before,"after":after,
        "before_characters":before_characters,"after_characters":after_characters,"delta":after_characters as i64-before_characters as i64,
        "manuscript":matches!(node["kind"].as_str(),Some("part"|"chapter"|"scene")),"utc_ms":now.timestamp_millis(),"timezone":timezone,"local_date":local_day(now.timestamp_millis(),timezone)?});
    write_json(
        &safe(&ws.project(&pid)?, ".novel/progress/pending.json")?,
        &record,
    )?;
    Ok((op, None))
}
/// Only a caller that has not attempted the body commit may abandon its intent.
pub fn abandon(ws: &Workspace, pid: &str, operation_id: &str) -> Result<()> {
    let path = safe(&ws.project(pid)?, ".novel/progress/pending.json")?;
    if path.exists() {
        let record = store::bounded_json(&path, 8192)?;
        if record["operation_id"] != operation_id {
            return Err(error("CONFLICT", "保存準備の識別子が変わりました"));
        }
        fs::remove_file(path).map_err(|e| e.to_string())?;
    }
    Ok(())
}
pub fn recover(ws: &Workspace, pid: &str) -> Result<()> {
    let root = ws.project(pid)?;
    let path = safe(&root, ".novel/progress/pending.json")?;
    if !path.exists() {
        return Ok(());
    }
    let r = store::bounded_json(&path, 8192)?;
    let op = store::string(&r, "operation_id", 36)?;
    let current = document_revision(&root, store::string(&r, "path", 4096)?)?;
    if current == r["after"].as_str().ok_or("SCHEMA: after")? {
        let target = record_path(ws, pid, op)?;
        if target.exists() {
            if store::bounded_json(&target, 8192)? != r {
                return Err(error("CONFLICT", "保存記録IDの競合"));
            }
        } else {
            write_json(&target, &r)?;
        }
    } else if current != r["before"].as_str().ok_or("SCHEMA: before")? {
        return Err(error(
            "RECOVERY_CONFLICT",
            "保存途中の本文が外部で変更されました。進捗記録を保持します",
        ));
    }
    fs::remove_file(path).map_err(|e| e.to_string())?;
    Ok(())
}
pub fn query(ws: &Workspace, p: &Value) -> Result<Value> {
    let pid = text(p, "project_id")?;
    recover(ws, &pid)?;
    let root = ws.project(&pid)?;
    let dir = safe(&root, ".novel/progress/operations")?;
    let mut days: BTreeMap<String, (i64, u64)> = BTreeMap::new();
    let mut records = 0;
    let from = p["from"].as_str().unwrap_or("0001-01-01");
    let to = p["to"].as_str().unwrap_or("9999-12-31");
    for s in [from, to] {
        chrono::NaiveDate::parse_from_str(s, "%Y-%m-%d")
            .map_err(|_| error("SCHEMA", "集計日の形式"))?;
    }
    if dir.is_dir() {
        for e in fs::read_dir(dir).map_err(|e| e.to_string())? {
            let e = e.map_err(|e| e.to_string())?;
            let name = e
                .path()
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or("")
                .to_owned();
            if store::uuid(&name).is_err() {
                continue;
            }
            records += 1;
            if records > 100000 {
                return Err(error(
                    "LIMIT",
                    "保存記録が10万件を超えています。保管・整理してください",
                ));
            }
            let r = store::bounded_json(&record_path(ws, &pid, &name)?, 8192)?;
            let date = store::string(&r, "local_date", 10)?;
            if date < from || date > to || r["manuscript"] != true {
                continue;
            }
            let entry = days.entry(date.to_owned()).or_default();
            entry.0 += r["delta"].as_i64().ok_or("SCHEMA: delta")?;
            entry.1 += 1;
        }
    }
    let mut current = 0usize;
    let structure = ws.structure(&pid)?;
    let cache_path = safe(&root, ".novel/progress/counts.json")?;
    let mut cache = if cache_path.exists() {
        store::bounded_json(&cache_path, store::STORE_LIMIT)?
    } else {
        json!({})
    };
    let valid: std::collections::HashSet<&str> = structure["nodes"]
        .as_array()
        .ok_or("SCHEMA: nodes")?
        .iter()
        .filter_map(|n| n["id"].as_str())
        .collect();
    cache
        .as_object_mut()
        .ok_or("SCHEMA: count cache")?
        .retain(|nid, _| valid.contains(nid.as_str()));
    for n in structure["nodes"].as_array().ok_or("SCHEMA: nodes")? {
        if matches!(n["kind"].as_str(), Some("part" | "chapter" | "scene")) {
            let nid = n["id"].as_str().unwrap();
            let revision = document_revision(&root, n["path"].as_str().ok_or("SCHEMA: path")?)?;
            if cache[nid]["revision"].as_str() != Some(&revision)
                || cache[nid]["characters"].as_u64().is_none()
            {
                let doc = ws.read(&json!({"project_id":pid,"node_id":nid}))?;
                cache[nid] = json!({"revision":doc["revision"],"characters":characters(doc["content"].as_str().unwrap())});
            }
            current += cache[nid]["characters"]
                .as_u64()
                .ok_or("SCHEMA: character count")? as usize;
        }
    }
    if serde_json::to_vec(&cache).map_err(|e| e.to_string())?.len() > store::STORE_LIMIT {
        return Err(error("LIMIT", "文字数キャッシュの容量上限"));
    }
    write_json(&cache_path, &cache)?;
    let rows:Vec<_>=days.into_iter().map(|(date,(delta,operations))|json!({"local_date":date,"net_delta":delta,"saved_operations":operations,"active":true})).collect();
    let now: DateTime<Utc> = Utc::now();
    Ok(
        json!({"current_characters":current,"days":rows,"recorded_operations":records,"measured_at":now.timestamp_millis(),"metric":"保存成功後の純増減。総打鍵数ではありません"}),
    )
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn metric_unicode_and_ruby() {
        assert_eq!(characters("# 題名\r\n　｜猫《ねこ》 𠮷é\u{85}\u{feff}"), 7);
    }
    #[test]
    fn timezone_midnight_and_daylight_saving_are_explicit_saved_days() {
        let before = DateTime::parse_from_rfc3339("2026-10-14T14:59:59Z")
            .unwrap()
            .timestamp_millis();
        assert_eq!(local_day(before, "Asia/Tokyo").unwrap(), "2026-10-14");
        assert_eq!(
            local_day(before + 1000, "Asia/Tokyo").unwrap(),
            "2026-10-15"
        );
        assert_eq!(local_day(before, "America/New_York").unwrap(), "2026-10-14");
        for time in ["2026-11-01T05:30:00Z", "2026-11-01T06:30:00Z"] {
            assert_eq!(
                local_day(
                    DateTime::parse_from_rfc3339(time)
                        .unwrap()
                        .timestamp_millis(),
                    "America/New_York"
                )
                .unwrap(),
                "2026-11-01"
            );
        }
    }
    #[test]
    fn prepared_but_failed_save_does_not_count_and_committed_journal_recovers_once() {
        let d = tempfile::tempdir().unwrap();
        let ws = Workspace::new(d.path()).unwrap();
        let pid = ws.create("復旧").unwrap()["id"]
            .as_str()
            .unwrap()
            .to_owned();
        let nid = ws
            .add_node(&json!({"project_id":pid,"kind":"scene","title":"場面","content":"猫"}))
            .unwrap()["id"]
            .clone();
        let doc = ws.read(&json!({"project_id":pid,"node_id":nid})).unwrap();
        let p =
            json!({"project_id":pid,"node_id":nid,"revision":doc["revision"],"operation_id":id()});
        prepare(&ws, &p, "猫", "猫猫").unwrap();
        recover(&ws, &pid).unwrap();
        assert_eq!(
            query(&ws, &json!({"project_id":pid})).unwrap()["recorded_operations"],
            0
        );
        prepare(&ws, &p, "猫", "猫猫").unwrap();
        atomic(
            &safe(
                &ws.project(&pid).unwrap(),
                doc["node"]["path"].as_str().unwrap(),
            )
            .unwrap(),
            "猫猫".as_bytes(),
        )
        .unwrap();
        let fresh = Workspace::new(&ws.root).unwrap();
        recover(&fresh, &pid).unwrap();
        recover(&fresh, &pid).unwrap();
        let q = query(&fresh, &json!({"project_id":pid})).unwrap();
        assert_eq!(q["recorded_operations"], 1);
        assert_eq!(q["days"][0]["net_delta"], 1);
    }
    #[test]
    fn repeated_revision_pairs_are_distinct_operations() {
        let d = tempfile::tempdir().unwrap();
        let ws = Workspace::new(d.path()).unwrap();
        let pid = ws.create("進捗").unwrap()["id"].clone();
        let nid = ws
            .add_node(&json!({"project_id":pid,"kind":"scene","title":"場面","content":"A"}))
            .unwrap()["id"]
            .clone();
        let mut rev =
            ws.read(&json!({"project_id":pid,"node_id":nid})).unwrap()["revision"].clone();
        for content in ["BB", "A", "BB"] {
            rev=ws.write(&json!({"project_id":pid,"node_id":nid,"revision":rev,"content":content,"operation_id":id()})).unwrap()["revision"].clone();
        }
        let q = query(&ws, &json!({"project_id":pid})).unwrap();
        assert_eq!(q["recorded_operations"], 3);
        assert_eq!(q["days"][0]["net_delta"], 1);
    }
}
