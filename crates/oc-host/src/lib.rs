use oc_domain::OcError;
use std::path::Path;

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
