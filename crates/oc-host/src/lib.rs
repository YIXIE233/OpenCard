use oc_domain::OcError;
use std::path::Path;

pub mod app_storage;
pub mod external_open;
pub mod file_type_icons;
pub mod fs_ops;
pub mod git;
pub mod network_resource;
pub mod os_shell;
pub mod package;
pub mod project_adaptation;
pub mod project_directory;
pub mod watcher;
pub mod xlsx;

pub use fs_ops::StdFileService;
pub use git::Git2Service;
pub use package::OcPackMmapVfs;

fn host_error(code: &'static str, error: impl std::fmt::Display) -> OcError {
    OcError {
        code,
        message: error.to_string(),
    }
}

pub trait FileService: Send + Sync {
    fn read(&self, path: &Path) -> Result<Vec<u8>, OcError>;
    fn replace_atomic(&self, path: &Path, bytes: &[u8]) -> Result<(), OcError>;
}

pub trait GitService: Send + Sync {
    fn read_revision(&self, repo: &Path, revision: &str, path: &Path) -> Result<Vec<u8>, OcError>;
}

pub trait PackageService: Send + Sync {
    fn read_entry(&self, package: &Path, entry: &str) -> Result<Vec<u8>, OcError>;
}
