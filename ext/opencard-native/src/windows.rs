use serde_json::json;
use std::{
    os::windows::ffi::OsStrExt,
    path::{Path, PathBuf},
    sync::OnceLock,
};
use windows_sys::Win32::{
    Foundation::{HMODULE, HWND, LPARAM},
    Graphics::Dwm::{DWMWA_SYSTEMBACKDROP_TYPE, DwmGetWindowAttribute},
    System::LibraryLoader::{
        GetModuleFileNameW, GetModuleHandleW, LOAD_LIBRARY_SEARCH_APPLICATION_DIR,
        LOAD_LIBRARY_SEARCH_SYSTEM32, LoadLibraryExW, SetDefaultDllDirectories,
    },
    UI::WindowsAndMessaging::{EnumWindows, GetWindowTextW, GetWindowThreadProcessId},
};

const FLAGS: u32 = LOAD_LIBRARY_SEARCH_APPLICATION_DIR | LOAD_LIBRARY_SEARCH_SYSTEM32;
static DXC: OnceLock<Result<Option<PathBuf>, String>> = OnceLock::new();

pub(super) fn init() {
    if let Err(error) = DXC.get_or_init(lock_down) {
        panic!("OpenCard Windows DLL guard: {error}");
    }
}

fn lock_down() -> Result<Option<PathBuf>, String> {
    // SAFETY: FLAGS contains only documented search flags; the call has no pointers.
    if unsafe { SetDefaultDllDirectories(FLAGS) } == 0 {
        return Err(std::io::Error::last_os_error().to_string());
    }
    let exe = std::env::current_exe().map_err(|err| err.to_string())?;
    let dir = exe.parent().ok_or("executable has no parent directory")?;
    let dxil = dir.join("dxil.dll");
    let dxc = dir.join("dxcompiler.dll");
    match (dxil.is_file(), dxc.is_file()) {
        // Headless hosts and runners without shader support need no SDK sidecars.
        (false, false) => Ok(None),
        (true, true) => {
            load_sidecar(&dxil)?;
            load_sidecar(&dxc)?;
            Ok(Some(dir.to_path_buf()))
        }
        _ => Err(format!(
            "incomplete DXC/DXIL pair next to {}",
            exe.display()
        )),
    }
}

fn wide(path: &Path) -> Vec<u16> {
    path.as_os_str().encode_wide().chain([0]).collect()
}

fn load_sidecar(path: &Path) -> Result<(), String> {
    let name = Path::new(path.file_name().ok_or("missing DLL name")?);
    // SAFETY: both temporary strings are NUL terminated and live through the calls.
    let existing = unsafe { GetModuleHandleW(wide(name).as_ptr()) };
    if !existing.is_null() {
        return verify_path(existing, path);
    }
    let module = unsafe { LoadLibraryExW(wide(path).as_ptr(), std::ptr::null_mut(), FLAGS) };
    if module.is_null() {
        return Err(format!(
            "{}: {}",
            path.display(),
            std::io::Error::last_os_error()
        ));
    }
    // Keep the verified DLL loaded for the process lifetime.
    verify_path(module, path)
}

fn verify_path(module: HMODULE, expected: &Path) -> Result<(), String> {
    let mut actual = vec![0u16; 32768];
    // SAFETY: module is a live Win32 handle and actual is a writable UTF-16 buffer.
    let n =
        unsafe { GetModuleFileNameW(module, actual.as_mut_ptr(), actual.len() as u32) } as usize;
    if n == 0 || n >= actual.len() {
        return Err("failed to obtain the loaded DLL path".into());
    }
    use std::os::windows::ffi::OsStringExt;
    let actual = PathBuf::from(std::ffi::OsString::from_wide(&actual[..n]));
    let canonical = |path: &Path| path.canonicalize().map_err(|err| err.to_string());
    if canonical(&actual)? != canonical(expected)? {
        return Err(format!(
            "{} was loaded instead of {}",
            actual.display(),
            expected.display()
        ));
    }
    Ok(())
}

unsafe extern "system" fn find_window(hwnd: HWND, data: LPARAM) -> i32 {
    let mut pid = 0;
    let mut title = [0u16; 32];
    // SAFETY: EnumWindows provides hwnd and the caller passes a writable HWND slot.
    unsafe {
        GetWindowThreadProcessId(hwnd, &mut pid);
        if pid == std::process::id() {
            let n = GetWindowTextW(hwnd, title.as_mut_ptr(), title.len() as i32);
            if n > 0 && String::from_utf16_lossy(&title[..n as usize]) == "OpenCard" {
                *(data as *mut HWND) = hwnd;
                return 0;
            }
        }
    }
    1
}

pub(super) fn backdrop_info() -> String {
    let mut hwnd: HWND = std::ptr::null_mut();
    let mut mode: i32 = 0;
    // SAFETY: EnumWindows is synchronous; the callback's writable slot stays live.
    unsafe { EnumWindows(Some(find_window), (&mut hwnd as *mut HWND) as LPARAM) };
    let backdrop = (!hwnd.is_null())
        .then(|| {
            // SAFETY: mode is a writable, ABI-sized output for this DWM attribute.
            let hr = unsafe {
                DwmGetWindowAttribute(
                    hwnd,
                    DWMWA_SYSTEMBACKDROP_TYPE as u32,
                    (&mut mode as *mut i32).cast(),
                    4,
                )
            };
            (hr >= 0).then_some(mode)
        })
        .flatten();
    let dxc = DXC
        .get()
        .and_then(|result| result.as_ref().ok())
        .and_then(Option::as_ref);
    json!({"hwnd": !hwnd.is_null(), "backdrop": backdrop, "dxc": dxc}).to_string()
}
