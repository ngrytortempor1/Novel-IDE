use crate::{model::Workspace, research, storage::*, writing_store as store};
use chrono::Datelike;
use serde_json::{json, Value};
use std::cmp::Reverse;
use std::collections::{BinaryHeap, HashMap, HashSet};
fn time(event: &Value, key: &str) -> Result<Option<i64>> {
    let s = event[key].as_str().unwrap_or("");
    if s.is_empty() || event["timeline_precision"] == "unknown" {
        return Ok(None);
    }
    if event["timeline_calendar"].as_str().unwrap_or("gregorian") == "gregorian" {
        let d = chrono::NaiveDate::parse_from_str(s, "%Y-%m-%d")
            .map_err(|_| error("SCHEMA", "標準暦は年月日で入力してください"))?;
        Ok(Some(d.num_days_from_ce() as i64))
    } else {
        let n = s
            .parse::<i64>()
            .map_err(|_| error("SCHEMA", "独自暦・相対時点は整数で入力してください"))?;
        if n.unsigned_abs() > 1_000_000_000 {
            return Err(error("LIMIT", "作中時点の上限"));
        }
        Ok(Some(n))
    }
}
fn interval(event: &Value) -> Result<Option<(i64, i64)>> {
    let Some(mut start) = time(event, "timeline_start")? else {
        if time(event, "timeline_end")?.is_some() {
            return Err(error("SCHEMA", "終了時点には開始時点が必要です"));
        }
        return Ok(None);
    };
    let mut end = time(event, "timeline_end")?.unwrap_or(start);
    if event["timeline_calendar"].as_str().unwrap_or("gregorian") == "gregorian" {
        let precision = event["timeline_precision"].as_str().unwrap_or("day");
        if matches!(precision, "month" | "year") {
            let first =
                chrono::NaiveDate::from_num_days_from_ce_opt(start as i32).ok_or("SCHEMA: date")?;
            let last =
                chrono::NaiveDate::from_num_days_from_ce_opt(end as i32).ok_or("SCHEMA: date")?;
            let a = if precision == "year" {
                chrono::NaiveDate::from_ymd_opt(first.year(), 1, 1)
            } else {
                chrono::NaiveDate::from_ymd_opt(first.year(), first.month(), 1)
            }
            .ok_or("SCHEMA: date")?;
            let b = if precision == "year" {
                chrono::NaiveDate::from_ymd_opt(last.year(), 12, 31)
            } else {
                let (year, month) = if last.month() == 12 {
                    (last.year() + 1, 1)
                } else {
                    (last.year(), last.month() + 1)
                };
                chrono::NaiveDate::from_ymd_opt(year, month, 1).and_then(|d| d.pred_opt())
            }
            .ok_or("SCHEMA: date")?;
            start = a.num_days_from_ce() as i64;
            end = b.num_days_from_ce() as i64;
        }
    }
    if end < start {
        return Err(error("SCHEMA", "終了時点が開始より前です"));
    }
    Ok(Some((start, end)))
}
pub fn validate(events: &[Value]) -> Result<()> {
    let mut graph: HashMap<&str, Vec<&str>> = HashMap::new();
    let mut degree: HashMap<&str, usize> = HashMap::new();
    for e in events {
        let id = e["id"].as_str().unwrap_or("");
        if id.is_empty() {
            continue;
        }
        if degree.insert(id, 0).is_some() {
            return Err(error("SCHEMA", "時系列IDが重複しています"));
        }
        if !e["timeline_precision"].is_null()
            && !matches!(
                e["timeline_precision"].as_str(),
                Some("day" | "month" | "year" | "unknown")
            )
        {
            return Err(error("SCHEMA", "時点の精度"));
        }
        interval(e)?;
    }
    for e in events {
        let id = e["id"].as_str().unwrap_or("");
        if id.is_empty() {
            continue;
        }
        let after: Vec<String> = serde_json::from_str(e["timeline_after"].as_str().unwrap_or("[]"))
            .map_err(|_| error("SCHEMA", "前後関係の形式"))?;
        if after.len() > 64 {
            return Err(error("LIMIT", "前後関係は64件までです"));
        }
        for parent in after {
            let parent = degree
                .keys()
                .copied()
                .find(|key| *key == parent)
                .ok_or("NOT_FOUND: 前提の出来事")?;
            graph.entry(parent).or_default().push(id);
            *degree.get_mut(id).unwrap() += 1;
        }
    }
    let mut queue: Vec<_> = degree
        .iter()
        .filter_map(|(id, n)| (*n == 0).then_some(*id))
        .collect();
    let mut head = 0;
    while head < queue.len() {
        let id = queue[head];
        head += 1;
        for next in graph.get(id).into_iter().flatten() {
            let n = degree.get_mut(next).unwrap();
            *n -= 1;
            if *n == 0 {
                queue.push(next);
            }
        }
    }
    if head != degree.len() {
        return Err(error("CYCLE", "出来事の前後関係が循環しています"));
    }
    Ok(())
}
pub fn update(ws: &Workspace, p: &Value) -> Result<Value> {
    let pid = text(p, "project_id")?;
    let mut data = research::get(ws, &pid)?;
    let eid = text(p, "event_id")?;
    let change = &p["change"];
    store::fields(
        change,
        &[
            "timeline_start",
            "timeline_end",
            "timeline_calendar",
            "timeline_precision",
            "timeline_after",
        ],
    )?;
    for (k, v) in change.as_object().ok_or("SCHEMA: change")? {
        if v.as_str().is_none_or(|s| s.len() > 8192) {
            return Err(error("SCHEMA", k));
        }
    }
    let event = data["events"]
        .as_array_mut()
        .ok_or("SCHEMA: events")?
        .iter_mut()
        .find(|e| e["id"].as_str() == Some(&eid))
        .ok_or("NOT_FOUND: 出来事")?;
    for (k, v) in change.as_object().unwrap() {
        event[k] = v.clone();
    }
    validate(data["events"].as_array().unwrap())?;
    research::set(
        ws,
        &json!({"project_id":pid,"revision":p["revision"],"data":data}),
    )
}
pub fn layout(ws: &Workspace, p: &Value) -> Result<Value> {
    let pid = text(p, "project_id")?;
    let data = research::get(ws, &pid)?;
    let events = data["events"].as_array().ok_or("SCHEMA: events")?;
    validate(events)?;
    let structure = ws.ordered(&pid)?;
    let ranks: HashMap<&str, usize> = structure
        .iter()
        .enumerate()
        .map(|(i, n)| (n["id"].as_str().unwrap(), i))
        .collect();
    let mut groups: HashMap<String, Vec<(i64, i64, &Value)>> = HashMap::new();
    let mut unknown = Vec::new();
    for e in events {
        let Some((start, end)) = interval(e)? else {
            unknown.push(e.clone());
            continue;
        };
        groups
            .entry(
                e["timeline_calendar"]
                    .as_str()
                    .unwrap_or("gregorian")
                    .to_owned(),
            )
            .or_default()
            .push((start, end, e));
    }
    let mut chronological = Vec::new();
    let mut warnings = Vec::new();
    let events_by_id: HashMap<&str, &Value> = events
        .iter()
        .filter_map(|event| event["id"].as_str().map(|id| (id, event)))
        .collect();
    for (calendar, mut group) in groups {
        group.sort_by(|a, b| {
            a.0.cmp(&b.0)
                .then_with(|| a.2["id"].as_str().cmp(&b.2["id"].as_str()))
        });
        let mut active: BinaryHeap<Reverse<(i64, usize)>> = BinaryHeap::new();
        let mut free: BinaryHeap<Reverse<usize>> = BinaryHeap::new();
        let mut lanes = 0;
        for (start, end, e) in group {
            while active
                .peek()
                .is_some_and(|Reverse((last, _))| *last < start)
            {
                let Reverse((_, lane)) = active.pop().unwrap();
                free.push(Reverse(lane));
            }
            let lane = if let Some(Reverse(lane)) = free.pop() {
                lane
            } else {
                let lane = lanes;
                lanes += 1;
                lane
            };
            active.push(Reverse((end, lane)));
            let after: Vec<String> =
                serde_json::from_str(e["timeline_after"].as_str().unwrap_or("[]"))
                    .map_err(|_| error("SCHEMA", "前後関係"))?;
            for parent in after {
                if let Some(prev) = events_by_id.get(parent.as_str()) {
                    if e["timeline_precision"].as_str().unwrap_or("day") == "day"
                        && prev["timeline_precision"].as_str().unwrap_or("day") == "day"
                        && prev["timeline_calendar"].as_str().unwrap_or("gregorian") == calendar
                        && time(prev, "timeline_end")?
                            .or(time(prev, "timeline_start")?)
                            .is_some_and(|t| t > start)
                    {
                        warnings.push(json!({"event_id":e["id"],"after_id":parent,"reason":"明示した前後関係と確定時点が一致しません"}));
                    }
                }
            }
            chronological.push(json!({"event":e,"calendar":calendar,"start":start,"end":end,"lane":lane,"narrative_rank":e["node_id"].as_str().and_then(|id|ranks.get(id))}));
        }
    }
    chronological.sort_by(|a, b| {
        a["calendar"]
            .as_str()
            .cmp(&b["calendar"].as_str())
            .then_with(|| a["start"].as_i64().cmp(&b["start"].as_i64()))
            .then_with(|| a["event"]["id"].as_str().cmp(&b["event"]["id"].as_str()))
    });
    let mut narrative: Vec<_> = events
        .iter()
        .map(|e| json!({"event":e,"rank":e["node_id"].as_str().and_then(|id|ranks.get(id))}))
        .collect();
    narrative.sort_by(|a, b| {
        a["rank"]
            .as_u64()
            .unwrap_or(u64::MAX)
            .cmp(&b["rank"].as_u64().unwrap_or(u64::MAX))
            .then_with(|| {
                a["event"]["order"]
                    .as_f64()
                    .unwrap_or(0.)
                    .total_cmp(&b["event"]["order"].as_f64().unwrap_or(0.))
            })
            .then_with(|| a["event"]["id"].as_str().cmp(&b["event"]["id"].as_str()))
    });
    warnings.sort_by(|a, b| {
        a["event_id"]
            .as_str()
            .cmp(&b["event_id"].as_str())
            .then_with(|| a["after_id"].as_str().cmp(&b["after_id"].as_str()))
    });
    let ids: HashSet<_> = events.iter().filter_map(|e| e["id"].as_str()).collect();
    Ok(
        json!({"chronological":chronological,"narrative":narrative,"unknown":unknown,"warnings":warnings,"revision":data["_revision"],"event_count":ids.len()}),
    )
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn explicit_dependencies_reject_cycles_but_do_not_infer_dates() {
        let events = json!([{"id":"a","date":"十年前","timeline_after":"[\"b\"]"},{"id":"b","timeline_after":"[\"a\"]"}]);
        assert!(validate(events.as_array().unwrap())
            .unwrap_err()
            .starts_with("CYCLE"));
        assert_eq!(time(&events[0], "timeline_start").unwrap(), None);
    }
    #[test]
    fn month_and_year_are_intervals_not_exact_days() {
        let month = json!({"timeline_calendar":"gregorian","timeline_precision":"month","timeline_start":"2024-02-13","timeline_end":""});
        let (a, b) = interval(&month).unwrap().unwrap();
        assert_eq!(b - a, 28);
        assert_eq!(
            chrono::NaiveDate::from_num_days_from_ce_opt(a as i32)
                .unwrap()
                .day(),
            1
        );
        let year = json!({"timeline_calendar":"gregorian","timeline_precision":"year","timeline_start":"2024-08-09"});
        let (a, b) = interval(&year).unwrap().unwrap();
        assert_eq!(b - a, 365);
    }
}
