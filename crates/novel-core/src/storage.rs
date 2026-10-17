use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    fs::{self, OpenOptions},
    io::Write,
    path::{Component, Path, PathBuf},
};
use uuid::Uuid;
pub type Result<T> = std::result::Result<T, String>;
pub fn hash(data: &[u8]) -> String {
    format!("{:x}", Sha256::digest(data))
}
pub fn id() -> String {
    Uuid::new_v4().to_string()
}
pub fn error(code: &str, message: &str) -> String {
    format!("{code}: {message}")
}
pub fn tool_path(root: &Path, name: &str) -> PathBuf {
    root.join("bin").join(if cfg!(windows) {
        format!("{name}.exe")
    } else {
        name.into()
    })
}
pub fn is_link(metadata: &fs::Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        // Include junctions and other reparse points, not just symlinks.
        metadata.file_attributes() & 0x400 != 0
    }
    #[cfg(not(windows))]
    {
        metadata.file_type().is_symlink()
    }
}
pub fn safe(root: &Path, relative: &str) -> Result<PathBuf> {
    let p = Path::new(relative);
    if relative.is_empty()
        || p.is_absolute()
        || relative.contains('\\')
        || relative.contains(':')
        || relative.contains('\0')
        || p.components().any(|c| !matches!(c, Component::Normal(_)))
    {
        return Err(error("PATH", "ルート外のパスは禁止です"));
    }
    let mut out = root.to_path_buf();
    for c in p.components() {
        let name = c.as_os_str().to_string_lossy();
        let base = name.split('.').next().unwrap_or("").to_ascii_uppercase();
        if name.ends_with(['.', ' '])
            || name.chars().any(|c| c < ' ' || "<>\"|?*".contains(c))
            || [
                "CON", "PRN", "AUX", "NUL", "CONIN$", "CONOUT$", "COM¹", "COM²", "COM³", "LPT¹",
                "LPT²", "LPT³",
            ]
            .contains(&base.as_str())
            || (base.len() == 4
                && (base.starts_with("COM") || base.starts_with("LPT"))
                && matches!(base.as_bytes()[3], b'1'..=b'9'))
        {
            return Err(error(
                "PATH",
                "Windowsでも利用できるファイル名を指定してください",
            ));
        }
        out.push(c);
        if let Ok(m) = fs::symlink_metadata(&out) {
            if is_link(&m) {
                return Err(error("PATH", "シンボリックリンクは禁止です"));
            }
        }
    }
    Ok(out)
}
pub fn atomic(path: &Path, data: &[u8]) -> Result<()> {
    let parent = path.parent().ok_or("PATH: parent")?;
    fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    let temp = parent.join(format!(".{}.tmp", id()));
    let result = (|| {
        let mut f = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&temp)
            .map_err(|e| e.to_string())?;
        f.write_all(data).map_err(|e| e.to_string())?;
        f.sync_all().map_err(|e| e.to_string())?;
        replace(&temp, path)?;
        #[cfg(unix)]
        fs::File::open(parent)
            .and_then(|f| f.sync_all())
            .map_err(|e| e.to_string())?;
        Ok(())
    })();
    if result.is_err() {
        let _ = fs::remove_file(temp);
    }
    result
}
pub(crate) fn replace(source: &Path, target: &Path) -> Result<()> {
    #[cfg(windows)]
    {
        use std::os::windows::ffi::OsStrExt;
        use windows_sys::Win32::Storage::FileSystem::{
            MoveFileExW, MOVEFILE_REPLACE_EXISTING, MOVEFILE_WRITE_THROUGH,
        };
        let source: Vec<_> = source.as_os_str().encode_wide().chain(Some(0)).collect();
        let target: Vec<_> = target.as_os_str().encode_wide().chain(Some(0)).collect();
        if unsafe {
            MoveFileExW(
                source.as_ptr(),
                target.as_ptr(),
                MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH,
            )
        } == 0
        {
            return Err(std::io::Error::last_os_error().to_string());
        }
        Ok(())
    }
    #[cfg(not(windows))]
    {
        fs::rename(source, target).map_err(|e| e.to_string())
    }
}
pub fn read_json(path: &Path) -> Result<Value> {
    serde_json::from_slice(&fs::read(path).map_err(|e| e.to_string())?).map_err(|e| e.to_string())
}
pub fn write_json(path: &Path, data: &Value) -> Result<()> {
    atomic(
        path,
        &serde_json::to_vec_pretty(data).map_err(|e| e.to_string())?,
    )
}
pub fn text(v: &Value, name: &str) -> Result<String> {
    v[name]
        .as_str()
        .map(str::to_owned)
        .ok_or_else(|| error("SCHEMA", &format!("{name} は文字列です")))
}
pub fn timestamp() -> u128 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis()
}
static MONOTONIC: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
pub fn snapshot(root: &Path, doc: &str, content: &str) -> Result<String> {
    let dir = safe(root, &format!(".novel/history/{doc}"))?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let name = format!(
        "{}-{:08}-{}.md",
        timestamp(),
        MONOTONIC.fetch_add(1, std::sync::atomic::Ordering::SeqCst),
        id()
    );
    atomic(&dir.join(&name), content.as_bytes())?;
    let mut files = fs::read_dir(&dir)
        .map_err(|e| e.to_string())?
        .filter_map(|e| e.ok())
        .collect::<Vec<_>>();
    files.sort_by_key(|e| e.file_name());
    let remove = files.len().saturating_sub(100);
    for f in files.into_iter().take(remove) {
        fs::remove_file(f.path()).map_err(|e| e.to_string())?;
    }
    Ok(name)
}
pub fn read_document(root: &Path, path: &str) -> Result<Value> {
    use std::io::Read;
    let file = fs::File::open(safe(root, path)?).map_err(|e| e.to_string())?;
    let mut bytes = Vec::new();
    file.take(20_000_001)
        .read_to_end(&mut bytes)
        .map_err(|e| e.to_string())?;
    if bytes.len() > 20_000_000 {
        return Err(error("LIMIT", "原稿はUTF-8で20MBまでです"));
    }
    let content =
        String::from_utf8(bytes).map_err(|_| error("SCHEMA", "原稿はUTF-8で保存してください"))?;
    Ok(
        json!({"revision":hash(content.as_bytes()),"eol":if content.contains("\r\n") {"CRLF"} else {"LF"},"content":content}),
    )
}
pub fn document_revision(root: &Path, path: &str) -> Result<String> {
    use std::io::Read;
    let file = fs::File::open(safe(root, path)?).map_err(|e| e.to_string())?;
    let mut reader = file.take(20_000_001);
    let mut digest = Sha256::new();
    let mut buffer = [0; 65536];
    let mut total = 0;
    loop {
        let count = reader.read(&mut buffer).map_err(|e| e.to_string())?;
        if count == 0 {
            break;
        }
        total += count;
        if total > 20_000_000 {
            return Err(error("LIMIT", "原稿はUTF-8で20MBまでです"));
        }
        digest.update(&buffer[..count]);
    }
    Ok(format!("{:x}", digest.finalize()))
}
// Only Electron Main's OS chooser calls these private UI-actor operations.
pub fn selected_file(p: &serde_json::Value, limit: u64) -> Result<Vec<u8>> {
    let file = text(p, "file_path")?;
    let path = Path::new(&file);
    if !path.is_absolute() {
        return Err(error("PATH", "選択したファイルが無効です"));
    }
    let metadata = std::fs::metadata(path).map_err(|e| e.to_string())?;
    if !metadata.is_file() || metadata.len() > limit {
        return Err(error("LIMIT", "選択ファイルのサイズ上限"));
    }
    let mut reader = fs::File::open(path).map_err(|e| e.to_string())?;
    let mut bytes = vec![];
    std::io::Read::read_to_end(&mut std::io::Read::take(&mut reader, limit + 1), &mut bytes)
        .map_err(|e| e.to_string())?;
    if bytes.len() as u64 > limit {
        return Err(error("LIMIT", "選択ファイルのサイズ上限"));
    }
    Ok(bytes)
}

#[cfg(test)]
mod tests {
    use super::*;
    use proptest::prelude::*;
    #[test]
    fn rejects_traversal() {
        let d = tempfile::tempdir().unwrap();
        for p in ["../x", "/etc/passwd", "a/../b", "a\\b", "C:x", ""] {
            assert!(safe(d.path(), p).is_err(), "{p}");
        }
    }
    #[test]
    fn preserves_utf8() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("原稿.md");
        atomic(&p, "　日本語\r\n\r\n続き……".as_bytes()).unwrap();
        assert_eq!(fs::read_to_string(p).unwrap(), "　日本語\r\n\r\n続き……");
    }
    #[test]
    fn replaces_existing_without_losing_unicode_or_eol() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("日本語 原稿.md");
        atomic(&p, "旧い版。".as_bytes()).unwrap();
        atomic(&p, "　新しい版。\r\n非BMP：𠮷、結合：é。".as_bytes()).unwrap();
        assert_eq!(
            fs::read_to_string(&p).unwrap(),
            "　新しい版。\r\n非BMP：𠮷、結合：é。"
        );
        assert_eq!(fs::read_dir(d.path()).unwrap().count(), 1);
    }
    #[test]
    fn rejects_windows_aliases_for_portable_projects() {
        let d = tempfile::tempdir().unwrap();
        for name in [
            "assets/CON.txt",
            "assets/nul.PNG",
            "LPT1.md",
            "COM9.md",
            "name.",
            "name ",
            "a?.md",
            "a*.md",
            "a\n.md",
        ] {
            assert!(safe(d.path(), name).is_err(), "{name}");
        }
        assert!(safe(d.path(), "assets/日本語 空白.png").is_ok());
    }
    #[cfg(windows)]
    #[test]
    fn sharing_violation_preserves_last_saved_version() {
        use std::os::windows::fs::OpenOptionsExt;
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("原稿.md");
        atomic(&p, "保存済み。".as_bytes()).unwrap();
        let held = OpenOptions::new()
            .read(true)
            .share_mode(1)
            .open(&p)
            .unwrap();
        assert!(atomic(&p, "保存失敗。".as_bytes()).is_err());
        assert_eq!(fs::read_to_string(&p).unwrap(), "保存済み。");
        assert_eq!(fs::read_dir(d.path()).unwrap().count(), 1);
        drop(held);
        atomic(&p, "再保存。".as_bytes()).unwrap();
    }
    #[cfg(unix)]
    #[test]
    fn rejects_symlinks() {
        let d = tempfile::tempdir().unwrap();
        std::os::unix::fs::symlink("/tmp", d.path().join("link")).unwrap();
        assert!(safe(d.path(), "link/a").is_err());
    }
    proptest! { #[test] fn atomic_roundtrip(s in ".{0,2000}") { let d=tempfile::tempdir().unwrap(); let p=d.path().join("doc.md"); atomic(&p,s.as_bytes()).unwrap(); prop_assert_eq!(fs::read_to_string(p).unwrap(),s); } }
}
