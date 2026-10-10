use std::process::{Child, Command};

#[cfg(not(windows))]
pub struct Guard;
#[cfg(not(windows))]
impl Guard {
    pub fn terminate(&self) {}
}
#[cfg(not(windows))]
pub fn spawn(command: &mut Command) -> std::io::Result<(Child, Guard)> {
    command.spawn().map(|child| (child, Guard))
}

#[cfg(windows)]
pub fn spawn(command: &mut Command) -> std::io::Result<(Child, windows::Job)> {
    use std::os::windows::process::CommandExt;
    use windows_sys::Win32::System::Threading::{CREATE_NO_WINDOW, CREATE_SUSPENDED};
    let job = windows::Job::new()?;
    command.creation_flags(CREATE_NO_WINDOW | CREATE_SUSPENDED);
    let mut child = command.spawn()?;
    if let Err(error) = job.attach_and_resume(child.id()) {
        let _ = child.kill();
        let _ = child.wait();
        return Err(error);
    }
    Ok((child, job))
}

#[cfg(windows)]
pub mod windows {
    use std::{io, mem, ptr};
    use windows_sys::Win32::{
        Foundation::{CloseHandle, HANDLE, INVALID_HANDLE_VALUE},
        System::{
            Diagnostics::ToolHelp::{
                CreateToolhelp32Snapshot, Thread32First, Thread32Next, TH32CS_SNAPTHREAD,
                THREADENTRY32,
            },
            JobObjects::{
                AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation,
                SetInformationJobObject, TerminateJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
                JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
            },
            Threading::{
                GetCurrentProcess, OpenProcess, OpenThread, ResumeThread, PROCESS_SET_QUOTA,
                PROCESS_TERMINATE, THREAD_SUSPEND_RESUME,
            },
        },
    };
    pub struct Job(HANDLE);
    pub fn watch_parent() -> io::Result<()> {
        use windows_sys::Win32::{
            Foundation::WAIT_OBJECT_0,
            System::Threading::{ExitProcess, WaitForSingleObject, INFINITE},
        };
        let Some(parent) = std::env::var_os("NOVEL_PARENT_PID") else {
            return Ok(());
        };
        let pid = parent
            .to_string_lossy()
            .parse::<u32>()
            .map_err(|_| io::Error::new(io::ErrorKind::InvalidInput, "parent pid"))?;
        // SYNCHRONIZE grants waiting only; no access to the parent's memory.
        let handle = unsafe { OpenProcess(0x00100000, 0, pid) };
        if handle.is_null() {
            return Err(io::Error::last_os_error());
        }
        let raw = handle as usize;
        std::thread::spawn(move || {
            let handle = raw as HANDLE;
            let result = unsafe { WaitForSingleObject(handle, INFINITE) };
            unsafe {
                CloseHandle(handle);
            }
            if result == WAIT_OBJECT_0 {
                // ExitProcess closes the Core's kill-on-close job handle, so
                // abruptly terminating Electron leaves no Core/engine orphans.
                unsafe {
                    ExitProcess(0);
                }
            }
        });
        Ok(())
    }
    impl Job {
        pub fn new() -> io::Result<Self> {
            let handle = unsafe { CreateJobObjectW(ptr::null(), ptr::null()) };
            if handle.is_null() {
                return Err(io::Error::last_os_error());
            }
            let job = Self(handle);
            let mut limits: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = unsafe { mem::zeroed() };
            limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            if unsafe {
                SetInformationJobObject(
                    handle,
                    JobObjectExtendedLimitInformation,
                    &limits as *const _ as *const _,
                    mem::size_of_val(&limits) as u32,
                )
            } == 0
            {
                return Err(io::Error::last_os_error());
            }
            Ok(job)
        }
        pub fn current() -> io::Result<Self> {
            let job = Self::new()?;
            if unsafe { AssignProcessToJobObject(job.0, GetCurrentProcess()) } == 0 {
                return Err(io::Error::last_os_error());
            }
            Ok(job)
        }
        pub fn attach_and_resume(&self, pid: u32) -> io::Result<()> {
            let process = unsafe { OpenProcess(PROCESS_SET_QUOTA | PROCESS_TERMINATE, 0, pid) };
            if process.is_null() {
                return Err(io::Error::last_os_error());
            }
            let ok = unsafe { AssignProcessToJobObject(self.0, process) };
            let error = io::Error::last_os_error();
            unsafe {
                CloseHandle(process);
            }
            if ok == 0 {
                return Err(error);
            }
            // std::process does not expose the suspended primary-thread handle.
            // Enumerate its thread only after assignment, then resume it. No
            // converter code or descendants run outside the cancellation job.
            let snapshot = unsafe { CreateToolhelp32Snapshot(TH32CS_SNAPTHREAD, 0) };
            if snapshot == INVALID_HANDLE_VALUE {
                return Err(io::Error::last_os_error());
            }
            let mut entry: THREADENTRY32 = unsafe { mem::zeroed() };
            entry.dwSize = mem::size_of_val(&entry) as u32;
            let mut found = unsafe { Thread32First(snapshot, &mut entry) };
            let mut result = Err(io::Error::new(io::ErrorKind::NotFound, "converter thread"));
            while found != 0 {
                if entry.th32OwnerProcessID == pid {
                    let thread =
                        unsafe { OpenThread(THREAD_SUSPEND_RESUME, 0, entry.th32ThreadID) };
                    if thread.is_null() {
                        result = Err(io::Error::last_os_error());
                    } else {
                        result = if unsafe { ResumeThread(thread) } == u32::MAX {
                            Err(io::Error::last_os_error())
                        } else {
                            Ok(())
                        };
                        unsafe {
                            CloseHandle(thread);
                        }
                    }
                    break;
                }
                found = unsafe { Thread32Next(snapshot, &mut entry) };
            }
            unsafe {
                CloseHandle(snapshot);
            }
            result
        }
        pub fn terminate(&self) {
            unsafe {
                TerminateJobObject(self.0, 1);
            }
        }
    }
    impl Drop for Job {
        fn drop(&mut self) {
            unsafe {
                CloseHandle(self.0);
            }
        }
    }
}
