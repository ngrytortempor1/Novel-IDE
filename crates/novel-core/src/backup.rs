use crate::storage::*;
use serde_json::{json, Value};
use std::{
    fs,
    io::{Read, Write},
    path::Path,
};
pub fn backup(root: &Path) -> Result<Value> {
    let mut writer = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
    let opt =
        zip::write::FileOptions::default().compression_method(zip::CompressionMethod::Deflated);
    for entry in walkdir::WalkDir::new(root)
        .follow_links(false)
        .into_iter()
        .filter_entry(|e| {
            !["backups", "export-jobs", ".world-forks"]
                .contains(&e.file_name().to_string_lossy().as_ref())
        })
    {
        let entry = entry.map_err(|e| e.to_string())?;
        if is_link(&fs::symlink_metadata(entry.path()).map_err(|e| e.to_string())?) {
            return Err(error(
                "PATH",
                "バックアップにシンボリックリンクを含められません",
            ));
        }
        if entry.file_type().is_file() {
            let rel = entry
                .path()
                .strip_prefix(root)
                .map_err(|e| e.to_string())?
                .to_string_lossy()
                .replace('\\', "/");
            writer.start_file(rel, opt).map_err(|e| e.to_string())?;
            let bytes = fs::read(entry.path()).map_err(|e| e.to_string())?;
            writer.write_all(&bytes).map_err(|e| e.to_string())?;
        }
    }
    let bytes = writer.finish().map_err(|e| e.to_string())?.into_inner();
    let dest = safe(root, &format!("backups/{}-{}.zip", timestamp(), id()))?;
    atomic(&dest, &bytes)?;
    Ok(json!({"path":dest.to_string_lossy(),"bytes":bytes.len()}))
}
pub fn restore(root: &Path, data: &[u8]) -> Result<Value> {
    if data.len() > 512_000_000 {
        return Err(error("LIMIT", "バックアップが大きすぎます"));
    }
    let mut z = zip::ZipArchive::new(std::io::Cursor::new(data)).map_err(|e| e.to_string())?;
    let stage = safe(root, &format!(".restore-{}", id()))?;
    fs::create_dir_all(&stage).map_err(|e| e.to_string())?;
    let result = (|| {
        if z.len() > 100_000 {
            return Err(error("LIMIT", "展開ファイル数上限"));
        }
        let mut total = 0u64;
        let mut names = std::collections::HashSet::new();
        for i in 0..z.len() {
            let mut f = z.by_index(i).map_err(|e| e.to_string())?;
            if f.is_dir() {
                continue;
            }
            total += f.size();
            if total > 2_000_000_000 {
                return Err(error("LIMIT", "展開上限を超えています"));
            }
            if f.unix_mode().is_some_and(|m| m & 0o170000 == 0o120000) {
                return Err(error("PATH", "ZIP symlinkは禁止です"));
            }
            let dest = safe(&stage, f.name())?;
            if !names.insert(f.name().to_uppercase()) {
                return Err(error(
                    "PATH",
                    "同名／大文字小文字だけ異なるZIP項目は復元できません",
                ));
            }
            let mut b = vec![];
            f.read_to_end(&mut b).map_err(|e| e.to_string())?;
            atomic(&dest, &b)?;
        }
        let projects = safe(&stage, "projects")?;
        if !projects.is_dir() {
            return Err(error("SCHEMA", "ワークスペース形式ではありません"));
        }
        let mut restored = vec![];
        for e in fs::read_dir(&projects).map_err(|e| e.to_string())? {
            let e = e.map_err(|e| e.to_string())?;
            let pid = e.file_name().to_string_lossy().to_string();
            let dest = safe(root, &format!("projects/{pid}"))?;
            if dest.exists() {
                return Err(error(
                    "CONFLICT",
                    "同じ作品IDが存在します。空のワークスペースへ復元してください",
                ));
            }
            let meta =
                fs::read_to_string(safe(&e.path(), "project.toml")?).map_err(|e| e.to_string())?;
            let m: toml::Value = toml::from_str(&meta).map_err(|e| e.to_string())?;
            if m.get("schema_version").and_then(toml::Value::as_integer) != Some(1) {
                return Err(error("VERSION", "未対応のバックアップ"));
            }
            uuid::Uuid::parse_str(&pid).map_err(|_| error("SCHEMA", "作品IDが不正です"))?;
            if m.get("project_id").and_then(toml::Value::as_str) != Some(pid.as_str()) {
                return Err(error("SCHEMA", "作品IDが一致しません"));
            }
            let structure = read_json(&safe(&e.path(), ".novel/structure.json")?)?;
            crate::model::validate_structure(&structure)?;
            for n in structure["nodes"].as_array().unwrap() {
                let doc = safe(&e.path(), n["path"].as_str().unwrap())?;
                fs::read_to_string(doc).map_err(|e| e.to_string())?;
            }
            restored.push((e.path(), dest, pid));
        }
        let project_count = restored.len();
        let library_dir = safe(&stage, "libraries")?;
        if library_dir.is_dir() {
            for entry in fs::read_dir(&library_dir).map_err(|e| e.to_string())? {
                let entry = entry.map_err(|e| e.to_string())?;
                let lid = entry.file_name().to_string_lossy().to_string();
                uuid::Uuid::parse_str(&lid).map_err(|_| error("SCHEMA", "資料庫ID"))?;
                let dest = safe(root, &format!("libraries/{lid}"))?;
                if dest.exists() {
                    return Err(error("CONFLICT", "同じ資料庫が存在します"));
                }
                let meta = read_json(&safe(&entry.path(), "library.json")?)?;
                if meta["schema_version"] != 1 || meta["id"] != lid {
                    return Err(error("VERSION", "資料庫のバックアップ形式"));
                }
                crate::library::recover(&entry.path())?;
                restored.push((entry.path(), dest, lid));
            }
        }
        fs::create_dir_all(safe(root, "libraries")?).map_err(|e| e.to_string())?;
        for (moved, (src, dest, _)) in restored.iter().enumerate() {
            if let Err(err) = fs::rename(src, dest) {
                for (original, committed, _) in restored.iter().take(moved).rev() {
                    let _ = fs::rename(committed, original);
                }
                return Err(err.to_string());
            }
        }
        let settings = safe(&stage, "settings.json")?;
        if settings.is_file() && !safe(root, "settings.json")?.exists() {
            let values = read_json(&settings)?;
            write_json(&safe(root, "settings.json")?, &values)?;
        }
        Ok(
            json!({"restored":restored.iter().take(project_count).map(|(_,_,pid)|pid).collect::<Vec<_>>()}),
        )
    })();
    let _ = fs::remove_dir_all(stage);
    result
}
