use super::{
    MAX_ARCHIVE_BYTES, MAX_FILE_BYTES, hash_projection, inspect_projection,
    open_archive_from_reader, read_zip_entry,
};
use crate::{PackageService, host_error};
use memmap2::Mmap;
use oc_domain::OcError;
use std::{
    collections::{HashMap, VecDeque},
    fs::{self, File, Metadata},
    io::Cursor,
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
    time::SystemTime,
};
use zip::ZipArchive;

const RESIDENT_PACKS: usize = 8;

#[derive(Default)]
pub struct OcPackMmapVfs {
    cache: Mutex<VecDeque<(PathBuf, SourceVersion, Arc<MappedOcPack>)>>,
}

/// A validated immutable view of one archive version. Readers may retain it after path replacement.
pub struct MappedOcPack {
    fingerprint: String,
    entries: HashMap<String, usize>,
    archive: Mutex<ZipArchive<Cursor<Mmap>>>,
}

#[derive(PartialEq, Eq)]
struct SourceVersion {
    len: u64,
    modified: SystemTime,
    created: Option<SystemTime>,
}

impl SourceVersion {
    fn new(metadata: &Metadata) -> std::io::Result<Self> {
        Ok(Self {
            len: metadata.len(),
            modified: metadata.modified()?,
            created: metadata.created().ok(),
        })
    }
}

fn package_error(error: impl std::fmt::Display) -> OcError {
    host_error("oc-host/package", error)
}

impl OcPackMmapVfs {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn open(&self, source: &Path) -> Result<Arc<MappedOcPack>, OcError> {
        let metadata = fs::symlink_metadata(source).map_err(package_error)?;
        if !metadata.is_file() || metadata.file_type().is_symlink() {
            return Err(package_error("Package source must be a regular file"));
        }
        let source = fs::canonicalize(source).map_err(package_error)?;
        let version = SourceVersion::new(&metadata).map_err(package_error)?;
        let mut cache = self.cache.lock().unwrap();
        if let Some(index) = cache.iter().position(|(path, _, _)| path == &source) {
            let cached = cache.remove(index).unwrap();
            if cached.1 == version {
                let pack = Arc::clone(&cached.2);
                cache.push_front(cached);
                return Ok(pack);
            }
        }

        let loaded = MappedOcPack::load(&source, &version)?;
        let pack = cache
            .iter()
            .find(|(_, _, pack)| pack.fingerprint == loaded.fingerprint)
            .map_or_else(|| Arc::new(loaded), |(_, _, pack)| Arc::clone(pack));
        cache.push_front((source, version, Arc::clone(&pack)));
        cache.truncate(RESIDENT_PACKS);
        Ok(pack)
    }

    /// Call on a watcher change to discard cached path versions even if mtimes were preserved.
    pub fn invalidate(&self, source: &Path) {
        let mut cache = self.cache.lock().unwrap();
        match fs::canonicalize(source) {
            Ok(source) => cache.retain(|(path, ..)| path != &source),
            Err(_) => cache.clear(), // A removed path may no longer be canonicalizable.
        }
    }
}

impl PackageService for OcPackMmapVfs {
    fn read_entry(&self, package: &Path, entry: &str) -> Result<Vec<u8>, OcError> {
        self.open(package)?.read_entry(entry)
    }
}

impl MappedOcPack {
    fn load(path: &Path, version: &SourceVersion) -> Result<Self, OcError> {
        if version.len > MAX_ARCHIVE_BYTES || version.len == 0 {
            return Err(package_error("Package archive size is out of bounds"));
        }
        let file = File::open(path).map_err(package_error)?;
        // SAFETY: read-only mapping is used only as a ZIP byte source; callers must not mutate the
        // archive while it is mapped. Rechecking metadata catches replacement during the map setup.
        let map = unsafe { Mmap::map(&file) }.map_err(package_error)?;
        if SourceVersion::new(&file.metadata().map_err(package_error)?).map_err(package_error)?
            != *version
        {
            return Err(package_error("Package changed while loading"));
        }
        let mut projection = open_archive_from_reader(Cursor::new(map)).map_err(package_error)?;
        let fingerprint = inspect_projection(&mut projection)
            .map_err(package_error)?
            .fingerprint;
        if hash_projection(&mut projection).map_err(package_error)? != fingerprint {
            return Err(package_error(
                "Package content does not match its v3 fingerprint",
            ));
        }
        let entries = projection
            .entries
            .into_iter()
            .map(|entry| (entry.path.to_ascii_lowercase(), entry.index))
            .collect();
        Ok(Self {
            fingerprint,
            entries,
            archive: Mutex::new(projection.archive),
        })
    }

    pub fn fingerprint(&self) -> &str {
        &self.fingerprint
    }

    pub fn entry_count(&self) -> usize {
        self.entries.len()
    }

    pub fn read_entry(&self, entry: &str) -> Result<Vec<u8>, OcError> {
        let index = *self
            .entries
            .get(&entry.to_ascii_lowercase())
            .ok_or_else(|| package_error(format!("Package entry is missing: {entry}")))?;
        read_zip_entry(&mut self.archive.lock().unwrap(), index, MAX_FILE_BYTES)
            .map_err(package_error)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn verifies_and_reads_real_game_icons_without_unpacking() {
        let path = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../assets/resources/packages/game-icons.ocpack");
        let vfs = OcPackMmapVfs::new();
        let mapped = vfs.open(&path).unwrap();
        assert_eq!(
            mapped.fingerprint(),
            "39de55f4585fb38005175fc6ce56d5a867a7cf1e37764098a67be87f766cd6dc"
        );
        assert_eq!(mapped.entry_count(), 1602);
        for entry in [
            ".opencard/icons/arimaa/camel-head.svg",
            ".opencard/icons/arimaa/cat.svg",
        ] {
            let svg = vfs.read_entry(&path, entry).unwrap();
            assert!(String::from_utf8(svg).unwrap().contains("<svg"));
        }
        assert!(Arc::ptr_eq(&mapped, &vfs.open(&path).unwrap()));
        assert!(mapped.read_entry("../missing.svg").is_err());
    }
}
