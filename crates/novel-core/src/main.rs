mod ai;
mod annotations;
mod artifact_retention;
mod backup;
mod bridge;
mod change_impact;
#[cfg(target_os = "linux")]
mod converter_supervisor;
mod export;
mod extension_projection;
mod extension_proposals;
mod git;
mod japanese;
mod library;
mod library_intake;
mod limits;
mod manuscript;
mod memory;
mod memory_resume;
mod metadata;
mod milestone_context;
mod milestones;
mod model;
mod node_deletion;
mod novel_context;
mod origins;
mod processes;
mod proposal_store;
mod recovery;
mod references;
mod research;
mod research_resume;
mod revision_workbench;
mod scene_transform;
mod series;
mod sessions;
mod settings;
mod snippets;
mod source_clips;
mod speech_confirmation;
mod speech_courses;
mod speech_dictionary;
mod storage;
mod story_knowledge;
mod story_workspace;
mod task_artifacts;
mod task_sources;
mod timeline;
mod today_desk;
mod world_branch;
mod writing_memory;
mod writing_progress;
mod writing_store;
mod writing_tasks;
use export::Jobs;
use model::Workspace;
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    fs,
    io::{self, Write},
    path::PathBuf,
};
use storage::*;
struct Core {
    ws: Workspace,
    jobs: Jobs,
    proposals: HashMap<String, Value>,
    proposals_loaded: bool,
    grants: HashMap<String, Vec<String>>,
    plugins: HashMap<String, Value>,
    references: references::ReferenceIndex,
    metadata_index: metadata::MetadataIndex,
}
impl Core {
    fn load_proposals(&mut self) -> Result<()> {
        if !self.proposals_loaded {
            self.proposals = proposal_store::load(&self.ws)?;
            self.proposals_loaded = true;
        }
        Ok(())
    }
    fn insert_proposal(&mut self, mut proposal: Value) -> Result<Value> {
        if proposal["source"] != "docx" {
            let pid = text(&proposal, "project_id")?;
            node_deletion::recover(&self.ws, &pid)?;
            proposal["structure_revision"] = self.ws.structure(&pid)?["_revision"].clone();
        }
        self.load_proposals()?;
        // Bind approval to the exact comparison the author reviewed.
        proposal["digest"] = json!(hash(
            &serde_json::to_vec(&proposal).map_err(|_| error("SCHEMA", "提案形式"))?
        ));
        let used: usize = self.proposals.values().map(limits::value_bytes).sum();
        if self.proposals.len() >= 32
            || limits::value_bytes(&proposal) > (64 * 1024 * 1024usize).saturating_sub(used)
        {
            return Err(error(
                "LIMIT",
                "未承認の提案が多すぎます。既存の提案を承認または却下してください",
            ));
        }
        proposal_store::save(&self.ws, &proposal)?;
        self.proposals
            .insert(text(&proposal, "id")?, proposal.clone());
        Ok(proposal)
    }
    fn dispatch(&mut self, method: &str, p: &Value, actor: &str) -> Result<Value> {
        if method == "export.configure" {
            if actor != "main" {
                return Err(error("PERMISSION", "Main専用の変換ツール設定です"));
            }
            return self.jobs.configure_tools(p);
        }
        if method == "runtime.configure" {
            if actor != "main" {
                return Err(error("PERMISSION", "Main専用の実行枠設定"));
            }
            return self.jobs.configure(p);
        }
        if actor == "main" {
            return match method {
                "research.quota.read" => library::quota(&self.ws, p, false),
                "research.quota.write" => library::quota(&self.ws, p, true),
                "library.location" => library::location(&self.ws, p),
                "library.inbox.get" => library_intake::get(&self.ws, p),
                "library.inbox.put" => library_intake::put(&self.ws, p),
                "library.job.archive" => library::archive_job(&self.ws, p),
                "library.job.prepare" => library::prepare_job(&self.ws, p),
                "library.job.history" => library::job_history(&self.ws, p),
                "library.import_docx_file" => self.jobs.import_library_docx(&self.ws, p),
                "library.state.read" => library::state(&self.ws, p, false),
                "library.state.write" => library::state(&self.ws, p, true),
                "library.state.list" => library::state_list(&self.ws, p),
                "library.state.page" => library::state_page(&self.ws, p),
                _ => Err(error("PERMISSION", "未登録のMain操作")),
            };
        }
        if actor != "ui" {
            if actor == "pi" {
                if let Some(pid) = p["project_id"]
                    .as_str()
                    .filter(|pid| self.grants.contains_key(*pid))
                {
                    if node_deletion::pending(&self.ws, pid)?
                        || scene_transform::pending(&self.ws, pid)?
                        || extension_proposals::pending(&self.ws, pid)?
                    {
                        return Err(error(
                            "RECOVERY_REQUIRED",
                            "削除の復旧をアプリで確認してからAI作業を続けてください",
                        ));
                    }
                }
                return self.pi(method, p);
            } else {
                return Err(error("PERMISSION", "未登録の呼出元"));
            }
        }
        if let Some(pid) = p["project_id"].as_str() {
            scene_transform::recover(&self.ws, pid)?;
            node_deletion::recover(&self.ws, pid)?;
            if ![
                "extension.proposals.list",
                "extension.proposal.get",
                "extension.proposal.interrupt",
            ]
            .contains(&method)
            {
                extension_proposals::recover(&self.ws, pid)?;
            }
        }
        if method.starts_with("library.state.")
            || method == "library.location"
            || method == "library.import_docx_file"
            || matches!(method, "library.inbox.get" | "library.inbox.put")
            || method.starts_with("library.job.")
            || method.starts_with("research.quota.")
        {
            return Err(error("PERMISSION", "Main専用の調査運転記録です"));
        }
        match method {
            "library.list" => library::list(&self.ws),
            "library.inbox.list" => library_intake::list(&self.ws, p),
            "library.create" => library::create(&self.ws, p),
            "library.catalog" | "library.search" => library::catalog(&self.ws, p),
            "library.ingest" => library::ingest(&self.ws, p),
            "library.source.read" => library::source_read(&self.ws, p),
            "library.note.read" => library::note_read(&self.ws, p),
            "library.note.write" | "library.note.move" => library::note_write(&self.ws, p),
            "library.note.history" => library::history(&self.ws, p),
            "library.note.restore" => library::restore(&self.ws, p),
            "world_branch.get" => world_branch::get(&self.ws, p),
            "world_branch.save" => world_branch::save(&self.ws, p),
            "world_branch.compare" => world_branch::compare(&self.ws, p),
            "world_branch.context" => world_branch::context(&self.ws, p),
            "world_branch.setting" => world_branch::setting(&self.ws, p),
            "world_branch.plan" => world_branch::plan(&self.ws, p),
            "world_branch.lineage" => world_branch::lineage(&self.ws, p),
            "world_branch.diff" => world_branch::diff(&self.ws, p),
            "world_branch.fork" => world_branch::fork(&self.ws, p),
            "origins.list" => origins::list(&self.ws, p),
            "origins.record" => origins::record(&self.ws, p),
            "scene.transform.preview" => scene_transform::preview(&self.ws, p),
            "scene.transform.apply" => scene_transform::apply(&self.ws, p),
            "scene.transform.undo" => scene_transform::undo(&self.ws, p),
            "scene.transform.list" => scene_transform::list(&self.ws, p),
            "impact.list" => change_impact::list(&self.ws, p),
            "impact.begin" => change_impact::begin(&self.ws, p),
            "impact.remove" => change_impact::remove(&self.ws, p),
            "impact.scan" => change_impact::scan(&self.ws, p),
            "impact.context" => change_impact::context(&self.ws, p),
            "impact.confirm" => change_impact::confirm(&self.ws, p),
            "knowledge.get" => story_knowledge::get(&self.ws, p),
            "knowledge.save" => story_knowledge::save(&self.ws, p),
            "knowledge.remove" => story_knowledge::remove(&self.ws, p),
            "knowledge.inspect" => story_knowledge::inspect(&self.ws, p),
            "knowledge.baseline" => story_knowledge::baseline(&self.ws, p),
            "knowledge.view" => story_knowledge::view(&self.ws, p),
            "desk.candidates" => today_desk::candidates(&self.ws, p),
            "desk.saved" => today_desk::saved(&self.ws, p),
            "desk.save" => today_desk::save(&self.ws, p),
            "extension.proposals.list" => extension_proposals::list(&self.ws, p),
            "extension.proposal.get" => extension_proposals::get(&self.ws, p),
            "extension.proposal.decide" => extension_proposals::decide(&self.ws, p, &self.plugins),
            "extension.proposal.interrupt" => extension_proposals::interrupt(&self.ws, p),
            "node.delete.preview" => node_deletion::preview(&self.ws, p),
            "node.delete.document_preview" => node_deletion::document_preview(&self.ws, p),
            "memory.resume.capture" => {
                self.load_proposals()?;
                memory_resume::capture(&self.ws, p, &self.proposals.values().collect::<Vec<_>>())
            }
            "memory.resume.list" => memory_resume::list(&self.ws),
            "memory.resume.inspect" => {
                self.load_proposals()?;
                memory_resume::inspect(&self.ws, p, &self.proposals.values().collect::<Vec<_>>())
            }
            "memory.resume.acknowledge" => memory_resume::acknowledge(&self.ws, p),
            "research.resume.list" => research_resume::list(&self.ws, p),
            "research.resume.get" => research_resume::get(&self.ws, p),
            "research.resume.create" => research_resume::create(&self.ws, p),
            "research.resume.finish" => research_resume::finish(&self.ws, p),
            "sources.clip.ensure" => source_clips::ensure(&self.ws, p),
            "artifact.retention.list" => artifact_retention::list(&self.ws, p),
            "artifact.retention.update" => artifact_retention::update(&self.ws, p),
            "artifact.retention.report" => artifact_retention::protection_report(&self.ws, p),
            "bridge.state.get" => bridge::get(&self.ws, p),
            "bridge.state.set" => bridge::set(&self.ws, p),
            "bridge.state.list" => bridge::list(&self.ws, p),
            "bridge.sources.check" => bridge::check_sources(&self.ws, p),
            "bridge.documents.page" => bridge::page(&self.ws, p),
            "artifact.create" => task_artifacts::create(&self.ws, p),
            "artifact.list" => task_artifacts::list(&self.ws, p),
            "artifact.gc" => task_artifacts::gc(&self.ws, p),
            "artifact.describe" => task_artifacts::describe(&self.ws, p),
            "artifact.read_page" => task_artifacts::read_page(&self.ws, p),
            "series.create" => series::create(&self.ws, p),
            "series.list" => series::list(&self.ws),
            "series.read" => series::read(&self.ws, p),
            "series.entity.get" => series::get(&self.ws, p),
            "series.entity.update" => series::update(&self.ws, p),
            "series.bindings" => series::bindings(&self.ws, p),
            "series.attach" => series::attach(&self.ws, p),
            "series.view" => series::view(&self.ws, p),
            "series.compare" => series::compare(&self.ws, p),
            "series.adopt" => series::adopt(&self.ws, p),
            "series.dependencies" => series::dependencies(&self.ws, p),
            "speech.dictionary.get" => speech_dictionary::get(&self.ws, p),
            "speech.dictionary.set" => speech_dictionary::set(&self.ws, p),
            "speech.course.preview" => speech_courses::preview(&self.ws, p),
            "speech.course.save" => speech_courses::save(&self.ws, p),
            "speech.course.read" => speech_courses::read(&self.ws, p),
            "speech.course.list" => speech_courses::list(&self.ws, p),
            "speech.course.inspect" => speech_courses::inspect(&self.ws, p),
            "speech.source.read" => speech_courses::source_read(&self.ws, p),
            "speech.source.check" => speech_courses::source_check(&self.ws, p),
            "aliases.get" => references::aliases_get(&self.ws, p),
            "aliases.update" => references::aliases_update(&self.ws, p),
            "links.backlinks" => self.references.backlinks(&self.ws, p),
            "mentions.query" => self.references.mentions(&self.ws, p),
            "timeline.layout" => timeline::layout(&self.ws, p),
            "timeline.update" => timeline::update(&self.ws, p),
            "manuscript.index" => {
                manuscript::validate_ids(&self.ws, p)?;
                manuscript::index(&self.ws, p)
            }
            "document.read_range" => manuscript::read_range(&self.ws, p),
            "document.excerpt" => manuscript::excerpt(&self.ws, p),
            "revision.ui.get" => revision_workbench::ui_get(&self.ws, p),
            "revision.ui.set" => revision_workbench::ui_set(&self.ws, p),
            "sources.clip.create" => source_clips::create(&self.ws, p),
            "writing_task.plan" => writing_tasks::plan(&self.ws, p),
            "writing_task.get" => writing_tasks::get(&self.ws, p),
            "writing_task.sources.get" => task_sources::get(&self.ws, p),
            "writing_task.sources.update" => task_sources::update(&self.ws, p),
            "sources.catalog" => task_sources::catalog(&self.ws, p),
            "sources.read" => task_sources::read(&self.ws, p),
            "sources.check" => task_sources::check(&self.ws, p),
            "writing_task.list" => writing_tasks::list(&self.ws, p),
            "writing_task.update" => writing_tasks::update(&self.ws, p),
            "writing_task.reserve" => writing_tasks::reserve(&self.ws, p),
            "writing_task.settle" => writing_tasks::settle(&self.ws, p),
            "writing_task.resume" => writing_tasks::resume(&self.ws, p),
            "writing_task.ask" => writing_tasks::ask(&self.ws, p),
            "writing_task.answer" => writing_tasks::answer(&self.ws, p),
            "writing_task.cancel" => writing_tasks::cancel(&self.ws, p),
            "writing_task.record" => writing_tasks::record(&self.ws, p),
            "writing_task.declare" => writing_tasks::declare(&self.ws, p),
            "writing_task.finish" => writing_tasks::finish(&self.ws, p),
            "milestone.create" => milestones::create(&self.ws, p),
            "milestone.list" => milestones::list(&self.ws, p),
            "milestone.unpin" => milestones::unpin(&self.ws, p),
            "milestone.gc" => milestones::gc(&self.ws, p),
            "milestone.read" => milestones::read(&self.ws, p),
            "milestone.context" => milestone_context::read(&self.ws, p),
            "milestone.context.changes" => milestone_context::changes(&self.ws, p),
            "milestone.preflight" => milestone_context::preflight(&self.ws, p),
            "milestone.restore" => milestones::restore(&self.ws, p),
            "milestone.recover" => milestones::recover(&self.ws, p),
            "writing.goals.get" => writing_progress::goals_get(&self.ws, p),
            "writing.goals.set" => writing_progress::goals_set(&self.ws, p),
            "writing.progress.query" => writing_progress::query(&self.ws, p),
            "revision.report.preview" => revision_workbench::preview(&self.ws, p),
            "revision.report.save" => revision_workbench::save_report(&self.ws, p),
            "revision.report.list" => revision_workbench::reports(&self.ws, p),
            "revision.report.read" => revision_workbench::read_report(&self.ws, p),
            "revision.progress.snapshot" => revision_workbench::progress_snapshot(&self.ws, p),
            "revision.progress.record" => revision_workbench::record_progress(&self.ws, p),
            "revision.progress.days" => revision_workbench::progress_days(&self.ws, p),
            "revision.disagreement.preview" => {
                revision_workbench::disagreement_preview(&self.ws, p)
            }
            "revision.disagreement.propose" => {
                revision_workbench::disagreement_propose(&self.ws, p)
            }
            "annotations.list" => annotations::list(&self.ws, p),
            "speech.confirmation.list" => speech_confirmation::list(&self.ws, p),
            "speech.confirmation.record" => speech_confirmation::record(&self.ws, p),
            "annotations.upsert" => annotations::upsert(&self.ws, p),
            "annotations.resolve" => annotations::resolve(&self.ws, p),
            "annotations.locate" => annotations::locate(&self.ws, p),
            "annotations.reanchor" => annotations::reanchor(&self.ws, p),
            "annotations.defer" => annotations::defer(&self.ws, p),
            "annotations.track" => annotations::track(&self.ws, p),
            "writing.memory.list" => writing_memory::list(&self.ws, p),
            "writing.memory.revision" => writing_memory::revision(&self.ws, p),
            "writing.memory.preflight" => writing_memory::preflight(&self.ws, p),
            "writing.memory.propose" => writing_memory::propose(&self.ws, p),
            "writing.memory.decide" => writing_memory::decide(&self.ws, p),
            "writing.memory.context" => writing_memory::context(&self.ws, p),
            "metadata.schema.get" => metadata::get(&self.ws, p),
            "metadata.schema.set" => metadata::schema_set(&self.ws, p),
            "metadata.update" => metadata::update(&self.ws, p),
            "collections.save" => metadata::save_collection(&self.ws, p),
            "collections.query" => self.metadata_index.query(&self.ws, p),
            "metadata.index.stats" => Ok(self.metadata_index.stats()),
            "collections.delete" => metadata::delete_collection(&self.ws, p),
            "snippets.read" => snippets::read(&self.ws, &text(p, "project_id")?),
            "snippets.write" => snippets::write(&self.ws, p, true),
            "snippets.set" => Ok(snippets::write(&self.ws, p, false)?["data"].clone()),
            "runtime.release_memory" if actor == "ui" => {
                let mut result = self.jobs.release_memory();
                result["released_metadata_documents"] = json!(self.metadata_index.clear());
                result["released_reference_documents"] = json!(self.references.clear());
                Ok(result)
            }
            "runtime.trim_memory" => Ok(
                json!({"released_reference_documents":self.references.clear(),"released_metadata_documents":self.metadata_index.clear(),"cancelled":0}),
            ),
            "ping" => Ok(json!({"api_version":"1.0.0","schema_version":1})),
            "workspace.list" => self.ws.list(),
            "project.create" => self.ws.create(&text(p, "name")?),
            "project.structure" => self.ws.structure(&text(p, "project_id")?),
            "project.recover" => self.ws.recover(&text(p, "project_id")?),
            "node.create" => self.ws.add_node(p),
            "node.update" => self.ws.update_node(p),
            "node.reorder" => self.ws.reorder_nodes(p),
            "node.delete" => self.ws.delete_node(p),
            "document.read" => self.ws.read(p),
            "document.check" => {
                let pid = text(p, "project_id")?;
                let node = self.ws.node(&pid, &text(p, "node_id")?)?;
                Ok(
                    json!({"revision":document_revision(&self.ws.project(&pid)?, node["path"].as_str().ok_or("SCHEMA: path")?)?}),
                )
            }
            "research.get" => research::get(&self.ws, &text(p, "project_id")?),
            "research.set" => research::set(&self.ws, p),
            "git.init" | "git.status" | "git.commit" => git::call(&self.ws, method, p),
            "document.write" => self.ws.write(p),
            "recovery.list" => recovery::list(&self.ws),
            "recovery.read" => recovery::read(&self.ws, p),
            "recovery.write" => recovery::write(&self.ws, p),
            "recovery.ensure" => recovery::ensure(&self.ws, p),
            "recovery.remove" => recovery::remove(&self.ws, p),
            "search" => self.ws.search(p),
            "settings.get" => settings::get(&self.ws.root),
            "settings.recover" => settings::recover(&self.ws.root),
            "settings.set" => {
                if !p.is_object() {
                    return Err(error("SCHEMA", "設定はオブジェクトです"));
                }
                if serde_json::to_vec_pretty(p)
                    .map_err(|_| error("SCHEMA", "設定形式"))?
                    .len()
                    > 1_048_576
                {
                    return Err(error("LIMIT", "設定は1MiBまでです"));
                }
                write_json(&safe(&self.ws.root, "settings.json")?, p)?;
                Ok(p.clone())
            }
            "snippets.get" | "presets.get" => {
                let r = self.ws.project(&text(p, "project_id")?)?;
                if method == "snippets.get" {
                    Ok(snippets::read(&self.ws, &text(p, "project_id")?)?["data"].clone())
                } else {
                    let mut out = vec![];
                    for e in fs::read_dir(safe(&r, "export-presets")?).map_err(|e| e.to_string())? {
                        let e = e.map_err(|e| e.to_string())?;
                        let rel = format!("export-presets/{}", e.file_name().to_string_lossy());
                        if rel.ends_with(".json") {
                            out.push(read_json(&safe(&r, &rel)?)?);
                        }
                    }
                    Ok(json!(out))
                }
            }
            "presets.set" => {
                let r = self.ws.project(&text(p, "project_id")?)?;
                let data = &p["data"];
                if !data.is_object() {
                    return Err(error("SCHEMA", "設定形式が不正です"));
                }
                let name = text(data, "id")?;
                if name
                    .chars()
                    .any(|c| !c.is_ascii_alphanumeric() && c != '-' && c != '_')
                {
                    return Err(error("SCHEMA", "プリセットIDが不正です"));
                }
                let rel = format!("export-presets/{name}.json");
                write_json(&safe(&r, &rel)?, data)?;
                Ok(data.clone())
            }
            "history.list" => {
                let pid = text(p, "project_id")?;
                let nid = text(p, "node_id")?;
                if nid != "structure" {
                    self.ws.node(&pid, &nid)?;
                }
                let dir = safe(&self.ws.project(&pid)?, &format!(".novel/history/{nid}"))?;
                let mut files = vec![];
                if dir.is_dir() {
                    for e in fs::read_dir(dir).map_err(|e| e.to_string())? {
                        let e = e.map_err(|e| e.to_string())?;
                        files.push(e.file_name().to_string_lossy().to_string());
                    }
                }
                files.sort();
                files.reverse();
                Ok(json!(files))
            }
            "history.read" => {
                let r = self.ws.project(&text(p, "project_id")?)?;
                let rel = format!(
                    ".novel/history/{}/{}",
                    text(p, "node_id")?,
                    text(p, "snapshot")?
                );
                Ok(json!({"content":fs::read_to_string(safe(&r,&rel)?).map_err(|e|e.to_string())?}))
            }
            "history.restore" => {
                let r = self.ws.project(&text(p, "project_id")?)?;
                let nid = text(p, "node_id")?;
                let c = fs::read_to_string(safe(
                    &r,
                    &format!(".novel/history/{nid}/{}", text(p, "snapshot")?),
                )?)
                .map_err(|e| e.to_string())?;
                if nid == "structure" {
                    let s: Value = serde_json::from_str(&c).map_err(|e| e.to_string())?;
                    self.ws.persist_structure(&text(p, "project_id")?, &s)?;
                    Ok(s)
                } else {
                    let mut args = p.clone();
                    args["content"] = json!(c);
                    self.ws.write(&args)
                }
            }
            "export.submit" => self.jobs.submit(&self.ws, p),
            "export.preview" => export::preview(&self.ws, p),
            "export.list" => self.jobs.list(&self.ws, &text(p, "project_id")?),
            "plugin.failure" => {
                let pluginid = text(p, "plugin_id")?;
                if !self.plugins.contains_key(&pluginid) {
                    return Err(error("SCHEMA", "未登録のPlugin障害"));
                }
                let code = text(p, "code")?;
                if !["PLUGIN_CRASH", "PLUGIN_TIMEOUT"].contains(&code.as_str()) {
                    return Err(error("SCHEMA", "Plugin障害コード"));
                }
                Err(error(&code, "Pluginの異常を隔離しました"))
            }
            "diagnostics.list" => {
                let file = safe(&self.ws.root, "diagnostics.json")?;
                if file.is_file() {
                    read_json(&file)
                } else {
                    Ok(json!([]))
                }
            }
            "export.status" => self.jobs.status(&text(p, "job_id")?),
            "export.cancel" => self.jobs.cancel(&text(p, "job_id")?),
            "backup.create" => backup::backup(&self.ws.root),
            "backup.restore_file" => {
                backup::restore(&self.ws.root, &selected_file(p, 512_000_000)?)
            }
            "backup.restore" => {
                let data = p["bytes"]
                    .as_array()
                    .ok_or("SCHEMA: bytes")?
                    .iter()
                    .map(|v| {
                        v.as_u64()
                            .filter(|n| *n <= 255)
                            .map(|n| n as u8)
                            .ok_or("SCHEMA: byte")
                    })
                    .collect::<std::result::Result<Vec<_>, _>>()?;
                backup::restore(&self.ws.root, &data)
            }
            "asset.import" | "asset.import_file" => {
                let r = self.ws.project(&text(p, "project_id")?)?;
                let name = text(p, "name")?;
                let rel = format!("assets/{name}");
                let dest = safe(&r, &rel)?;
                let bytes = if method == "asset.import_file" {
                    selected_file(p, 50_000_000)?
                } else {
                    p["bytes"]
                        .as_array()
                        .ok_or("SCHEMA: bytes")?
                        .iter()
                        .map(|v| {
                            v.as_u64()
                                .filter(|n| *n <= 255)
                                .map(|n| n as u8)
                                .ok_or("SCHEMA: byte")
                        })
                        .collect::<std::result::Result<Vec<_>, _>>()?
                };
                if bytes.len() > 50_000_000 {
                    return Err(error("LIMIT", "添付が大きすぎます"));
                }
                if dest.exists() {
                    return Err(error("CONFLICT", "同名の資料が存在します"));
                }
                atomic(&dest, &bytes)?;
                Ok(json!({"path":rel,"markdown_path":format!("../{rel}")}))
            }
            "ai.grant" => {
                let pid = text(p, "project_id")?;
                let ids = p["node_ids"]
                    .as_array()
                    .ok_or("SCHEMA: node_ids")?
                    .iter()
                    .map(|v| v.as_str().map(str::to_string).ok_or("SCHEMA: id"))
                    .collect::<std::result::Result<Vec<_>, _>>()?;
                for nid in &ids {
                    self.ws.node(&pid, nid)?;
                }
                self.grants.insert(pid, ids);
                Ok(json!({"granted":true}))
            }
            "ai.revoke" => {
                self.grants.clear();
                Ok(json!({"revoked":true}))
            }
            "document.import_docx_file" => self.jobs.import_docx_file(&self.ws, p),
            "document.import_docx" => self.jobs.import_docx(&self.ws, p),
            "document.propose" => {
                let doc = self.ws.read(p)?;
                if p["revision"] != doc["revision"] {
                    return Err(error("CONFLICT", "比較元の本文が更新されています"));
                }
                let propid = id();
                let proposal = json!({"id":propid,"project_id":p["project_id"],"node_id":p["node_id"],"revision":doc["revision"],"before":doc["content"],"after":text(p,"after")?,"reason":"DOCX取込差分。明示承認するまで正本を変更しません。","title":doc["node"]["title"],"source":"docx"});
                self.insert_proposal(proposal)
            }
            "ai.proposals" => {
                self.load_proposals()?;
                Ok(json!(self
                    .proposals
                    .values()
                    .filter(|proposal| p["session_id"].is_null()
                        || proposal["session_id"] == p["session_id"]
                        || proposal["source"] == "docx")
                    .cloned()
                    .collect::<Vec<_>>()))
            }
            "ai.reject" => {
                self.load_proposals()?;
                let id = text(p, "proposal_id")?;
                if let Some(proposal) = self.proposals.get(&id) {
                    proposal_store::remove(&self.ws, proposal)?;
                }
                self.proposals.remove(&id);
                Ok(json!({"rejected":true}))
            }
            "ai.apply" => {
                self.load_proposals()?;
                if p["approved"] != true {
                    return Err(error("APPROVAL", "明示承認が必要です"));
                }
                let propid = text(p, "proposal_id")?;
                let prop = self
                    .proposals
                    .get(&propid)
                    .ok_or("NOT_FOUND: proposal")?
                    .clone();
                let owner = text(&prop, "project_id")?;
                node_deletion::recover(&self.ws, &owner)?;
                extension_proposals::recover(&self.ws, &owner)?;
                if prop["source"] != "docx"
                    && prop["structure_revision"] != self.ws.structure(&owner)?["_revision"]
                {
                    return Err(error("CONFLICT","提案後に構成が変わったか、旧形式のため構成版を確認できません。比較内容は保持しています。現在の構成で提案を作り直してください"));
                }
                if p["proposal_digest"] != prop["digest"] || p["base_revision"] != prop["revision"]
                {
                    return Err(error(
                        "CONFLICT",
                        "レビューした提案と承認対象が一致しません。差分を開き直してください",
                    ));
                }
                let mut args = prop.clone();
                let mut checked = HashMap::new();
                for claim in prop["claims"].as_array().into_iter().flatten() {
                    for source in claim["sources"].as_array().into_iter().flatten() {
                        let nid = text(source, "node_id")?;
                        if !checked.contains_key(&nid) {
                            let node = self.ws.node(&text(&prop, "project_id")?, &nid)?;
                            checked.insert(
                                nid.clone(),
                                document_revision(
                                    &self.ws.project(&text(&prop, "project_id")?)?,
                                    node["path"].as_str().ok_or("SCHEMA: path")?,
                                )?,
                            );
                        }
                        if checked[&nid] != text(source, "revision")? {
                            return Err(error(
                                "CONFLICT",
                                "提案の根拠が更新されています。出典を読み直して提案してください",
                            ));
                        }
                    }
                }
                args["content"] = prop["after"].clone();
                args["operation_id"] = prop["id"].clone();
                scene_transform::recover(&self.ws, &owner)?;
                if self.ws.read(&prop)?["revision"] != prop["revision"] {
                    return Err(error("CONFLICT", "提案の比較元から原稿が変更されています"));
                }
                origins::prepare_adoption(&self.ws, &prop)?;
                let mut result = self.ws.write(&args)?;
                if let Err(warning) = origins::confirm_adoption(&self.ws, &prop) {
                    result["origin_warning"] = json!(warning);
                }
                result["project_id"] = prop["project_id"].clone();
                result["node_id"] = prop["node_id"].clone();
                if proposal_store::remove(&self.ws, &prop).is_err() {
                    result["proposal_cleanup_warning"]=json!("本文は適用済みですが提案記録の整理を確認できません。古い比較元からの再適用は拒否します。");
                }
                self.proposals.remove(&propid);
                Ok(result)
            }
            "session.save" => sessions::write(&self.ws, p, false),
            "session.branch" => sessions::branch(&self.ws, p),
            "session.branch.recover" => sessions::recover_branch(&self.ws, p),
            "session.read" => sessions::read(&self.ws, p, false),
            "session.list" => sessions::list(&self.ws, p),
            "session.checkpoint.read" => sessions::read(&self.ws, p, true),
            "session.checkpoint.revision" => sessions::checkpoint_revision(&self.ws, p),
            "session.checkpoint.write" => sessions::write(&self.ws, p, true),
            "plugin.install" => {
                let mut m = p["manifest"].clone();
                validate_plugin(&m)?;
                let pid = text(&m, "plugin_id")?;
                for dep in m["dependencies"].as_array().ok_or("SCHEMA: dependencies")? {
                    let id = text(dep, "plugin_id")?;
                    let required = semver::VersionReq::parse(&text(dep, "version")?)
                        .map_err(|_| error("VERSION", "依存バージョンが不正です"))?;
                    let installed = self
                        .plugins
                        .get(&id)
                        .ok_or_else(|| error("DEPENDENCY", "依存Pluginを先に有効化してください"))?;
                    let version = semver::Version::parse(&text(installed, "version")?)
                        .map_err(|_| error("VERSION", "Pluginバージョンが不正です"))?;
                    if !required.matches(&version) {
                        return Err(error("DEPENDENCY", "依存Pluginのバージョンが一致しません"));
                    }
                }
                m["_grant"] = p["grant"].clone();
                extension_projection::validate_grant(&self.ws, &m, &p["grant"])?;
                if let Some(project) = p["grant"]["project_id"].as_str() {
                    for nid in p["grant"]["node_ids"]
                        .as_array()
                        .ok_or("SCHEMA: plugin grant")?
                    {
                        self.ws
                            .node(project, nid.as_str().ok_or("SCHEMA: grant node")?)?;
                    }
                }
                self.plugins.insert(pid, m);
                Ok(json!({"installed":true}))
            }
            "plugin.deactivate" | "plugin.uninstall" => {
                self.plugins.remove(&text(p, "plugin_id")?);
                Ok(json!({"disabled":true}))
            }
            "plugin.call" => self.plugin_call(p),
            _ => Err(error("METHOD", "未知の操作")),
        }
    }
    fn pi(&mut self, method: &str, p: &Value) -> Result<Value> {
        if !matches!(
            method,
            "research.context" | "document.read" | "search" | "ai.propose"
        ) {
            return Err(error(
                "PERMISSION",
                "AIには読取・検索・提案のみ許可されています",
            ));
        }
        let pid = text(p, "project_id")?;
        let ids = self
            .grants
            .get(&pid)
            .cloned()
            .ok_or_else(|| error("PERMISSION", "AIへの読取範囲が未承認です"))?;
        match method {
            "research.context" => {
                let focus = p["focus_node_id"].as_str();
                let mut backlinks = Vec::new();
                if let Some(focus) = focus {
                    if !ids.iter().any(|id| id == focus) {
                        return Err(error("PERMISSION", "焦点は許可範囲外です"));
                    }
                    let ordered = self.ws.ordered(&pid)?;
                    let cutoff = ordered
                        .iter()
                        .position(|n| n["id"].as_str() == Some(focus))
                        .ok_or("NOT_FOUND: focus")?;
                    let visible: Vec<_> = ordered
                        .iter()
                        .enumerate()
                        .filter(|(i, n)| {
                            ids.iter().any(|id| n["id"].as_str() == Some(id))
                                && (!matches!(
                                    n["kind"].as_str(),
                                    Some("part" | "chapter" | "scene")
                                ) || *i <= cutoff)
                        })
                        .map(|(_, n)| n["id"].clone())
                        .collect();
                    let related = self.references.backlinks(
                        &self.ws,
                        &json!({"project_id":pid,"target_id":focus,"node_ids":visible,"limit":100}),
                    )?;
                    backlinks = related["items"]
                        .as_array()
                        .ok_or("SCHEMA: backlinks")?
                        .iter()
                        .filter_map(|r| r["node_id"].as_str().map(str::to_owned))
                        .collect();
                }
                novel_context::related(
                    &self.ws,
                    &pid,
                    &ids,
                    focus,
                    p["query"].as_str().unwrap_or(""),
                    &backlinks,
                )
            }
            "document.read" => {
                if !ids.contains(&text(p, "node_id")?) {
                    return Err(error("PERMISSION", "対象文書は承認範囲外です"));
                }
                self.ws.read(p)
            }
            "search" => {
                let query = text(p, "query")?;
                if p["node_id"].is_string() && !ids.contains(&text(p, "node_id")?) {
                    return Err(error("PERMISSION", "検索対象は許可範囲内です"));
                }
                let mut hits = vec![];
                for nid in ids {
                    if p["node_id"].is_string() && p["node_id"] != nid {
                        continue;
                    }
                    let d = self.ws.read(&json!({"project_id":pid,"node_id":nid}))?;
                    hits.extend(model::search_hits(
                        &pid,
                        &d["node"],
                        d["content"].as_str().unwrap(),
                        &query,
                        true,
                        50 - hits.len(),
                    ));
                    if hits.len() >= 50 {
                        break;
                    }
                }
                Ok(json!(hits))
            }
            "ai.propose" => {
                self.load_proposals()?;
                let nid = text(p, "node_id")?;
                if !ids.contains(&nid) {
                    return Err(error("PERMISSION", "編集提案の範囲外です"));
                }
                let d = self.ws.read(p)?;
                if text(p, "base_revision")? != d["revision"].as_str().ok_or("SCHEMA: revision")? {
                    return Err(error(
                        "CONFLICT",
                        "AIの読取後に原稿が変更されました。最新版を読み直してください",
                    ));
                }
                let propid = id();
                if let Some(key) = p["operation_key"].as_str() {
                    if key.len() != 64 || !key.bytes().all(|c| c.is_ascii_hexdigit()) {
                        return Err(error("SCHEMA", "提案の操作識別子"));
                    }
                    if let Some(existing) = self.proposals.values().find(|v| {
                        v["task_id"] == p["task_id"]
                            && v["operation_key"] == key
                            && v["project_id"] == pid
                    }) {
                        let mut replay = existing.clone();
                        replay["replayed"] = json!(true);
                        return Ok(replay);
                    }
                }
                let after = ai::proposed_text(d["content"].as_str().ok_or("SCHEMA: content")?, p)?;
                let prop = json!({"id":propid,"project_id":pid,"node_id":nid,"revision":d["revision"],"before":d["content"],"after":after,"reason":p["reason"],"title":d["node"]["title"],"claims":p["claims"],"session_id":p["session_id"],"task_id":p["task_id"],"operation_key":p["operation_key"]});
                self.insert_proposal(prop)
            }
            _ => Err(error(
                "PERMISSION",
                "AIには読取・検索・提案のみ許可されています",
            )),
        }
    }
    fn plugin_call(&mut self, p: &Value) -> Result<Value> {
        let pluginid = text(p, "plugin_id")?;
        let m = self
            .plugins
            .get(&pluginid)
            .ok_or("PERMISSION: disabled plugin")?
            .clone();
        let method = text(p, "method")?;
        if method.starts_with("bridge.") {
            if let Some(pid) = p["args"]["project_id"].as_str() {
                if m["_grant"]["project_id"] != pid {
                    return Err(error("PERMISSION", "拡張の作品が一致しません"));
                }
                if node_deletion::pending(&self.ws, pid)?
                    || extension_proposals::pending(&self.ws, pid)?
                {
                    return Err(error(
                        "RECOVERY_REQUIRED",
                        "削除の復旧を本体で確認してください",
                    ));
                }
            }
            return extension_projection::call(
                &self.ws,
                &m,
                &method,
                &p["args"],
                &mut self.references,
            );
        }
        if m["api_version"]
            .as_str()
            .is_some_and(|v| v.starts_with("1.1."))
        {
            return Err(error(
                "PERMISSION",
                "Plugin API 1.1は開示範囲を確認するBridge操作を使ってください",
            ));
        }
        let cap = match method.as_str() {
            "document.read" | "search" => "workspace.read",
            "export.submit" => "export",
            "ai.propose" => "workspace.write",
            _ => return Err(error("PERMISSION", "プラグイン操作は許可されていません")),
        };
        if !m["capabilities"]
            .as_array()
            .unwrap()
            .iter()
            .any(|v| v == cap)
        {
            return Err(error("PERMISSION", "宣言外の権限です"));
        }
        let args = &p["args"];
        let allowed = m["_grant"]["node_ids"]
            .as_array()
            .ok_or("PERMISSION: scope missing")?;
        if args["project_id"] != m["_grant"]["project_id"] {
            return Err(error("PERMISSION", "作品はPlugin承認範囲外です"));
        }
        if node_deletion::pending(&self.ws, &text(args, "project_id")?)?
            || scene_transform::pending(&self.ws, &text(args, "project_id")?)?
            || extension_proposals::pending(&self.ws, &text(args, "project_id")?)?
        {
            return Err(error(
                "RECOVERY_REQUIRED",
                "削除の復旧を本体で確認してから拡張機能を続けてください",
            ));
        }
        if method == "export.submit" {
            if ["pdf_template", "reference_doc"]
                .iter()
                .any(|key| args["preset"][key].as_str().is_some_and(|v| !v.is_empty()))
            {
                return Err(error("PERMISSION","Pluginから任意の作品ファイルをテンプレートとして読むことはできません。UI出力で指定してください"));
            }
            let mut scoped = args.clone();
            scoped["node_ids"] = json!(allowed);
            return self.jobs.submit(&self.ws, &scoped);
        }
        if method == "ai.propose" {
            if !allowed.contains(&args["node_id"]) {
                return Err(error("PERMISSION", "提案範囲外です"));
            }
            let d = self.ws.read(args)?;
            if text(args, "base_revision")? != d["revision"].as_str().ok_or("SCHEMA: revision")? {
                return Err(error("CONFLICT", "Pluginの読取後に原稿が変更されました"));
            }
            let propid = id();
            let after = ai::proposed_text(d["content"].as_str().ok_or("SCHEMA: content")?, args)?;
            let proposal = json!({"id":propid,"project_id":args["project_id"],"node_id":args["node_id"],"revision":d["revision"],"before":d["content"],"after":after,"reason":args["reason"],"title":d["node"]["title"],"plugin_id":pluginid});
            return self.insert_proposal(proposal);
        }
        if method == "document.read" {
            if !allowed.iter().any(|id| *id == args["node_id"]) {
                return Err(error("PERMISSION", "宣言された文書範囲外です"));
            }
            self.ws.read(args)
        } else {
            let query = text(args, "query")?;
            let mut hits = vec![];
            for node in allowed {
                let d = self
                    .ws
                    .read(&json!({"project_id":args["project_id"],"node_id":node}))?;
                for (i, line) in d["content"].as_str().unwrap().lines().enumerate() {
                    if line.contains(&query) {
                        hits.push(json!({"project_id":args["project_id"],"node_id":node,"title":d["node"]["title"],"line":i+1,"preview":line.chars().take(500).collect::<String>()}));
                        if hits.len() >= 50 {
                            return Ok(json!(hits));
                        }
                    }
                }
            }
            Ok(json!(hits))
        }
    }
}
fn validate_plugin(m: &Value) -> Result<()> {
    if m["runtime"] == "ui" {
        return Err(error(
            "PERMISSION",
            "UI専用拡張はCoreへ登録・実行できません",
        ));
    }
    for key in ["plugin_id", "version", "api_version", "publisher", "entry"] {
        text(m, key)?;
    }
    let pluginid = text(m, "plugin_id")?;
    if pluginid.is_empty()
        || pluginid.len() > 100
        || pluginid
            .chars()
            .any(|c| !c.is_ascii_lowercase() && !c.is_ascii_digit() && c != '.' && c != '-')
    {
        return Err(error("SCHEMA", "Plugin IDが不正です"));
    }
    semver::Version::parse(&text(m, "version")?)
        .map_err(|_| error("VERSION", "Plugin versionが不正です"))?;
    let version = text(m, "api_version")?;
    let parts = version.split('.').collect::<Vec<_>>();
    if parts.len() != 3
        || parts.iter().any(|p| p.parse::<u32>().is_err())
        || parts[0] != "1"
        || !["0", "1"].contains(&parts[1])
    {
        return Err(error("VERSION", "非互換のPlugin APIです"));
    }
    let caps = m["capabilities"].as_array().ok_or("SCHEMA: capabilities")?;
    for cap in caps {
        if ![
            "workspace.read",
            "workspace.write",
            "export",
            "ai.tool",
            "network",
            "bridge.read",
            "bridge.propose",
            "bridge.view",
            "bridge.state",
            "bridge.events",
            "bridge.export",
            "bridge.ai",
            "bridge.speech",
            "bridge.research",
        ]
        .contains(&cap.as_str().unwrap_or(""))
        {
            return Err(error("PERMISSION", "未知の権限です"));
        }
    }
    if parts[1] == "0"
        && (m.get("bridge").is_some()
            || caps
                .iter()
                .any(|v| v.as_str().is_some_and(|s| s.starts_with("bridge."))))
    {
        return Err(error("VERSION", "Bridge接続はPlugin API 1.1が必要です"));
    }
    if parts[1] == "1"
        && caps
            .iter()
            .any(|v| !v.as_str().is_some_and(|s| s.starts_with("bridge.")))
    {
        return Err(error(
            "PERMISSION",
            "Plugin API 1.1では範囲付きBridge権限を使ってください",
        ));
    }
    if let Some(bridge) = m.get("bridge") {
        writing_store::fields(bridge, &["domains", "proposals"])?;
        let domains = bridge["domains"]
            .as_array()
            .ok_or("SCHEMA: Bridge domains")?;
        let mut seen = std::collections::HashSet::new();
        if domains.len() > 12
            || domains.iter().any(|d| {
                !d.as_str()
                    .is_some_and(|s| extension_projection::DOMAINS.contains(&s) && seen.insert(s))
            })
        {
            return Err(error("SCHEMA", "Bridge読取りの種類が不正・重複しています"));
        }
        if let Some(kinds) = bridge.get("proposals") {
            let rows = kinds.as_array().ok_or("SCHEMA: Bridge proposals")?;
            let mut seen = std::collections::HashSet::new();
            if rows.len() > 6
                || rows.iter().any(|v| {
                    !v.as_str()
                        .is_some_and(|s| extension_proposals::KINDS.contains(&s) && seen.insert(s))
                })
            {
                return Err(error("SCHEMA", "Bridge提案の種類が不正・重複しています"));
            }
        }
    }
    if m["runtime"] != "wasm" {
        return Err(error("SCHEMA", "第三者実行方式はWASMです"));
    }
    Ok(())
}
fn main() {
    #[cfg(target_os = "linux")]
    if std::env::args_os().nth(1).as_deref() == Some(std::ffi::OsStr::new("--converter-supervisor"))
    {
        std::process::exit(converter_supervisor::entry(std::env::args_os().skip(2)));
    }
    let args = std::env::args().collect::<Vec<_>>();
    if args.get(1).map(String::as_str) == Some("--memory-monitor") {
        memory::monitor(
            args.get(2)
                .and_then(|s| s.parse().ok())
                .expect("parent pid"),
        );
        return;
    }
    #[cfg(windows)]
    let _lifetime_job = processes::windows::Job::current().expect("Core process job");
    #[cfg(windows)]
    processes::windows::watch_parent().expect("Core parent process");
    let root = args.get(1).map(PathBuf::from).expect("workspace required");
    let tools = args.get(2).map(PathBuf::from).expect("tools required");
    let token = std::env::var("NOVEL_RPC_TOKEN").expect("token required");
    let mut core = Core {
        ws: Workspace::new(&root).expect("workspace"),
        jobs: Jobs::new(tools),
        proposals: HashMap::new(),
        proposals_loaded: false,
        grants: HashMap::new(),
        plugins: HashMap::new(),
        references: references::ReferenceIndex::default(),
        metadata_index: metadata::MetadataIndex::default(),
    };
    let stdin = io::stdin();
    let mut stdout = io::stdout().lock();
    let mut input = stdin.lock();
    while let Ok(Some(frame)) = limits::read_frame(&mut input, limits::RPC_LIMIT) {
        let line = match frame {
            limits::Frame::Data(bytes) => match String::from_utf8(bytes) {
                Ok(line) => line,
                Err(_) => {
                    if writeln!(stdout, "{}", json!({"id":null,"error":{"code":"SCHEMA","message":"SCHEMA: RPCはUTF-8です"}})).and_then(|_| stdout.flush()).is_err() { break; }
                    continue;
                }
            },
            limits::Frame::TooLarge => {
                if writeln!(
                    stdout,
                    "{}",
                    json!({"id":null,"error":{"code":"LIMIT","message":"LIMIT: RPCサイズ上限"}})
                )
                .and_then(|_| stdout.flush())
                .is_err()
                {
                    break;
                }
                continue;
            }
        };
        let req = serde_json::from_str::<Value>(&line);
        let response = match req {
            Ok(req) => {
                let rid = req["id"].clone();
                let result = if line.len() > 100_000_000 {
                    Err(error("LIMIT", "RPCサイズ上限"))
                } else if req["token"] != token {
                    Err(error("AUTH", "認証されていません"))
                } else if req["api_version"] != "1.0" {
                    Err(error("VERSION", "非互換APIです"))
                } else if !req["params"].is_object() {
                    Err(error("SCHEMA", "paramsはオブジェクトです"))
                } else {
                    core.dispatch(
                        req["method"].as_str().unwrap_or(""),
                        &req["params"],
                        req["actor"].as_str().unwrap_or(""),
                    )
                };
                match result {
                    Ok(v) => json!({"id":rid,"result":v}),
                    Err(e) => {
                        let code = limits::error_code(&e).to_string();
                        let file = safe(&core.ws.root, "diagnostics.json");
                        if let Ok(file) = file {
                            let mut logs = read_json(&file).unwrap_or(json!([]));
                            if let Some(logs) = logs.as_array_mut() {
                                logs.push(json!({"timestamp":timestamp(),"operation":req["method"].as_str().unwrap_or("invalid").chars().filter(|c|c.is_ascii_alphanumeric()||*c=='.'||*c=='_').take(80).collect::<String>(),"code":code.chars().take(80).collect::<String>()}));
                                let drop = logs.len().saturating_sub(200);
                                logs.drain(0..drop);
                                let _ = write_json(&file, &json!(logs));
                            }
                        }
                        eprintln!(
                            "core operation={} error={}",
                            req["method"].as_str().unwrap_or("invalid"),
                            code
                        );
                        let message = if e.starts_with(&format!("{code}:")) {
                            e
                        } else {
                            error(&code, &e)
                        };
                        json!({"id":rid,"error":{"code":code,"message":message}})
                    }
                }
            }
            Err(_) => json!({"id":null,"error":{"code":"SCHEMA","message":"JSON形式が不正です"}}),
        };
        if writeln!(stdout, "{}", response)
            .and_then(|_| stdout.flush())
            .is_err()
        {
            break;
        }
    }
}
