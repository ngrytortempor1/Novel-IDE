use crate::storage::*;
use serde_json::{json, Value};
use std::{
    collections::{HashMap, HashSet, VecDeque},
    fs,
    path::{Path, PathBuf},
};
pub struct Workspace {
    pub root: PathBuf,
}
impl Workspace {
    pub fn new(root: &Path) -> Result<Self> {
        fs::create_dir_all(root).map_err(|e| e.to_string())?;
        let root = fs::canonicalize(root).map_err(|e| e.to_string())?;
        let this = Self { root };
        let dir = safe(&this.root, "projects")?;
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        Ok(this)
    }
    pub fn project(&self, pid: &str) -> Result<PathBuf> {
        UuidCheck::check(pid)?;
        let root = safe(&self.root, &format!("projects/{pid}"))?;
        let p = fs::read_to_string(safe(&root, "project.toml")?).map_err(|e| e.to_string())?;
        let meta: toml::Value = toml::from_str(&p).map_err(|e| e.to_string())?;
        if meta.get("schema_version").and_then(toml::Value::as_integer) != Some(1) {
            return Err(error("VERSION", "未対応のプロジェクトバージョン"));
        }
        Ok(root)
    }
    pub fn list(&self) -> Result<Value> {
        let mut projects = vec![];
        for entry in fs::read_dir(safe(&self.root, "projects")?).map_err(|e| e.to_string())? {
            let entry = entry.map_err(|e| e.to_string())?;
            let pid = entry.file_name().to_string_lossy().to_string();
            if UuidCheck::check(&pid).is_err() {
                continue;
            }
            let r = self.project(&pid)?;
            let m: toml::Value = toml::from_str(
                &fs::read_to_string(safe(&r, "project.toml")?).map_err(|e| e.to_string())?,
            )
            .map_err(|e| e.to_string())?;
            projects.push(json!({"id":pid,"name":m.get("name").and_then(toml::Value::as_str).unwrap_or("Untitled")}));
        }
        Ok(json!(projects))
    }
    pub fn create(&self, name: &str) -> Result<Value> {
        if name.trim().is_empty() || name.len() > 500 {
            return Err(error("SCHEMA", "作品名を入力してください"));
        }
        let pid = id();
        let root = safe(&self.root, &format!("projects/{pid}"))?;
        fs::create_dir_all(&root).map_err(|e| e.to_string())?;
        for p in [
            "manuscript",
            "characters",
            "worldbuilding",
            "references",
            "assets",
            "snippets",
            "export-presets",
            ".novel/history",
            ".novel/sessions",
        ] {
            fs::create_dir_all(safe(&root, p)?).map_err(|e| e.to_string())?;
        }
        let mut m = toml::map::Map::new();
        m.insert("schema_version".into(), 1.into());
        m.insert("project_id".into(), pid.clone().into());
        m.insert("name".into(), name.into());
        atomic(
            &root.join("project.toml"),
            toml::to_string(&m).map_err(|e| e.to_string())?.as_bytes(),
        )?;
        write_json(
            &root.join(".novel/structure.json"),
            &json!({"schema_version":1,"nodes":[]}),
        )?;
        write_json(
            &root.join("snippets/user.json"),
            &json!({"会話":{"prefix":"kaiwa","body":"「${1:台詞}」\n${0}"},"シーン":{"prefix":"scene","body":"## ${1:場面名}\n\n　${0}"}}),
        )?;
        write_json(
            &root.join("export-presets/default.json"),
            &json!({"id":"default","name":"標準原稿","paper":"a4","margin_mm":25,"font_size":11,"font":"Noto Serif CJK JP","chapter_break":true,"cover":false,"page_numbers":true,"reference_doc":"","pdf_template":""}),
        )?;
        Ok(json!({"id":pid,"name":name}))
    }
    pub fn recover(&self, pid: &str) -> Result<Value> {
        let root = self.project(pid)?;
        let metadata = safe(&root, ".novel/structure.json")?;
        if metadata.is_file() {
            return Err(error(
                "CONFLICT",
                "構造ファイルが存在します。履歴からの復元を使ってください",
            ));
        }
        let mut nodes = vec![];
        let mut ids = std::collections::HashSet::new();
        for (folder, kind) in [
            ("manuscript", "scene"),
            ("characters", "character"),
            ("worldbuilding", "world"),
            ("references", "reference"),
            ("timeline", "timeline"),
        ] {
            let directory = safe(&root, folder)?;
            if !directory.exists() {
                continue;
            }
            for entry in walkdir::WalkDir::new(&directory).follow_links(false) {
                let entry = entry.map_err(|e| e.to_string())?;
                if !entry.file_type().is_file()
                    || entry.path().extension().and_then(|e| e.to_str()) != Some("md")
                {
                    continue;
                }
                let relative = entry
                    .path()
                    .strip_prefix(&root)
                    .map_err(|e| e.to_string())?
                    .to_string_lossy()
                    .replace('\\', "/");
                let file = safe(&root, &relative)?;
                let content = fs::read_to_string(&file).map_err(|e| e.to_string())?;
                let stem = file.file_stem().unwrap().to_string_lossy().to_string();
                let nid = if uuid::Uuid::parse_str(&stem).is_ok() && ids.insert(stem.clone()) {
                    stem.clone()
                } else {
                    id()
                };
                let title = content
                    .lines()
                    .find(|l| l.starts_with("# "))
                    .map(|l| l.trim_start_matches("# ").to_string())
                    .unwrap_or_else(|| stem.clone());
                nodes.push(json!({"id":nid,"parent":"","kind":kind,"title":title,"path":relative,"status":"draft","memo":"復旧文書: 階層と元の順序は再確認してください","order":nodes.len()*1000}));
            }
        }
        let structure = json!({"schema_version":1,"nodes":nodes});
        validate_structure(&structure)?;
        for folder in [".novel/history", ".novel/sessions"] {
            fs::create_dir_all(safe(&root, folder)?).map_err(|e| e.to_string())?;
        }
        write_json(&metadata, &structure)?;
        Ok(
            json!({"recovered":nodes.len(),"warning":"Markdownから文書を復旧しました。章の階層・順序・状態は再確認してください"}),
        )
    }
    pub fn structure(&self, pid: &str) -> Result<Value> {
        let r = self.project(pid)?;
        let path = safe(&r, ".novel/structure.json")?;
        let raw = fs::read(&path).map_err(|e| e.to_string())?;
        let mut s: Value =
            serde_json::from_slice(&raw).map_err(|e| error("SCHEMA", &e.to_string()))?;
        s["_revision"] = json!(hash(&raw));
        validate_structure(&s)?;
        Ok(s)
    }
    pub fn node(&self, pid: &str, nid: &str) -> Result<Value> {
        self.structure(pid)?["nodes"]
            .as_array()
            .ok_or("SCHEMA: nodes")?
            .iter()
            .find(|n| n["id"] == nid)
            .cloned()
            .ok_or_else(|| error("NOT_FOUND", "文書がありません"))
    }
    pub fn persist_structure(&self, pid: &str, s: &Value) -> Result<()> {
        validate_structure(s)?;
        let r = self.project(pid)?;
        let path = safe(&r, ".novel/structure.json")?;
        let previous = fs::read_to_string(&path).map_err(|e| e.to_string())?;
        if let Some(expected) = s["_revision"].as_str() {
            if hash(previous.as_bytes()) != expected {
                return Err(error("CONFLICT", "作品構造が外部で変更されています"));
            }
        }
        snapshot(
            &r,
            "structure",
            &fs::read_to_string(&path).map_err(|e| e.to_string())?,
        )?;
        let mut next = s.clone();
        next.as_object_mut().unwrap().remove("_revision");
        write_json(&path, &next)
    }
    pub fn add_node(&self, p: &Value) -> Result<Value> {
        let pid = text(p, "project_id")?;
        let kind = text(p, "kind")?;
        if ![
            "part",
            "chapter",
            "scene",
            "character",
            "world",
            "note",
            "reference",
            "term",
            "timeline",
        ]
        .contains(&kind.as_str())
        {
            return Err(error("SCHEMA", "無効な種類"));
        }
        let title = text(p, "title")?;
        if title.trim().is_empty() {
            return Err(error("SCHEMA", "タイトルが必要です"));
        }
        let parent = p["parent"].as_str().unwrap_or("");
        if !parent.is_empty() {
            let n = self.node(&pid, parent)?;
            if !["part", "chapter"].contains(&n["kind"].as_str().unwrap_or("")) {
                return Err(error("SCHEMA", "親は部か章です"));
            }
        }
        let nid = id();
        let folder = match kind.as_str() {
            "character" => "characters",
            "world" | "term" => "worldbuilding",
            "note" | "reference" => "references",
            "timeline" => "timeline",
            _ => "manuscript",
        };
        let path = format!("{folder}/{nid}.md");
        let node = json!({"id":nid,"parent":parent,"kind":kind,"title":title,"path":path,"status":"draft","memo":"","order":self.structure(&pid)?["nodes"].as_array().unwrap().iter().filter(|n|n["parent"]==parent).filter_map(|n|n["order"].as_f64()).fold(0.0,f64::max)+1000.0});
        let r = self.project(&pid)?;
        atomic(
            &safe(&r, &path)?,
            p["content"].as_str().unwrap_or("").as_bytes(),
        )?;
        let mut s = self.structure(&pid)?;
        s["nodes"].as_array_mut().unwrap().push(node.clone());
        self.persist_structure(&pid, &s)?;
        Ok(node)
    }
    pub fn reorder_nodes(&self, p: &Value) -> Result<Value> {
        let pid = text(p, "project_id")?;
        let parent = text(p, "parent")?;
        let mut structure = self.structure(&pid)?;
        if p["revision"] != structure["_revision"] {
            return Err(error("CONFLICT", "作品のシーン順が更新されています"));
        }
        let ids = p["node_ids"].as_array().ok_or("SCHEMA: node_ids")?;
        let expected: std::collections::HashSet<&str> = structure["nodes"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|n| n["parent"] == parent)
            .filter_map(|n| n["id"].as_str())
            .collect();
        let actual: std::collections::HashSet<&str> =
            ids.iter().filter_map(Value::as_str).collect();
        if ids.len() != actual.len() || actual != expected {
            return Err(error(
                "SCHEMA",
                "同じ章の文書を重複なくすべて指定してください",
            ));
        }
        // A single CAS-protected structure write avoids half-completed swaps.
        let positions: std::collections::HashMap<String, usize> = ids
            .iter()
            .enumerate()
            .map(|(i, id)| (id.as_str().unwrap().to_owned(), i))
            .collect();
        for node in structure["nodes"].as_array_mut().unwrap() {
            if let Some(i) = positions.get(node["id"].as_str().unwrap()) {
                node["order"] = json!((i + 1) * 1000);
            }
        }
        self.persist_structure(&pid, &structure)?;
        self.structure(&pid)
    }
    pub fn update_node(&self, p: &Value) -> Result<Value> {
        let pid = text(p, "project_id")?;
        let nid = text(p, "node_id")?;
        let mut s = self.structure(&pid)?;
        let before = self.node(&pid, &nid)?;
        if let Some(parent) = p["parent"].as_str() {
            if parent == nid {
                return Err(error("SCHEMA", "循環する階層です"));
            }
            let mut ancestor = parent.to_string();
            while !ancestor.is_empty() {
                let n = self.node(&pid, &ancestor)?;
                if n["id"] == nid {
                    return Err(error("SCHEMA", "循環する階層です"));
                }
                if !["chapter", "part"].contains(&n["kind"].as_str().unwrap_or("")) {
                    return Err(error("SCHEMA", "親は部か章です"));
                }
                ancestor = n["parent"].as_str().unwrap_or("").to_string();
            }
        }
        let node = s["nodes"]
            .as_array_mut()
            .unwrap()
            .iter_mut()
            .find(|n| n["id"] == nid)
            .unwrap();
        for key in ["title", "parent", "status", "memo", "order"] {
            if !p[key].is_null() {
                if key == "order" {
                    if !p[key].is_number() {
                        return Err(error("SCHEMA", "orderは数値です"));
                    }
                } else if !p[key].is_string() {
                    return Err(error("SCHEMA", "metadataは文字列です"));
                }
                node[key] = p[key].clone();
            }
        }
        let new = node.clone();
        self.persist_structure(&pid, &s)?;
        Ok(json!({"before":before,"node":new}))
    }
    pub fn delete_node(&self, p: &Value) -> Result<Value> {
        let pid = text(p, "project_id")?;
        let nid = text(p, "node_id")?;
        self.node(&pid, &nid)?;
        let mut s = self.structure(&pid)?;
        let ids = removal_ids(s["nodes"].as_array().unwrap(), &nid);
        let removed: HashSet<&str> = ids.iter().map(String::as_str).collect();
        s["nodes"]
            .as_array_mut()
            .unwrap()
            .retain(|n| !removed.contains(n["id"].as_str().unwrap_or("")));
        self.persist_structure(&pid, &s)?;
        Ok(json!({"removed":ids,"files_retained":true}))
    }
    pub fn read(&self, p: &Value) -> Result<Value> {
        let pid = text(p, "project_id")?;
        let n = self.node(&pid, &text(p, "node_id")?)?;
        let mut doc = read_document(&self.project(&pid)?, n["path"].as_str().unwrap())?;
        doc["node"] = n;
        Ok(doc)
    }
    pub fn write(&self, p: &Value) -> Result<Value> {
        let pid = text(p, "project_id")?;
        let nid = text(p, "node_id")?;
        let content = text(p, "content")?;
        if content.len() > 20_000_000 {
            return Err(error("LIMIT", "文書が大きすぎます"));
        }
        let r = self.project(&pid)?;
        let n = self.node(&pid, &nid)?;
        let path = safe(&r, n["path"].as_str().ok_or("SCHEMA: path")?)?;
        let old = fs::read_to_string(&path).map_err(|e| e.to_string())?;
        let (operation_id, replay) = crate::writing_progress::prepare(self, p, &old, &content)?;
        if let Some(saved) = replay {
            return Ok(saved);
        }
        if hash(old.as_bytes()) != text(p, "revision")? {
            return Err(error(
                "CONFLICT",
                "外部で変更されています。再読込または別文書へ保存してください",
            ));
        }
        snapshot(&r, &nid, &old)?;
        atomic(&path, content.as_bytes())?;
        let history_warning = snapshot(&r, &nid, &content).err();
        crate::writing_progress::recover(self, &pid)?;
        Ok(
            json!({"revision":hash(content.as_bytes()),"saved_at":timestamp(),"operation_id":operation_id,"history_warning":history_warning}),
        )
    }
    pub fn search(&self, p: &Value) -> Result<Value> {
        let q = text(p, "query")?;
        if q.is_empty() {
            return Ok(json!([]));
        }
        let case = p["case_sensitive"].as_bool().unwrap_or(false);
        let needle = if case { q.clone() } else { q.to_lowercase() };
        let ids = if let Some(pid) = p["project_id"].as_str() {
            vec![pid.to_string()]
        } else {
            self.list()?
                .as_array()
                .unwrap()
                .iter()
                .map(|v| v["id"].as_str().unwrap().to_string())
                .collect()
        };
        let mut hits = vec![];
        for pid in ids {
            let r = self.project(&pid)?;
            for n in self.structure(&pid)?["nodes"].as_array().unwrap() {
                let c = fs::read_to_string(safe(&r, n["path"].as_str().unwrap())?)
                    .map_err(|e| e.to_string())?;
                hits.extend(search_hits(&pid, n, &c, &needle, case, 1000 - hits.len()));
                if hits.len() >= 1000 {
                    return Ok(json!(hits));
                }
            }
        }
        Ok(json!(hits))
    }
    pub fn ordered(&self, pid: &str) -> Result<Vec<Value>> {
        let s = self.structure(pid)?;
        let all = s["nodes"].as_array().unwrap();
        Ok(ordered_nodes(all))
    }
}

fn child_index(all: &[Value]) -> HashMap<&str, Vec<&Value>> {
    let mut children: HashMap<&str, Vec<&Value>> = HashMap::new();
    for node in all {
        children
            .entry(node["parent"].as_str().unwrap())
            .or_default()
            .push(node);
    }
    children
}

pub(crate) fn ordered_nodes(all: &[Value]) -> Vec<Value> {
    let mut children = child_index(all);
    for siblings in children.values_mut() {
        siblings.sort_by(|a, b| {
            a["order"]
                .as_f64()
                .unwrap_or(0.)
                .total_cmp(&b["order"].as_f64().unwrap_or(0.))
        });
    }
    let mut out = Vec::with_capacity(all.len());
    let mut pending: Vec<&Value> = children
        .get("")
        .into_iter()
        .flatten()
        .rev()
        .copied()
        .collect();
    while let Some(node) = pending.pop() {
        out.push(node.clone());
        if let Some(siblings) = children.get(node["id"].as_str().unwrap()) {
            pending.extend(siblings.iter().rev().copied());
        }
    }
    out
}

// The API returns breadth/depth order, with original input order at each depth.
fn removal_ids(all: &[Value], root: &str) -> Vec<String> {
    let children = child_index(all);
    let mut depths = HashMap::from([(root, 0usize)]);
    let mut queue = VecDeque::from([root]);
    let mut max_depth = 0;
    while let Some(parent) = queue.pop_front() {
        let depth = depths[parent] + 1;
        for node in children.get(parent).into_iter().flatten() {
            let id = node["id"].as_str().unwrap();
            if let std::collections::hash_map::Entry::Vacant(entry) = depths.entry(id) {
                entry.insert(depth);
                max_depth = max_depth.max(depth);
                queue.push_back(id);
            }
        }
    }
    let mut buckets = vec![Vec::new(); max_depth + 1];
    for node in all {
        let id = node["id"].as_str().unwrap();
        if let Some(&depth) = depths.get(id) {
            if depth != 0 {
                buckets[depth].push(id.to_string());
            }
        }
    }
    let mut ids = vec![root.to_string()];
    ids.extend(buckets.into_iter().flatten());
    ids
}
struct UuidCheck;
impl UuidCheck {
    fn check(s: &str) -> Result<()> {
        uuid::Uuid::parse_str(s).map_err(|_| error("SCHEMA", "無効なID"))?;
        Ok(())
    }
}

pub fn validate_structure(s: &Value) -> Result<()> {
    if s["schema_version"] != 1 {
        return Err(error("VERSION", "未対応の構造バージョン"));
    }
    let nodes = s["nodes"]
        .as_array()
        .ok_or_else(|| error("SCHEMA", "nodesは配列です"))?;
    let mut ids = std::collections::HashSet::new();
    let mut paths = std::collections::HashSet::new();
    for n in nodes {
        let nid = text(n, "id")?;
        UuidCheck::check(&nid)?;
        if !ids.insert(nid) {
            return Err(error("SCHEMA", "重複するID"));
        }
        for key in ["title", "parent", "path", "kind", "status", "memo"] {
            text(n, key)?;
        }
        if !paths.insert(text(n, "path")?) {
            return Err(error("SCHEMA", "文書パスの重複"));
        }
        if n["order"].as_f64().is_none() {
            return Err(error("SCHEMA", "orderは有限の数値です"));
        }
    }
    let by_id: HashMap<&str, &Value> = nodes
        .iter()
        .map(|n| (n["id"].as_str().unwrap(), n))
        .collect();
    let mut state = HashMap::new();
    for n in nodes {
        let mut current = n["id"].as_str().unwrap();
        let mut trail = Vec::new();
        while !current.is_empty() {
            match state.get(current) {
                Some(2) => break,
                Some(1) => {
                    return Err(error("SCHEMA", "循環する階層"));
                }
                _ => {}
            }
            let ancestor = by_id
                .get(current)
                .ok_or_else(|| error("SCHEMA", "親が存在しません"))?;
            state.insert(current, 1);
            trail.push(current);
            current = ancestor["parent"].as_str().unwrap();
        }
        for id in trail {
            state.insert(id, 2);
        }
    }
    Ok(())
}

// Both UI and grant-scoped AI search return Unicode codepoint locations.
pub fn search_hits(
    pid: &str,
    node: &Value,
    content: &str,
    needle: &str,
    case: bool,
    limit: usize,
) -> Vec<Value> {
    let mut hits = vec![];
    if limit == 0 {
        return hits;
    }
    let mut line_start = 0usize;
    for (i, raw_line) in content.split_inclusive('\n').enumerate() {
        let line = raw_line.trim_end_matches(['\r', '\n']);
        let hay = if case {
            line.to_string()
        } else {
            line.to_lowercase()
        };
        if let Some(col) = hay.find(needle) {
            let mut byte_offset = 0usize;
            let mut column = 0usize;
            for ch in line.chars() {
                if byte_offset >= col {
                    break;
                }
                byte_offset += if case {
                    ch.len_utf8()
                } else {
                    ch.to_lowercase().map(char::len_utf8).sum()
                };
                column += 1;
            }
            let start = line_start + column;
            hits.push(json!({"project_id":pid,"node_id":node["id"],"title":node["title"],"line":i+1,"column":column+1,
                "start":start,"context_start":start.saturating_sub(100),
                "preview":line.chars().skip(column.saturating_sub(80)).take(250).collect::<String>()}));
            if hits.len() >= limit {
                break;
            }
        }
        line_start += raw_line.chars().count();
    }
    hits
}

#[cfg(test)]
mod algorithm_tests {
    use super::*;
    fn node(i: usize, parent: String) -> Value {
        json!({"id":uuid::Uuid::from_u128(i as u128+1).to_string(),"title":"日本語","parent":parent,"path":format!("manuscript/{i}.md"),"kind":"scene","status":"draft","memo":"","order":(i%2) as f64})
    }
    fn legacy_order(all: &[Value]) -> Vec<Value> {
        fn visit(all: &[Value], parent: &str, out: &mut Vec<Value>) {
            let mut children: Vec<_> = all.iter().filter(|n| n["parent"] == parent).collect();
            children.sort_by(|a, b| {
                a["order"]
                    .as_f64()
                    .unwrap_or(0.)
                    .total_cmp(&b["order"].as_f64().unwrap_or(0.))
            });
            for n in children {
                out.push(n.clone());
                visit(all, n["id"].as_str().unwrap(), out);
            }
        }
        let mut out = vec![];
        visit(all, "", &mut out);
        out
    }
    fn legacy_removed(all: &[Value], root: &str) -> Vec<String> {
        let mut ids = vec![root.to_string()];
        loop {
            let more: Vec<_> = all
                .iter()
                .filter(|n| {
                    ids.contains(&n["parent"].as_str().unwrap().to_string())
                        && !ids.contains(&n["id"].as_str().unwrap().to_string())
                })
                .map(|n| n["id"].as_str().unwrap().to_string())
                .collect();
            if more.is_empty() {
                break;
            }
            ids.extend(more);
        }
        ids
    }
    fn legacy_validate_structure(s: &Value) -> Result<()> {
        if s["schema_version"] != 1 {
            return Err(error("VERSION", "未対応の構造バージョン"));
        }
        let nodes = s["nodes"]
            .as_array()
            .ok_or_else(|| error("SCHEMA", "nodesは配列です"))?;
        let mut ids = std::collections::HashSet::new();
        let mut paths = std::collections::HashSet::new();
        for n in nodes {
            let nid = text(n, "id")?;
            UuidCheck::check(&nid)?;
            if !ids.insert(nid) {
                return Err(error("SCHEMA", "重複するID"));
            }
            for key in ["title", "parent", "path", "kind", "status", "memo"] {
                text(n, key)?;
            }
            if !paths.insert(text(n, "path")?) {
                return Err(error("SCHEMA", "文書パスの重複"));
            }
            if n["order"].as_f64().is_none() {
                return Err(error("SCHEMA", "orderは有限の数値です"));
            }
        }
        for n in nodes {
            let mut parent = n["parent"].as_str().unwrap();
            let mut seen = std::collections::HashSet::new();
            seen.insert(n["id"].as_str().unwrap());
            while !parent.is_empty() {
                if !seen.insert(parent) {
                    return Err(error("SCHEMA", "循環する階層"));
                }
                let ancestor = nodes
                    .iter()
                    .find(|a| a["id"] == parent)
                    .ok_or_else(|| error("SCHEMA", "親が存在しません"))?;
                parent = ancestor["parent"].as_str().unwrap();
            }
        }
        Ok(())
    }
    #[test]
    fn exhaustive_hierarchies_keep_errors_stable_order_and_removal_order() {
        for n in 0usize..=5 {
            for mut code in 0..(n + 2).pow(n as u32) {
                let mut nodes = vec![];
                for i in 0..n {
                    let choice = code % (n + 2);
                    code /= n + 2;
                    let parent = if choice == n {
                        String::new()
                    } else {
                        uuid::Uuid::from_u128(choice as u128 + 1).to_string()
                    };
                    nodes.push(node(i, parent));
                }
                for reverse in [false, true] {
                    if reverse {
                        nodes.reverse();
                    }
                    let structure = json!({"schema_version":1,"nodes":nodes});
                    let expected = legacy_validate_structure(&structure);
                    assert_eq!(validate_structure(&structure), expected);
                    if expected.is_ok() {
                        assert_eq!(ordered_nodes(&nodes), legacy_order(&nodes));
                        for root in &nodes {
                            assert_eq!(
                                removal_ids(&nodes, root["id"].as_str().unwrap()),
                                legacy_removed(&nodes, root["id"].as_str().unwrap())
                            );
                        }
                    }
                }
            }
        }
    }
    #[test]
    fn field_errors_precede_hierarchy_errors_and_deep_chains_do_not_recurse() {
        let mut nodes: Vec<_> = (0..2000)
            .map(|i| {
                node(
                    i,
                    if i == 0 {
                        String::new()
                    } else {
                        uuid::Uuid::from_u128(i as u128).to_string()
                    },
                )
            })
            .collect();
        let valid = json!({"schema_version":1,"nodes":nodes});
        validate_structure(&valid).unwrap();
        assert_eq!(ordered_nodes(&nodes).len(), 2000);
        for mutation in [json!(null), json!("bad"), json!(true)] {
            nodes[0]["order"] = mutation;
            nodes[1]["parent"] = json!("missing");
            let bad = json!({"schema_version":1,"nodes":nodes});
            assert_eq!(validate_structure(&bad), legacy_validate_structure(&bad));
        }
    }
}
