use crate::{model::Workspace, storage::*, writing_store as store};
use aho_corasick::AhoCorasick;
use pulldown_cmark::{Event, Parser, Tag, TagEnd};
use serde_json::{json, Value};
use std::collections::{BTreeSet, HashMap, HashSet};
use std::sync::LazyLock;
static RUBY: LazyLock<regex::Regex> =
    LazyLock::new(|| regex::Regex::new(r"[|｜]([^\s|｜《》]{1,80})《[^\s《》]{1,80}》").unwrap());
#[derive(Clone)]
pub(crate) struct Edge {
    pub target: String,
    pub start: usize,
    pub end: usize,
}
struct DocumentEdges {
    revision: String,
    edges: Vec<Edge>,
}
#[derive(Default)]
pub struct ReferenceIndex {
    project: String,
    docs: HashMap<String, DocumentEdges>,
    reverse: HashMap<String, HashSet<String>>,
    dictionary_revision: String,
    machine: Option<AhoCorasick>,
    names: Vec<String>,
    targets: Vec<Vec<String>>,
}
pub fn aliases_get(ws: &Workspace, p: &Value) -> Result<Value> {
    store::read(
        ws,
        &text(p, "project_id")?,
        "aliases",
        json!({"schema_version":1,"items":[]}),
    )
}
pub fn aliases_update(ws: &Workspace, p: &Value) -> Result<Value> {
    let pid = text(p, "project_id")?;
    let nid = text(p, "node_id")?;
    ws.node(&pid, &nid)?;
    let mut s = aliases_get(ws, p)?;
    let names = p["names"].as_array().ok_or("SCHEMA: names")?;
    if names.len() > 32
        || names.iter().any(|v| {
            v.as_str()
                .is_none_or(|s| s.trim().is_empty() || s.len() > 256)
        })
    {
        return Err(error("SCHEMA", "別名は空でない文字列を32件までです"));
    }
    let items = s["data"]["items"].as_array_mut().ok_or("SCHEMA: aliases")?;
    if let Some(item) = items
        .iter_mut()
        .find(|item| item["node_id"] == p["node_id"])
    {
        item["names"] = json!(names);
    } else {
        if items.len() >= 10000 {
            return Err(error("LIMIT", "別名の文書数上限"));
        }
        items.push(json!({"node_id":nid,"names":names}));
    }
    store::write(ws, p, "aliases", &s["data"])
}
pub(crate) fn edges(text: &str) -> Result<Vec<Edge>> {
    let mut out = Vec::new();
    for (e, r) in Parser::new(text).into_offset_iter() {
        if let Event::Start(Tag::Link { dest_url, .. }) = e {
            if let Some(target) = dest_url.strip_prefix("novel:") {
                if uuid::Uuid::parse_str(target).is_ok() {
                    if out.len() >= 20000 {
                        return Err(error("LIMIT", "一文書のリンクは2万件までです"));
                    }
                    out.push(Edge {
                        target: target.to_owned(),
                        start: r.start,
                        end: r.end,
                    });
                }
            }
        }
    }
    Ok(out)
}

/// Rewrite only parsed formal link destinations. Code, labels and link titles
/// containing the same UUID are not global replacement targets.
pub(crate) fn replace_targets(
    text: &str,
    replacements: &HashMap<String, String>,
) -> Result<String> {
    let mut parser = Parser::new(text).into_offset_iter();
    let mut spans = std::collections::BTreeMap::new();
    while let Some((event, range)) = parser.next() {
        let Event::Start(Tag::Link {
            dest_url,
            link_type,
            id,
            ..
        }) = event
        else {
            continue;
        };
        let Some(old) = dest_url.strip_prefix("novel:") else {
            continue;
        };
        let Some(new) = replacements.get(old) else {
            continue;
        };
        let reference = matches!(
            link_type,
            pulldown_cmark::LinkType::Reference
                | pulldown_cmark::LinkType::Collapsed
                | pulldown_cmark::LinkType::Shortcut
        );
        let span = if reference {
            parser
                .reference_definitions()
                .get(id.as_ref())
                .ok_or("SCHEMA: リンク定義がありません")?
                .span
                .clone()
        } else {
            range
        };
        let source = text.get(span.clone()).ok_or("RANGE: リンクの文字境界")?;
        let expected = format!("novel:{new}");
        let mut candidates = vec![];
        // An unusual escaped destination is left for manual repair, rather than
        // replacing a similar-looking UUID in the visible label or title.
        for (start, _) in source.match_indices(old).take(32) {
            let mut candidate = source.to_owned();
            candidate.replace_range(start..start + old.len(), new);
            let parsed = Parser::new(&candidate);
            let matches = if reference {
                parsed
                    .reference_definitions()
                    .get(id.as_ref())
                    .is_some_and(|def| def.dest.as_ref() == expected)
            } else {
                parsed.into_iter().any(|event| matches!(event,Event::Start(Tag::Link {dest_url,..}) if dest_url.as_ref()==expected))
            };
            if matches {
                candidates.push((
                    span.start + start,
                    span.start + start + old.len(),
                    new.clone(),
                ));
            }
        }
        if candidates.len() != 1 {
            return Err(error("LINK_REVIEW", "自動で移し替えられないリンクがあります。原文でリンク先を変更してから再点検してください"));
        }
        let (start, end, target) = candidates.remove(0);
        if let Some((old_end, old_target)) = spans.insert(start, (end, target.clone())) {
            if old_end != end || old_target != target {
                return Err(error("CONFLICT", "重なるリンク変更があります"));
            }
        }
    }
    let mut result = text.to_owned();
    let mut previous = text.len();
    for (start, (end, target)) in spans.into_iter().rev() {
        if end > previous {
            return Err(error("CONFLICT", "重なるリンク変更があります"));
        }
        result.replace_range(start..end, &target);
        previous = start;
    }
    if edges(&result)?
        .iter()
        .any(|edge| replacements.contains_key(&edge.target))
    {
        return Err(error(
            "LINK_REVIEW",
            "移し替えられていないリンクがあります。原文を確認してください",
        ));
    }
    Ok(result)
}
impl ReferenceIndex {
    fn refresh(&mut self, ws: &Workspace, p: &Value) -> Result<Vec<Value>> {
        let pid = text(p, "project_id")?;
        if self.project != pid {
            *self = Self {
                project: pid.clone(),
                ..Self::default()
            };
        }
        let structure = ws.ordered(&pid)?;
        let valid: HashSet<_> = structure.iter().filter_map(|n| n["id"].as_str()).collect();
        let removed: Vec<_> = self
            .docs
            .keys()
            .filter(|id| !valid.contains(id.as_str()))
            .cloned()
            .collect();
        for id in removed {
            self.remove(&id);
        }
        let allowed: HashSet<_> = if let Some(ids) = p["node_ids"].as_array() {
            let mut set = HashSet::new();
            for id in ids {
                let id = id.as_str().ok_or("SCHEMA: node_ids")?;
                if !valid.contains(id) {
                    return Err(error("PERMISSION", "参照の範囲外です"));
                }
                set.insert(id);
            }
            set
        } else {
            valid
        };
        let nodes: Vec<_> = structure
            .iter()
            .filter(|n| allowed.contains(n["id"].as_str().unwrap()))
            .cloned()
            .collect();
        let root = ws.project(&pid)?;
        for n in &nodes {
            let nid = n["id"].as_str().unwrap();
            let revision = document_revision(&root, n["path"].as_str().unwrap())?;
            if self.docs.get(nid).is_some_and(|d| d.revision == revision) {
                continue;
            }
            let doc = ws.read(&json!({"project_id":pid,"node_id":nid}))?;
            let updated = edges(doc["content"].as_str().unwrap())?;
            self.remove(nid);
            if self.docs.values().map(|d| d.edges.len()).sum::<usize>() + updated.len() > 100000 {
                return Err(error(
                    "LIMIT",
                    "参照索引は10万リンクまでです。対象を絞ってください",
                ));
            }
            for edge in &updated {
                self.reverse
                    .entry(edge.target.clone())
                    .or_default()
                    .insert(nid.to_owned());
            }
            self.docs.insert(
                nid.to_owned(),
                DocumentEdges {
                    revision: doc["revision"].as_str().unwrap().to_owned(),
                    edges: updated,
                },
            );
        }
        Ok(nodes)
    }
    fn remove(&mut self, nid: &str) {
        if let Some(old) = self.docs.remove(nid) {
            for e in old.edges {
                if let Some(ids) = self.reverse.get_mut(&e.target) {
                    ids.remove(nid);
                    if ids.is_empty() {
                        self.reverse.remove(&e.target);
                    }
                }
            }
        }
    }
    pub fn backlinks(&mut self, ws: &Workspace, p: &Value) -> Result<Value> {
        let pid = text(p, "project_id")?;
        let target = text(p, "target_id")?;
        ws.node(&pid, &target)?;
        let nodes = self.refresh(ws, p)?;
        if p["node_ids"]
            .as_array()
            .is_some_and(|ids| !ids.contains(&json!(target)))
        {
            return Err(error("PERMISSION", "参照先が許可範囲外です"));
        }
        let cursor = p["cursor"].as_u64().unwrap_or(0).min(100000) as usize;
        let limit = p["limit"].as_u64().unwrap_or(50).clamp(1, 100) as usize;
        let mut hits = Vec::new();
        let mut seen = 0;
        for n in nodes {
            let nid = n["id"].as_str().unwrap();
            if !self
                .reverse
                .get(&target)
                .is_some_and(|ids| ids.contains(nid))
            {
                continue;
            }
            let doc = self.docs.get(nid).unwrap();
            for edge in &doc.edges {
                if edge.target != target {
                    continue;
                }
                if seen >= cursor && hits.len() < limit {
                    hits.push(json!({"node_id":nid,"title":n["title"],"revision":doc.revision,"range_unit":"utf8","start":edge.start,"end":edge.end}));
                }
                seen += 1;
            }
        }
        Ok(
            json!({"items":hits,"cursor":cursor,"total":seen,"next_cursor":if cursor+limit<seen{Some(cursor+limit)}else{None},"kind":"formal_link"}),
        )
    }
    /// A scoped projection traverses one refreshed index, instead of refreshing
    /// every document again for each page of a large backlink list.
    pub(crate) fn project_backlinks(
        &mut self,
        ws: &Workspace,
        p: &Value,
        mut emit: impl FnMut(Value),
    ) -> Result<()> {
        let pid = text(p, "project_id")?;
        let target = text(p, "target_id")?;
        ws.node(&pid, &target)?;
        if !p["node_ids"]
            .as_array()
            .is_some_and(|ids| ids.contains(&json!(target)))
        {
            return Err(error("PERMISSION", "参照先が許可範囲外です"));
        }
        let nodes = self.refresh(ws, p)?;
        let mut count = 0;
        for n in nodes {
            let nid = n["id"].as_str().ok_or("SCHEMA: node ID")?;
            if !self
                .reverse
                .get(&target)
                .is_some_and(|ids| ids.contains(nid))
            {
                continue;
            }
            let doc = self.docs.get(nid).ok_or("STATE: reference index")?;
            for edge in &doc.edges {
                if edge.target != target {
                    continue;
                }
                count += 1;
                if count > 100000 {
                    return Err(error("LIMIT", "参照一覧は10万件までです"));
                }
                emit(
                    json!({"node_id":nid,"title":n["title"],"revision":doc.revision,"range_unit":"utf8","start":edge.start,"end":edge.end}),
                );
            }
        }
        Ok(())
    }
    fn dictionary(&mut self, ws: &Workspace, p: &Value, nodes: &[Value]) -> Result<()> {
        let aliases = aliases_get(ws, p)?;
        let valid: HashSet<_> = nodes.iter().filter_map(|n| n["id"].as_str()).collect();
        let mut scope: Vec<_> = valid.iter().copied().collect();
        scope.sort();
        let key = format!(
            "{}:{}",
            aliases["revision"].as_str().unwrap(),
            scope.join(",")
        );
        if self.dictionary_revision == key {
            return Ok(());
        }
        let mut dictionary: std::collections::BTreeMap<String, BTreeSet<String>> =
            std::collections::BTreeMap::new();
        for a in aliases["data"]["items"]
            .as_array()
            .ok_or("SCHEMA: aliases")?
        {
            let nid = a["node_id"].as_str().ok_or("SCHEMA: node_id")?;
            if !valid.contains(nid) {
                continue;
            }
            for name in a["names"].as_array().ok_or("SCHEMA: names")? {
                dictionary
                    .entry(name.as_str().ok_or("SCHEMA: alias")?.to_owned())
                    .or_default()
                    .insert(nid.to_owned());
            }
        }
        let names: Vec<String> = dictionary.keys().cloned().collect();
        let targets: Vec<Vec<String>> = dictionary
            .values()
            .map(|ids| ids.iter().cloned().collect())
            .collect();
        if names.len() > 4096 || names.iter().map(String::len).sum::<usize>() > 128 * 1024 {
            return Err(error("LIMIT", "別名の検索辞書は4096語・128 KiBまでです"));
        }
        let machine = if names.is_empty() {
            None
        } else {
            Some(AhoCorasick::new(&names).map_err(|_| error("LIMIT", "別名辞書の容量上限"))?)
        };
        if machine
            .as_ref()
            .is_some_and(|m| m.memory_usage() > 16 * 1024 * 1024)
        {
            return Err(error("LIMIT", "別名検索機械は16 MiBまでです"));
        }
        self.names = names;
        self.targets = targets;
        self.machine = machine;
        self.dictionary_revision = key;
        Ok(())
    }
    pub fn mentions(&mut self, ws: &Workspace, p: &Value) -> Result<Value> {
        let pid = text(p, "project_id")?;
        let nodes = self.refresh(ws, p)?;
        self.dictionary(ws, p, &nodes)?;
        let Some(machine) = &self.machine else {
            return Ok(json!({"items":[],"next_cursor":null,"kind":"unlinked_candidate"}));
        };
        let cursor = p["cursor"].as_u64().unwrap_or(0).min(10000) as usize;
        let limit = p["limit"].as_u64().unwrap_or(50).clamp(1, 100) as usize;
        let mut hits = Vec::new();
        let mut seen = 0;
        for n in nodes {
            let doc = ws.read(&json!({"project_id":pid,"node_id":n["id"]}))?;
            let content = doc["content"].as_str().unwrap();
            let mut code = false;
            let mut linked = 0;
            let mut parser = Parser::new(content).into_offset_iter().peekable();
            while let Some((event, mut span)) = parser.next() {
                match event {
                    Event::Start(Tag::CodeBlock(_)) => code = true,
                    Event::End(TagEnd::CodeBlock) => code = false,
                    Event::Start(Tag::Link { .. }) => linked += 1,
                    Event::End(TagEnd::Link) => linked -= 1,
                    Event::Text(text) if !code && linked == 0 => {
                        let mut merged = text.to_string();
                        while parser.peek().is_some_and(|(e, r)| {
                            matches!(e, Event::Text(_)) && r.start == span.end
                        }) {
                            let (next, range) = parser.next().unwrap();
                            if let Event::Text(text) = next {
                                merged.push_str(&text);
                                span.end = range.end;
                            }
                        }
                        let text = RUBY.replace_all(&merged, "$1");
                        let raw = &content[span.clone()];
                        let matches: Vec<_> = machine
                            .find_overlapping_iter(&*text)
                            .filter(|m| alias_boundary(&text, m.start(), m.end()))
                            .take(cursor + limit + 1 - seen.min(cursor + limit))
                            .collect();
                        let points: BTreeSet<_> =
                            matches.iter().flat_map(|m| [m.start(), m.end()]).collect();
                        let mapping = raw_positions(raw, &text, &points);
                        for m in matches {
                            if seen >= cursor {
                                if hits.len() >= limit {
                                    return Ok(
                                        json!({"items":hits,"next_cursor":if cursor+limit<=10000{Some(cursor+limit)}else{None},"truncated":cursor+limit>10000,"kind":"unlinked_candidate"}),
                                    );
                                }
                                let start = mapping.get(&m.start()).map(|v| v.0);
                                let end = mapping.get(&m.end()).map(|v| v.1);
                                let index = m.pattern().as_usize();
                                hits.push(json!({"node_id":n["id"],"revision":doc["revision"],"alias":self.names[index],"candidate_ids":self.targets[index],"ambiguous":self.targets[index].len()>1,
                            "range_unit":"utf8","start":start.map(|s|span.start+s),"end":end.map(|e|span.start+e),"position_status":if start.is_some()&&end.is_some(){"mapped"}else{"needs_review"},"raw_span":{"start":span.start,"end":span.end}}));
                            }
                            seen += 1;
                        }
                    }
                    _ => {}
                }
            }
        }
        Ok(json!({"items":hits,"next_cursor":null,"kind":"unlinked_candidate"}))
    }
    pub fn clear(&mut self) -> usize {
        let count = self.docs.len();
        *self = Self::default();
        count
    }
}
// Latin abbreviations/names inside a longer ASCII identifier are not standalone
// mentions. Japanese particles and adjacent Japanese text remain candidates:
// this is a literal candidate search, not a morphological or identity verdict.
fn alias_boundary(text: &str, start: usize, end: usize) -> bool {
    let word = |byte: u8| byte.is_ascii_alphanumeric() || byte == b'_';
    let bytes = text.as_bytes();
    !(word(bytes[start]) && start > 0 && word(bytes[start - 1])
        || word(bytes[end - 1]) && end < bytes.len() && word(bytes[end]))
}
/// Sparse raw Markdown mapping. Unmappable parser normalization is explicitly marked,
/// never guessed as a Monaco or code-point position.
fn raw_positions(
    raw: &str,
    display: &str,
    points: &BTreeSet<usize>,
) -> HashMap<usize, (usize, usize)> {
    let mut out = HashMap::new();
    let mut r = 0;
    let mut d = 0;
    while r < raw.len() && d <= points.iter().next_back().copied().unwrap_or(0) {
        if matches!(raw[r..].chars().next(), Some('|' | '｜')) {
            if let Some(caps) = RUBY
                .captures(&raw[r..])
                .filter(|c| c.get(0).unwrap().start() == 0)
            {
                let full = caps.get(0).unwrap();
                let base = caps.get(1).unwrap();
                if !display[d..].starts_with(base.as_str()) {
                    return out;
                }
                for point in points.range(d..=d + base.len()) {
                    if base.as_str().is_char_boundary(*point - d) {
                        let offset = r + base.start() + *point - d;
                        out.insert(*point, (offset, offset));
                    }
                }
                d += base.len();
                r += full.end();
                continue;
            }
        }
        let start = r;
        let c = raw[r..].chars().next().unwrap();
        let mut decoded = c.to_string();
        r += c.len_utf8();
        if c == '\\' {
            if let Some(next) = raw[r..].chars().next().filter(|c| c.is_ascii_punctuation()) {
                decoded = next.to_string();
                r += next.len_utf8();
            }
        } else if c == '&' {
            if let Some(length) = raw[start..].find(';').filter(|n| *n <= 32) {
                let candidate = &raw[start..start + length + 1];
                let value = html_escape::decode_html_entities(candidate);
                if value != candidate {
                    decoded = value.into_owned();
                    r = start + length + 1;
                }
            }
        }
        if !display[d..].starts_with(&decoded) {
            return out;
        }
        if points.contains(&d) {
            out.entry(d)
                .and_modify(|v| v.0 = start)
                .or_insert((start, start));
        }
        d += decoded.len();
        if points.contains(&d) {
            out.insert(d, (r, r));
        }
    }
    out
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn aliases_exclude_ascii_identifier_fragments_and_keep_japanese_candidates() {
        for (text, alias, expected) in [
            ("Bob", "Bob", true),
            ("(Bob)", "Bob", true),
            ("Bobcat", "Bob", false),
            ("xBob", "Bob", false),
            ("Bob_x", "Bob", false),
            ("_Bob", "Bob", false),
            ("Bobさん", "Bob", true),
            ("私はBob", "Bob", true),
            ("夏祭り", "夏", true),
            ("𠮷野さん", "𠮷野", true),
            ("SAIL", "AI", false),
            ("AI研究", "AI", true),
        ] {
            let start = text.find(alias).unwrap();
            assert_eq!(
                alias_boundary(text, start, start + alias.len()),
                expected,
                "{text}: {alias}"
            );
        }
    }
    #[test]
    fn formal_links_ignore_code_and_html() {
        let nid = id();
        let text=format!("[猫](novel:{nid})\n`[猫](novel:{nid})`\n```\n[猫](novel:{nid})\n```\n<a href='novel:{nid}'>猫</a>");
        let e = edges(&text).unwrap();
        assert_eq!(e.len(), 1);
        assert_eq!(e[0].target, nid);
    }
    #[test]
    fn replacement_preserves_labels_titles_code_and_reference_case_folding() {
        let old = id();
        let next = id();
        let text=format!("前𠮷 [{old}](novel:{old} \"{old}\")\n[猫][REF]\n[別の猫][ref]\n\n[ref]: <novel:{old}> \"{old}\"\n\n`[記号](novel:{old})`\n");
        let result = replace_targets(&text, &HashMap::from([(old.clone(), next.clone())])).unwrap();
        assert!(result.contains(&format!("[{old}](novel:{next} \"{old}\")")));
        assert!(result.contains(&format!("[ref]: <novel:{next}> \"{old}\"")));
        assert!(result.contains(&format!("`[記号](novel:{old})`")));
        assert_eq!(edges(&result).unwrap().len(), 3);
        assert!(edges(&result)
            .unwrap()
            .iter()
            .all(|edge| edge.target == next));
    }
    #[test]
    fn bounded_ambiguous_destination_replacement_stops_for_manual_review() {
        let old = id();
        let next = id();
        let text = format!("[{}](novel:{old})", old.repeat(40));
        assert!(replace_targets(&text, &HashMap::from([(old, next)]))
            .unwrap_err()
            .starts_with("LINK_REVIEW:"));
    }
    #[test]
    fn entity_and_escaped_raw_ranges_are_explicit() {
        let points = BTreeSet::from([0, 1, 2, 3, 4]);
        let map = raw_positions(r"A&amp;\*B", "A&*B", &points);
        assert_eq!(map.get(&2), Some(&(6, 6)));
        assert_eq!(map.get(&3), Some(&(8, 8)));
    }
    #[test]
    fn ruby_base_maps_to_raw_and_reading_is_not_display_text() {
        let raw = "｜黒猫《くろねこ》が来る";
        let display = RUBY.replace_all(raw, "$1");
        assert_eq!(display, "黒猫が来る");
        let points = BTreeSet::from([0, 3, 6]);
        let map = raw_positions(raw, &display, &points);
        assert_eq!(map.get(&0), Some(&(3, 3)));
        assert_eq!(map.get(&6).map(|v| v.1), Some(9));
    }
}
