//! Versioned listening courses hold references and small excerpts, never a copy
//! of every queued manuscript. Core validates sources again at each entry read.
use crate::{
    bridge, milestones, model::Workspace, speech_dictionary, storage::*, task_artifacts,
    writing_store as store, writing_tasks,
};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};

const MAX_ITEMS: usize = 128;
const READ_BUDGET: usize = 128 * 1024 * 1024;
fn digest(v: &Value) -> Result<String> {
    Ok(hash(&serde_json::to_vec(v).map_err(|e| e.to_string())?))
}
fn namespace(p: &Value) -> Result<String> {
    let id = store::string(p, "course_id", 36)?;
    store::uuid(id)?;
    Ok(format!("speech-course.{id}"))
}
fn milestone_revision(ws: &Workspace, p: &Value, id: &str) -> Result<String> {
    store::uuid(id)?;
    let bytes = store::bounded_bytes(
        &safe(
            &ws.project(&text(p, "project_id")?)?,
            &format!(".novel/milestones/{id}.json"),
        )?,
        store::STORE_LIMIT,
    )?;
    let manifest: Value = serde_json::from_slice(&bytes)
        .map_err(|_| error("SCHEMA", "固定版の記録が破損しています"))?;
    if manifest["schema_version"] != 1 || manifest["id"] != id {
        return Err(error("VERSION", "未対応の固定版です。元の記録を保持します"));
    }
    Ok(hash(&bytes))
}
pub(crate) fn source_document(ws: &Workspace, p: &Value, item: &Value) -> Result<Value> {
    store::uuid(store::string(item, "node_id", 36)?)?;
    store::revision(item, "revision")?;
    let source = &item["source"];
    let doc = match source["kind"].as_str() {
        Some("current") => {
            store::fields(source, &["kind"])?;
            ws.read(&json!({"project_id":p["project_id"],"node_id":item["node_id"]}))?
        }
        Some("milestone") => {
            store::fields(source, &["kind", "milestone_id", "milestone_revision"])?;
            let id = store::string(source, "milestone_id", 36)?;
            if milestone_revision(ws, p, id)? != store::revision(source, "milestone_revision")? {
                return Err(error("STALE", "聴読元の固定版が変更されています"));
            }
            milestones::read(
                ws,
                &json!({"project_id":p["project_id"],"node_id":item["node_id"],"milestone_id":id}),
            )?
        }
        _ => return Err(error("SCHEMA", "聴読元の種類")),
    };
    if doc["revision"] != item["revision"] {
        return Err(error(
            "STALE",
            "聴読元の本文が変更されています。コースを作り直してください",
        ));
    }
    Ok(doc)
}
fn range<'a>(content: &'a str, item: &Value) -> Result<(&'a str, usize, usize)> {
    let start = item["start"].as_u64().ok_or("RANGE: start")? as usize;
    let end = item["end"].as_u64().ok_or("RANGE: end")? as usize;
    if start >= end {
        return Err(error("RANGE", "聴読範囲を選んでください"));
    }
    let mut a = None;
    let mut b = None;
    let mut count = 0;
    for (byte, _) in content.char_indices() {
        if count == start {
            a = Some(byte);
        }
        if count == end {
            b = Some(byte);
            break;
        }
        count += 1;
    }
    if count == end && b.is_none() {
        b = Some(content.len());
    }
    let a = a.ok_or("RANGE: start")?;
    let b = b.ok_or("RANGE: end")?;
    Ok((&content[a..b], start, end))
}
fn item(ws: &Workspace, p: &Value, input: &Value, doc: &Value) -> Result<Value> {
    let content = doc["content"].as_str().ok_or("SCHEMA: content")?;
    let (selected_text, start, end) = range(content, input)?;
    let category = store::string(input, "category", 32)?;
    if ![
        "dialogue",
        "narration",
        "before",
        "after",
        "boundary",
        "pronunciation",
        "review",
        "submission",
        "excerpt",
    ]
    .contains(&category)
    {
        return Err(error("SCHEMA", "聴読範囲の種類"));
    }
    let label = store::string(input, "label", 256)?;
    let rate = input["rate"]
        .as_i64()
        .filter(|n| (-10..=10).contains(n))
        .ok_or("SCHEMA: rate")?;
    let node = ws
        .node(
            &text(p, "project_id")?,
            store::string(input, "node_id", 36)?,
        )
        .ok();
    Ok(
        json!({"node_id":input["node_id"],"revision":doc["revision"],"source":input["source"],
        "start":start,"end":end,"range_unit":"codepoint","category":category,"label":label,"rate":rate,
        "title":node.map(|n|n["title"].clone()).unwrap_or(input["node_id"].clone()),
        "quote_hash":hash(selected_text.as_bytes()),"excerpt":selected_text.chars().take(200).collect::<String>(),"excerpt_only":selected_text.chars().count()>200}),
    )
}
// This private constructor mirrors the eight fields in a persisted course row.
#[allow(clippy::too_many_arguments)]
fn raw(
    node: &Value,
    revision: &Value,
    start: usize,
    end: usize,
    category: &str,
    label: &str,
    rate: i64,
    source: Value,
) -> Value {
    json!({"node_id":node,"revision":revision,"start":start,"end":end,"category":category,"label":label,"rate":rate,"source":source})
}
struct Paragraph<'a> {
    text: &'a str,
    start: usize,
    end: usize,
}
fn paragraphs(text: &str) -> Result<Vec<Paragraph<'_>>> {
    let mut rows = Vec::new();
    let mut at = 0;
    for text in text.split_inclusive('\n') {
        let end = at + text.chars().count();
        rows.push(Paragraph {
            text,
            start: at,
            end,
        });
        at = end;
        if rows.len() > 4096 {
            return Err(error("LIMIT", "聴き比べは1文書4096段落までです"));
        }
    }
    Ok(rows)
}
/// Exact paragraph LCS, with an explicit memory/CPU bound. Repeated paragraphs
/// are aligned by sequence; moved paragraphs remain ordinary removals/additions.
fn comparison(ws: &Workspace, p: &Value) -> Result<Vec<Value>> {
    let old = milestones::read(ws, p)?;
    let now = ws.read(p)?;
    if now["revision"] != p["body_revision"]
        || milestone_revision(ws, p, &text(p, "milestone_id")?)?
            != store::revision(p, "milestone_revision")?
    {
        return Err(error("STALE", "聴き比べの比較元・比較先が変更されています"));
    }
    let before = paragraphs(old["content"].as_str().ok_or("SCHEMA: before")?)?;
    let after = paragraphs(now["content"].as_str().ok_or("SCHEMA: after")?)?;
    let width = after.len() + 1;
    let cells = (before.len() + 1)
        .checked_mul(width)
        .ok_or("LIMIT: paragraph comparison")?;
    if cells > 4_000_000 {
        return Err(error(
            "LIMIT",
            "聴き比べの段落組合せが多すぎます。文書を分けて比較してください",
        ));
    }
    let mut lcs = vec![0u16; cells];
    for a in (0..before.len()).rev() {
        for b in (0..after.len()).rev() {
            lcs[a * width + b] = if before[a].text == after[b].text {
                1 + lcs[(a + 1) * width + b + 1]
            } else {
                lcs[(a + 1) * width + b].max(lcs[a * width + b + 1])
            };
        }
    }
    let source = json!({"kind":"milestone","milestone_id":p["milestone_id"],"milestone_revision":p["milestone_revision"]});
    let rate = p["rate"]
        .as_i64()
        .filter(|n| (-10..=10).contains(n))
        .ok_or("SCHEMA: rate")?;
    let mut rows = Vec::new();
    let (mut a, mut b) = (0, 0);
    while a < before.len() || b < after.len() {
        if a < before.len() && b < after.len() && before[a].text == after[b].text {
            a += 1;
            b += 1;
            continue;
        }
        let (mut removed, mut added) = (Vec::new(), Vec::new());
        while a < before.len() || b < after.len() {
            if a < before.len() && b < after.len() && before[a].text == after[b].text {
                break;
            }
            if a < before.len()
                && (b == after.len() || lcs[(a + 1) * width + b] >= lcs[a * width + b + 1])
            {
                removed.push(a);
                a += 1;
            } else {
                added.push(b);
                b += 1;
            }
        }
        for index in 0..removed.len().max(added.len()) {
            if let Some(i) = removed.get(index) {
                let x = &before[*i];
                if !x.text.trim().is_empty() {
                    rows.push(raw(
                        &p["node_id"],
                        &old["revision"],
                        x.start,
                        x.end,
                        "before",
                        "改稿前",
                        rate,
                        source.clone(),
                    ));
                }
            }
            if let Some(i) = added.get(index) {
                let x = &after[*i];
                if !x.text.trim().is_empty() {
                    rows.push(raw(
                        &p["node_id"],
                        &now["revision"],
                        x.start,
                        x.end,
                        "after",
                        "改稿後",
                        rate,
                        json!({"kind":"current"}),
                    ));
                }
            }
            if rows.len() > MAX_ITEMS {
                return Err(error(
                    "LIMIT",
                    "変更段落は128範囲までです。文書を分けて比較してください",
                ));
            }
        }
    }
    Ok(rows)
}
fn selected_ids(p: &Value) -> Result<HashSet<String>> {
    let values = p["node_ids"].as_array().ok_or("SCHEMA: node_ids")?;
    if values.is_empty() || values.len() > 500 {
        return Err(error("LIMIT", "対象文書を1〜500件選んでください"));
    }
    let mut ids = HashSet::new();
    for v in values {
        let id = v.as_str().ok_or("SCHEMA: node ID")?;
        store::uuid(id)?;
        if !ids.insert(id.to_owned()) {
            return Err(error("SCHEMA", "文書IDの重複"));
        }
    }
    Ok(ids)
}
fn boundaries(ws: &Workspace, p: &Value) -> Result<Vec<Value>> {
    let pid = text(p, "project_id")?;
    let ids = selected_ids(p)?;
    let structure = ws.structure(&pid)?;
    let nodes = structure["nodes"].as_array().ok_or("SCHEMA: nodes")?;
    let by_id: HashMap<_, _> = nodes
        .iter()
        .filter_map(|n| Some((n["id"].as_str()?, n)))
        .collect();
    for id in &ids {
        if by_id
            .get(id.as_str())
            .is_none_or(|n| n["kind"] != "chapter")
        {
            return Err(error("SCHEMA", "章を選んでください"));
        }
    }
    let rate = p["rate"]
        .as_i64()
        .filter(|n| (-10..=10).contains(n))
        .ok_or("SCHEMA: rate")?;
    let mut chapters: Vec<(String, Option<Value>, Option<Value>)> = Vec::new();
    let mut scanned = 0;
    for n in crate::model::ordered_nodes(nodes) {
        if !matches!(n["kind"].as_str(), Some("chapter" | "scene")) {
            continue;
        }
        let mut ancestor = n["id"].as_str().ok_or("SCHEMA: node ID")?;
        let mut seen = HashSet::new();
        let chapter = loop {
            if !seen.insert(ancestor) {
                return Err(error("SCHEMA", "構成に循環があります"));
            }
            let Some(parent) = by_id.get(ancestor) else {
                break None;
            };
            if parent["kind"] == "chapter" {
                break Some(ancestor.to_owned());
            }
            ancestor = parent["parent"].as_str().unwrap_or("");
        };
        let Some(chapter) = chapter else {
            continue;
        };
        if chapters.last().is_none_or(|row| row.0 != chapter) {
            chapters.push((chapter, None, None));
        }
        if !ids.contains(&chapters.last().ok_or("SCHEMA: chapter")?.0) {
            continue;
        }
        let doc = ws.read(&json!({"project_id":pid,"node_id":n["id"]}))?;
        let content = doc["content"].as_str().ok_or("SCHEMA: content")?;
        scanned += content.len();
        if scanned > READ_BUDGET {
            return Err(error("LIMIT", "章の境界点検は合計128 MiBまでです"));
        }
        let trimmed = content.trim_end();
        if trimmed.trim().is_empty() {
            continue;
        }
        let length = trimmed.chars().count();
        let head = raw(
            &n["id"],
            &doc["revision"],
            0,
            length.min(800),
            "boundary",
            "次章の冒頭",
            rate,
            json!({"kind":"current"}),
        );
        let tail = raw(
            &n["id"],
            &doc["revision"],
            length.saturating_sub(800),
            length,
            "boundary",
            "前章の末尾",
            rate,
            json!({"kind":"current"}),
        );
        let row = chapters.last_mut().ok_or("SCHEMA: chapter")?;
        if row.1.is_none() {
            row.1 = Some(head);
        }
        row.2 = Some(tail);
    }
    let mut rows = Vec::new();
    // Do not bridge across an empty selected chapter: its absence is a gap.
    for pair in chapters.windows(2) {
        if let (Some(tail), Some(head)) = (&pair[0].2, &pair[1].1) {
            rows.push(tail.clone());
            rows.push(head.clone());
        }
    }
    if rows.len() > MAX_ITEMS {
        return Err(error("LIMIT", "章のつなぎ目は64組までです"));
    }
    Ok(rows)
}
fn pronunciation(ws: &Workspace, p: &Value) -> Result<Vec<Value>> {
    let ids = selected_ids(p)?;
    for id in &ids {
        ws.node(&text(p, "project_id")?, id)?;
    }
    let word = store::string(p, "text", 384)?;
    let reading = store::string(p, "reading", 768)?;
    if word.is_empty()
        || reading.is_empty()
        || word.chars().count() > 128
        || reading.chars().count() > 256
    {
        return Err(error("SCHEMA", "表記と読みを指定してください"));
    }
    let rate = p["rate"]
        .as_i64()
        .filter(|n| (-10..=10).contains(n))
        .ok_or("SCHEMA: rate")?;
    let mut rows = Vec::new();
    let mut scanned = 0;
    for node in ws.ordered(&text(p, "project_id")?)? {
        if !node["id"].as_str().is_some_and(|id| ids.contains(id)) {
            continue;
        }
        let doc = ws.read(&json!({"project_id":p["project_id"],"node_id":node["id"]}))?;
        let content = doc["content"].as_str().ok_or("SCHEMA: content")?;
        scanned += content.len();
        if scanned > READ_BUDGET {
            return Err(error("LIMIT", "用例の点検は合計128 MiBまでです"));
        }
        let length = content.chars().count();
        let mut byte = 0;
        let mut point = 0;
        while let Some(relative) = content[byte..].find(word) {
            let start = byte + relative;
            point += content[byte..start].chars().count();
            let from = point.saturating_sub(80);
            let end = (point + word.chars().count() + 80).min(length);
            rows.push(raw(
                &node["id"],
                &doc["revision"],
                from,
                end,
                "pronunciation",
                "候補辞書の用例",
                rate,
                json!({"kind":"current"}),
            ));
            if rows.len() > MAX_ITEMS {
                return Err(error(
                    "LIMIT",
                    "用例が128件を超えます。対象文書を絞ってください",
                ));
            }
            byte = start
                + content[start..]
                    .chars()
                    .next()
                    .ok_or("SCHEMA: word")?
                    .len_utf8();
            point += 1;
        }
    }
    Ok(rows)
}
fn review_candidates(ws: &Workspace, p: &Value) -> Result<Vec<Value>> {
    let refs = p["findings"].as_array().ok_or("SCHEMA: findings")?;
    if refs.is_empty() || refs.len() > 16 {
        return Err(error("LIMIT", "聴読するレビュー候補は1〜16件です"));
    }
    let rate = p["rate"]
        .as_i64()
        .filter(|n| (-10..=10).contains(n))
        .ok_or("SCHEMA: rate")?;
    let mut rows = Vec::new();
    let mut seen = HashSet::new();
    for reference in refs {
        store::fields(
            reference,
            &["task_id", "artifact_id", "run_id", "finding_id"],
        )?;
        for key in ["task_id", "artifact_id", "run_id", "finding_id"] {
            store::uuid(store::string(reference, key, 36)?)?;
        }
        let task = writing_tasks::get(
            ws,
            &json!({"project_id":p["project_id"],"task_id":reference["task_id"]}),
        )?;
        let key = format!("complete:{}", text(reference, "run_id")?);
        if !task["data"]["results"]
            .as_array()
            .ok_or("SCHEMA: review receipts")?
            .iter()
            .any(|r| {
                r["kind"] == "review"
                    && r["key"] == key
                    && r["reference"] == reference["artifact_id"]
            })
        {
            return Err(error(
                "PERMISSION",
                "完了したレビューの受領記録を確認できません",
            ));
        }
        let params = json!({"project_id":p["project_id"],"task_id":reference["task_id"],"artifact_id":reference["artifact_id"],"node_ids":task["data"]["scope"]});
        let metadata = task_artifacts::describe(ws, &params)?;
        if metadata["kind"] != "findings" {
            return Err(error("SCHEMA", "レビュー指摘の成果物を選んでください"));
        }
        let count = metadata["page_count"]
            .as_u64()
            .filter(|n| *n <= 128)
            .ok_or("LIMIT: review pages")?;
        let mut items = Vec::new();
        for page in 0..count {
            let mut query = params.clone();
            query["page"] = json!(page);
            let result = task_artifacts::read_page(ws, &query)?;
            items.extend(
                result["items"]
                    .as_array()
                    .ok_or("SCHEMA: review page")?
                    .iter()
                    .cloned(),
            );
        }
        let finding = items
            .iter()
            .find(|i| i["kind"] == "finding" && i["id"] == reference["finding_id"])
            .ok_or("NOT_FOUND: finding")?;
        let label = format!(
            "レビュー候補：{}",
            store::string(finding, "claim", 2048)?
                .chars()
                .take(40)
                .collect::<String>()
        );
        let ids = finding["evidence_ids"]
            .as_array()
            .ok_or("SCHEMA: finding evidence")?;
        if ids.len() > 32 {
            return Err(error("LIMIT", "指摘の根拠件数"));
        }
        for id in ids {
            let source = &items
                .iter()
                .find(|i| i["kind"] == "evidence" && i["source"]["evidence_id"] == *id)
                .ok_or("NOT_FOUND: evidence")?["source"];
            if source["run_id"] != reference["run_id"] || source["range_unit"] != "codepoint" {
                return Err(error(
                    "PERMISSION",
                    "レビューの原文範囲が別の実行・位置単位です",
                ));
            }
            let start = source["start"].as_u64().ok_or("SCHEMA: start")? as usize;
            let end = source["end"].as_u64().ok_or("SCHEMA: end")? as usize;
            if start >= end {
                continue;
            }
            let key = digest(&json!([source["node_id"], source["revision"], start, end]))?;
            if seen.insert(key) {
                rows.push(raw(
                    &source["node_id"],
                    &source["revision"],
                    start,
                    end,
                    "review",
                    &label,
                    rate,
                    json!({"kind":"current"}),
                ));
            }
            if rows.len() > MAX_ITEMS {
                return Err(error("LIMIT", "レビューの聴読範囲は128件までです"));
            }
        }
    }
    let order: HashMap<_, _> = ws
        .ordered(&text(p, "project_id")?)?
        .into_iter()
        .enumerate()
        .filter_map(|(i, n)| Some((n["id"].as_str()?.to_owned(), i)))
        .collect();
    rows.sort_by_key(|r| {
        (
            order
                .get(r["node_id"].as_str().unwrap_or(""))
                .copied()
                .unwrap_or(usize::MAX),
            r["start"].as_u64().unwrap_or(0),
        )
    });
    Ok(rows)
}
fn prepare(ws: &Workspace, p: &Value) -> Result<Value> {
    let title = store::string(p, "title", 256)?;
    if title.trim().is_empty() {
        return Err(error("SCHEMA", "コースの名前を入力してください"));
    }
    let structure = ws.structure(&text(p, "project_id")?)?;
    let dictionary = speech_dictionary::get(ws, p)?;
    let kind = store::string(p, "kind", 32)?;
    let inputs = match kind {
        "manual" => p["items"].as_array().ok_or("SCHEMA: items")?.clone(),
        "comparison" => comparison(ws, p)?,
        "boundaries" => boundaries(ws, p)?,
        "pronunciation" => pronunciation(ws, p)?,
        "review" => review_candidates(ws, p)?,
        _ => return Err(error("SCHEMA", "聴読コースの種類")),
    };
    if inputs.is_empty() {
        return Err(error(
            "EMPTY",
            "再生する範囲がありません。変更または対象範囲を確認してください",
        ));
    }
    if inputs.len() > MAX_ITEMS {
        return Err(error("LIMIT", "コースは128範囲までです"));
    }
    let mut items = Vec::new();
    let mut sources = serde_json::Map::new();
    let mut scanned = 0;
    let mut cached: Vec<(String, Value)> = Vec::new();
    let mut historical = HashMap::new();
    for input in inputs {
        let key = digest(&json!([
            input["node_id"],
            input["revision"],
            input["source"]
        ]))?;
        let position = if let Some(index) = cached.iter().position(|(old, _)| old == &key) {
            index
        } else {
            let doc = source_document(ws, p, &input)?;
            scanned += doc["content"].as_str().ok_or("SCHEMA: content")?.len();
            if scanned > READ_BUDGET {
                return Err(error("LIMIT", "コースの参照読取りは合計128 MiBまでです"));
            }
            if cached.len() == 2 {
                cached.remove(0);
            }
            cached.push((key, doc));
            cached.len() - 1
        };
        let doc = &cached[position].1;
        let row = item(ws, p, &input, doc)?;
        if row["source"]["kind"] == "current" {
            if sources
                .insert(text(&row, "node_id")?, row["revision"].clone())
                .is_some_and(|old| old != row["revision"])
            {
                return Err(error(
                    "STALE",
                    "同じ文書が異なる版で混在しています。コースを作り直してください",
                ));
            }
        } else {
            historical.insert(
                text(&row["source"], "milestone_id")?,
                text(&row["source"], "milestone_revision")?,
            );
        }
        items.push(row);
    }
    bridge::check_sources(
        ws,
        &json!({"project_id":p["project_id"],"source_revisions":sources}),
    )?;
    for (id, expected) in historical {
        if milestone_revision(ws, p, &id)? != expected {
            return Err(error("STALE", "作成中に固定版が変更されました"));
        }
    }
    if ws.structure(&text(p, "project_id")?)?["_revision"] != structure["_revision"]
        || speech_dictionary::get(ws, p)?["revision"] != dictionary["revision"]
    {
        return Err(error(
            "STALE",
            "コースの作成中に構成または発音辞書が変更されました",
        ));
    }
    let mut preview_dictionary = Value::Null;
    if kind == "pronunciation" {
        let mut entries = dictionary["data"]["items"]
            .as_array()
            .ok_or("SCHEMA: dictionary")?
            .clone();
        entries.retain(|e| e["text"] != p["text"]);
        entries.push(json!({"text":p["text"],"reading":p["reading"]}));
        if entries.len() > 256 {
            return Err(error("LIMIT", "候補辞書は256語までです"));
        }
        preview_dictionary = json!({"revision":dictionary["revision"],"items":entries});
    }
    let data = json!({"schema_version":1,"kind":"speech_course","course_kind":kind,"title":title,"items":items,
        "structure_revision":structure["_revision"],"dictionary_revision":dictionary["revision"],
        "preview_dictionary":preview_dictionary,"source_revisions":sources,"review_refs":if kind=="review"{p["findings"].clone()}else{json!([])}});
    Ok(json!({"data":data,"digest":digest(&data)?}))
}
pub fn preview(ws: &Workspace, p: &Value) -> Result<Value> {
    prepare(ws, p)
}
pub fn save(ws: &Workspace, p: &Value) -> Result<Value> {
    let namespace = namespace(p)?;
    let request = digest(p)?;
    let prior = bridge::get(
        ws,
        &json!({"project_id":p["project_id"],"namespace":namespace}),
    )?;
    if prior["revision"] != "" {
        if prior["data"]["request_digest"] != request {
            return Err(error("CONFLICT", "コースIDが別の内容に使われています"));
        }
        return Ok(
            json!({"course_id":p["course_id"],"revision":prior["revision"],"replayed":true}),
        );
    }
    let mut prepared = prepare(ws, p)?;
    if prepared["digest"] != p["preview_digest"] {
        return Err(error(
            "STALE",
            "確認したコースが変更されました。再確認してください",
        ));
    }
    prepared["data"]["id"] = p["course_id"].clone();
    prepared["data"]["request_digest"] = json!(request);
    prepared["data"]["created_at"] = json!(timestamp());
    let result = bridge::set(
        ws,
        &json!({"project_id":p["project_id"],"namespace":namespace,"revision":"","operation_id":p["course_id"],"data":prepared["data"],"source_revisions":prepared["data"]["source_revisions"]}),
    )?;
    Ok(json!({"course_id":p["course_id"],"revision":result["revision"],"replayed":false}))
}
pub fn read(ws: &Workspace, p: &Value) -> Result<Value> {
    let state = bridge::get(
        ws,
        &json!({"project_id":p["project_id"],"namespace":namespace(p)?}),
    )?;
    let data = &state["data"];
    if state["revision"] == "" {
        return Err(error("NOT_FOUND", "聴読コース"));
    }
    if let Some(expected) = p.get("revision") {
        if expected != &state["revision"] {
            return Err(error("STALE", "聴読コースが変更されています"));
        }
    }
    if data["kind"] != "speech_course" || data["id"] != p["course_id"] {
        return Err(error("SCHEMA", "聴読コースの記録を確認できません"));
    }
    store::fields(
        data,
        &[
            "schema_version",
            "kind",
            "course_kind",
            "title",
            "items",
            "structure_revision",
            "dictionary_revision",
            "preview_dictionary",
            "source_revisions",
            "review_refs",
            "id",
            "request_digest",
            "created_at",
            "_operations",
        ],
    )?;
    store::revision(data, "structure_revision")?;
    store::revision(data, "request_digest")?;
    if data["dictionary_revision"] != "" {
        store::revision(data, "dictionary_revision")?;
    }
    if !matches!(
        data["course_kind"].as_str(),
        Some("manual" | "comparison" | "boundaries" | "pronunciation" | "review")
    ) || data["created_at"].as_u64().is_none()
    {
        return Err(error("SCHEMA", "聴読コースの種類・日時"));
    }
    let items = data["items"].as_array().ok_or("SCHEMA: items")?;
    if items.is_empty() || items.len() > MAX_ITEMS {
        return Err(error("LIMIT", "聴読範囲の件数"));
    }
    store::string(data, "title", 256)?;
    for row in items {
        store::fields(
            row,
            &[
                "node_id",
                "revision",
                "source",
                "start",
                "end",
                "range_unit",
                "category",
                "label",
                "rate",
                "title",
                "quote_hash",
                "excerpt",
                "excerpt_only",
            ],
        )?;
        store::uuid(store::string(row, "node_id", 36)?)?;
        store::revision(row, "revision")?;
        store::revision(row, "quote_hash")?;
        if row["range_unit"] != "codepoint"
            || row["start"].as_u64().is_none()
            || row["end"].as_u64().is_none()
            || row["start"].as_u64() >= row["end"].as_u64()
        {
            return Err(error("SCHEMA", "聴読範囲の位置"));
        }
        store::string(row, "excerpt", 800)?;
        store::string(row, "label", 256)?;
        store::string(row, "title", 4096)?;
        if row["rate"]
            .as_i64()
            .is_none_or(|n| !(-10..=10).contains(&n))
            || !row["excerpt_only"].is_boolean()
        {
            return Err(error("SCHEMA", "聴読範囲の速度・抜粋"));
        }
        match row["source"]["kind"].as_str() {
            Some("current") => store::fields(&row["source"], &["kind"])?,
            Some("milestone") => {
                store::fields(
                    &row["source"],
                    &["kind", "milestone_id", "milestone_revision"],
                )?;
                store::uuid(store::string(&row["source"], "milestone_id", 36)?)?;
                store::revision(&row["source"], "milestone_revision")?;
            }
            _ => return Err(error("SCHEMA", "聴読元の種類")),
        }
    }
    if !data["preview_dictionary"].is_null() {
        let preview = &data["preview_dictionary"];
        store::fields(preview, &["revision", "items"])?;
        if preview["revision"] != data["dictionary_revision"] {
            return Err(error("SCHEMA", "試聴用辞書の基準版"));
        }
        let entries = preview["items"]
            .as_array()
            .ok_or("SCHEMA: preview dictionary")?;
        if entries.len() > 256 {
            return Err(error("LIMIT", "試聴用辞書の件数"));
        }
        let mut words = HashMap::new();
        for e in entries {
            store::fields(e, &["text", "reading"])?;
            let word = store::string(e, "text", 384)?;
            let reading = store::string(e, "reading", 768)?;
            if word.is_empty()
                || reading.is_empty()
                || word.chars().count() > 128
                || reading.chars().count() > 256
            {
                return Err(error("SCHEMA", "試聴用辞書の表記・読み"));
            }
            if words
                .insert(word, reading)
                .is_some_and(|old| old != reading)
            {
                return Err(error("SCHEMA", "試聴用辞書に異なる読みが重複しています"));
            }
        }
    }
    Ok(state)
}
pub fn list(ws: &Workspace, p: &Value) -> Result<Value> {
    let names = bridge::list(ws, p)?;
    let mut out = Vec::new();
    for name in names.as_array().ok_or("SCHEMA: namespaces")? {
        let Some(id) = name.as_str().and_then(|n| n.strip_prefix("speech-course.")) else {
            continue;
        };
        let state = read(ws, &json!({"project_id":p["project_id"],"course_id":id}))?;
        let d = &state["data"];
        out.push(json!({"id":id,"title":d["title"],"kind":d["course_kind"],"created_at":d["created_at"],"item_count":d["items"].as_array().map(Vec::len),"revision":state["revision"]}));
    }
    out.sort_by_key(|r| std::cmp::Reverse(r["created_at"].as_u64().unwrap_or(0)));
    let offset = p["offset"].as_u64().unwrap_or(0) as usize;
    if offset > 1000 {
        return Err(error("RANGE", "コース一覧のページ"));
    }
    let total = out.len();
    Ok(
        json!({"total":total,"offset":offset,"items":out.into_iter().skip(offset).take(20).collect::<Vec<_>>(),"next_offset":if offset+20<total{Some(offset+20)}else{None}}),
    )
}
pub fn inspect(ws: &Workspace, p: &Value) -> Result<Value> {
    let state = read(ws, p)?;
    let index = p["index"].as_u64().ok_or("RANGE: index")? as usize;
    let item = state["data"]["items"]
        .as_array()
        .ok_or("SCHEMA: items")?
        .get(index)
        .ok_or("RANGE: item")?;
    let doc = source_document(ws, p, item)?;
    let (text, _, _) = range(doc["content"].as_str().ok_or("SCHEMA: content")?, item)?;
    if hash(text.as_bytes()) != item["quote_hash"].as_str().ok_or("SCHEMA: quote hash")? {
        return Err(error("HASH", "聴読範囲の引用が一致しません"));
    }
    let offset = p["offset"].as_u64().unwrap_or(0) as usize;
    let length = text.chars().count();
    if offset > length {
        return Err(error("RANGE", "聴読元のページ"));
    }
    Ok(
        json!({"item":item,"offset":offset,"content":text.chars().skip(offset).take(2000).collect::<String>(),"codepoints":length,
        "next_offset":if offset+2000<length{Some(offset+2000)}else{None}}),
    )
}
/// Internal Main-only source checks. Renderer cannot replace a course's source
/// by supplying text or a path; the immutable version remains authoritative.
pub fn source_read(ws: &Workspace, p: &Value) -> Result<Value> {
    let doc = source_document(ws, p, p)?;
    Ok(json!({"content":doc["content"],"revision":doc["revision"]}))
}
pub fn source_check(ws: &Workspace, p: &Value) -> Result<Value> {
    let pid = text(p, "project_id")?;
    store::revision(p, "revision")?;
    if let Some(expected) = p.get("structure_revision") {
        if expected != &ws.structure(&pid)?["_revision"] {
            return Err(error(
                "STALE",
                "コースの構成順が変更されています。コースを作り直してください",
            ));
        }
    }
    let revision = match p["source"]["kind"].as_str() {
        Some("current") => {
            let n = ws.node(&pid, &text(p, "node_id")?)?;
            document_revision(
                &ws.project(&pid)?,
                n["path"].as_str().ok_or("SCHEMA: path")?,
            )?
        }
        Some("milestone") => {
            let id = text(&p["source"], "milestone_id")?;
            if milestone_revision(ws, p, &id)?
                != store::revision(&p["source"], "milestone_revision")?
            {
                return Err(error("STALE", "固定版の参照が失効しました"));
            }
            let manifest = milestones::manifest(ws, &json!({"project_id":pid,"milestone_id":id}))?;
            let d = manifest["documents"]
                .as_array()
                .ok_or("SCHEMA: documents")?
                .iter()
                .find(|d| d["node_id"] == p["node_id"])
                .ok_or("NOT_FOUND: milestone document")?;
            store::revision(d, "content_hash")?
        }
        _ => return Err(error("SCHEMA", "聴読元の種類")),
    };
    if p["revision"].as_str() != Some(&revision)
        || speech_dictionary::get(ws, p)?["revision"] != p["dictionary_revision"]
    {
        return Err(error(
            "STALE",
            "本文・固定版・辞書の参照が変わったため再生を停止します",
        ));
    }
    Ok(json!({"revision":revision}))
}
