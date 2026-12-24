//! The few things that need Windows itself.

/// Ties everything the app starts to the app. When it ends, for whatever reason, Windows ends
/// the server and its helper too. So no room can stay open without its owner.
#[cfg(windows)]
pub fn own_children() {
    use std::{mem, ptr};
    use windows_sys::Win32::System::JobObjects::*;
    unsafe {
        let job = CreateJobObjectW(ptr::null(), ptr::null());
        if job.is_null() {
            return;
        }
        let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = mem::zeroed();
        info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        SetInformationJobObject(
            job,
            JobObjectExtendedLimitInformation,
            &info as *const _ as *const _,
            mem::size_of_val(&info) as u32,
        );
        JOB.store(job as isize, std::sync::atomic::Ordering::SeqCst);
    }
}
#[cfg(windows)]
static JOB: std::sync::atomic::AtomicIsize = std::sync::atomic::AtomicIsize::new(0);

/// Only the server joins, and everything it starts joins with it. That is why this program opens
/// the browser itself: a browser started by the server would close together with UsFlix.
#[cfg(windows)]
pub fn adopt(child: &std::process::Child) {
    use std::os::windows::io::AsRawHandle;
    let job = JOB.load(std::sync::atomic::Ordering::SeqCst);
    if job != 0 {
        unsafe {
            windows_sys::Win32::System::JobObjects::AssignProcessToJobObject(
                job as _,
                child.as_raw_handle() as _,
            );
        }
    }
}
#[cfg(not(windows))]
pub fn own_children() {}
#[cfg(not(windows))]
pub fn adopt(_: &std::process::Child) {}

/// Keeps the PC awake while a room is open. The screen may still turn off. Always call this from
/// the same thread, because Windows remembers the wish for each thread.
pub fn stay_awake(on: bool) {
    #[cfg(windows)]
    unsafe {
        use windows_sys::Win32::System::Power::*;
        SetThreadExecutionState(if on {
            ES_CONTINUOUS | ES_SYSTEM_REQUIRED
        } else {
            ES_CONTINUOUS
        });
    }
    #[cfg(not(windows))]
    let _ = on;
}

/// Opens a web address in the usual browser. Everything else is refused.
pub fn open_in_browser(url: &tauri::Url) {
    let safe =
        url.scheme() == "https" || (url.scheme() == "http" && url.host_str() == Some("127.0.0.1"));
    if !safe {
        return;
    }
    #[cfg(windows)]
    {
        let windows = std::env::var_os("SystemRoot").unwrap_or_else(|| r"C:\Windows".into());
        let program = std::path::Path::new(&windows)
            .join("System32")
            .join("rundll32.exe");
        let _ = std::process::Command::new(program)
            .arg("url.dll,FileProtocolHandler")
            .arg(url.as_str())
            .spawn();
    }
}

pub fn open_folder(path: &std::path::Path) {
    #[cfg(windows)]
    {
        let windows = std::env::var_os("SystemRoot").unwrap_or_else(|| r"C:\Windows".into());
        let program = std::path::Path::new(&windows).join("explorer.exe");
        let _ = std::process::Command::new(program).arg(path).spawn();
    }
    #[cfg(not(windows))]
    let _ = path;
}
