use crate::{FileService, host_error, watcher::WriteEchoes};
use oc_domain::OcError;
use std::{fs, io::Write, path::Path};

#[derive(Default, Clone)]
pub struct StdFileService {
    echoes: WriteEchoes,
}

impl StdFileService {
    pub fn new() -> Self {
        Self::default()
    }

    /// Share with each watcher that covers directories written by this service.
    pub fn echoes(&self) -> WriteEchoes {
        self.echoes.clone()
    }

    pub fn replace_atomic_hashed(
        &self,
        path: &Path,
        bytes: &[u8],
    ) -> Result<blake3::Hash, OcError> {
        let parent = path
            .parent()
            .filter(|p| !p.as_os_str().is_empty())
            .unwrap_or(Path::new("."));
        let error =
            |e: std::io::Error| host_error("oc-host/replace", format!("{}: {e}", path.display()));
        let mut temp = tempfile::Builder::new()
            .prefix(".opencard-write-")
            .tempfile_in(parent)
            .map_err(error)?;
        self.echoes.mark_temporary(temp.path());
        temp.write_all(bytes).map_err(error)?;
        if let Ok(metadata) = fs::symlink_metadata(path)
            && metadata.is_file()
        {
            temp.as_file()
                .set_permissions(metadata.permissions())
                .map_err(error)?;
        }
        temp.as_file().sync_all().map_err(error)?;
        let hash = blake3::hash(bytes);
        self.echoes
            .commit(path, hash, || {
                temp.persist(path).map_err(|persist| persist.error)?;
                Ok(())
            })
            .map_err(error)?;
        Ok(hash)
    }
}

impl FileService for StdFileService {
    fn read(&self, path: &Path) -> Result<Vec<u8>, OcError> {
        fs::read(path).map_err(|e| host_error("oc-host/read", format!("{}: {e}", path.display())))
    }

    fn replace_atomic(&self, path: &Path, bytes: &[u8]) -> Result<(), OcError> {
        self.replace_atomic_hashed(path, bytes).map(|_| ())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn replaces_existing_file_and_returns_blake3() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("card.ocdocument");
        let files = StdFileService::new();
        files.replace_atomic(&path, b"old").unwrap();
        assert_eq!(
            files.replace_atomic_hashed(&path, b"new").unwrap(),
            blake3::hash(b"new")
        );
        assert_eq!(files.read(&path).unwrap(), b"new");
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
    }

    #[test]
    fn cleans_up_failed_replace_without_touching_destination() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("existing");
        fs::create_dir(&path).unwrap();
        assert!(StdFileService::new().replace_atomic(&path, b"new").is_err());
        assert!(path.is_dir());
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
    }
}
