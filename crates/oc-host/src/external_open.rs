use std::{
    ffi::OsStr,
    path::{Path, PathBuf},
    sync::Mutex,
};
use unicode_normalization::UnicodeNormalization;

/// Existing files follow the actual filesystem, not a platform-wide lowercasing
/// guess. Only use normalized spelling for missing entries, never for I/O.
pub fn file_identity(path: &Path) -> String {
    #[cfg(unix)]
    if let Ok(meta) = std::fs::metadata(path) {
        use std::os::unix::fs::MetadataExt;
        return format!("file:{}:{}", meta.dev(), meta.ino());
    }
    if let Ok(real) = std::fs::canonicalize(path) {
        return format!("file:{}", real.to_string_lossy());
    }
    format!("missing:{}", file_identity_key(path, !cfg!(windows)))
}

/// Canonical identity for deduplication. The caller supplies the volume's case rule;
/// emitted paths are not rewritten, only the comparison key is normalized.
pub fn file_identity_key(path: &Path, case_sensitive: bool) -> String {
    let resolved = std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    let raw: String = resolved
        .to_string_lossy()
        .replace('\\', "/")
        .nfc()
        .collect();
    // Windows canonicalize yields verbatim `//?/C:/…` (or `//?/UNC/…`) prefixes
    // that must compare equal to the equivalent raw path.
    let normalized = raw
        .strip_prefix("//?/UNC/")
        .map(|rest| format!("//{rest}"))
        .or_else(|| raw.strip_prefix("//?/").map(str::to_owned))
        .unwrap_or(raw);
    if case_sensitive {
        normalized
    } else {
        normalized.to_lowercase()
    }
}

pub fn deduplicate_file_paths(
    paths: impl IntoIterator<Item = PathBuf>,
    case_sensitive: bool,
) -> Vec<PathBuf> {
    let mut keys = std::collections::HashSet::new();
    paths
        .into_iter()
        .filter(|path| keys.insert(file_identity_key(path, case_sensitive)))
        .collect()
}

/// Decode a local `file://` URI. Raw filesystem paths must go to `Path` unchanged.
pub fn file_uri_to_local_path(uri: &str) -> Result<PathBuf, String> {
    let (scheme, rest) = uri
        .split_once(':')
        .ok_or_else(|| "Expected a file URI".to_string())?;
    if !scheme.eq_ignore_ascii_case("file") {
        return Err("Only file:// URIs are accepted".into());
    }
    let encoded_path = if let Some(authority_and_path) = rest.strip_prefix("//") {
        let (authority, path) = authority_and_path
            .split_once('/')
            .ok_or_else(|| "File URI is missing an absolute path".to_string())?;
        if !authority.is_empty() && !authority.eq_ignore_ascii_case("localhost") {
            return Err(format!(
                "Non-local file URI host is not allowed: {authority}"
            ));
        }
        format!("/{path}")
    } else {
        rest.to_owned()
    };
    if encoded_path.contains(['?', '#']) {
        return Err(
            "File URI query and fragment are not supported; encode them as %3F or %23".into(),
        );
    }
    let decoded = percent_decode_path(&encoded_path)?;
    if decoded.contains('\0')
        || !decoded.starts_with('/')
        || decoded.starts_with("//")
        || decoded.starts_with("/\\")
        || (cfg!(windows) && decoded.contains('\\'))
    {
        return Err("File URI must reference an absolute local path".into());
    }
    #[cfg(target_os = "windows")]
    let decoded = decoded
        .strip_prefix('/')
        .filter(|value| value.as_bytes().get(1) == Some(&b':'))
        .unwrap_or(&decoded)
        .replace('/', "\\");
    let path = PathBuf::from(decoded);
    if !path.is_absolute() {
        return Err("File URI path must be absolute".into());
    }
    Ok(path)
}

fn percent_decode_path(encoded: &str) -> Result<String, String> {
    let bytes = encoded.as_bytes();
    let mut decoded = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%' {
            if index + 2 >= bytes.len() {
                return Err("Malformed percent escape in file URI".into());
            }
            let high = hex(bytes[index + 1]).ok_or("Malformed percent escape in file URI")?;
            let low = hex(bytes[index + 2]).ok_or("Malformed percent escape in file URI")?;
            decoded.push(high * 16 + low);
            index += 3;
        } else {
            decoded.push(bytes[index]);
            index += 1;
        }
    }
    String::from_utf8(decoded).map_err(|_| "File URI path is not valid UTF-8".into())
}

fn hex(byte: u8) -> Option<u8> {
    match byte {
        b'0'..=b'9' => Some(byte - b'0'),
        b'a'..=b'f' => Some(byte - b'a' + 10),
        b'A'..=b'F' => Some(byte - b'A' + 10),
        _ => None,
    }
}

pub const EXTERNAL_OPEN_EVENT: &str = "external-open-requested";

#[derive(Default)]
pub struct ExternalOpenState {
    pending_paths: Mutex<Vec<String>>,
}

impl ExternalOpenState {
    pub fn from_current_process() -> Self {
        let cwd = std::env::current_dir().unwrap_or_default();
        Self {
            pending_paths: Mutex::new(collect_supported_paths(std::env::args_os().skip(1), &cwd)),
        }
    }

    /// Returns true when the host should wake its external-open consumer.
    pub fn enqueue_arguments<I, S>(&self, arguments: I, cwd: &Path) -> bool
    where
        I: IntoIterator<Item = S>,
        S: AsRef<OsStr>,
    {
        self.push(collect_supported_paths(arguments, cwd))
    }

    pub fn enqueue_paths<I, P>(&self, paths: I) -> bool
    where
        I: IntoIterator<Item = P>,
        P: AsRef<Path>,
    {
        self.push(
            paths
                .into_iter()
                .filter_map(|path| supported(path.as_ref(), true))
                .collect(),
        )
    }

    fn push(&self, paths: Vec<String>) -> bool {
        if paths.is_empty() {
            return false;
        }
        self.pending_paths.lock().unwrap().extend(paths);
        true
    }
}

pub fn take_external_open_requests(state: &ExternalOpenState) -> Vec<String> {
    std::mem::take(&mut *state.pending_paths.lock().unwrap())
}

fn collect_supported_paths<I, S>(arguments: I, cwd: &Path) -> Vec<String>
where
    I: IntoIterator<Item = S>,
    S: AsRef<OsStr>,
{
    arguments
        .into_iter()
        .filter_map(|argument| {
            let raw = argument.as_ref();
            let text = raw.to_string_lossy();
            if text
                .get(..5)
                .is_some_and(|s| s.eq_ignore_ascii_case("file:"))
            {
                file_uri_to_local_path(&text).ok()
            } else if text.contains("://") {
                None
            } else {
                Some(PathBuf::from(raw))
            }
        })
        .filter(|path| !path.as_os_str().is_empty())
        .filter_map(|path| supported(&cwd.join(path), true))
        .collect()
}

fn supported(path: &Path, allow_directory: bool) -> Option<String> {
    let normalized = path.to_string_lossy().replace('\\', "/");
    let comparable = normalized.to_ascii_lowercase();
    let (parent, name) = comparable.rsplit_once('/').unwrap_or(("", &comparable));
    let internal = ["project.json", "fonts.json", "locale.json", "manifest.json"];
    let extensions = ["ocdocument", "ocblock", "ocpack", "octemplate"];
    let is_supported = (parent.rsplit('/').next() == Some(".opencard") && internal.contains(&name))
        || comparable.ends_with("/.opencard/fonts/fonts.json")
        || comparable.ends_with("/.opencard/blocks/blocks.json")
        || (name == "icon-set.json"
            && parent
                .rsplit_once('/')
                .is_some_and(|(dir, set)| dir.ends_with("/.opencard/icons") && !set.is_empty()))
        || name
            .rsplit_once('.')
            .is_some_and(|(_, ext)| extensions.contains(&ext))
        || (allow_directory && path.is_dir());
    is_supported.then_some(normalized)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn collects_registered_file_types_and_resolves_relative_paths() {
        let paths = collect_supported_paths(
            [
                "cards/main.ocdocument",
                "blocks/square.ocblock",
                "template.octemplate",
                "packages/theme.ocpack",
                "notes.txt",
            ],
            Path::new("D:/Project"),
        );
        assert_eq!(
            paths,
            [
                "D:/Project/cards/main.ocdocument",
                "D:/Project/blocks/square.ocblock",
                "D:/Project/template.octemplate",
                "D:/Project/packages/theme.ocpack",
            ]
        );
    }

    #[test]
    fn queues_exact_metadata_files_and_drains_once() {
        let state = ExternalOpenState::default();
        assert!(state.enqueue_arguments(
            [
                ".opencard/project.json",
                ".OPENCARD/FONTS.JSON",
                ".opencard/locale.json",
                ".opencard/manifest.json",
                ".opencard/nested/manifest.json",
                "elsewhere/project.json",
                ".opencard/settings.json"
            ],
            Path::new("D:/Project")
        ));
        assert_eq!(take_external_open_requests(&state).len(), 4);
        assert!(take_external_open_requests(&state).is_empty());
    }

    #[test]
    fn accepts_project_directories_without_extension() {
        let root = tempfile::tempdir().unwrap();
        let project = root.path().join("Project");
        std::fs::create_dir(&project).unwrap();
        let paths = collect_supported_paths([project.as_os_str()], Path::new("Z:/other"));
        assert_eq!(paths, [project.to_string_lossy().replace('\\', "/")]);
    }

    #[test]
    fn decodes_file_uris_without_decoding_raw_paths() {
        #[cfg(target_os = "windows")]
        let uri = "file:///D:/tmp/Caf%C3%A9%20%23%3F%25.ocdocument";
        #[cfg(not(target_os = "windows"))]
        let uri = "file:///tmp/Caf%C3%A9%20%23%3F%25.ocdocument";
        #[cfg(target_os = "windows")]
        let expected = Path::new(r"D:\tmp\Café #?%.ocdocument");
        #[cfg(not(target_os = "windows"))]
        let expected = Path::new("/tmp/Café #?%.ocdocument");
        assert_eq!(file_uri_to_local_path(uri).unwrap(), expected);
        #[cfg(not(target_os = "windows"))]
        assert_eq!(
            file_uri_to_local_path("file://localhost/tmp/a%20b.ocdocument").unwrap(),
            Path::new("/tmp/a b.ocdocument")
        );
        #[cfg(target_os = "windows")]
        assert_eq!(
            file_uri_to_local_path("file://localhost/D:/tmp/a%20b.ocdocument").unwrap(),
            Path::new(r"D:\tmp\a b.ocdocument")
        );
        assert_eq!(
            PathBuf::from("/tmp/100%.ocdocument").to_str().unwrap(),
            "/tmp/100%.ocdocument"
        );
        assert_eq!(
            PathBuf::from("/tmp/a%20b.ocdocument").to_str().unwrap(),
            "/tmp/a%20b.ocdocument"
        );
    }

    #[test]
    fn rejects_remote_hosts_other_schemes_and_bad_escapes() {
        for uri in [
            "https://example.com/a",
            "file://server/share/a",
            "file:///tmp/%Q0",
            "file:////server/share/dir",
            "file://localhost/%2Fserver/share/dir",
            "file:///D:/%FF",
        ] {
            assert!(file_uri_to_local_path(uri).is_err(), "{uri}");
        }
    }

    #[test]
    fn mixed_argv_decodes_uri_once_and_continues_after_invalid_items() {
        let paths = collect_supported_paths(
            [
                "100%.ocdocument",
                "file://remote/bad.ocdocument",
                "https://example.com/a.ocdocument",
                "a%20b.ocdocument",
                "file://localhost/D:/%E4%B8%AD%20Cafe%CC%81%2520.ocdocument",
            ],
            Path::new("D:/test"),
        );
        assert_eq!(paths.len(), 3);
        assert!(paths[0].ends_with("/100%.ocdocument"));
        assert!(paths[1].ends_with("/a%20b.ocdocument"));
        assert!(paths[2].ends_with("/中 Cafe\u{301}%20.ocdocument"));
    }

    #[test]
    fn file_identity_normalizes_unicode_symlinks_and_volume_case_rules() {
        let root = tempfile::tempdir().unwrap();
        let composed = root.path().join("Café.ocdocument");
        std::fs::write(&composed, b"x").unwrap();
        let decomposed = root.path().join("Cafe\u{301}.ocdocument");
        assert_eq!(
            file_identity_key(&composed, true),
            file_identity_key(&decomposed, true)
        );
        assert_eq!(
            file_identity_key(Path::new("C:/Cards/A.ocdocument"), false),
            "c:/cards/a.ocdocument"
        );
        assert_ne!(
            file_identity_key(Path::new("C:/Cards/A.ocdocument"), true),
            file_identity_key(Path::new("C:/cards/a.ocdocument"), true)
        );
        #[cfg(unix)]
        {
            let link = root.path().join("alias.ocdocument");
            std::os::unix::fs::symlink(&composed, &link).unwrap();
            assert_eq!(
                file_identity_key(&composed, true),
                file_identity_key(&link, true)
            );
        }
    }
}
