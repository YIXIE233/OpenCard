use super::*;
use oc_domain::project::parse_package_qualifier;
use oc_host::OcPackMmapVfs;
use serde_json::Value;

const DIRECTORY: &str = ".opencard/packages";
const MANIFEST: &str = ".opencard/manifest.json";

pub(super) fn is_archive(path: &str) -> bool {
    path.as_bytes()
        .last_chunk::<7>()
        .is_some_and(|s| s.eq_ignore_ascii_case(b".ocpack"))
}

pub struct ProjectPackage {
    pub relative: String,
    pub inspection: Result<ProjectPackageInfo, String>,
}

pub struct ProjectPackageInfo {
    pub fingerprint: String,
    pub coordinate: String,
    pub title: String,
    pub cover: String,
    pub fonts: Vec<PublicResource>,
    pub icon_series: Vec<PublicResource>,
    pub block_collections: Vec<PublicResource>,
}

pub struct PublicResource {
    pub key: String,
    pub title: String,
    pub count: u32,
}

fn coordinate(doc: &Value) -> Result<String, OcError> {
    let part = |k: &str| {
        doc[k]
            .as_str()
            .ok_or_else(|| error("missing package identity"))
    };
    let value = format!("{}/{}@{}", part("author")?, part("name")?, part("version")?);
    let id = parse_package_qualifier(&value).ok_or_else(|| error("invalid package identity"))?;
    Ok(format!(
        "{}/{}@{}",
        id.author,
        id.name,
        id.version.ok_or_else(|| error("missing package version"))?
    ))
}

fn resources(value: &Value) -> Vec<PublicResource> {
    value
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|entry| {
            Some(PublicResource {
                key: entry["key"].as_str()?.into(),
                title: entry["title"].as_str().unwrap_or_default().into(),
                count: entry["count"]
                    .as_u64()
                    .and_then(|n| n.try_into().ok())
                    .unwrap_or_default(),
            })
        })
        .collect()
}

fn inspect(vfs: &OcPackMmapVfs, path: &Path) -> Result<ProjectPackageInfo, OcError> {
    let pack = vfs.open(path)?;
    let doc: Value = serde_json::from_slice(&pack.read_entry(MANIFEST)?).map_err(error)?;
    if doc["type"] != "opencard-resource-package" {
        return Err(error("invalid package manifest"));
    }
    Ok(ProjectPackageInfo {
        fingerprint: pack.fingerprint().into(),
        coordinate: coordinate(&doc)?,
        title: doc["title"].as_str().unwrap_or_default().into(),
        cover: doc["cover"].as_str().unwrap_or_default().into(),
        fonts: resources(&doc["public"]["fonts"]),
        icon_series: resources(&doc["public"]["iconSeries"]),
        block_collections: resources(&doc["public"]["blockCollections"]),
    })
}

impl ProjectResourceEnv {
    /// Bind by the archive's declared coordinate, not its filename. First file wins.
    fn bind_package(&mut self, qualified: &str, path: &str) {
        let name = qualified
            .split_once('@')
            .map_or(qualified, |(name, _)| name);
        self.mounts
            .entry(qualified.into())
            .or_insert_with(|| path.into());
        self.mounts
            .entry(name.into())
            .or_insert_with(|| path.into());
    }

    pub fn mount_package(&mut self, path: &str) -> Result<String, OcError> {
        let manifest = self.read_project_path(&format!("{path}#{MANIFEST}"))?;
        let qualified = coordinate(&serde_json::from_slice(&manifest).map_err(error)?)?;
        self.bind_package(&qualified, path);
        Ok(qualified)
    }

    pub fn package_listing(&self) -> &[ProjectPackage] {
        &self.package_listing
    }

    /// A damaged archive is still a row, never a reason to reject the entire project.
    /// Replace the VFS together with its aliases so old frames keep their old mounts.
    pub fn reload_packages(&mut self) -> Result<(), OcError> {
        let dir = guarded_path(self.root(), DIRECTORY).map_err(address_error)?;
        let mut paths = vec![];
        if dir.is_dir() {
            for entry in std::fs::read_dir(dir).map_err(error)? {
                let file = entry.map_err(error)?;
                let name = file.file_name().to_string_lossy().into_owned();
                if is_archive(&name) && file.file_type().map_err(error)?.is_file() {
                    paths.push(format!("{DIRECTORY}/{name}"));
                }
            }
        }
        paths.sort();
        let vfs = Arc::new(OcPackMmapVfs::new());
        let mut listing = Vec::with_capacity(paths.len());
        self.mounts.clear();
        for relative in paths {
            let inspection = guarded_path(self.root(), &relative)
                .map_err(address_error)
                .and_then(|path| inspect(&vfs, &path))
                .map_err(|e| e.to_string());
            if let Ok(info) = &inspection {
                self.bind_package(&info.coordinate, &relative);
            }
            listing.push(ProjectPackage {
                relative,
                inspection,
            });
        }
        self.package_listing = listing.into();
        self.packages = vfs;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn a_broken_neighbor_does_not_hide_valid_archives_or_prevent_a_project_reopen() {
        let tmp = tempfile::tempdir().unwrap();
        let folder = tmp.path().join(DIRECTORY);
        fs::create_dir_all(folder.join("not-a-file.ocpack")).unwrap();
        fs::write(folder.join("0.ocpack"), b"damaged").unwrap();
        fs::write(folder.join("ignored.txt"), b"not a package").unwrap();
        let fixture = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../assets/resources/packages/game-icons.ocpack");
        fs::copy(&fixture, folder.join("a.OCPACK")).unwrap();
        fs::copy(&fixture, folder.join("b.ocpack")).unwrap();
        let mut env = ProjectResourceEnv::open(tmp.path()).unwrap();
        let rows = env.package_listing();
        assert_eq!(rows.len(), 3);
        assert!(rows[0].inspection.is_err());
        let first = rows[1].inspection.as_ref().unwrap();
        let second = rows[2].inspection.as_ref().unwrap();
        assert_eq!(first.fingerprint, second.fingerprint);
        let key = first.coordinate.clone();
        assert_eq!(env.mounts[&key], rows[1].relative);
        let manifest = format!("{key}#{MANIFEST}");
        let bytes = env.read_project_path(&manifest).unwrap();
        let old = env.clone();
        fs::rename(folder.join("a.OCPACK"), folder.join("z.ocpack")).unwrap();
        env.reload_packages().unwrap();
        assert_eq!(old.mounts[&key], ".opencard/packages/a.OCPACK");
        assert_eq!(env.mounts[&key], ".opencard/packages/b.ocpack");
        assert_eq!(env.read_project_path(&manifest).unwrap(), bytes);
        assert_eq!(fs::read(folder.join("0.ocpack")).unwrap(), b"damaged");
    }
}
