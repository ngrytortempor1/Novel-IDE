use crate::storage::*;
use serde_json::{json, Value};
use std::{fs, io::Read, path::Path};
pub fn backup(root: &Path) -> Result<Value> {
    let dest = safe(root, &format!("backups/{}-{}.zip", timestamp(), id()))?;
    fs::create_dir_all(dest.parent().ok_or("PATH: backup")?).map_err(|e| e.to_string())?;
    let temp = safe(root, &format!("backups/.{}.tmp", id()))?;
    let result = (|| {
        // Write ZIP entries through bounded buffers. A long workspace must not
        // allocate both all source bytes and the complete compressed archive.
        let output = fs::OpenOptions::new()
            .write(true)
            .read(true)
            .create_new(true)
            .open(&temp)
            .map_err(|e| e.to_string())?;
        let mut writer = zip::ZipWriter::new(output);
        let mut entries = 0;
        let mut total = 0u64;
        let opt =
            zip::write::FileOptions::default().compression_method(zip::CompressionMethod::Deflated);
        for entry in walkdir::WalkDir::new(root)
            .follow_links(false)
            .into_iter()
            .filter_entry(|e| {
                let Ok(relative) = e.path().strip_prefix(root) else {
                    return false;
                };
                let parts = relative.iter().collect::<Vec<_>>();
                // Only generated storage is excluded. User folders with the
                // same names (and a workspace itself named "backups") are data.
                !(parts.len() == 1 && matches!(parts[0].to_str(), Some("backups" | ".world-forks"))
                    || parts.len() == 4
                        && parts[0] == "projects"
                        && parts[2] == ".novel"
                        && parts[3] == "export-jobs")
            })
        {
            let entry = entry.map_err(|e| e.to_string())?;
            if is_link(&fs::symlink_metadata(entry.path()).map_err(|e| e.to_string())?) {
                return Err(error(
                    "PATH",
                    "バックアップにシンボリックリンクを含められません",
                ));
            }
            let rel = entry
                .path()
                .strip_prefix(root)
                .map_err(|e| e.to_string())?
                .to_string_lossy()
                .replace('\\', "/");
            if rel.is_empty() {
                continue;
            }
            entries += 1;
            if entries > 100_000 {
                return Err(error("LIMIT", "バックアップの項目数上限です"));
            }
            if entry.file_type().is_dir() {
                writer.add_directory(rel, opt).map_err(|e| e.to_string())?;
            } else if entry.file_type().is_file() {
                writer.start_file(rel, opt).map_err(|e| e.to_string())?;
                let input = fs::File::open(entry.path()).map_err(|e| e.to_string())?;
                let copied = std::io::copy(
                    &mut input.take(2_000_000_001u64.saturating_sub(total)),
                    &mut writer,
                )
                .map_err(|e| e.to_string())?;
                total += copied;
                if total > 2_000_000_000 {
                    return Err(error("LIMIT", "バックアップの展開容量上限です"));
                }
            }
        }
        let file = writer.finish().map_err(|e| e.to_string())?;
        file.sync_all().map_err(|e| e.to_string())?;
        let bytes = file.metadata().map_err(|e| e.to_string())?.len();
        if bytes > 512_000_000 {
            return Err(error("LIMIT", "復元可能なバックアップ容量を超えています"));
        }
        drop(file);
        replace(&temp, &dest)?;
        Ok(json!({"path":dest.to_string_lossy(),"bytes":bytes}))
    })();
    if result.is_err() {
        let _ = fs::remove_file(&temp);
    }
    result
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
            if f.is_dir() {
                fs::create_dir_all(dest).map_err(|e| e.to_string())?;
                continue;
            }
            let mut b = vec![];
            f.read_to_end(&mut b).map_err(|e| e.to_string())?;
            atomic(&dest, &b)?;
        }
        let projects = safe(&stage, "projects")?;
        // Older backups recorded files only, so a workspace containing just
        // settings/libraries (or no data yet) has no projects entry at all.
        if !projects.exists()
            && (z.is_empty()
                || safe(&stage, "settings.json")?.is_file()
                || safe(&stage, "libraries")?.is_dir())
        {
            fs::create_dir_all(&projects).map_err(|e| e.to_string())?;
        }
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
            // Also repair the known empty storage directories omitted by
            // legacy archives before making the restored project visible.
            for directory in crate::model::PROJECT_DIRECTORIES {
                fs::create_dir_all(safe(&e.path(), directory)?).map_err(|e| e.to_string())?;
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
                for directory in crate::library::LIBRARY_DIRECTORIES {
                    fs::create_dir_all(safe(&entry.path(), directory)?)
                        .map_err(|e| e.to_string())?;
                }
                restored.push((entry.path(), dest, lid));
            }
        }
        let mut moves = restored
            .iter()
            .map(|(src, dest, _)| (src.clone(), dest.clone()))
            .collect::<Vec<_>>();
        let settings = safe(&stage, "settings.json")?;
        let settings_dest = safe(root, "settings.json")?;
        if settings.is_file() && !settings_dest.exists() {
            // Prepare settings before committing anything. Existing workspace
            // settings remain authoritative, including when archived settings
            // cannot be parsed.
            crate::settings::get(&stage)?;
            moves.push((settings, settings_dest));
        }
        fs::create_dir_all(safe(root, "libraries")?).map_err(|e| e.to_string())?;
        for (moved, (src, dest)) in moves.iter().enumerate() {
            if let Err(err) = fs::rename(src, dest) {
                for (original, committed) in moves.iter().take(moved).rev() {
                    let _ = fs::rename(committed, original);
                }
                return Err(err.to_string());
            }
        }
        Ok(
            json!({"restored":restored.iter().take(project_count).map(|(_,_,pid)|pid).collect::<Vec<_>>()}),
        )
    })();
    let _ = fs::remove_dir_all(stage);
    result
}
