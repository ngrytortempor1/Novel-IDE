//! Short-lived bounded snapshots shared by the two author inspection tools.
use crate::{model::Workspace, research, storage::*, writing_store as store};
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashMap};

pub struct Snapshot {
    pub nodes: Vec<Value>,
    pub docs: BTreeMap<String, Value>,
    pub research: Value,
    pub revision: String,
    node_indices: HashMap<String, usize>,
}
impl Snapshot {
    pub fn load(ws: &Workspace, pid: &str) -> Result<Self> {
        let structure = ws.structure(pid)?;
        let nodes =
            crate::model::ordered_nodes(structure["nodes"].as_array().ok_or("SCHEMA: nodes")?);
        if nodes.len() > 512 {
            return Err(error(
                "LIMIT",
                "この版の点検上限（作品内512文書）を超えています",
            ));
        }
        let root = ws.project(pid)?;
        let mut docs = BTreeMap::new();
        let mut revisions = BTreeMap::new();
        let mut used = 0;
        for node in &nodes {
            let bytes = store::bounded_bytes(
                &safe(&root, node["path"].as_str().ok_or("SCHEMA: path")?)?,
                2 * 1024 * 1024,
            )?;
            used += bytes.len();
            if used > 32 * 1024 * 1024 {
                return Err(error("LIMIT", "点検対象の合計は32MiBまでです"));
            }
            let revision = hash(&bytes);
            let content =
                String::from_utf8(bytes).map_err(|_| error("SCHEMA", "文書はUTF-8です"))?;
            let id = node["id"].as_str().ok_or("SCHEMA: id")?.to_string();
            revisions.insert(id.clone(), revision.clone());
            docs.insert(id, json!({"revision":revision,"content":content}));
        }
        let research = research::get(ws, pid)?;
        // External editors can write while Core is reading the bounded set.
        // Do not publish a token for a mixture of two different workspaces.
        if ws.structure(pid)?["_revision"] != structure["_revision"]
            || research::get(ws, pid)?["_revision"] != research["_revision"]
        {
            return Err(error(
                "STALE",
                "点検中に構成または資料が変わりました。再点検してください",
            ));
        }
        for node in &nodes {
            let nid = node["id"].as_str().ok_or("SCHEMA: id")?;
            if document_revision(&root, node["path"].as_str().ok_or("SCHEMA: path")?)?
                != revisions[nid]
            {
                return Err(error(
                    "STALE",
                    "点検中に本文が変わりました。保存して再点検してください",
                ));
            }
        }
        let revision = hash(
            &serde_json::to_vec(&json!([
                structure["_revision"],
                research["_revision"],
                revisions
            ]))
            .map_err(|e| e.to_string())?,
        );
        let node_indices = nodes
            .iter()
            .enumerate()
            .map(|(i, n)| (n["id"].as_str().unwrap().to_owned(), i))
            .collect();
        Ok(Self {
            nodes,
            docs,
            research,
            revision,
            node_indices,
        })
    }
    pub fn node(&self, id: &str) -> Result<&Value> {
        self.node_indices
            .get(id)
            .map(|i| &self.nodes[*i])
            .ok_or_else(|| error("NOT_FOUND", "点検対象の文書がありません"))
    }
    pub fn doc(&self, id: &str) -> Result<&Value> {
        self.docs
            .get(id)
            .ok_or_else(|| error("NOT_FOUND", "出典文書がありません"))
    }
    pub fn scenes(&self) -> Vec<String> {
        self.nodes
            .iter()
            .filter(|n| n["kind"] == "scene")
            .map(|n| n["id"].as_str().unwrap().to_string())
            .collect()
    }
}
