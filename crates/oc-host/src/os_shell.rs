use std::collections::BTreeSet;
#[cfg(target_os = "windows")]
use std::os::windows::ffi::OsStrExt;
#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;
use std::path::Path;
use std::process::Command;
#[cfg(target_os = "windows")]
use windows_sys::Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL};

/// 字面对用户展示与引用的家族名：优先本地化名称（如“宋体-简”），没有再取第一个名称。
/// 设置里的字体下拉与项目字体的系统导入共用它，两处看到的是同一个名字。
fn display_family(face: &fontdb::FaceInfo) -> Option<&str> {
    let usable = |name: &&str| !name.is_empty() && !name.starts_with('@');
    face.families
        .iter()
        .filter(|(_, language)| *language != fontdb::Language::English_UnitedStates)
        .map(|(name, _)| name.trim())
        .find(usable)
        .or_else(|| {
            face.families
                .iter()
                .map(|(name, _)| name.trim())
                .find(usable)
        })
}

pub async fn list_system_font_families() -> Result<Vec<String>, String> {
    tokio::task::spawn_blocking(|| {
        let mut database = fontdb::Database::new();
        database.load_system_fonts();
        database
            .faces()
            .filter_map(|face| display_family(face).map(str::to_owned))
            .collect::<BTreeSet<_>>()
            .into_iter()
            .collect()
    })
    .await
    .map_err(|error| format!("Failed to enumerate system fonts: {error}"))
}

/// 系统已安装字体的一个字面：前端用它把系统字体归类到项目字体槽位并复制进项目。
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemFontFace {
    pub family: String,
    pub face_name: String,
    pub path: String,
    pub index: u32,
    pub collection_index: u32,
    pub face_index: u32,
    pub weight: u16,
    pub style: &'static str,
    pub italic: bool,
}

/// Inspect private bytes without registering a project face with the OS.
pub fn private_face_metadata(bytes: &[u8]) -> Result<(String, String, u16, bool), String> {
    let mut database = fontdb::Database::new();
    database.load_font_data(bytes.to_vec());
    let face = database.faces().next().ok_or("Invalid font metadata")?;
    let family = display_family(face).ok_or("Missing family name")?;
    Ok((
        family.to_owned(),
        face.post_script_name.clone(),
        face.weight.0,
        !matches!(face.style, fontdb::Style::Normal),
    ))
}

pub async fn list_system_fonts() -> Result<Vec<SystemFontFace>, String> {
    tokio::task::spawn_blocking(|| {
        let mut database = fontdb::Database::new();
        database.load_system_fonts();
        database
            .faces()
            .filter_map(|face| {
                let path = match &face.source {
                    fontdb::Source::File(path) => path.to_string_lossy().into_owned(),
                    _ => return None,
                };
                let family = display_family(face)?;
                Some(SystemFontFace {
                    family: family.to_owned(),
                    face_name: face.post_script_name.clone(),
                    path,
                    index: face.index,
                    collection_index: face.index,
                    face_index: face.index,
                    weight: face.weight.0,
                    style: match face.style {
                        fontdb::Style::Normal => "normal",
                        fontdb::Style::Italic => "italic",
                        fontdb::Style::Oblique => "oblique",
                    },
                    italic: !matches!(face.style, fontdb::Style::Normal),
                })
            })
            .collect()
    })
    .await
    .map_err(|error| format!("Failed to enumerate system fonts: {error}"))
}
pub fn trash_path(path: String) -> Result<(), String> {
    let target = Path::new(&path);
    std::fs::symlink_metadata(target)
        .map_err(|error| format!("Cannot trash '{}': {}", path, error))?;
    trash::delete(target).map_err(|error| format!("Failed to move '{}' to trash: {}", path, error))
}

#[cfg(target_os = "windows")]
fn create_windows_reveal_command(target: &Path) -> Command {
    let mut command = Command::new("explorer.exe");
    let windows_path = target.to_string_lossy().replace('/', "\\");
    // explorer.exe parses its own command line: when the whole `/select,<path>` argument
    // arrives wrapped in quotes, it drops the switch and opens the default folder instead.
    // Only the path may be quoted, so the argument is appended verbatim.
    command.raw_arg(format!("/select,\"{}\"", windows_path));
    command
}

pub fn reveal_path(path: String) -> Result<(), String> {
    let target = Path::new(&path);
    let _metadata = std::fs::symlink_metadata(target)
        .map_err(|error| format!("Cannot reveal '{}': {}", path, error))?;

    #[cfg(target_os = "windows")]
    let mut command = create_windows_reveal_command(target);

    #[cfg(target_os = "macos")]
    let mut command = {
        let mut command = Command::new("open");
        command.arg("-R").arg(target);
        command
    };

    #[cfg(target_os = "linux")]
    let mut command = {
        let directory = if _metadata.is_dir() {
            target
        } else {
            target
                .parent()
                .ok_or_else(|| format!("Cannot resolve parent directory for '{}'", path))?
        };
        let mut command = Command::new("xdg-open");
        command.arg(directory);
        command
    };

    command
        .spawn()
        .map(|_| ())
        .map_err(|error| format!("Failed to reveal '{}': {}", path, error))
}

#[cfg(target_os = "windows")]
fn open_with_default_app(target: &Path) -> Result<(), String> {
    shell_execute(target, "open")
}

#[cfg(target_os = "windows")]
fn shell_execute(target: &Path, verb: &str) -> Result<(), String> {
    let operation = std::ffi::OsStr::new(verb)
        .encode_wide()
        .chain(std::iter::once(0))
        .collect::<Vec<_>>();
    let target_path = target
        .as_os_str()
        .encode_wide()
        .chain(std::iter::once(0))
        .collect::<Vec<_>>();
    let result = unsafe {
        ShellExecuteW(
            std::ptr::null_mut(),
            operation.as_ptr(),
            target_path.as_ptr(),
            std::ptr::null(),
            std::ptr::null(),
            SW_SHOWNORMAL,
        )
    };
    if result as isize <= 32 {
        return Err(format!(
            "ShellExecuteW failed with code {}",
            result as isize
        ));
    }
    Ok(())
}

#[cfg(target_os = "macos")]
fn open_with_default_app(target: &Path) -> Result<(), String> {
    Command::new("open")
        .arg(target)
        .spawn()
        .map(|_| ())
        .map_err(|error| error.to_string())
}

#[cfg(target_os = "linux")]
fn open_with_default_app(target: &Path) -> Result<(), String> {
    Command::new("xdg-open")
        .arg(target)
        .spawn()
        .map(|_| ())
        .map_err(|error| error.to_string())
}

pub fn open_path(path: String) -> Result<(), String> {
    let target = Path::new(&path);
    std::fs::symlink_metadata(target)
        .map_err(|error| format!("Cannot open '{}': {}", path, error))?;

    open_with_default_app(target).map_err(|error| format!("Failed to open '{}': {}", path, error))
}

/// Explicit print operation, never invoked as a side effect of opening a PDF.
pub fn print_pdf(path: &Path) -> Result<(), String> {
    if !path.is_file()
        || !path
            .extension()
            .is_some_and(|e| e.eq_ignore_ascii_case("pdf"))
    {
        return Err("Expected a local PDF file".into());
    }
    #[cfg(target_os = "windows")]
    return shell_execute(path, "print");
    #[cfg(not(target_os = "windows"))]
    {
        let output = Command::new("lp")
            .arg("--")
            .arg(path)
            .output()
            .map_err(|e| e.to_string())?;
        if !output.status.success() {
            return Err(String::from_utf8_lossy(&output.stderr).into_owned());
        }
        Ok(())
    }
}

fn validate_external_url(url: &str) -> Result<(), String> {
    if url.chars().any(char::is_control) {
        return Err("External URL contains a control character".into());
    }
    let parsed = reqwest::Url::parse(url).map_err(|e| e.to_string())?;
    let (_, rest) = url.split_once(':').ok_or("External URL has no scheme")?;
    let allowed = url.trim() == url
        && !url.contains('\\')
        && match parsed.scheme() {
            "http" | "https" => {
                rest.starts_with("//") && !rest.starts_with("///") && parsed.has_host()
            }
            "mailto" => !rest.starts_with("//") && !parsed.path().trim().is_empty(),
            _ => false,
        };
    if allowed {
        Ok(())
    } else {
        Err("Only valid http://, https://, and mailto: URLs are accepted".into())
    }
}

/// Open an external URL directly with the platform shell; no local metadata probe is made.
pub fn open_external_url(url: String) -> Result<(), String> {
    validate_external_url(&url)?;
    open_with_default_app(Path::new(&url))
}

#[cfg(all(test, target_os = "windows"))]
mod tests {
    use super::*;

    #[test]
    fn explorer_select_switch_stays_outside_the_quoted_path() {
        let target = Path::new("D:/My Cards/main.ocdocument");
        let command = create_windows_reveal_command(target);

        // explorer.exe keeps `/select,` working only while the quotes wrap the path alone.
        let arguments: Vec<_> = command.get_args().collect();
        assert_eq!(arguments, [r#"/select,"D:\My Cards\main.ocdocument""#]);

        // Guard the exact process command line: a fully quoted argument loses the switch and
        // makes explorer open its default folder instead of the requested file.
        let command_line = format!("{:?}", command);
        assert!(
            command_line.ends_with(r#"/select,"D:\My Cards\main.ocdocument""#),
            "unexpected command line: {command_line}"
        );
    }

    #[test]
    fn explorer_selects_a_directory_from_its_parent() {
        let target = Path::new("D:/My Cards/assets");
        let command = create_windows_reveal_command(target);

        let arguments: Vec<_> = command.get_args().collect();
        assert_eq!(arguments, [r#"/select,"D:\My Cards\assets""#]);
    }

    #[test]
    fn external_urls_are_separate_from_local_file_opening() {
        for url in [
            "https://example.org/docs?a=1",
            "http://localhost:3000",
            "mailto:help@example.org",
        ] {
            assert!(validate_external_url(url).is_ok(), "{url}");
        }
        for url in [
            "file:///tmp/document",
            "javascript:alert(1)",
            "https:/missing-host",
            "mailto:",
            "https://x\narg",
        ] {
            assert!(validate_external_url(url).is_err(), "{url}");
        }
    }
}
