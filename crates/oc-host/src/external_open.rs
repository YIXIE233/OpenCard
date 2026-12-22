use std::{
    ffi::OsStr,
    path::{Path, PathBuf},
    sync::Mutex,
};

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
        .map(|argument| PathBuf::from(argument.as_ref()))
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
}
