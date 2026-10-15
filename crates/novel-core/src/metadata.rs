use crate::{model::Workspace, storage::*, writing_store as store};
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashMap, HashSet};
pub fn get(ws: &Workspace, p: &Value) -> Result<Value> {
    store::read(
        ws,
        &text(p, "project_id")?,
        "metadata",
        json!({"schema_version":1,"fields":[],"values":{},"collections":[]}),
    )
}
fn validate_value(field: &Value, v: &Value) -> Result<()> {
    if v.is_null() {
        return Ok(());
    }
    let valid = match field["type"].as_str() {
        Some("text") => v.as_str().is_some_and(|s| s.len() <= 4096),
        Some("checkbox") => v.is_boolean(),
        Some("number") => v.as_f64().is_some_and(f64::is_finite),
        Some("date") => v.as_str().is_some_and(|s| {
            s.len() == 10
                && chrono::NaiveDate::parse_from_str(s, "%Y-%m-%d")
                    .is_ok_and(|date| date.format("%Y-%m-%d").to_string() == s)
        }),
        Some("list") => v.as_str().is_some_and(|s| {
            field["options"]
                .as_array()
                .is_some_and(|a| a.iter().any(|v| v.as_str() == Some(s)))
        }),
        _ => false,
    };
    if !valid {
        return Err(error("SCHEMA", "項目の種類と値が一致しません"));
    }
    Ok(())
}
pub fn schema_set(ws: &Workspace, p: &Value) -> Result<Value> {
    let mut state = get(ws, p)?;
    let fields = p["fields"].as_array().ok_or("SCHEMA: fields")?;
    if fields.len() > 64 {
        return Err(error("LIMIT", "項目は64件までです"));
    }
    let mut ids = HashSet::new();
    for f in fields {
        store::fields(f, &["id", "name", "type", "options"])?;
        let fid = store::string(f, "id", 36)?;
        store::uuid(fid)?;
        if !ids.insert(fid) {
            return Err(error("SCHEMA", "項目IDの重複"));
        }
        store::string(f, "name", 256)?;
        if !matches!(
            f["type"].as_str(),
            Some("text" | "checkbox" | "number" | "date" | "list")
        ) {
            return Err(error("SCHEMA", "項目の種類"));
        }
        if f["type"] == "list" {
            let a = f["options"].as_array().ok_or("SCHEMA: options")?;
            if a.len() > 128 || a.iter().any(|v| v.as_str().is_none_or(|s| s.len() > 256)) {
                return Err(error("SCHEMA", "選択肢"));
            }
        }
    }
    // Schema edits must explicitly keep existing values compatible; never discard them.
    for values in state["data"]["values"]
        .as_object()
        .ok_or("SCHEMA: values")?
        .values()
    {
        for (fid, v) in values.as_object().ok_or("SCHEMA: values")? {
            let f = fields
                .iter()
                .find(|f| f["id"].as_str() == Some(fid))
                .ok_or("CONFLICT: 使用中の項目は削除できません")?;
            validate_value(f, v)?;
        }
    }
    state["data"]["fields"] = json!(fields);
    store::write(ws, p, "metadata", &state["data"])
}
pub fn update(ws: &Workspace, p: &Value) -> Result<Value> {
    let data = prepare_update(ws, p)?;
    store::write(ws, p, "metadata", &data)
}
pub(crate) fn prepare_update(ws: &Workspace, p: &Value) -> Result<Value> {
    let pid = text(p, "project_id")?;
    let nid = text(p, "node_id")?;
    ws.node(&pid, &nid)?;
    let mut state = get(ws, p)?;
    if p.get("revision").is_some() && p["revision"] != state["revision"] {
        return Err(error("CONFLICT", "文書の項目が更新されています"));
    }
    let values = p["values"].as_object().ok_or("SCHEMA: values")?;
    for (fid, v) in values {
        let f = state["data"]["fields"]
            .as_array()
            .ok_or("SCHEMA: fields")?
            .iter()
            .find(|f| f["id"].as_str() == Some(fid))
            .ok_or("SCHEMA: field")?;
        validate_value(f, v)?;
    }
    state["data"]["values"][&nid] = json!(values);
    Ok(state["data"].clone())
}
fn predicate(v: &Value, fields: &[Value], depth: usize, count: &mut usize) -> Result<()> {
    *count += 1;
    if depth > 8 || *count > 128 {
        return Err(error("LIMIT", "絞り込み条件が複雑すぎます"));
    }
    match v["op"].as_str() {
        Some("and" | "or") => {
            store::fields(v, &["op", "args"])?;
            let args = v["args"].as_array().ok_or("SCHEMA: args")?;
            if args.is_empty() {
                return Err(error("SCHEMA", "条件が空です"));
            }
            for a in args {
                predicate(a, fields, depth + 1, count)?;
            }
        }
        Some("not") => {
            store::fields(v, &["op", "arg"])?;
            predicate(&v["arg"], fields, depth + 1, count)?;
        }
        Some("eq" | "in" | "range" | "exists") => {
            store::fields(v, &["op", "field", "value", "values", "min", "max"])?;
            let field = fields
                .iter()
                .find(|f| f["id"] == v["field"])
                .ok_or("SCHEMA: field")?;
            match v["op"].as_str().unwrap() {
                "eq" => validate_value(field, &v["value"])?,
                "in" => {
                    let a = v["values"].as_array().ok_or("SCHEMA: values")?;
                    if a.len() > 128 {
                        return Err(error("LIMIT", "候補値の上限"));
                    }
                    for x in a {
                        validate_value(field, x)?;
                    }
                }
                "range" => {
                    if !matches!(field["type"].as_str(), Some("number" | "date")) {
                        return Err(error("SCHEMA", "範囲は数値または日付です"));
                    }
                    validate_value(field, &v["min"])?;
                    validate_value(field, &v["max"])?;
                }
                _ => {}
            }
        }
        _ => return Err(error("SCHEMA", "条件の演算子が不正です")),
    }
    Ok(())
}
pub fn save_collection(ws: &Workspace, p: &Value) -> Result<Value> {
    let mut s = get(ws, p)?;
    let c = &p["collection"];
    store::fields(c, &["id", "name", "predicate"])?;
    store::uuid(store::string(c, "id", 36)?)?;
    store::string(c, "name", 256)?;
    predicate(
        &c["predicate"],
        s["data"]["fields"].as_array().ok_or("SCHEMA: fields")?,
        0,
        &mut 0,
    )?;
    let a = s["data"]["collections"]
        .as_array_mut()
        .ok_or("SCHEMA: collections")?;
    if let Some(old) = a.iter_mut().find(|v| v["id"] == c["id"]) {
        *old = c.clone();
    } else {
        if a.len() >= 256 {
            return Err(error("LIMIT", "保存した絞り込みは256件までです"));
        }
        a.push(c.clone());
    }
    store::write(ws, p, "metadata", &s["data"])
}
pub fn delete_collection(ws: &Workspace, p: &Value) -> Result<Value> {
    let mut s = get(ws, p)?;
    s["data"]["collections"]
        .as_array_mut()
        .ok_or("SCHEMA: collections")?
        .retain(|v| v["id"] != p["collection_id"]);
    store::write(ws, p, "metadata", &s["data"])
}
type Index = HashMap<String, HashMap<String, HashSet<String>>>;
fn key(v: &Value) -> String {
    if v.is_number() {
        let n = v.as_f64().unwrap();
        if n == 0.0 {
            "0".to_owned()
        } else {
            n.to_string()
        }
    } else {
        v.to_string()
    }
}
fn compare(a: &Value, b: &Value) -> Option<std::cmp::Ordering> {
    match (a.as_f64(), b.as_f64()) {
        (Some(a), Some(b)) => a.partial_cmp(&b),
        _ => Some(a.as_str()?.cmp(b.as_str()?)),
    }
}
fn evaluate(p: &Value, index: &Index, universe: &HashSet<String>) -> HashSet<String> {
    match p["op"].as_str().unwrap() {
        "and" => {
            let mut sets: Vec<_> = p["args"]
                .as_array()
                .unwrap()
                .iter()
                .map(|a| evaluate(a, index, universe))
                .collect();
            sets.sort_by_key(HashSet::len);
            let mut out = sets.remove(0);
            for s in sets {
                out.retain(|id| s.contains(id));
            }
            out
        }
        "or" => p["args"]
            .as_array()
            .unwrap()
            .iter()
            .flat_map(|a| evaluate(a, index, universe))
            .collect(),
        "not" => {
            let excluded = evaluate(&p["arg"], index, universe);
            universe.difference(&excluded).cloned().collect()
        }
        op => {
            let field = p["field"].as_str().unwrap();
            let Some(entries) = index.get(field) else {
                return HashSet::new();
            };
            match op {
                "eq" => entries.get(&key(&p["value"])).cloned().unwrap_or_default(),
                "in" => p["values"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .flat_map(|v| entries.get(&key(v)).into_iter().flatten().cloned())
                    .collect(),
                "exists" => entries.values().flatten().cloned().collect(),
                "range" => entries
                    .iter()
                    .filter_map(|(k, ids)| {
                        let v: Value = serde_json::from_str(k).ok()?;
                        let min = p["min"].is_null()
                            || compare(&v, &p["min"]).is_some_and(|o| !o.is_lt());
                        let max = p["max"].is_null()
                            || compare(&v, &p["max"]).is_some_and(|o| !o.is_gt());
                        if min && max {
                            Some(ids)
                        } else {
                            None
                        }
                    })
                    .flatten()
                    .cloned()
                    .collect(),
                _ => HashSet::new(),
            }
        }
    }
}
#[derive(Clone, Debug)]
enum RangeKey {
    Number(f64),
    Date(String),
}
impl PartialEq for RangeKey {
    fn eq(&self, other: &Self) -> bool {
        self.cmp(other) == std::cmp::Ordering::Equal
    }
}
impl Eq for RangeKey {}
impl PartialOrd for RangeKey {
    fn partial_cmp(&self, other: &Self) -> Option<std::cmp::Ordering> {
        Some(self.cmp(other))
    }
}
impl Ord for RangeKey {
    fn cmp(&self, other: &Self) -> std::cmp::Ordering {
        match (self, other) {
            (Self::Number(a), Self::Number(b)) => a.total_cmp(b),
            (Self::Date(a), Self::Date(b)) => a.cmp(b),
            (Self::Number(_), _) => std::cmp::Ordering::Less,
            _ => std::cmp::Ordering::Greater,
        }
    }
}
fn range_key(v: &Value) -> Option<RangeKey> {
    if let Some(n) = v.as_f64() {
        Some(RangeKey::Number(if n == 0.0 { 0.0 } else { n }))
    } else {
        v.as_str().map(|s| RangeKey::Date(s.to_owned()))
    }
}
#[derive(Default)]
pub struct MetadataIndex {
    project: String,
    revision: String,
    schema: String,
    values: HashMap<String, Value>,
    universe: HashSet<String>,
    index: Index,
    ranges: HashMap<String, BTreeMap<RangeKey, HashSet<String>>>,
    changed_rows: usize,
}
impl MetadataIndex {
    fn observe(&mut self, pid: &str, state: &Value, universe: &HashSet<String>) -> Result<()> {
        let schema =
            hash(&serde_json::to_vec(&state["data"]["fields"]).map_err(|e| e.to_string())?);
        let revision = state["revision"]
            .as_str()
            .ok_or("SCHEMA: metadata revision")?;
        if self.project == pid && self.revision == revision && self.universe == *universe {
            return Ok(());
        }
        if self.project != pid || self.schema != schema || self.universe != *universe {
            *self = Self {
                project: pid.to_owned(),
                schema,
                universe: universe.clone(),
                ..Self::default()
            };
        }
        let fields = state["data"]["fields"].as_array().ok_or("SCHEMA: fields")?;
        let incoming = state["data"]["values"]
            .as_object()
            .ok_or("SCHEMA: values")?;
        // Validate all replacements before removing any cached row.
        for (id, values) in incoming {
            if !universe.contains(id) {
                continue;
            }
            for (fid, v) in values.as_object().ok_or("SCHEMA: values")? {
                let field = fields
                    .iter()
                    .find(|f| f["id"].as_str() == Some(fid))
                    .ok_or("SCHEMA: field")?;
                validate_value(field, v)?;
            }
        }
        let mut changed: HashSet<String> = self
            .values
            .keys()
            .filter(|id| !incoming.contains_key(*id) || !universe.contains(*id))
            .cloned()
            .collect();
        for (id, values) in incoming {
            if universe.contains(id) && self.values.get(id) != Some(values) {
                changed.insert(id.clone());
            }
        }
        for id in changed {
            if let Some(old) = self.values.remove(&id) {
                for (fid, v) in old.as_object().ok_or("SCHEMA: values")? {
                    if let Some(keys) = self.index.get_mut(fid) {
                        let k = key(v);
                        if let Some(ids) = keys.get_mut(&k) {
                            ids.remove(&id);
                            if ids.is_empty() {
                                keys.remove(&k);
                            }
                        }
                    }
                    if let Some(ranges) = self.ranges.get_mut(fid) {
                        if let Some(k) = range_key(v) {
                            if let Some(ids) = ranges.get_mut(&k) {
                                ids.remove(&id);
                                if ids.is_empty() {
                                    ranges.remove(&k);
                                }
                            }
                        }
                    }
                }
            }
            if let Some(values) = incoming.get(&id).filter(|_| universe.contains(&id)) {
                for (fid, v) in values.as_object().unwrap() {
                    let field = fields
                        .iter()
                        .find(|f| f["id"].as_str() == Some(fid))
                        .unwrap();
                    if v.is_null() {
                        continue;
                    }
                    self.index
                        .entry(fid.clone())
                        .or_default()
                        .entry(key(v))
                        .or_default()
                        .insert(id.clone());
                    if matches!(field["type"].as_str(), Some("number" | "date")) {
                        if let Some(key) = range_key(v) {
                            self.ranges
                                .entry(fid.clone())
                                .or_default()
                                .entry(key)
                                .or_default()
                                .insert(id.clone());
                        }
                    }
                }
                self.values.insert(id, values.clone());
            }
            self.changed_rows += 1;
        }
        self.revision = revision.to_owned();
        Ok(())
    }
    fn eval(&self, p: &Value, universe: &HashSet<String>) -> HashSet<String> {
        match p["op"].as_str().unwrap() {
            "range" => {
                let Some(index) = self.ranges.get(p["field"].as_str().unwrap()) else {
                    return HashSet::new();
                };
                let min = range_key(&p["min"]);
                let max = range_key(&p["max"]);
                if min.as_ref().zip(max.as_ref()).is_some_and(|(a, b)| a > b) {
                    return HashSet::new();
                }
                let low = min
                    .as_ref()
                    .map(std::ops::Bound::Included)
                    .unwrap_or(std::ops::Bound::Unbounded);
                let high = max
                    .as_ref()
                    .map(std::ops::Bound::Included)
                    .unwrap_or(std::ops::Bound::Unbounded);
                index
                    .range((low, high))
                    .flat_map(|(_, ids)| ids.iter().cloned())
                    .collect()
            }
            "and" => {
                let mut sets: Vec<_> = p["args"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .map(|a| self.eval(a, universe))
                    .collect();
                sets.sort_by_key(HashSet::len);
                let mut out = sets.remove(0);
                for set in sets {
                    out.retain(|id| set.contains(id));
                }
                out
            }
            "or" => p["args"]
                .as_array()
                .unwrap()
                .iter()
                .flat_map(|a| self.eval(a, universe))
                .collect(),
            "not" => {
                let excluded = self.eval(&p["arg"], universe);
                universe.difference(&excluded).cloned().collect()
            }
            "eq" if p["value"].is_null() => {
                let present = evaluate(
                    &json!({"op":"exists","field":p["field"]}),
                    &self.index,
                    universe,
                );
                universe.difference(&present).cloned().collect()
            }
            _ => evaluate(p, &self.index, universe),
        }
    }
    pub fn query(&mut self, ws: &Workspace, p: &Value) -> Result<Value> {
        query(ws, p, self)
    }
    pub fn clear(&mut self) -> usize {
        let count = self.values.len();
        *self = Self::default();
        count
    }
    pub fn stats(&self) -> Value {
        json!({"indexed_documents":self.values.len(),"changed_rows":self.changed_rows,"fields":self.index.len()})
    }
}
fn query(ws: &Workspace, p: &Value, cache: &mut MetadataIndex) -> Result<Value> {
    let pid = text(p, "project_id")?;
    let s = get(ws, p)?;
    let cond = if p["predicate"].is_object() {
        p["predicate"].clone()
    } else {
        s["data"]["collections"]
            .as_array()
            .ok_or("SCHEMA: collections")?
            .iter()
            .find(|c| c["id"] == p["collection_id"])
            .ok_or("NOT_FOUND: collection")?["predicate"]
            .clone()
    };
    predicate(
        &cond,
        s["data"]["fields"].as_array().ok_or("SCHEMA: fields")?,
        0,
        &mut 0,
    )?;
    let structure = ws.structure(&pid)?;
    let nodes = crate::model::ordered_nodes(structure["nodes"].as_array().ok_or("SCHEMA: nodes")?);
    let universe: HashSet<String> = nodes
        .iter()
        .map(|n| n["id"].as_str().unwrap().to_owned())
        .collect();
    cache.observe(&pid, &s, &universe)?;
    let matched = cache.eval(&cond, &universe);
    Ok(
        json!({"node_ids":nodes.iter().filter(|n|matched.contains(n["id"].as_str().unwrap())).map(|n|n["id"].clone()).collect::<Vec<_>>(),"revision":s["revision"]}),
    )
}
