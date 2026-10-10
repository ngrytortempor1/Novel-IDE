//! Independent process-tree sampler. Never reads commands, paths or process contents.
use serde::Serialize;
use std::{
    collections::{HashMap, HashSet},
    io::{self, Read, Write},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    },
    time::{Duration, SystemTime, UNIX_EPOCH},
};

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Usage {
    pid: u32,
    parent_pid: u32,
    resident_bytes: u64,
    private_bytes: Option<u64>,
}

fn descendants(root: u32, parents: &[(u32, u32)]) -> HashSet<u32> {
    let mut selected = HashSet::from([root]);
    for _ in 0..parents.len() {
        let before = selected.len();
        for &(pid, parent) in parents {
            if selected.contains(&parent) {
                selected.insert(pid);
            }
        }
        if before == selected.len() {
            break;
        }
    }
    selected
}

#[cfg(target_os = "linux")]
fn sample(root: u32) -> io::Result<(Vec<Usage>, bool)> {
    let mut rows = Vec::new();
    for entry in std::fs::read_dir("/proc")?.flatten() {
        let Some(pid) = entry
            .file_name()
            .to_str()
            .and_then(|s| s.parse::<u32>().ok())
        else {
            continue;
        };
        let Ok(stat) = std::fs::read_to_string(entry.path().join("stat")) else {
            continue;
        };
        // comm can contain spaces and ')'; numeric fields start after its last ')'.
        let Some(tail) = stat.rsplit_once(')').map(|(_, t)| t) else {
            continue;
        };
        let Some(parent) = tail
            .split_whitespace()
            .nth(1)
            .and_then(|s| s.parse::<u32>().ok())
        else {
            continue;
        };
        rows.push((pid, parent));
    }
    if !rows.iter().any(|&(pid, _)| pid == root) {
        return Err(io::ErrorKind::NotFound.into());
    }
    let selected = descendants(root, &rows);
    let page_size = unsafe { libc::sysconf(libc::_SC_PAGESIZE) };
    if page_size <= 0 {
        return Err(io::Error::last_os_error());
    }
    let mut complete = selected.len() <= 512;
    let mut usage = Vec::new();
    for (pid, parent_pid) in rows
        .into_iter()
        .filter(|(pid, _)| selected.contains(pid))
        .take(512)
    {
        let resident = std::fs::read_to_string(format!("/proc/{pid}/statm"))
            .ok()
            .and_then(|s| {
                s.split_whitespace()
                    .nth(1)
                    .and_then(|n| n.parse::<u64>().ok())
            });
        if let Some(pages) = resident {
            usage.push(Usage {
                pid,
                parent_pid,
                resident_bytes: pages.saturating_mul(page_size as u64),
                private_bytes: None,
            });
        } else if std::path::Path::new(&format!("/proc/{pid}")).exists() {
            complete = false;
        }
    }
    Ok((usage, complete))
}

#[cfg(windows)]
fn sample(root: u32) -> io::Result<(Vec<Usage>, bool)> {
    use windows_sys::Win32::{
        Foundation::{CloseHandle, INVALID_HANDLE_VALUE},
        System::{
            Diagnostics::ToolHelp::{
                CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W,
                TH32CS_SNAPPROCESS,
            },
            ProcessStatus::{
                K32GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS, PROCESS_MEMORY_COUNTERS_EX,
            },
            Threading::{OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION},
        },
    };
    let snapshot = unsafe { CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) };
    if snapshot == INVALID_HANDLE_VALUE {
        return Err(io::Error::last_os_error());
    }
    let mut entry: PROCESSENTRY32W = unsafe { std::mem::zeroed() };
    entry.dwSize = std::mem::size_of_val(&entry) as u32;
    let mut rows = Vec::new();
    let mut found = unsafe { Process32FirstW(snapshot, &mut entry) };
    while found != 0 {
        rows.push((entry.th32ProcessID, entry.th32ParentProcessID));
        found = unsafe { Process32NextW(snapshot, &mut entry) };
    }
    unsafe {
        CloseHandle(snapshot);
    }
    if !rows.iter().any(|&(pid, _)| pid == root) {
        return Err(io::ErrorKind::NotFound.into());
    }
    let selected = descendants(root, &rows);
    let mut complete = selected.len() <= 512;
    let mut usage = Vec::new();
    for (pid, parent_pid) in rows
        .into_iter()
        .filter(|(pid, _)| selected.contains(pid))
        .take(512)
    {
        let process = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid) };
        if process.is_null() {
            complete = false;
            continue;
        }
        let mut info: PROCESS_MEMORY_COUNTERS_EX = unsafe { std::mem::zeroed() };
        info.cb = std::mem::size_of_val(&info) as u32;
        let ok = unsafe {
            K32GetProcessMemoryInfo(
                process,
                &mut info as *mut _ as *mut PROCESS_MEMORY_COUNTERS,
                info.cb,
            )
        };
        unsafe {
            CloseHandle(process);
        }
        if ok == 0 {
            complete = false;
            continue;
        }
        usage.push(Usage {
            pid,
            parent_pid,
            resident_bytes: info.WorkingSetSize as u64,
            private_bytes: Some(info.PrivateUsage as u64),
        });
    }
    Ok((usage, complete))
}

#[cfg(not(any(target_os = "linux", windows)))]
fn sample(_root: u32) -> io::Result<(Vec<Usage>, bool)> {
    Err(io::ErrorKind::Unsupported.into())
}

pub fn monitor(root: u32) {
    let stopped = Arc::new(AtomicBool::new(false));
    let signal = stopped.clone();
    std::thread::spawn(move || {
        let mut buffer = [0; 64];
        while matches!(io::stdin().read(&mut buffer), Ok(n) if n > 0) {}
        signal.store(true, Ordering::Relaxed);
    });
    let mut previous = HashMap::<u32, u64>::new();
    let mut stdout = io::stdout().lock();
    while !stopped.load(Ordering::Relaxed) {
        let Ok((mut processes, complete)) = sample(root) else {
            break;
        };
        processes.sort_by_key(|p| std::cmp::Reverse(p.resident_bytes));
        let total: u64 = processes.iter().map(|p| p.resident_bytes).sum();
        let growth: u64 = processes
            .iter()
            .map(|p| {
                p.resident_bytes
                    .saturating_sub(*previous.get(&p.pid).unwrap_or(&p.resident_bytes))
            })
            .sum();
        previous = processes
            .iter()
            .map(|p| (p.pid, p.resident_bytes))
            .collect();
        let time = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis();
        let frame = serde_json::json!({"time":time,"complete":complete,"totalBytes":total,"growthBytes":growth,"processes":processes});
        if writeln!(stdout, "{frame}")
            .and_then(|_| stdout.flush())
            .is_err()
        {
            break;
        }
        std::thread::sleep(Duration::from_secs(1));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn tree_excludes_other_apps_and_includes_grandchildren() {
        assert_eq!(
            descendants(12, &[(88, 77), (44, 33), (33, 12), (12, 1), (77, 1)]),
            HashSet::from([12, 33, 44])
        );
    }
    #[test]
    fn native_sample_includes_this_process() {
        let (rows, complete) = sample(std::process::id()).unwrap();
        assert!(complete);
        assert!(rows
            .iter()
            .any(|r| r.pid == std::process::id() && r.resident_bytes > 0));
    }
}
