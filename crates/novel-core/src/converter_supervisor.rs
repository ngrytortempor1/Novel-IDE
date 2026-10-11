//! Linux converter lifetime supervision. The engine owns a separate process
//! group; this small re-exec process survives long enough to kill that group
//! when Core dies, and cleans up descendants before reaping the engine PID.
use std::{
    ffi::OsString,
    io,
    os::unix::process::{CommandExt, ExitStatusExt},
    process::{Command, Stdio},
    sync::atomic::{AtomicI32, Ordering},
};

static ENGINE_GROUP: AtomicI32 = AtomicI32::new(0);

extern "C" fn terminate(_: libc::c_int) {
    // Only async-signal-safe system calls and a lock-free integer load. The
    // engine PID is not reaped while it is published, so it cannot be reused.
    let group = ENGINE_GROUP.load(Ordering::Relaxed);
    unsafe {
        if group > 0 {
            libc::kill(-group, libc::SIGKILL);
        }
        libc::_exit(128 + libc::SIGTERM);
    }
}
struct EngineGroup;
impl Drop for EngineGroup {
    fn drop(&mut self) {
        let group = ENGINE_GROUP.load(Ordering::Relaxed);
        if group > 0 {
            unsafe {
                libc::kill(-group, libc::SIGKILL);
            }
            ENGINE_GROUP.store(0, Ordering::Relaxed);
        }
    }
}

pub fn command(original: &Command) -> io::Result<Command> {
    let mut command = Command::new(std::env::current_exe()?);
    command
        .arg("--converter-supervisor")
        .arg(std::process::id().to_string())
        .arg(original.get_program())
        .args(original.get_args())
        .stdin(Stdio::null());
    if let Some(directory) = original.get_current_dir() {
        command.current_dir(directory);
    }
    for (key, value) in original.get_envs() {
        if let Some(value) = value {
            command.env(key, value);
        } else {
            command.env_remove(key);
        }
    }
    Ok(command)
}

pub fn entry(args: impl Iterator<Item = OsString>) -> i32 {
    match run(args) {
        Ok(code) => code,
        Err(error) => {
            eprintln!("ENGINE: 変換の監視を開始できません: {error}");
            126
        }
    }
}

fn run(mut args: impl Iterator<Item = OsString>) -> io::Result<i32> {
    let parent = args
        .next()
        .and_then(|v| v.to_str()?.parse::<libc::pid_t>().ok())
        .filter(|pid| *pid > 0)
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "parent pid"))?;
    let executable = args
        .next()
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "converter executable"))?;
    // Never install a group-cleanup handler in a caller's terminal group.
    if unsafe { libc::getpgrp() != libc::getpid() || libc::getppid() != parent } {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "supervisor process group/parent",
        ));
    }
    let mut action: libc::sigaction = unsafe { std::mem::zeroed() };
    action.sa_sigaction = terminate as *const () as usize;
    unsafe {
        libc::sigemptyset(&mut action.sa_mask);
        if libc::sigaction(libc::SIGTERM, &action, std::ptr::null_mut()) != 0 {
            return Err(io::Error::last_os_error());
        }
    }
    let mut blocked: libc::sigset_t = unsafe { std::mem::zeroed() };
    let mut restore: libc::sigset_t = unsafe { std::mem::zeroed() };
    unsafe {
        libc::sigemptyset(&mut blocked);
        libc::sigaddset(&mut blocked, libc::SIGTERM);
        if libc::sigprocmask(libc::SIG_BLOCK, &blocked, &mut restore) != 0 {
            return Err(io::Error::last_os_error());
        }
        libc::sigdelset(&mut restore, libc::SIGTERM);
        // Preserve zombies until explicit reaping, even if the invoking
        // process happened to inherit SIGCHLD=SIG_IGN.
        let mut reap: libc::sigaction = std::mem::zeroed();
        reap.sa_sigaction = libc::SIG_DFL;
        libc::sigemptyset(&mut reap.sa_mask);
        if libc::sigaction(libc::SIGCHLD, &reap, std::ptr::null_mut()) != 0 {
            return Err(io::Error::last_os_error());
        }
    }
    if unsafe { libc::getppid() } != parent {
        return Err(io::Error::new(io::ErrorKind::BrokenPipe, "Core exited"));
    }
    let supervisor = std::process::id() as libc::pid_t;
    let mut command = Command::new(executable);
    command.args(args).stdin(Stdio::null()).process_group(0);
    unsafe {
        command.pre_exec(move || {
            if libc::prctl(libc::PR_SET_PDEATHSIG, libc::SIGKILL) != 0
                || libc::sigprocmask(libc::SIG_SETMASK, &restore, std::ptr::null_mut()) != 0
            {
                return Err(io::Error::last_os_error());
            }
            if libc::getppid() != supervisor {
                libc::raise(libc::SIGKILL);
            }
            Ok(())
        });
    }
    let mut child = command.spawn()?;
    ENGINE_GROUP.store(child.id() as libc::pid_t, Ordering::Relaxed);
    let group = EngineGroup;
    // Core death during spawn remains pending until the owned PID is known.
    if unsafe { libc::sigprocmask(libc::SIG_SETMASK, &restore, std::ptr::null_mut()) } != 0 {
        return Err(io::Error::last_os_error());
    }
    let mut info: libc::siginfo_t = unsafe { std::mem::zeroed() };
    loop {
        let waited = unsafe {
            libc::waitid(
                libc::P_PID,
                child.id(),
                &mut info,
                libc::WEXITED | libc::WNOWAIT,
            )
        };
        if waited == 0 {
            break;
        }
        let error = io::Error::last_os_error();
        if error.kind() != io::ErrorKind::Interrupted {
            return Err(error);
        }
    }
    // WNOWAIT keeps the leader PID reserved while descendants are stopped.
    // Clear the published group before wait() can release/reuse that PID.
    drop(group);
    let status = child.wait()?;
    Ok(status
        .code()
        .unwrap_or_else(|| 128 + status.signal().unwrap_or(1)))
}
