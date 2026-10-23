use crate::{model::Workspace, storage::*};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    fs,
    io::Read,
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::{
        atomic::{AtomicBool, AtomicUsize, Ordering},
        Arc, Mutex,
    },
    thread,
    time::{Duration, Instant},
};
struct TargetLease {
    targets: Arc<Mutex<std::collections::HashSet<PathBuf>>>,
    path: PathBuf,
}
impl Drop for TargetLease {
    fn drop(&mut self) {
        self.targets.lock().unwrap().remove(&self.path);
    }
}
#[derive(Clone)]
pub struct Jobs {
    jobs: Arc<Mutex<HashMap<String, Value>>>,
    cancels: Arc<Mutex<HashMap<String, Arc<AtomicBool>>>>,
    tools: PathBuf,
    records: Arc<Mutex<HashMap<String, PathBuf>>>,
    targets: Arc<Mutex<std::collections::HashSet<PathBuf>>>,
    concurrency: Arc<AtomicUsize>,
    libreoffice: Arc<Mutex<Option<PathBuf>>>,
}
impl Jobs {
    pub fn new(tools: PathBuf) -> Self {
        Self {
            jobs: Default::default(),
            cancels: Default::default(),
            tools,
            records: Default::default(),
            targets: Default::default(),
            concurrency: Arc::new(AtomicUsize::new(4)),
            libreoffice: Default::default(),
        }
    }
    pub fn configure(&self, p: &Value) -> Result<Value> {
        if p.as_object().is_none_or(|o| o.len() != 1) {
            return Err(error("SCHEMA", "実行枠の設定形式"));
        }
        let limit = p["export_jobs"]
            .as_u64()
            .filter(|n| [1, 2, 4].contains(n))
            .ok_or_else(|| error("SCHEMA", "出力の実行枠"))?;
        self.concurrency.store(limit as usize, Ordering::Relaxed);
        Ok(json!({"export_jobs":limit,"active_exports":self.cancels.lock().unwrap().len()}))
    }
    pub fn configure_tools(&self, p: &Value) -> Result<Value> {
        if p.as_object()
            .is_none_or(|o| o.len() != 1 || !o.contains_key("libreoffice"))
        {
            return Err(error("SCHEMA", "変換ツール設定の形式が不正です"));
        }
        let selected = if p["libreoffice"].is_null() {
            None
        } else {
            let value = text(p, "libreoffice")?;
            if value.len() > 32768 || value.contains('\0') || !Path::new(&value).is_absolute() {
                return Err(error("PATH", "変換ツールには絶対パスが必要です"));
            }
            Some(PathBuf::from(value))
        };
        *self.libreoffice.lock().unwrap() = selected;
        Ok(json!({"configured":true}))
    }
    pub fn release_memory(&self) -> Value {
        let cancels = self.cancels.lock().unwrap();
        for signal in cancels.values() {
            signal.store(true, Ordering::Relaxed);
        }
        let cancelled = cancels.len();
        drop(cancels);
        let mut jobs = self.jobs.lock().unwrap();
        let before = jobs.len();
        jobs.retain(|_, record| {
            ["queued", "running"].contains(&record["state"].as_str().unwrap_or(""))
        });
        json!({"cancelled":cancelled,"released_records":before-jobs.len()})
    }
    pub fn list(&self, ws: &Workspace, pid: &str) -> Result<Value> {
        let root = ws.project(pid)?;
        let dir = safe(&root, ".novel/export-records")?;
        let mut list = vec![];
        if dir.is_dir() {
            for entry in fs::read_dir(&dir).map_err(|e| e.to_string())? {
                let entry = entry.map_err(|e| e.to_string())?;
                let rel = format!(
                    ".novel/export-records/{}",
                    entry.file_name().to_string_lossy()
                );
                let file = safe(&root, &rel)?;
                let mut record = read_json(&file)?;
                let jid = text(&record, "id")?;
                let current = { self.jobs.lock().unwrap().get(&jid).cloned() };
                if let Some(current) = current {
                    record = current;
                } else {
                    if ["queued", "running"].contains(&record["state"].as_str().unwrap_or("")) {
                        record["state"] = json!("failed");
                        record["percent"] = json!(0);
                        record["diagnostics"] = json!(["INTERRUPTED: 前回の出力が中断されました"]);
                    }
                    let mut artifacts = vec![];
                    for artifact in record["artifacts"].as_array().ok_or("SCHEMA: artifacts")? {
                        let old = Path::new(artifact.as_str().ok_or("SCHEMA: artifact")?);
                        if let Some(name) = old.file_name() {
                            let rebased =
                                safe(&root, &format!("exports/{}", name.to_string_lossy()))?;
                            if rebased.is_file() {
                                artifacts.push(rebased.to_string_lossy().to_string());
                            }
                        }
                    }
                    record["artifacts"] = json!(artifacts);
                    self.jobs
                        .lock()
                        .unwrap()
                        .insert(jid.clone(), record.clone());
                    write_json(&file, &record)?;
                }
                self.records.lock().unwrap().insert(jid, file);
                list.push(record);
            }
        }
        list.sort_by(|a, b| {
            b["updated_at"]
                .as_u64()
                .unwrap_or(0)
                .cmp(&a["updated_at"].as_u64().unwrap_or(0))
        });
        Ok(json!(list))
    }
    pub fn import_docx(&self, ws: &Workspace, p: &Value) -> Result<Value> {
        let pid = text(p, "project_id")?;
        let bytes = p["bytes"]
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
        self.import_docx_bytes(ws, &pid, &bytes)
    }
    pub fn import_docx_file(&self, ws: &Workspace, p: &Value) -> Result<Value> {
        self.import_docx_bytes(ws, &text(p, "project_id")?, &selected_file(p, 10_000_000)?)
    }
    fn import_docx_bytes(&self, ws: &Workspace, pid: &str, bytes: &[u8]) -> Result<Value> {
        let root = ws.project(pid)?;
        self.import_docx_into(&root, bytes, true)
    }
    pub fn import_library_docx(&self, ws: &Workspace, p: &Value) -> Result<Value> {
        crate::library::location(ws, p)?;
        let root = crate::library::root(ws, &text(p, "library_id")?)?;
        self.import_docx_into(&root, &selected_file(p, 10_000_000)?, false)
    }
    fn import_docx_into(&self, root: &Path, bytes: &[u8], copy_media: bool) -> Result<Value> {
        if bytes.len() > 10_000_000 {
            return Err(error("LIMIT", "DOCX取込は10MBまでです"));
        }
        let import_id = id();
        let work = safe(root, &format!(".novel/import-jobs/{import_id}"))?;
        fs::create_dir_all(&work).map_err(|e| e.to_string())?;
        let result = (|| {
            let mut archive = zip::ZipArchive::new(std::io::Cursor::new(bytes))
                .map_err(|_| error("SCHEMA", "DOCXが無効です"))?;
            if archive.len() > 5000 {
                return Err(error("LIMIT", "DOCX内ファイル数"));
            }
            let mut media = vec![];
            let mut expanded = 0u64;
            for i in 0..archive.len() {
                let mut file = archive.by_index(i).map_err(|e| e.to_string())?;
                expanded += file.size();
                if expanded > 100_000_000 {
                    return Err(error("LIMIT", "DOCX展開サイズ"));
                }
                let name = file.name().to_string();
                if let Some(base) = name.strip_prefix("word/media/") {
                    if base.contains('/')
                        || base.contains('\\')
                        || base.contains("..")
                        || base.is_empty()
                    {
                        return Err(error("PATH", "DOCX画像名"));
                    }
                    let mut data = vec![];
                    file.read_to_end(&mut data).map_err(|e| e.to_string())?;
                    let dest = format!("assets/docx-{import_id}-{base}");
                    media.push((base.to_string(), dest, data));
                }
            }
            let source = work.join("source.docx");
            atomic(&source, bytes)?;
            let raw = run(
                Command::new(tool_path(&self.tools, "pandoc"))
                    .arg(&source)
                    .args(["-f", "docx", "-t", "markdown", "--wrap=none"]),
                &AtomicBool::new(false),
            )?;
            let mut text = String::from_utf8(raw)
                .map_err(|_| error("SCHEMA", "変換したMarkdownがUTF-8ではありません"))?;
            if copy_media {
                for (base, dest, data) in media {
                    atomic(&safe(root, &dest)?, &data)?;
                    text = text.replace(&format!("media/{base}"), &format!("../{dest}"));
                }
            } else if text.len() > 1024 * 1024 {
                return Err(error("LIMIT", "資料本文は1 MiBまでです"));
            }
            Ok(
                json!({"content":text,"diagnostics":["DOCXの書式はMarkdownで表現できる範囲へ変換されます。承認前に本文は変更しません。"]}),
            )
        })();
        let _ = fs::remove_dir_all(work);
        result
    }
    pub fn status(&self, id: &str) -> Result<Value> {
        self.jobs
            .lock()
            .unwrap()
            .get(id)
            .cloned()
            .ok_or("NOT_FOUND: job".into())
    }
    pub fn cancel(&self, id: &str) -> Result<Value> {
        self.cancels
            .lock()
            .unwrap()
            .get(id)
            .ok_or("NOT_FOUND: job")?
            .store(true, Ordering::SeqCst);
        Ok(json!({"requested":true}))
    }
    pub fn submit(&self, ws: &Workspace, p: &Value) -> Result<Value> {
        if self.cancels.lock().unwrap().len() >= self.concurrency.load(Ordering::Relaxed) {
            return Err(error(
                "BUSY",
                "この端末の出力枠が使用中です。完了またはキャンセルしてから再試行してください",
            ));
        }
        let pid = text(p, "project_id")?;
        let root = ws.project(&pid)?;
        let fmt = text(p, "format")?;
        if !["docx", "pdf", "md", "html", "epub"].contains(&fmt.as_str()) {
            return Err(error("SCHEMA", "未対応の出力形式"));
        }
        let preset = p["preset"].clone();
        validate_preset(&preset)?;
        // Device paths never enter shared presets or persisted job records.
        let libreoffice = self.libreoffice.lock().unwrap().clone();
        if fmt == "pdf"
            && preset["writing_mode"] == "vertical"
            && preset["pdf_engine"] != "libreoffice"
        {
            return Err(error(
                "SCHEMA",
                "縦書きPDFはDOCX → LibreOfficeを選択してください",
            ));
        }
        let selected = p["node_ids"]
            .as_array()
            .map(|a| {
                a.iter()
                    .filter_map(Value::as_str)
                    .map(str::to_string)
                    .collect::<Vec<_>>()
            })
            .unwrap_or_default();
        let structure_revision = ws.structure(&pid)?["_revision"].clone();
        let all = ws.ordered(&pid)?;
        let range = p["range"].as_object();
        if range.is_some() && p["range"]["node_id"].as_str().is_none() {
            return Err(error("SCHEMA", "範囲の文書IDが必要です"));
        }
        let mut docs = vec![];
        let mut source_revisions = serde_json::Map::new();
        let order = selected_nodes(
            &all,
            &selected,
            p["selection_order"].as_bool().unwrap_or(false),
        )?;
        for n in order {
            let mut c = fs::read_to_string(safe(&root, n["path"].as_str().unwrap())?)
                .map_err(|e| e.to_string())?;
            let original_revision = hash(c.as_bytes());
            if range.is_some() {
                if n["id"] != p["range"]["node_id"] {
                    continue;
                }
                if p["range"]["revision"] != hash(c.as_bytes()) {
                    return Err(error("CONFLICT", "出力範囲の元原稿が変更されています"));
                }
                let start = p["range"]["start"].as_u64().ok_or("SCHEMA: range start")? as usize;
                let end = p["range"]["end"].as_u64().ok_or("SCHEMA: range end")? as usize;
                if start >= end || end > c.chars().count() {
                    return Err(error("SCHEMA", "範囲が不正です"));
                }
                c = c.chars().skip(start).take(end - start).collect();
            }
            source_revisions.insert(text(&n, "id")?, json!(original_revision));
            docs.push((n, c));
        }
        if docs.is_empty() {
            return Err(error("SCHEMA", "出力対象がありません"));
        }
        let jid = id();
        let outdir = safe(&root, "exports")?;
        fs::create_dir_all(&outdir).map_err(|e| e.to_string())?;
        let output = if let Some(name) = preset["output_name"].as_str().filter(|s| !s.is_empty()) {
            if name.contains('/') || name.contains('\\') || name == "." || name == ".." {
                return Err(error("PATH", "成果物名が不正です"));
            }
            safe(&root, &format!("exports/{name}.{fmt}"))?
        } else {
            outdir.join(format!("{jid}.{fmt}"))
        };
        let target_key = if cfg!(windows) {
            PathBuf::from(output.to_string_lossy().to_lowercase())
        } else {
            output.clone()
        };
        if !self.targets.lock().unwrap().insert(target_key.clone()) {
            return Err(error("BUSY", "同じ成果物への出力が実行中です"));
        }
        let lease = TargetLease {
            targets: self.targets.clone(),
            path: target_key,
        };
        let work = safe(&root, &format!(".novel/export-jobs/{jid}"))?;
        fs::create_dir_all(&work).map_err(|e| e.to_string())?;
        self.jobs.lock().unwrap().insert(
            jid.clone(),
            json!({"id":jid,"state":"queued","percent":0,"diagnostics":[],"artifacts":[],"project_id":pid,"node_ids":selected,"selection_order":p["selection_order"].as_bool().unwrap_or(false),"preset":preset,"source_revisions":source_revisions,"structure_revision":structure_revision,"created_at":timestamp(),"range":p["range"]}),
        );
        let record = safe(&root, &format!(".novel/export-records/{jid}.json"))?;
        let queued = self.status(&jid)?;
        write_json(&record, &queued)?;
        self.records.lock().unwrap().insert(jid.clone(), record);
        let cancel = Arc::new(AtomicBool::new(false));
        self.cancels
            .lock()
            .unwrap()
            .insert(jid.clone(), cancel.clone());
        let jobs = self.clone();
        let jobid = jid.clone();
        let title = p["title"].as_str().unwrap_or("原稿").to_string();
        thread::spawn(move || {
            let _lease = lease;
            jobs.set(&jobid, "running", 10, None, None);
            let result = convert(
                &root,
                &work,
                &output,
                &jobs.tools,
                &docs,
                &fmt,
                &preset,
                &title,
                libreoffice.as_deref(),
                &cancel,
                &|percent| jobs.set(&jobid, "running", percent, None, None),
            );
            match result {
                Ok(warnings) => jobs.set(
                    &jobid,
                    "succeeded",
                    100,
                    if warnings.is_empty() {
                        None
                    } else {
                        Some(warnings.join("\n"))
                    },
                    Some(output.to_string_lossy().to_string()),
                ),
                Err(e) => jobs.set(
                    &jobid,
                    if cancel.load(Ordering::SeqCst) {
                        "cancelled"
                    } else {
                        "failed"
                    },
                    0,
                    Some(e),
                    None,
                ),
            }
            jobs.targets.lock().unwrap().remove(&output);
            jobs.cancels.lock().unwrap().remove(&jobid);
            let _ = fs::remove_dir_all(work);
        });
        Ok(json!({"job_id":jid}))
    }
    fn set(
        &self,
        id: &str,
        state: &str,
        percent: u32,
        err: Option<String>,
        artifact: Option<String>,
    ) {
        let mut record = self
            .jobs
            .lock()
            .unwrap()
            .get(id)
            .cloned()
            .unwrap_or_else(|| json!({}));
        for (key,value) in json!({"id":id,"state":state,"percent":percent,"updated_at":timestamp(),"diagnostics":err.map(|e|vec![e]).unwrap_or_default(),"artifacts":artifact.map(|a|vec![a]).unwrap_or_default()}).as_object().unwrap(){record[key]=value.clone();}
        let path = self.records.lock().unwrap().get(id).cloned();
        if let Some(path) = path {
            if write_json(&path, &record).is_err() {
                record["diagnostics"].as_array_mut().unwrap().push(json!("IO: 出力履歴を保存できませんでした。生成済みの成果物は保持しています。保存先の権限と空き容量を確認してください"));
            }
        }
        self.jobs.lock().unwrap().insert(id.into(), record);
    }
}

fn validate_preset(p: &Value) -> Result<()> {
    if p.get("writing_mode").is_some()
        && !matches!(p["writing_mode"].as_str(), Some("horizontal" | "vertical"))
    {
        return Err(error("SCHEMA", "組方向は横書き・縦書きです"));
    }
    if p.get("line_height").is_some()
        && !p["line_height"]
            .as_f64()
            .is_some_and(|v| (1.2..=2.5).contains(&v))
    {
        return Err(error("SCHEMA", "行の高さは1.2〜2.5です"));
    }
    if let Some(engine) = p["pdf_engine"].as_str() {
        if !["typst", "libreoffice"].contains(&engine) {
            return Err(error("SCHEMA", "PDFエンジン"));
        }
    }
    for (k, min, max) in [("margin_mm", 5., 70.), ("font_size", 6., 36.)] {
        let v = p[k]
            .as_f64()
            .unwrap_or(if k == "font_size" { 11. } else { 25. });
        if !(min..=max).contains(&v) {
            return Err(error("SCHEMA", "用紙設定が範囲外です"));
        }
    }
    if let Some(paper) = p["paper"].as_str() {
        if !["a4", "a5", "b5", "us-letter"].contains(&paper) {
            return Err(error("SCHEMA", "未対応の用紙です"));
        }
    }
    Ok(())
}
fn run(cmd: &mut Command, cancel: &AtomicBool) -> Result<Vec<u8>> {
    #[cfg(target_os = "linux")]
    let mut supervised =
        crate::converter_supervisor::command(cmd).map_err(|e| error("ENGINE", &e.to_string()))?;
    #[cfg(target_os = "linux")]
    let cmd = &mut supervised;
    #[cfg(target_os = "linux")]
    {
        use std::os::unix::process::CommandExt;
        cmd.process_group(0);
        let parent = std::process::id() as libc::pid_t;
        unsafe {
            cmd.pre_exec(move || {
                if libc::prctl(libc::PR_SET_PDEATHSIG, libc::SIGTERM) != 0 {
                    return Err(std::io::Error::last_os_error());
                }
                if libc::getppid() != parent {
                    libc::raise(libc::SIGTERM);
                }
                Ok(())
            });
        }
    }
    cmd.env_remove("NOVEL_RPC_TOKEN")
        .env_remove("NOVEL_PARENT_PID")
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let (mut child, process_guard) =
        crate::processes::spawn(cmd).map_err(|e| error("ENGINE", &e.to_string()))?;
    let out = child.stdout.take().unwrap();
    let err = child.stderr.take().unwrap();
    let overflow = Arc::new(AtomicBool::new(false));
    let output_overflow = overflow.clone();
    let ot = thread::spawn(move || {
        crate::limits::read_capped(out, 64 * 1024 * 1024, &output_overflow).unwrap_or_default()
    });
    let et = thread::spawn(move || {
        crate::limits::read_capped(err, 1024 * 1024, &AtomicBool::new(false)).unwrap_or_default()
    });
    let start = Instant::now();
    loop {
        if cancel.load(Ordering::SeqCst)
            || overflow.load(Ordering::SeqCst)
            || start.elapsed() > Duration::from_secs(120)
        {
            process_guard.terminate();
            #[cfg(target_os = "linux")]
            unsafe {
                libc::kill(-(child.id() as libc::pid_t), libc::SIGTERM);
            }
            #[cfg(not(target_os = "linux"))]
            let _ = child.kill();
            let _ = child.wait();
            let _ = ot.join();
            let _ = et.join();
            return Err(if cancel.load(Ordering::SeqCst) {
                error("CANCELLED", "出力を中止しました")
            } else if overflow.load(Ordering::SeqCst) {
                error("LIMIT", "変換エンジンの応答が64MiBを超えたため停止しました")
            } else {
                error("TIMEOUT", "変換エンジンを120秒で停止しました")
            });
        }
        match child.try_wait() {
            Ok(Some(s)) => {
                let b = ot.join().unwrap_or_default();
                let e = et.join().unwrap_or_default();
                if overflow.load(Ordering::SeqCst) {
                    return Err(error("LIMIT", "変換エンジンの応答が64MiBを超えました"));
                }
                if !s.success() {
                    let detail = String::from_utf8_lossy(&e)
                        .lines()
                        .filter(|line| {
                            line.starts_with("error:")
                                || line.starts_with("warning:")
                                || line.starts_with("pandoc:")
                                || line.starts_with("Could not")
                                || line.starts_with("File ")
                        })
                        .take(8)
                        .collect::<Vec<_>>()
                        .join("\n");
                    return Err(error(
                        "CONVERT",
                        &if detail.is_empty() {
                            format!(
                                "変換エンジンが異常終了しました ({s})。依存関係を確認してください"
                            )
                        } else {
                            detail
                        },
                    ));
                }
                return Ok(b);
            }
            Ok(None) => thread::sleep(Duration::from_millis(25)),
            Err(e) => return Err(error("CONVERT", &e.to_string())),
        }
    }
}
fn libreoffice_path() -> PathBuf {
    #[cfg(windows)]
    for base in ["ProgramFiles", "ProgramFiles(x86)"] {
        if let Some(dir) = std::env::var_os(base) {
            let exe = PathBuf::from(dir).join("LibreOffice/program/soffice.com");
            if exe.is_file() {
                return exe;
            }
        }
    }
    PathBuf::from(if cfg!(windows) {
        "soffice.com"
    } else {
        "libreoffice"
    })
}
// `all` has validated unique IDs and parent-before-child manuscript order.
pub fn preview(ws: &Workspace, p: &Value) -> Result<Value> {
    let pid = text(p, "project_id")?;
    let selected: Vec<_> = p["node_ids"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .map(str::to_owned)
        .collect();
    let structure = ws.structure(&pid)?;
    let order = selected_nodes(
        &ws.ordered(&pid)?,
        &selected,
        p["selection_order"].as_bool().unwrap_or(false),
    )?;
    let mut documents = vec![];
    for n in order {
        if !p["range"].is_null() && p["range"]["node_id"] != n["id"] {
            continue;
        }
        let d = ws.read(&json!({"project_id":pid,"node_id":n["id"]}))?;
        let total = d["content"].as_str().unwrap_or("").chars().count();
        let (start, end) = if !p["range"].is_null() {
            let start = p["range"]["start"].as_u64().ok_or("RANGE: start")? as usize;
            let end = p["range"]["end"].as_u64().ok_or("RANGE: end")? as usize;
            if p["range"]["revision"] != d["revision"] || start >= end || end > total {
                return Err(error("CONFLICT", "選択範囲の版・位置が変わりました"));
            }
            (start, end)
        } else {
            (0, total)
        };
        documents.push(json!({"node_id":n["id"],"title":n["title"],"path":n["path"],"revision":d["revision"],"start":start,"end":end}));
        if documents.len() > 10000 {
            return Err(error("LIMIT", "出力確認の文書上限"));
        }
    }
    Ok(json!({"documents":documents,"structure_revision":structure["_revision"]}))
}
fn selected_nodes(all: &[Value], selected: &[String], selection_order: bool) -> Result<Vec<Value>> {
    let node_ids: std::collections::HashSet<&str> =
        all.iter().map(|n| n["id"].as_str().unwrap()).collect();
    let mut first = HashMap::new();
    for (i, id) in selected.iter().enumerate() {
        if !node_ids.contains(id.as_str()) {
            return Err(error("NOT_FOUND", "出力範囲が無効です"));
        }
        first.entry(id.as_str()).or_insert(i);
    }
    if selected.is_empty() {
        return Ok(all
            .iter()
            .filter(|n| matches!(n["kind"].as_str(), Some("part" | "chapter" | "scene")))
            .cloned()
            .collect());
    }
    let mut owners: HashMap<&str, Option<usize>> = HashMap::new();
    let mut out = Vec::new();
    let mut buckets = if selection_order {
        vec![Vec::new(); selected.len()]
    } else {
        vec![]
    };
    for node in all {
        let id = node["id"].as_str().unwrap();
        let parent = node["parent"].as_str().unwrap();
        let own = first.get(id).copied();
        let inherited = owners.get(parent).copied().flatten();
        let owner = match (own, inherited) {
            (Some(a), Some(b)) => Some(a.min(b)),
            _ => own.or(inherited),
        };
        owners.insert(id, owner);
        if let Some(i) = owner {
            if selection_order {
                buckets[i].push(node.clone());
            } else {
                out.push(node.clone());
            }
        }
    }
    if selection_order {
        out.extend(buckets.into_iter().flatten());
    }
    Ok(out)
}

fn included_documents(docs: &[(Value, String)]) -> HashMap<&str, &Value> {
    let mut included = HashMap::new();
    for (node, _) in docs {
        if let Some(id) = node["id"].as_str() {
            included.entry(id).or_insert(node);
        }
    }
    included
}

// Raw HTML bypasses the Image/Link path checks below, and Pandoc's HTML writer
// can embed its local resources. Validate only the source AST: ruby and page
// breaks generated by this application are trusted raw nodes added afterwards.
fn validate_source_blocks(v: &Value) -> Result<()> {
    if let Some(obj) = v.as_object() {
        if matches!(
            obj.get("t").and_then(Value::as_str),
            Some("RawInline" | "RawBlock")
        ) && matches!(v["c"][0].as_str(), Some("html" | "html4" | "html5"))
        {
            return Err(error(
                "RESOURCE",
                "直接記述したHTMLは出力できません。画像とリンクはMarkdown記法を使用してください",
            ));
        }
        for child in obj.values() {
            validate_source_blocks(child)?;
        }
    } else if let Some(items) = v.as_array() {
        // Pandoc parses HTML div/span into native nodes. Their Attr triples
        // (identifier, classes, key/value pairs) can also make --embed-resources
        // read files, without an Image or Link target for walk_blocks to check.
        if items.len() == 3 && items[0].is_string() && items[1].is_array() {
            if let Some(attributes) = items[2].as_array() {
                for attribute in attributes {
                    if attribute[0].as_str().is_some_and(|name| {
                        matches!(
                            name.to_ascii_lowercase().as_str(),
                            "src" | "data-src" | "poster" | "data-background-image"
                        )
                    }) {
                        return Err(error(
                            "RESOURCE",
                            "直接指定した画像などの参照属性は出力できません。Markdown記法を使用してください",
                        ));
                    }
                }
            }
        }
        for child in items {
            validate_source_blocks(child)?;
        }
    }
    Ok(())
}

fn walk_blocks(
    v: &mut Value,
    root: &Path,
    base: &Path,
    work: &Path,
    included: &HashMap<&str, &Value>,
    warnings: &mut Vec<String>,
) -> Result<()> {
    if let Some(obj) = v.as_object_mut() {
        if obj.get("t").and_then(Value::as_str) == Some("Image")
            || obj.get("t").and_then(Value::as_str) == Some("Link")
        {
            let image = obj["t"] == "Image";
            if let Some(c) = obj.get_mut("c").and_then(Value::as_array_mut) {
                if let Some(target) = c.last_mut().and_then(Value::as_array_mut) {
                    if let Some(url) = target[0].as_str() {
                        let url = url.to_string();
                        if let Some(nid) = url.strip_prefix("novel:") {
                            if let Some(n) = included.get(nid) {
                                target[0] = json!(format!("#scene-{}", n["id"].as_str().unwrap()));
                            } else {
                                let structure = read_json(&safe(root, ".novel/structure.json")?)?;
                                let reference = structure["nodes"]
                                    .as_array()
                                    .ok_or("SCHEMA: nodes")?
                                    .iter()
                                    .find(|n| n["id"] == nid)
                                    .ok_or_else(|| {
                                        error(
                                            "LINK",
                                            &format!("内部リンクの対象がありません: {nid}"),
                                        )
                                    })?;
                                let rel = text(reference, "path")?;
                                if !safe(root, &rel)?.is_file() {
                                    return Err(error("LINK", "関連資料ファイルがありません"));
                                }
                                target[0] = json!(format!("../{rel}"));
                                warnings.push(format!(
                                    "WARNING: 関連資料は出力範囲外です（相対リンクとして保持）: {}",
                                    text(reference, "title")?
                                ));
                            }
                        } else if url.starts_with("http:") || url.starts_with("https:") {
                            if image {
                                return Err(error(
                                    "IMAGE",
                                    "オフライン出力にはローカル画像が必要です",
                                ));
                            }
                        } else if url.starts_with('#') {
                        } else {
                            let rel = base.join(url.split('#').next().unwrap_or(""));
                            let mut parts = Vec::new();
                            for part in rel.components() {
                                match part {
                                    std::path::Component::Normal(v) => {
                                        parts.push(v.to_string_lossy().to_string())
                                    }
                                    std::path::Component::ParentDir => {
                                        if parts.pop().is_none() {
                                            return Err(error("PATH", "参照が作品の外です"));
                                        }
                                    }
                                    std::path::Component::CurDir => {}
                                    _ => return Err(error("PATH", "絶対参照は禁止です")),
                                }
                            }
                            let normalized = parts.join("/");
                            let path = safe(root, &normalized)?;
                            if !path.is_file() {
                                return Err(error(
                                    "LINK",
                                    &format!("参照がありません: {normalized}"),
                                ));
                            }
                            if image {
                                let filename = path.file_name().unwrap().to_string_lossy();
                                let assetdir = work.join("assets");
                                fs::create_dir_all(&assetdir).map_err(|e| e.to_string())?;
                                let dest = assetdir.join(format!("{}-{}", id(), filename));
                                fs::copy(path, &dest).map_err(|e| e.to_string())?;
                                target[0] = json!(format!(
                                    "assets/{}",
                                    dest.file_name().unwrap().to_string_lossy()
                                ));
                            }
                        }
                    }
                }
            }
        }
        for child in obj.values_mut() {
            walk_blocks(child, root, base, work, included, warnings)?;
        }
    } else if let Some(a) = v.as_array_mut() {
        for child in a {
            walk_blocks(child, root, base, work, included, warnings)?;
        }
    }
    Ok(())
}
fn libreoffice_path_arg(path: &Path) -> String {
    // Rust's canonical Windows paths may have a verbatim prefix. It is a
    // filesystem namespace marker, not part of a file URL's authority/path.
    let normalized = path.to_string_lossy().replace('\\', "/");
    if let Some(unc) = normalized.strip_prefix("//?/UNC/") {
        format!("//{unc}")
    } else {
        normalized
            .strip_prefix("//?/")
            .unwrap_or(&normalized)
            .to_owned()
    }
}

fn libreoffice_profile_url(profile: &Path) -> String {
    let normalized = libreoffice_path_arg(profile);
    let encoded = normalized
        .bytes()
        .map(|b| {
            if b.is_ascii_alphanumeric() || b"/:-._".contains(&b) {
                (b as char).to_string()
            } else {
                format!("%{b:02X}")
            }
        })
        .collect::<String>();
    if encoded.starts_with("//") {
        format!("file:{encoded}")
    } else if encoded.starts_with('/') {
        format!("file://{encoded}")
    } else {
        format!("file:///{encoded}")
    }
}

struct LibreOfficeProfile(PathBuf);
impl LibreOfficeProfile {
    fn create() -> Result<Self> {
        // LibreOffice creates deeply nested configuration files. A profile
        // inside the project/job path can exceed Windows' legacy path limit.
        let path = std::env::temp_dir().join(format!("novel-lo-{}", uuid::Uuid::new_v4()));
        fs::create_dir(&path).map_err(|e| error("IO", &e.to_string()))?;
        Ok(Self(path))
    }
}
impl Drop for LibreOfficeProfile {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

#[allow(clippy::too_many_arguments)] // A private adapter entrypoint; the public API is engine-independent.
fn convert(
    root: &Path,
    work: &Path,
    out: &Path,
    tools: &Path,
    docs: &[(Value, String)],
    fmt: &str,
    p: &Value,
    title: &str,
    libreoffice: Option<&Path>,
    cancel: &AtomicBool,
    progress: &dyn Fn(u32),
) -> Result<Vec<String>> {
    let mut warnings = vec![];
    let included = included_documents(docs);
    if fmt == "pdf" && p["pdf_engine"] == "libreoffice" {
        let docx = work.join("lo-input.docx");
        warnings.extend(convert(
            root,
            work,
            &docx,
            tools,
            docs,
            "docx",
            p,
            title,
            libreoffice,
            cancel,
            progress,
        )?);
        let outputdir = work.join("libreoffice-output");
        fs::create_dir_all(&outputdir).map_err(|e| e.to_string())?;
        let bundled = tool_path(tools, "soffice");
        let engine = libreoffice
            .map(Path::to_path_buf)
            .or_else(|| std::env::var_os("NOVEL_LIBREOFFICE").map(PathBuf::from))
            .unwrap_or_else(|| {
                if bundled.is_file() {
                    bundled
                } else {
                    libreoffice_path()
                }
            });
        let profile = LibreOfficeProfile::create()?;
        let url = libreoffice_profile_url(&profile.0);
        run(
            Command::new(engine)
                .arg(format!("-env:UserInstallation={url}"))
                .args([
                    "--headless",
                    "--convert-to",
                    "pdf:writer_pdf_Export",
                    "--outdir",
                ])
                .arg(libreoffice_path_arg(&outputdir))
                .arg(libreoffice_path_arg(&docx)),
            cancel,
        )?;
        let pdf = outputdir.join("lo-input.pdf");
        if !pdf.is_file() {
            return Err(error("ENGINE", "LibreOfficeからPDFが生成されませんでした"));
        }
        if cancel.load(Ordering::SeqCst) {
            return Err(error("CANCELLED", "キャンセル"));
        }
        atomic(out, &fs::read(pdf).map_err(|e| e.to_string())?)?;
        return Ok(warnings);
    }
    let pandoc = tool_path(tools, "pandoc");
    let typst = tool_path(tools, "typst");
    if fmt == "md" {
        let content = docs
            .iter()
            .map(|(n, c)| format!("# {}\n\n{}", n["title"].as_str().unwrap(), c))
            .collect::<Vec<_>>()
            .join("\n\n---\n\n");
        return atomic(out, content.as_bytes()).map(|_| vec![]);
    }
    let mut blocks = vec![];
    let mut api = json!([1, 23, 1]);
    let mut first = true;
    if p["cover"].as_bool().unwrap_or(false) {
        blocks.push(json!({"t":"Header","c":[1,["",[],[]],[{"t":"Str","c":title}]]}));
        blocks.push(pagebreak(fmt));
    }
    for (n, c) in docs {
        if cancel.load(Ordering::SeqCst) {
            return Err(error("CANCELLED", "キャンセル"));
        }
        if n["kind"] == "chapter" || n["kind"] == "part" {
            if !first && p["chapter_break"].as_bool().unwrap_or(true) {
                blocks.push(pagebreak(fmt));
            }
            blocks.push(json!({"t":"Header","c":[1,[format!("scene-{}",n["id"].as_str().unwrap()),[],[]],[{"t":"Str","c":n["title"]}]]}));
            first = false;
        } else {
            blocks.push(
                json!({"t":"Div","c":[[format!("scene-{}",n["id"].as_str().unwrap()),[],[]],[]]}),
            );
            if !first {
                blocks.push(json!({"t":"HorizontalRule"}));
            }
            first = false;
        }
        if !c.is_empty() {
            let input = work.join("input.md");
            atomic(&input, c.as_bytes())?;
            let raw = run(
                Command::new(&pandoc)
                    .args(["-f", "markdown+hard_line_breaks", "-t", "json"])
                    .arg(&input),
                cancel,
            )?;
            let mut ast: Value = serde_json::from_slice(&raw).map_err(|e| e.to_string())?;
            validate_source_blocks(&ast["blocks"])?;
            crate::japanese::ruby_inlines(&mut ast["blocks"], fmt);
            api = ast["pandoc-api-version"].clone();
            let base = Path::new(n["path"].as_str().unwrap())
                .parent()
                .unwrap_or(Path::new(""));
            walk_blocks(
                &mut ast["blocks"],
                root,
                base,
                work,
                &included,
                &mut warnings,
            )?;
            blocks.extend(ast["blocks"].as_array().unwrap().iter().cloned());
        }
    }
    progress(45);
    let ast = work.join("document.json");
    write_json(
        &ast,
        &json!({"pandoc-api-version":api,"meta":{},"blocks":blocks}),
    )?;
    let temp = work.join(format!("output.{fmt}"));
    if fmt == "pdf" {
        let body = run(
            Command::new(&pandoc)
                .arg(&ast)
                .args(["-f", "json", "-t", "typst"]),
            cancel,
        )?;
        let paper = p["paper"].as_str().unwrap_or("a4");
        let margin = p["margin_mm"].as_f64().unwrap_or(25.);
        let size = p["font_size"].as_f64().unwrap_or(11.);
        let font = p["font"].as_str().unwrap_or("Noto Serif CJK JP");
        let leading = p["line_height"].as_f64().unwrap_or(1.8) - 1.0;
        let num = if p["page_numbers"].as_bool().unwrap_or(true) {
            "\"1\""
        } else {
            "none"
        };
        let header = if let Some(template) = p["pdf_template"].as_str().filter(|s| !s.is_empty()) {
            fs::read_to_string(safe(root, template)?).map_err(|e| e.to_string())?
        } else {
            format!("#set text(font: {}, lang: \"ja\", size: {size}pt)\n#set page(paper: \"{paper}\", margin: {margin}mm, numbering: {num})\n#set par(justify: true, leading: {leading}em)\n",serde_json::to_string(font).unwrap())
        };
        let source = work.join("document.typ");
        let mut content = header.into_bytes();
        content.extend(b"\n#let horizontalrule = line(length: 70%, stroke: 0.5pt)\n#let endnote(num, contents) = [#super[#num] #contents]\n");
        content.extend(b"#let novelruby(base, reading) = box(stack(dir: ttb, spacing: 0pt, align(center, text(size: 0.5em, reading)), align(center, base)))\n");
        content.extend(body);
        atomic(&source, &content)?;
        let fonts = tools.join("fonts");
        let available = run(
            Command::new(&typst)
                .arg("fonts")
                .arg("--font-path")
                .arg(&fonts),
            cancel,
        )?;
        if !String::from_utf8_lossy(&available).contains(font) {
            return Err(error("FONT", &format!("フォントが見つかりません: {font}")));
        }
        progress(65);
        run(
            Command::new(&typst)
                .args(["compile", "--root"])
                .arg(work)
                .arg("--font-path")
                .arg(&fonts)
                .arg(&source)
                .arg(&temp),
            cancel,
        )?;
    } else {
        let mut cmd = Command::new(&pandoc);
        cmd.current_dir(work)
            .arg(&ast)
            .args(["-f", "json", "-t", fmt, "--standalone"])
            .arg("-o")
            .arg(&temp);
        if fmt == "html" {
            cmd.arg("--embed-resources");
        }
        if matches!(fmt, "html" | "epub") {
            let direction = if p["writing_mode"] == "vertical" {
                "vertical-rl"
            } else {
                "horizontal-tb"
            };
            let leading = p["line_height"].as_f64().unwrap_or(1.8);
            let css = work.join("japanese.css");
            // The root establishes the initial scroll origin. Body-only vertical
            // layout can place the opening of a long book outside the viewport.
            atomic(&css, format!("html {{ writing-mode: {direction}; }} body {{ writing-mode: {direction}; margin: 1em; line-height: {leading}; line-break: strict; word-break: normal; overflow-wrap: break-word; font-family: serif; }} rt {{ font-size: 0.5em; }} ruby {{ ruby-align: center; }}").as_bytes())?;
            cmd.arg("--css=japanese.css").args(["-M", "lang=ja"]);
        }
        if fmt == "docx" {
            if let Some(reference) = p["reference_doc"].as_str().filter(|s| !s.is_empty()) {
                let r = safe(root, reference)?;
                if !r.is_file() {
                    return Err(error("TEMPLATE", "reference.docxがありません"));
                }
                let copied = work.join("reference.docx");
                fs::copy(r, &copied).map_err(|e| e.to_string())?;
                cmd.arg("--reference-doc=reference.docx");
            }
        }
        run(&mut cmd, cancel)?;
        if fmt == "docx" {
            patch_docx(&temp, p)?;
        }
    }
    progress(90);
    if cancel.load(Ordering::SeqCst) {
        return Err(error("CANCELLED", "キャンセル"));
    }
    atomic(out, &fs::read(temp).map_err(|e| e.to_string())?)?;
    Ok(warnings)
}
fn pagebreak(fmt: &str) -> Value {
    if fmt == "pdf" {
        json!({"t":"RawBlock","c":["typst","#pagebreak()"]})
    } else if fmt == "docx" {
        json!({"t":"RawBlock","c":["openxml","<w:p><w:r><w:br w:type=\"page\"/></w:r></w:p>"]})
    } else {
        json!({"t":"HorizontalRule"})
    }
}
fn patch_docx(path: &Path, p: &Value) -> Result<()> {
    use std::io::{Cursor, Write};
    let bytes = fs::read(path).map_err(|e| e.to_string())?;
    let mut zip = zip::ZipArchive::new(Cursor::new(bytes)).map_err(|e| e.to_string())?;
    let mut writer = zip::ZipWriter::new(Cursor::new(Vec::new()));
    let opt =
        zip::write::FileOptions::default().compression_method(zip::CompressionMethod::Deflated);
    let page_numbers = p["page_numbers"].as_bool().unwrap_or(true);
    for i in 0..zip.len() {
        let mut f = zip.by_index(i).map_err(|e| e.to_string())?;
        let name = f.name().to_string();
        let mut b = vec![];
        f.read_to_end(&mut b).map_err(|e| e.to_string())?;
        if name == "word/document.xml" {
            let mut s = String::from_utf8(b).map_err(|e| e.to_string())?;
            if p["writing_mode"] == "vertical" {
                // Pandoc's zero-width VML horizontal rule occupies an entire
                // page in vertical Writer layout. Use the equivalent native
                // paragraph border so scene separators remain in the flow.
                s = s.replace(
                    r#"<w:p><w:r><w:pict><v:rect style="width:0;height:1.5pt" o:hralign="center" o:hrstd="t" o:hr="t" /></w:pict></w:r></w:p>"#,
                    r#"<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1"/></w:pBdr></w:pPr></w:p>"#,
                );
            }
            let (w, h) = match p["paper"].as_str().unwrap_or("a4") {
                "a5" => (8391, 11906),
                "b5" => (9978, 14173),
                "us-letter" => (12240, 15840),
                _ => (11906, 16838),
            };
            let m = (p["margin_mm"].as_f64().unwrap_or(25.) * 1440. / 25.4).round() as i32;
            s = replace_xml_tag(s, "w:pgSz", &format!("<w:pgSz w:w=\"{w}\" w:h=\"{h}\"/>"));
            s=replace_xml_tag(s,"w:pgMar",&format!("<w:pgMar w:top=\"{m}\" w:right=\"{m}\" w:bottom=\"{m}\" w:left=\"{m}\" w:header=\"720\" w:footer=\"720\" w:gutter=\"0\"/>"));
            let direction = if p["writing_mode"] == "vertical" {
                "tbRl"
            } else {
                "lrTb"
            };
            s = replace_xml_tag(
                s,
                "w:textDirection",
                &format!("<w:textDirection w:val=\"{direction}\"/>"),
            );
            if page_numbers {
                s = replace_xml_tag(
                    s,
                    "w:footerReference",
                    r#"<w:footerReference w:type="default" r:id="rIdNovelPageNumbers"/>"#,
                );
            } else {
                while let Some(start) = s.find("<w:footerReference ") {
                    if let Some(end) = s[start..].find("/>") {
                        s.replace_range(start..start + end + 2, "");
                    } else {
                        break;
                    }
                }
            }
            b = s.into_bytes();
        } else if name == "word/_rels/document.xml.rels" && page_numbers {
            let s = String::from_utf8(b).map_err(|e| e.to_string())?;
            b=s.replace("</Relationships>",r#"<Relationship Id="rIdNovelPageNumbers" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="novel-footer.xml"/></Relationships>"#).into_bytes();
        } else if name == "[Content_Types].xml" && page_numbers {
            let s = String::from_utf8(b).map_err(|e| e.to_string())?;
            b=s.replace("</Types>",r#"<Override PartName="/word/novel-footer.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/></Types>"#).into_bytes();
        } else if name == "word/settings.xml"
            && p["reference_doc"].as_str().unwrap_or("").is_empty()
        {
            let mut s = String::from_utf8(b).map_err(|e| e.to_string())?;
            // Pandoc's built-in reference has no compatibilityMode. Word then
            // treats the file as a legacy document and asks to upgrade on Save
            // As. Use Word's current default mode for generated documents;
            // user-supplied reference documents keep their original settings.
            if !s.contains("compatibilityMode") {
                let mode = r#"<w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/>"#;
                if s.contains("</w:compat>") {
                    s = s.replace("</w:compat>", &format!("{mode}</w:compat>"));
                } else if s.contains("<w:compat/>") || s.contains("<w:compat />") {
                    s = replace_xml_tag(s, "w:compat", &format!("<w:compat>{mode}</w:compat>"));
                } else {
                    // compat precedes rsids and the later settings in CT_Settings.
                    let following = [
                        "w:docVars",
                        "w:rsids",
                        "m:mathPr",
                        "w:attachedSchema",
                        "w:themeFontLang",
                        "w:clrSchemeMapping",
                        "w:doNotIncludeSubdocsInStats",
                        "w:doNotAutoCompressPictures",
                        "w:forceUpgrade",
                        "w:captions",
                        "w:readModeInkLockDown",
                        "w:smartTagType",
                        "w:schemaLibrary",
                        "w:doNotEmbedSmartTags",
                        "w:decimalSymbol",
                        "w:listSeparator",
                    ];
                    let position = following
                        .iter()
                        .filter_map(|tag| s.find(&format!("<{tag}")))
                        .min()
                        .or_else(|| s.find("</w:settings>"))
                        .ok_or("DOCX settings closing tag missing")?;
                    s.insert_str(position, &format!("<w:compat>{mode}</w:compat>"));
                }
            }
            b = s.into_bytes();
        } else if name == "word/styles.xml" && p["reference_doc"].as_str().unwrap_or("").is_empty()
        {
            let mut s = String::from_utf8(b).map_err(|e| e.to_string())?;
            let font = p["font"]
                .as_str()
                .unwrap_or("Noto Serif CJK JP")
                .replace('&', "&amp;")
                .replace('"', "&quot;")
                .replace('<', "&lt;");
            let size = (p["font_size"].as_f64().unwrap_or(11.) * 2.).round() as i32;
            let line = (p["line_height"].as_f64().unwrap_or(1.8) * 240.).round() as i32;
            if let Some(start) = s.find("<w:pPrDefault>") {
                if let Some(end) = s[start..].find("</w:pPrDefault>") {
                    s.replace_range(start..start+end+15, &format!(r#"<w:pPrDefault><w:pPr><w:kinsoku/><w:overflowPunct/><w:spacing w:line="{line}" w:lineRule="auto"/></w:pPr></w:pPrDefault>"#));
                }
            }
            if let Some(start) = s.find("<w:rPrDefault>") {
                if let Some(end) = s[start..].find("</w:rPrDefault>") {
                    s.replace_range(start..start+end+15,&format!(r#"<w:rPrDefault><w:rPr><w:rFonts w:ascii="{font}" w:eastAsia="{font}" w:hAnsi="{font}" w:cs="{font}"/><w:sz w:val="{size}"/><w:szCs w:val="{size}"/><w:lang w:val="ja-JP" w:eastAsia="ja-JP"/></w:rPr></w:rPrDefault>"#));
                }
            }
            b = s.into_bytes();
        }
        writer.start_file(name, opt).map_err(|e| e.to_string())?;
        writer.write_all(&b).map_err(|e| e.to_string())?;
    }
    if page_numbers {
        writer
            .start_file("word/novel-footer.xml", opt)
            .map_err(|e| e.to_string())?;
        writer.write_all(br#"<?xml version="1.0" encoding="UTF-8"?><w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:fldSimple w:instr="PAGE"><w:r><w:t>1</w:t></w:r></w:fldSimple></w:p></w:ftr>"#).map_err(|e|e.to_string())?;
    }
    atomic(
        path,
        &writer.finish().map_err(|e| e.to_string())?.into_inner(),
    )
}
fn replace_xml_tag(mut s: String, tag: &str, replacement: &str) -> String {
    if let Some(start) = s.find(&format!("<{tag} ")) {
        if let Some(end) = s[start..].find("/>") {
            s.replace_range(start..start + end + 2, replacement);
        }
    } else if s.contains("<w:sectPr />") {
        s = s.replace(
            "<w:sectPr />",
            &format!("<w:sectPr>{replacement}</w:sectPr>"),
        );
    } else if s.contains("<w:sectPr/>") {
        s = s.replace(
            "<w:sectPr/>",
            &format!("<w:sectPr>{replacement}</w:sectPr>"),
        );
    } else {
        s = s.replace("</w:sectPr>", &format!("{replacement}</w:sectPr>"));
    }
    s
}

#[cfg(test)]
mod tests {
    #[test]
    fn libreoffice_profile_is_unique_and_removed_after_use() {
        let first = super::LibreOfficeProfile::create().unwrap();
        let second = super::LibreOfficeProfile::create().unwrap();
        assert_ne!(first.0, second.0);
        assert_eq!(first.0.parent(), Some(std::env::temp_dir().as_path()));
        let path = first.0.clone();
        assert!(path.is_dir());
        std::fs::write(path.join("test-state"), b"temporary").unwrap();
        drop(first);
        assert!(!path.exists());
        assert!(second.0.is_dir());
    }

    #[test]
    fn libreoffice_profiles_use_file_urls_without_windows_namespace_markers() {
        for (path, expected) in [
            (r"C:\work\profile", "file:///C:/work/profile"),
            (r"\\?\C:\work\profile", "file:///C:/work/profile"),
            (r"\\server\share\profile", "file://server/share/profile"),
            (
                r"\\?\UNC\server\share\profile",
                "file://server/share/profile",
            ),
            ("/tmp/profile", "file:///tmp/profile"),
            (
                r"C:\作品 #1\profile",
                "file:///C:/%E4%BD%9C%E5%93%81%20%231/profile",
            ),
            ("/tmp/100%/profile", "file:///tmp/100%25/profile"),
        ] {
            assert_eq!(
                super::libreoffice_profile_url(std::path::Path::new(path)),
                expected
            );
        }
    }
    use super::*;

    #[test]
    fn source_html_is_rejected_inside_nested_blocks_and_inlines() {
        for format in ["html", "html4", "html5"] {
            for raw in ["RawBlock", "RawInline"] {
                let ast = json!([{"t":"BlockQuote","c":[{"t":"Para","c":[
                    {"t":raw,"c":[format,"<img src=\"outside.txt\">"]}
                ]}]}]);
                assert!(validate_source_blocks(&ast)
                    .unwrap_err()
                    .starts_with("RESOURCE:"));
            }
        }
    }

    #[test]
    fn source_resource_attributes_are_rejected_on_native_nodes() {
        for name in ["src", "data-src", "poster", "data-background-image", "SRC"] {
            let ast = json!([{"t":"Div","c":[["",[],[[name,"outside.txt"]]],[]]}]);
            assert!(validate_source_blocks(&ast)
                .unwrap_err()
                .starts_with("RESOURCE:"));
        }
        validate_source_blocks(&json!([{"t":"Div","c":[
            ["section",["note"],[["data-description","unchanged"]]],[]
        ]}]))
        .unwrap();
    }

    #[test]
    fn source_validation_preserves_code_and_application_ruby_and_page_breaks() {
        let source = json!([
            {"t":"Para","c":[{"t":"Str","c":"｜漢字《かんじ》"},
                {"t":"Code","c":[["",[],[]],"<img src=\"example.png\">"]}]},
            {"t":"CodeBlock","c":[["",["html"],[]],"<img src=\"example.png\">"]}
        ]);
        validate_source_blocks(&source).unwrap();
        for format in ["html", "epub", "docx", "pdf"] {
            let mut ast = source.clone();
            crate::japanese::ruby_inlines(&mut ast, format);
            assert_eq!(ast[0]["c"][0]["t"], "RawInline");
            assert_eq!(ast[0]["c"][1], source[0]["c"][1]);
            assert_eq!(ast[1], source[1]);
            assert!(!pagebreak(format).is_null());
        }
    }

    #[test]
    fn record_write_failure_preserves_finished_artifact_and_reports_recovery() {
        let dir = tempfile::tempdir().unwrap();
        let jobs = Jobs::new(dir.path().into());
        jobs.records
            .lock()
            .unwrap()
            .insert("job".into(), dir.path().into());
        jobs.set("job", "succeeded", 100, None, Some("finished.pdf".into()));
        let record = jobs.status("job").unwrap();
        assert_eq!(record["state"], "succeeded");
        assert_eq!(record["artifacts"][0], "finished.pdf");
        assert!(record["diagnostics"][0]
            .as_str()
            .unwrap()
            .starts_with("IO:"));
    }
}

#[cfg(test)]
mod algorithm_tests {
    use super::*;
    fn legacy_selected(all: &[Value], selected: &[String], ordered: bool) -> Vec<Value> {
        fn include(n: &Value, all: &[Value], ids: &[String]) -> bool {
            if ids.is_empty() {
                return matches!(n["kind"].as_str(), Some("part" | "chapter" | "scene"));
            }
            let mut current = n;
            loop {
                if ids.contains(&current["id"].as_str().unwrap().to_string()) {
                    return true;
                }
                let parent = current["parent"].as_str().unwrap();
                if parent.is_empty() {
                    return false;
                }
                if let Some(p) = all.iter().find(|n| n["id"] == parent) {
                    current = p;
                } else {
                    return false;
                }
            }
        }
        let mut seen = std::collections::HashSet::new();
        if ordered && !selected.is_empty() {
            let mut out = vec![];
            for sid in selected {
                for n in all {
                    if include(n, all, std::slice::from_ref(sid))
                        && seen.insert(n["id"].as_str().unwrap())
                    {
                        out.push(n.clone());
                    }
                }
            }
            out
        } else {
            all.iter()
                .filter(|n| include(n, all, selected))
                .cloned()
                .collect()
        }
    }
    #[test]
    fn selected_ranges_preserve_empty_duplicate_child_parent_and_selected_order() {
        for mut code in 0usize..120 {
            let nodes:Vec<_>=(0usize..5).map(|i|{
                let choice=code%(i+1);code/=i+1;
                json!({"id":format!("n{i}"),"parent":if choice==i {String::new()}else{format!("n{choice}")},"order":0,"kind":if i%3==0 {"character"}else{"scene"}})
            }).collect();
            let all = crate::model::ordered_nodes(&nodes);
            for len in 0..=3 {
                for mut bits in 0usize..5usize.pow(len) {
                    let selected: Vec<_> = (0..len)
                        .map(|_| {
                            let id = format!("n{}", bits % 5);
                            bits /= 5;
                            id
                        })
                        .collect();
                    for ordered in [false, true] {
                        assert_eq!(
                            selected_nodes(&all, &selected, ordered).unwrap(),
                            legacy_selected(&all, &selected, ordered)
                        );
                    }
                }
            }
            assert_eq!(
                selected_nodes(&all, &["absent".into()], false).unwrap_err(),
                error("NOT_FOUND", "出力範囲が無効です")
            );
        }
    }
    fn legacy_walk_blocks(
        v: &mut Value,
        root: &Path,
        base: &Path,
        work: &Path,
        all: &[(Value, String)],
        warnings: &mut Vec<String>,
    ) -> Result<()> {
        if let Some(obj) = v.as_object_mut() {
            if obj.get("t").and_then(Value::as_str) == Some("Image")
                || obj.get("t").and_then(Value::as_str) == Some("Link")
            {
                let image = obj["t"] == "Image";
                if let Some(c) = obj.get_mut("c").and_then(Value::as_array_mut) {
                    if let Some(target) = c.last_mut().and_then(Value::as_array_mut) {
                        if let Some(url) = target[0].as_str() {
                            let url = url.to_string();
                            if let Some(nid) = url.strip_prefix("novel:") {
                                if let Some((n, _)) = all.iter().find(|(n, _)| n["id"] == nid) {
                                    target[0] =
                                        json!(format!("#scene-{}", n["id"].as_str().unwrap()));
                                } else {
                                    let structure =
                                        read_json(&safe(root, ".novel/structure.json")?)?;
                                    let reference = structure["nodes"]
                                        .as_array()
                                        .ok_or("SCHEMA: nodes")?
                                        .iter()
                                        .find(|n| n["id"] == nid)
                                        .ok_or_else(|| {
                                            error(
                                                "LINK",
                                                &format!("内部リンクの対象がありません: {nid}"),
                                            )
                                        })?;
                                    let rel = text(reference, "path")?;
                                    if !safe(root, &rel)?.is_file() {
                                        return Err(error("LINK", "関連資料ファイルがありません"));
                                    }
                                    target[0] = json!(format!("../{rel}"));
                                    warnings.push(format!(
                                    "WARNING: 関連資料は出力範囲外です（相対リンクとして保持）: {}",
                                    text(reference, "title")?
                                ));
                                }
                            } else if url.starts_with("http:") || url.starts_with("https:") {
                                if image {
                                    return Err(error(
                                        "IMAGE",
                                        "オフライン出力にはローカル画像が必要です",
                                    ));
                                }
                            } else if url.starts_with('#') {
                            } else {
                                let rel = base.join(url.split('#').next().unwrap_or(""));
                                let mut parts = Vec::new();
                                for part in rel.components() {
                                    match part {
                                        std::path::Component::Normal(v) => {
                                            parts.push(v.to_string_lossy().to_string())
                                        }
                                        std::path::Component::ParentDir => {
                                            if parts.pop().is_none() {
                                                return Err(error("PATH", "参照が作品の外です"));
                                            }
                                        }
                                        std::path::Component::CurDir => {}
                                        _ => return Err(error("PATH", "絶対参照は禁止です")),
                                    }
                                }
                                let normalized = parts.join("/");
                                let path = safe(root, &normalized)?;
                                if !path.is_file() {
                                    return Err(error(
                                        "LINK",
                                        &format!("参照がありません: {normalized}"),
                                    ));
                                }
                                if image {
                                    let filename = path.file_name().unwrap().to_string_lossy();
                                    let assetdir = work.join("assets");
                                    fs::create_dir_all(&assetdir).map_err(|e| e.to_string())?;
                                    let dest = assetdir.join(format!("{}-{}", id(), filename));
                                    fs::copy(path, &dest).map_err(|e| e.to_string())?;
                                    target[0] = json!(format!(
                                        "assets/{}",
                                        dest.file_name().unwrap().to_string_lossy()
                                    ));
                                }
                            }
                        }
                    }
                }
            }
            for child in obj.values_mut() {
                legacy_walk_blocks(child, root, base, work, all, warnings)?;
            }
        } else if let Some(a) = v.as_array_mut() {
            for child in a {
                legacy_walk_blocks(child, root, base, work, all, warnings)?;
            }
        }
        Ok(())
    }
    #[test]
    fn indexed_links_keep_first_match_warnings_errors_and_fresh_external_structure() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        fs::create_dir(root.join(".novel")).unwrap();
        fs::create_dir(root.join("manuscript")).unwrap();
        fs::write(root.join("manuscript/external.md"), "本文").unwrap();
        let docs = vec![
            (json!({"id":"inside","title":"first"}), String::new()),
            (json!({"id":"inside","title":"last"}), String::new()),
        ];
        let included = included_documents(&docs);
        assert_eq!(included["inside"]["title"], "first");
        for title in ["外部 初版", "外部 更新版"] {
            fs::write(root.join(".novel/structure.json"),serde_json::to_vec(&json!({"nodes":[{"id":"external","path":"manuscript/external.md","title":title}]})).unwrap()).unwrap();
            let ast = json!([{"t":"Link","c":[[],[],["novel:inside",""]]},{"t":"Link","c":[[],[],["novel:external",""]]},{"t":"Link","c":[[],[],["novel:absent",""]]}]);
            let mut old = ast.clone();
            let mut new = ast;
            let mut old_warnings = vec![];
            let mut warnings = vec![];
            let expected = legacy_walk_blocks(
                &mut old,
                root,
                Path::new("manuscript"),
                root,
                &docs,
                &mut old_warnings,
            );
            assert_eq!(
                walk_blocks(
                    &mut new,
                    root,
                    Path::new("manuscript"),
                    root,
                    &included,
                    &mut warnings
                ),
                expected
            );
            assert_eq!(new, old);
            assert_eq!(warnings, old_warnings);
            assert!(warnings[0].contains(title));
        }
    }
}
