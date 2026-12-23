use oc_domain::{
    OcError,
    source::{FileKind, Source, escape_json_string},
};
use oc_host::{FileService, StdFileService};
use std::fs;
use std::path::{Component, Path, PathBuf};
use unicode_normalization::UnicodeNormalization;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum ResourceFamily {
    Card,
    Block,
    State,
    Project,
    Fonts,
    CustomBlocks,
    Locale,
    Icons,
    Export,
    File,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct TextAddress {
    pub path: String,
    pub family: ResourceFamily,
    pub kind: FileKind,
    pub backing_files: Vec<PathBuf>,
}

#[derive(Clone)]
pub struct AddressAdapter {
    root: PathBuf,
    files: StdFileService,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum AddressError {
    Empty,
    Absolute,
    InvalidSegment(String),
    NonCanonical,
}

impl std::fmt::Display for AddressError {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(formatter, "{self:?}")
    }
}

fn reserved_windows_name(segment: &str) -> bool {
    let stem = segment
        .split('.')
        .next()
        .unwrap_or(segment)
        .to_ascii_lowercase();
    matches!(stem.as_str(), "con" | "prn" | "aux" | "nul")
        || stem.len() == 4
            && (stem.starts_with("com") || stem.starts_with("lpt"))
            && matches!(stem.as_bytes()[3], b'1'..=b'9')
}

/// Portable resource references reserve '#' and require canonical Unicode.
pub fn normalize_project_path(path: &str) -> Result<String, AddressError> {
    if let Some(segment) = path.split('/').find(|s| s.contains('#')) {
        return Err(AddressError::InvalidSegment(segment.to_owned()));
    }
    document_path(path)
}

fn document_path(path: &str) -> Result<String, AddressError> {
    if !path.nfc().eq(path.chars()) {
        return Err(AddressError::NonCanonical);
    }
    validate_entry(path)?;
    Ok(path.to_owned())
}

fn validate_entry(path: &str) -> Result<(), AddressError> {
    if path.is_empty() {
        return Err(AddressError::Empty);
    }
    if path.starts_with('/') || path.starts_with('\\') || path.contains(':') {
        return Err(AddressError::Absolute);
    }
    for segment in path.split('/') {
        if segment.is_empty()
            || segment == "."
            || segment == ".."
            || segment.ends_with('.')
            || segment.ends_with(' ')
            || reserved_windows_name(segment)
            || segment
                .chars()
                .any(|ch| ch < ' ' || ch == '\u{7f}' || "<>\"|?*\\".contains(ch))
        {
            return Err(AddressError::InvalidSegment(segment.to_owned()));
        }
    }
    Ok(())
}

impl TextAddress {
    pub fn parse(path: &str) -> Result<Self, AddressError> {
        let path = document_path(path)?;
        let lower = path.to_ascii_lowercase();
        let (family, kind) = if lower.ends_with(".ocdocument") {
            (ResourceFamily::Card, FileKind::OcDocument)
        } else if lower.ends_with(".ocblock") {
            (ResourceFamily::Block, FileKind::OcBlock)
        } else if lower.ends_with(".ocstate") {
            (ResourceFamily::State, FileKind::OcState)
        } else if lower == ".opencard/project.json" {
            (ResourceFamily::Project, FileKind::Other)
        } else if matches!(
            lower.as_str(),
            ".opencard/fonts/fonts.json" | ".opencard/fonts.json"
        ) {
            (ResourceFamily::Fonts, FileKind::Other)
        } else if matches!(
            lower.as_str(),
            ".opencard/blocks/blocks.json" | ".opencard/blocks.json"
        ) {
            (ResourceFamily::CustomBlocks, FileKind::Other)
        } else if lower == ".opencard/locale.json" {
            (ResourceFamily::Locale, FileKind::Other)
        } else if lower == ".opencard/icons"
            || lower.starts_with(".opencard/icons/") && lower.ends_with("/icon-set.json")
        {
            (ResourceFamily::Icons, FileKind::Other)
        } else if lower.starts_with(".opencard/exports/") && lower.ends_with(".json") {
            (ResourceFamily::Export, FileKind::ExportJson)
        } else {
            (ResourceFamily::File, FileKind::from_path(&path))
        };
        Ok(Self {
            path,
            family,
            kind,
            backing_files: Vec::new(),
        })
    }

    pub fn resolve_under(&self, root: &Path) -> PathBuf {
        self.path
            .split('/')
            .fold(root.to_path_buf(), |path, part| path.join(part))
    }

    pub fn is_multi_file(&self) -> bool {
        self.path.eq_ignore_ascii_case(".opencard/icons")
    }

    pub fn plain_text(&self) -> bool {
        self.family == ResourceFamily::File && !self.path.to_lowercase().ends_with(".json")
    }
}

impl AddressAdapter {
    pub fn new(root: impl Into<PathBuf>) -> Self {
        Self {
            root: root.into(),
            files: StdFileService::default(),
        }
    }

    /// Explorer entries are literal disk names, not URI fragments or normalized package keys.
    pub fn entry_path(&self, path: &str) -> Result<PathBuf, AddressError> {
        validate_entry(path)?;
        checked_components(&self.root, path)
    }

    pub fn resolve(&self, path: &str) -> Result<TextAddress, AddressError> {
        let mut address = TextAddress::parse(path)?;
        checked_components(&self.root, &address.path)?;
        if address.is_multi_file() {
            let icon_root = self.root.join(".opencard/icons");
            if let Ok(entries) = fs::read_dir(icon_root) {
                for entry in entries.flatten() {
                    if !entry.file_type().is_ok_and(|t| t.is_dir())
                        || !oc_domain::project::is_key_slug(&entry.file_name().to_string_lossy())
                    {
                        continue;
                    }
                    let candidate = entry.path().join("icon-set.json");
                    if candidate.is_file()
                        && !candidate.is_symlink()
                        && is_project_contained(&self.root, &candidate)
                    {
                        address.backing_files.push(candidate);
                    }
                }
            }
            address.backing_files.sort();
        } else {
            address
                .backing_files
                .push(address.resolve_under(&self.root));
        }
        Ok(address)
    }

    pub fn read_text(&self, path: &str) -> Result<String, OcError> {
        let address = self.resolve(path).map_err(address_error)?;
        if address.is_multi_file() {
            let mut sets = Vec::new();
            for file in &address.backing_files {
                let Some(key) = file
                    .parent()
                    .and_then(Path::file_name)
                    .and_then(|name| name.to_str())
                else {
                    continue;
                };
                let bytes = self.files.read(file)?;
                let mut manifest: serde_json::Value =
                    serde_json::from_slice(&bytes).map_err(address_error)?;
                if !manifest.is_object() {
                    return Err(address_error("expected icon set manifest"));
                }
                manifest["key"] = key.into();
                if let Some(icons) = manifest["icons"].as_array_mut() {
                    for icon in icons {
                        let rel = icon["source"]
                            .as_str()
                            .ok_or_else(|| address_error("missing icon source"))?;
                        icon["source"] = format!(".opencard/icons/{key}/{rel}").into();
                    }
                }
                sets.push(manifest);
            }
            return serde_json::to_string_pretty(&serde_json::json!({"iconSeries":sets}))
                .map_err(address_error);
        }
        let file = address
            .backing_files
            .first()
            .expect("single-file address has path");
        match self.files.read(file) {
            Ok(bytes) => String::from_utf8(bytes).map_err(address_error),
            Err(_)
                if !file.exists()
                    && matches!(
                        address.family,
                        ResourceFamily::Fonts
                            | ResourceFamily::Project
                            | ResourceFamily::Locale
                            | ResourceFamily::CustomBlocks
                    ) =>
            {
                Ok("{}\n".to_string())
            }
            Err(error) => Err(error),
        }
    }

    pub fn open(
        &self,
        path: &str,
        id: oc_domain::SessionId,
        epoch: u64,
    ) -> Result<crate::Session, OcError> {
        let address = self.resolve(path).map_err(address_error)?;
        let mut text = self.read_text(path)?;
        if address.plain_text() {
            text = escape_json_string(&text);
        }
        Ok(crate::Session::new(
            id,
            epoch,
            address,
            Source::from_str(&text).map_err(address_error)?,
        ))
    }

    pub fn echoes(&self) -> oc_host::watcher::WriteEchoes {
        self.files.echoes()
    }

    pub fn save(&self, session: &mut crate::Session) -> Result<bool, OcError> {
        if !session.is_dirty() {
            return Ok(false);
        }
        if session.target.is_multi_file()
            && self
                .resolve(&session.target.path)
                .map_err(address_error)?
                .backing_files
                != session.target.backing_files
        {
            return Err(address_error(
                "icon sets changed externally; reload before saving",
            ));
        }
        let (rev, bytes) = session.begin_save();
        if let Err(err) = self.write_freeze(&session.freeze(), &session.target.path) {
            session.abort_save(rev);
            return Err(err);
        }
        session.mark_saved(rev, &bytes)?;
        if session.target.is_multi_file() {
            session.target = self.resolve(&session.target.path).map_err(address_error)?;
        }
        Ok(true)
    }

    pub fn write_freeze(&self, freeze: &crate::CommittedFreeze, path: &str) -> Result<(), OcError> {
        let source = freeze
            .sources()
            .get(path)
            .ok_or_else(|| address_error("source not in freeze"))?;
        let address = self.resolve(path).map_err(address_error)?;
        let text = if address.plain_text() {
            source
                .string_value(source.root())
                .ok_or_else(|| address_error("expected text"))?
        } else {
            std::str::from_utf8(source.as_bytes()).map_err(address_error)?
        };
        self.write_text(path, text)
    }

    fn write_text(&self, path: &str, text: &str) -> Result<(), OcError> {
        let address = self.resolve(path).map_err(address_error)?;
        if address.is_multi_file() {
            return self.write_icon_sets(text, &address.backing_files);
        }
        if address.kind != FileKind::Other || address.path.to_ascii_lowercase().ends_with(".json") {
            Source::from_str(text).map_err(address_error)?;
        }
        let file = address
            .backing_files
            .first()
            .expect("single-file address has path");
        use oc_domain::project_json::*;
        let valid = match address.family {
            ResourceFamily::Locale => parse_locale_registry_json(text).is_some(),
            ResourceFamily::Project => parse_project_profile_json(text).is_some(),
            ResourceFamily::Fonts => parse_font_registry_json(text).is_some(),
            ResourceFamily::CustomBlocks => parse_custom_block_registry_json(text).is_some(),
            ResourceFamily::Icons => {
                parse_icon_set_manifest_json(path.split('/').nth(2).unwrap_or_default(), text)
                    .is_some()
            }
            ResourceFamily::Export => {
                parse_export_profile_json(file.file_stem().unwrap().to_str().unwrap(), text)
                    .is_some()
            }
            _ => true,
        };
        if !valid {
            return Err(address_error(format!("invalid registry: {path}")));
        }
        let bytes =
            oc_domain::source::apply_trailing_newline(text.as_bytes(), address.kind, file.exists());
        self.write_changed(file, &bytes)
    }

    fn write_changed(&self, file: &Path, bytes: &[u8]) -> Result<(), OcError> {
        if self.files.read(file).is_ok_and(|old| old == bytes) {
            return Ok(());
        }
        fs::create_dir_all(file.parent().unwrap()).map_err(address_error)?;
        self.files.replace_atomic(file, bytes)
    }

    fn write_icon_sets(&self, text: &str, previous: &[PathBuf]) -> Result<(), OcError> {
        use oc_domain::project::{icon_source_within_set, is_key_slug};
        let mut root: serde_json::Value = serde_json::from_str(text).map_err(address_error)?;
        let mut writes = std::collections::BTreeMap::new();
        let mut keys = std::collections::HashSet::new();
        let series = root["iconSeries"]
            .as_array_mut()
            .ok_or_else(|| address_error("expected iconSeries array"))?;
        for manifest in series {
            let key = manifest["key"]
                .as_str()
                .filter(|k| is_key_slug(k))
                .ok_or_else(|| address_error("invalid set key"))?
                .to_owned();
            let path = guarded_path(&self.root, &format!(".opencard/icons/{key}/icon-set.json"))
                .map_err(address_error)?;
            manifest.as_object_mut().unwrap().remove("key");
            let mut count = 0;
            if let Some(icons) = manifest["icons"].as_array_mut() {
                for icon in icons {
                    let src = icon["source"]
                        .as_str()
                        .and_then(|s| icon_source_within_set(&key, s))
                        .ok_or_else(|| address_error("icon outside its set"))?;
                    normalize_project_path(&src).map_err(address_error)?;
                    icon["source"] = src.into();
                    if !keys.insert(icon["key"].as_str().unwrap_or_default().to_lowercase()) {
                        return Err(address_error("duplicate icon key"));
                    }
                    count += 1;
                }
            }
            let data = serde_json::to_string_pretty(manifest).map_err(address_error)? + "\n";
            if !oc_domain::project_json::parse_icon_set_manifest_json(&key, &data)
                .is_some_and(|s| s.icons.len() == count)
                || writes.insert(path, data).is_some()
            {
                return Err(address_error("invalid or duplicate icon set"));
            }
        }
        // Preflight *all* manifests before replacing any. The filesystem only
        // offers per-file atomicity, so keep rollback images for a failed batch.
        let mut changes = vec![];
        for (path, data) in &writes {
            let old = if path.try_exists().map_err(address_error)? {
                Some(self.files.read(path)?)
            } else {
                None
            };
            if let Some(bytes) = &old
                && serde_json::from_slice::<serde_json::Value>(bytes).ok()
                    == serde_json::from_str(data).ok()
            {
                continue;
            }
            changes.push((path, old, Some(data.as_bytes())));
        }
        for path in previous {
            if !writes.contains_key(path) {
                changes.push((path, Some(self.files.read(path)?), None));
            }
        }
        let apply = |path: &Path, bytes: Option<&[u8]>| {
            if let Some(bytes) = bytes {
                self.write_changed(path, bytes)
            } else {
                fs::remove_file(path).map_err(address_error)
            }
        };
        for (i, (path, _, new)) in changes.iter().enumerate() {
            if let Err(cause) = apply(path, *new) {
                let mut errors = vec![cause.to_string()];
                for (file, old, _) in changes[..i].iter().rev() {
                    if let Err(e) = apply(file, old.as_deref()) {
                        errors.push(format!("rollback failed: {}: {e}", file.display()))
                    }
                }
                return Err(address_error(errors.join("; ")));
            }
        }
        Ok(())
    }
}

pub(crate) fn guarded_path(root: &Path, relative: &str) -> Result<PathBuf, AddressError> {
    checked_components(root, &normalize_project_path(relative)?)
}

fn checked_components(root: &Path, relative: &str) -> Result<PathBuf, AddressError> {
    let mut path = root.to_owned();
    for component in relative.split('/') {
        path.push(component);
        if path.is_symlink() || (path.exists() && !is_project_contained(root, &path)) {
            return Err(AddressError::InvalidSegment(component.into()));
        }
    }
    Ok(path)
}

fn address_error(error: impl std::fmt::Display) -> OcError {
    OcError {
        code: "oc-workspace/address",
        message: error.to_string(),
    }
}

pub fn is_project_contained(root: &Path, candidate: &Path) -> bool {
    let Ok(root) = root.canonicalize() else {
        return false;
    };
    let Ok(candidate) = candidate.canonicalize() else {
        return false;
    };
    candidate.starts_with(root)
        && !candidate
            .components()
            .any(|item| matches!(item, Component::ParentDir))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn plain_text_saves_committed_bytes_and_exact_echo() {
        use oc_domain::{Ack, EditOp, FieldAddr, Intent, SessionId};
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().join("a.txt");
        fs::write(&path, "甲\r\n").unwrap();
        let adapter = AddressAdapter::new(temp.path());
        let mut session = adapter.open("a.txt", SessionId("id".into()), 42).unwrap();
        session.overlay.ime_preedit = Some("never written".into());
        let intent = Intent {
            session_id: session.id.clone(),
            session_epoch: 42,
            base_rev: session.revision(),
            client_seq: 0,
            field: FieldAddr {
                source: "a.txt".into(),
                segments: vec![],
            },
            op: EditOp::SetJson(escape_json_string("乙\r\n")),
        };
        assert!(matches!(session.dispatch(intent), Ack::Committed { .. }));
        assert!(adapter.save(&mut session).unwrap());
        assert_eq!(fs::read_to_string(&path).unwrap(), "乙\r\n");
        assert!(!session.is_dirty());
        assert!(session.undo().unwrap());
        assert!(session.is_dirty());
        assert!(session.redo().unwrap());
        assert!(!session.is_dirty());
    }

    #[test]
    fn classifies_project_addresses_and_rejects_path_escape() {
        assert_eq!(
            TextAddress::parse("cards/a.ocdocument").unwrap().family,
            ResourceFamily::Card
        );
        assert_eq!(
            TextAddress::parse(".opencard/icons").unwrap().family,
            ResourceFamily::Icons
        );
        for bad in ["../secret", "/tmp/a", "C:/a", "a//b", "a/CON.txt"] {
            assert!(TextAddress::parse(bad).is_err(), "{bad}");
        }
        assert!(TextAddress::parse("e\u{301}/x").is_err());
    }

    #[test]
    fn icon_registry_virtual_text_reads_and_writes_multiple_manifests() {
        let root = std::env::temp_dir().join(format!("oc-address-{}", std::process::id()));
        let icons = root.join(".opencard/icons/animals");
        fs::create_dir_all(&icons).unwrap();
        fs::write(icons.join("icon-set.json"), "{\"name\":\"Animals\"}").unwrap();
        let adapter = AddressAdapter::new(&root);
        let aggregate = adapter.read_text(".opencard/icons").unwrap();
        assert!(aggregate.contains("Animals"));
        adapter
            .write_text(
                ".opencard/icons",
                r#"{"iconSeries":[{"key":"animals","name":"Updated"},{"key":"b","name":"B"}]}"#,
            )
            .unwrap();
        assert!(
            fs::read_to_string(icons.join("icon-set.json"))
                .unwrap()
                .contains("Updated")
        );
        let _ = fs::remove_dir_all(root);
    }
}
