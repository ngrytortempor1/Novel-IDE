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
    #[cfg(windows)]
    #[serde(skip)]
    birth: u64,
}

impl Usage {
    fn identity(&self) -> (u32, u64) {
        #[cfg(windows)]
        {
            (self.pid, self.birth)
        }
        #[cfg(not(windows))]
        {
            (self.pid, 0)
        }
    }
}

fn descendants(root: u32, parents: &[(u32, u32)]) -> HashSet<u32> {
    reachable(root, parents, |_, _| true)
}

fn reachable(
    root: u32,
    parents: &[(u32, u32)],
    admissible: impl Fn(u32, u32) -> bool,
) -> HashSet<u32> {
    let mut children: HashMap<u32, Vec<u32>> = HashMap::new();
    for &(pid, parent) in parents {
        if admissible(pid, parent) {
            children.entry(parent).or_default().push(pid);
        }
    }
    let mut selected = HashSet::from([root]);
    let mut queue = vec![root];
    let mut head = 0;
    while head < queue.len() {
        let parent = queue[head];
        head += 1;
        for &pid in children.get(&parent).into_iter().flatten() {
            if selected.insert(pid) {
                queue.push(pid);
            }
        }
    }
    selected
}

#[cfg(any(windows, test))]
fn live_descendants(root: u32, parents: &[(u32, u32)], births: &HashMap<u32, u64>) -> HashSet<u32> {
    reachable(root, parents, |pid, parent| {
        births
            .get(&pid)
            .zip(births.get(&parent))
            .is_some_and(|(child, owner)| child >= owner)
    })
}

#[cfg(windows)]
fn process_birth(handle: windows_sys::Win32::Foundation::HANDLE) -> io::Result<u64> {
    use windows_sys::Win32::{Foundation::FILETIME, System::Threading::GetProcessTimes};
    let mut creation: FILETIME = unsafe { std::mem::zeroed() };
    let mut exit: FILETIME = unsafe { std::mem::zeroed() };
    let mut kernel: FILETIME = unsafe { std::mem::zeroed() };
    let mut user: FILETIME = unsafe { std::mem::zeroed() };
    if unsafe { GetProcessTimes(handle, &mut creation, &mut exit, &mut kernel, &mut user) } == 0 {
        return Err(io::Error::last_os_error());
    }
    Ok((u64::from(creation.dwHighDateTime) << 32) | u64::from(creation.dwLowDateTime))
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
    let candidates = descendants(root, &rows);
    let mut complete = candidates.len() <= 512;
    let mut births = HashMap::new();
    // A Windows parent PID remains in the snapshot after that parent exits.
    // Read creation metadata before reading memory, so PID reuse cannot turn
    // an older, unrelated process (or an ancestor cycle) into an app child.
    for pid in std::iter::once(root).chain(
        candidates
            .iter()
            .copied()
            .filter(|pid| *pid != root)
            .take(511),
    ) {
        let handle = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid) };
        if handle.is_null() {
            complete = false;
            continue;
        }
        let birth = process_birth(handle);
        unsafe {
            CloseHandle(handle);
        }
        if let Ok(birth) = birth {
            births.insert(pid, birth);
        } else {
            complete = false;
        }
    }
    if !births.contains_key(&root) {
        return Err(io::ErrorKind::NotFound.into());
    }
    let selected = live_descendants(root, &rows, &births);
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
        let birth = process_birth(process);
        if birth.as_ref().ok() != births.get(&pid) {
            unsafe {
                CloseHandle(process);
            }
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
            birth: birth.unwrap(),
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
    let mut previous = HashMap::<(u32, u64), u64>::new();
    #[cfg(windows)]
    let mut root_birth = None;
    let mut stdout = io::stdout().lock();
    while !stopped.load(Ordering::Relaxed) {
        let Ok((mut processes, complete)) = sample(root) else {
            break;
        };
        #[cfg(windows)]
        {
            let Some(current) = processes.iter().find(|p| p.pid == root).map(|p| p.birth) else {
                break;
            };
            if root_birth.is_some_and(|birth| birth != current) {
                break;
            }
            root_birth = Some(current);
        }
        processes.sort_by_key(|p| std::cmp::Reverse(p.resident_bytes));
        let total: u64 = processes.iter().map(|p| p.resident_bytes).sum();
        let growth: u64 = processes
            .iter()
            .map(|p| {
                p.resident_bytes
                    .saturating_sub(*previous.get(&p.identity()).unwrap_or(&p.resident_bytes))
            })
            .sum();
        previous = processes
            .iter()
            .map(|p| (p.identity(), p.resident_bytes))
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
    fn reused_parent_pid_does_not_select_older_ancestors_or_their_other_children() {
        let rows = [(1, 3), (3, 1), (4, 3), (5, 4), (6, 1)];
        let births = HashMap::from([(1, 1), (3, 100), (4, 101), (5, 102), (6, 200)]);
        assert_eq!(
            live_descendants(3, &rows, &births),
            HashSet::from([3, 4, 5])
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

#[cfg(test)]
mod algorithm_tests {
    use super::*;
    fn legacy(
        root: u32,
        parents: &[(u32, u32)],
        births: Option<&HashMap<u32, u64>>,
    ) -> HashSet<u32> {
        let mut selected = HashSet::from([root]);
        for _ in 0..parents.len() {
            let before = selected.len();
            for &(pid, parent) in parents {
                if selected.contains(&parent)
                    && births.is_none_or(|b| {
                        b.get(&pid).zip(b.get(&parent)).is_some_and(|(c, p)| c >= p)
                    })
                {
                    selected.insert(pid);
                }
            }
            if before == selected.len() {
                break;
            }
        }
        selected
    }
    #[test]
    fn descendant_sets_keep_cycles_duplicates_missing_births_and_pid_reuse_rules() {
        for mut seed in 0u64..8400 {
            let births: HashMap<_, _> = (0..7)
                .filter(|id| (seed + id) % 3 != 0)
                .map(|id| (id as u32, (id + seed) % 5))
                .collect();
            let mut rows: Vec<_> = (1..7)
                .map(|id| {
                    let parent = (seed % 7) as u32;
                    seed /= 7;
                    (id, parent)
                })
                .collect();
            rows.push(rows[0]);
            for reverse in [false, true] {
                if reverse {
                    rows.reverse();
                }
                assert_eq!(descendants(1, &rows), legacy(1, &rows, None));
                assert_eq!(
                    live_descendants(1, &rows, &births),
                    legacy(1, &rows, Some(&births))
                );
            }
        }
        let chain: Vec<_> = (2..20000).rev().map(|id| (id, id - 1)).collect();
        assert_eq!(descendants(1, &chain).len(), 19999);
    }
}
