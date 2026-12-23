//! Original OpenCard app storage: LazyStore-compatible keyed JSON files.

use serde::Serialize;
use serde_json::{Map, Value};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};

const STORES: &[(&str, &str)] = &[
    ("settings.json", "app-settings"),
    ("app-state.json", "app-state"),
    ("update-state.json", "update-state"),
    ("feedback-receipts.json", "feedback-receipts"),
];
pub const MAX_USER_LOCALE_FILE_BYTES: u64 = 2 * 1024 * 1024;
const MAX_USER_LOCALE_FILES: usize = 64;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UserLocaleProblem {
    pub file: String,
    pub reason: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UserLocaleFile {
    pub id: String,
    pub base: String,
    pub messages: Value,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UserLocaleScan {
    pub locales: Vec<UserLocaleFile>,
    pub problems: Vec<UserLocaleProblem>,
}

/// Scan only bounded `<name>.json` locale files, reporting diagnostics per file.
pub fn scan_user_locales(directory: &Path) -> UserLocaleScan {
    let mut problems = Vec::new();
    let mut names =
        match std::fs::create_dir_all(directory).and_then(|_| std::fs::read_dir(directory)) {
            Ok(entries) => entries
                .flatten()
                .filter_map(|entry| {
                    let ty = entry.file_type().ok()?;
                    let name = entry.file_name().to_string_lossy().into_owned();
                    (ty.is_file() && valid_locale_filename(&name)).then_some(name)
                })
                .collect::<Vec<_>>(),
            Err(error) => {
                problems.push(UserLocaleProblem {
                    file: directory.to_string_lossy().into_owned(),
                    reason: format!("cannot read directory: {error}"),
                });
                return UserLocaleScan {
                    locales: Vec::new(),
                    problems,
                };
            }
        };
    names.sort();
    if names.len() > MAX_USER_LOCALE_FILES {
        problems.push(UserLocaleProblem {
            file: directory.to_string_lossy().into_owned(),
            reason: format!("only the first {MAX_USER_LOCALE_FILES} language files are read"),
        });
    }
    let mut locales = Vec::new();
    for name in names.into_iter().take(MAX_USER_LOCALE_FILES) {
        let path = directory.join(&name);
        let mut bytes = Vec::new();
        match std::fs::File::open(&path).and_then(|file| {
            file.take(MAX_USER_LOCALE_FILE_BYTES + 1)
                .read_to_end(&mut bytes)
        }) {
            Ok(_) => (),
            Err(error) => {
                problems.push(UserLocaleProblem {
                    file: name,
                    reason: error.to_string(),
                });
                continue;
            }
        };
        if bytes.len() as u64 > MAX_USER_LOCALE_FILE_BYTES {
            problems.push(UserLocaleProblem {
                file: name,
                reason: format!("larger than {MAX_USER_LOCALE_FILE_BYTES} bytes"),
            });
            continue;
        }
        let value: Value = match serde_json::from_slice(&bytes) {
            Ok(value) => value,
            Err(_) => {
                problems.push(UserLocaleProblem {
                    file: name,
                    reason: "not valid JSON".into(),
                });
                continue;
            }
        };
        let Some(object) = value.as_object() else {
            problems.push(UserLocaleProblem {
                file: name,
                reason: "the root must be an object".into(),
            });
            continue;
        };
        let Some(base) = object.get("base").and_then(Value::as_str) else {
            problems.push(UserLocaleProblem {
                file: name,
                reason: "base must be a string".into(),
            });
            continue;
        };
        if base != "keys" && !matches!(base, "zh-CN" | "en-US") {
            problems.push(UserLocaleProblem {
                file: name,
                reason: "base is not a supported locale".into(),
            });
            continue;
        }
        if let Some(messages) = object.get("messages")
            && !messages.is_object()
        {
            problems.push(UserLocaleProblem {
                file: name,
                reason: "messages must be an object".into(),
            });
            continue;
        }
        locales.push(UserLocaleFile {
            id: name,
            base: base.into(),
            messages: object
                .get("messages")
                .cloned()
                .unwrap_or_else(|| Value::Object(Map::new())),
        });
    }
    UserLocaleScan { locales, problems }
}

fn valid_locale_filename(name: &str) -> bool {
    let Some(stem) = name.strip_suffix(".json") else {
        return false;
    };
    !stem.is_empty()
        && stem.encode_utf16().count() <= 64
        && !stem.chars().any(|character| {
            character == '\\'
                || character == '/'
                || character == ':'
                || character == '*'
                || character == '?'
                || character == '"'
                || character == '<'
                || character == '>'
                || character == '|'
                || character.is_control()
        })
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppStorageError {
    pub code: &'static str,
    pub path: String,
    pub message: String,
}

impl std::fmt::Display for AppStorageError {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(formatter, "{}: {} ({})", self.code, self.message, self.path)
    }
}

impl AppStorageError {
    fn new(path: &Path, code: &'static str, message: impl Into<String>) -> Self {
        Self {
            code,
            path: path.to_string_lossy().into_owned(),
            message: message.into(),
        }
    }
}

/// Load one LazyStore key, accepting the original keyed envelope and a recognized flat file.
pub fn load_json_store(path: &Path, key: &str) -> Result<Option<Value>, AppStorageError> {
    let (mut root, _) = read_store(path, key)?;
    Ok(root.remove(key))
}

type Store = (Map<String, Value>, Option<Vec<u8>>);

fn read_store(path: &Path, key: &str) -> Result<Store, AppStorageError> {
    ensure_key(path, key)?;
    let bytes = match std::fs::read(path) {
        Ok(bytes) => bytes,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            return Ok((Map::new(), None));
        }
        Err(error) => return Err(AppStorageError::new(path, "read-failed", error.to_string())),
    };
    let root: Value = serde_json::from_slice(&bytes)
        .map_err(|error| AppStorageError::new(path, "corrupt-json", error.to_string()))?;
    let object = root.as_object().ok_or_else(|| {
        AppStorageError::new(path, "unrecognized-format", "expected a JSON object")
    })?;

    if let Some(value) = object.get(key) {
        validate_version(path, key, value)?;
        return Ok((object.clone(), None));
    }
    if STORES.iter().any(|(_, other)| object.contains_key(*other)) {
        return Err(AppStorageError::new(
            path,
            "wrong-store",
            format!("Missing {key} envelope"),
        ));
    }
    if object.is_empty() || is_legacy_value(key, object) {
        validate_version(path, key, &root)?;
        let mut migrated = Map::new();
        migrated.insert(key.to_owned(), root);
        return Ok((migrated, Some(bytes)));
    }

    Err(AppStorageError::new(
        path,
        "unrecognized-format",
        format!("JSON does not contain a recognized {key} document"),
    ))
}

/// Write one LazyStore key, preserving unknown keys and recursively merging existing objects.
/// A recognized flat document is backed up once before it is migrated into the keyed envelope.
pub fn save_json_store(path: &Path, key: &str, value: &Value) -> Result<(), AppStorageError> {
    static WRITE_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());
    let _guard = WRITE_LOCK
        .lock()
        .map_err(|_| AppStorageError::new(path, "write-failed", "Store lock poisoned"))?;
    validate_version(path, key, value)?;
    let (mut root, legacy) = read_store(path, key)?;
    if let Some(bytes) = legacy {
        backup_once(path, &bytes)?;
    }
    let mut previous = root.remove(key).unwrap_or(Value::Null);
    if key == "app-settings" && value.get("appearance").is_some_and(Value::is_object) {
        retire_flat_aliases(&mut previous, value);
    }
    root.insert(key.to_owned(), merge_value(previous, value, key));

    let output = serde_json::to_vec_pretty(&Value::Object(root))
        .map_err(|error| AppStorageError::new(path, "encode-failed", error.to_string()))?;
    crate::StdFileService::new()
        .replace_atomic_hashed(path, &output)
        .map_err(|error| AppStorageError::new(path, "write-failed", error.to_string()))?;
    Ok(())
}

fn ensure_key(path: &Path, key: &str) -> Result<(), AppStorageError> {
    if store_key(path) == Some(key) {
        Ok(())
    } else {
        Err(AppStorageError::new(
            path,
            "invalid-key",
            format!("unsupported key {key}"),
        ))
    }
}

pub fn store_key(path: &Path) -> Option<&'static str> {
    let file = path.file_name()?.to_str()?;
    STORES
        .iter()
        .find(|(name, _)| *name == file)
        .map(|(_, key)| *key)
}

fn is_legacy_value(key: &str, object: &Map<String, Value>) -> bool {
    match key {
        "app-settings" => {
            matches!(
                object.get("theme").and_then(Value::as_str),
                Some("dark" | "light" | "system")
            ) || object.get("language").is_some_and(Value::is_string)
                || object.get("publisherKey").is_some_and(Value::is_string)
                || object.get("overrides").is_some_and(Value::is_object)
                || object.contains_key("version")
                    && [
                        "appearance",
                        "shell",
                        "workspace",
                        "rendering",
                        "versionControl",
                    ]
                    .iter()
                    .any(|field| object.contains_key(*field))
        }
        "app-state" => ["layout", "projects", "windowState"]
            .iter()
            .any(|k| object.contains_key(*k)),
        "update-state" => ["current", "pending", "availableVersion", "message"]
            .iter()
            .any(|k| object.contains_key(*k)),
        "feedback-receipts" => {
            object.contains_key("schemaVersion") || object.contains_key("records")
        }
        _ => false,
    }
}

fn validate_version(path: &Path, key: &str, value: &Value) -> Result<(), AppStorageError> {
    if !value.is_object() || value.get(key).is_some() {
        return Err(AppStorageError::new(
            path,
            "unrecognized-format",
            format!("Invalid {key} object"),
        ));
    }
    for name in ["version", "schemaVersion"] {
        if let Some(actual) = value.get(name)
            && actual.as_u64() != Some(1)
        {
            return Err(AppStorageError::new(
                path,
                "unsupported-version",
                format!("{name} {actual} is not supported (expected 1)"),
            ));
        }
    }
    Ok(())
}

fn backup_once(path: &Path, bytes: &[u8]) -> Result<(), AppStorageError> {
    let backup = legacy_backup_path(path);
    let failed =
        |error: std::io::Error| AppStorageError::new(path, "backup-failed", error.to_string());
    if backup.try_exists().map_err(failed)? {
        if std::fs::read(&backup).map_err(failed)? == bytes {
            return Ok(());
        }
        return Err(AppStorageError::new(
            path,
            "backup-conflict",
            "Existing backup differs",
        ));
    }
    let mut file =
        tempfile::NamedTempFile::new_in(path.parent().unwrap_or(Path::new("."))).map_err(failed)?;
    file.write_all(bytes).map_err(failed)?;
    file.as_file().sync_all().map_err(failed)?;
    file.persist_noclobber(backup)
        .map_err(|e| failed(e.error))?;
    Ok(())
}

fn legacy_backup_path(path: &Path) -> PathBuf {
    let mut name = path.as_os_str().to_os_string();
    name.push(".legacy.bak");
    PathBuf::from(name)
}

// Flat NSH fields take precedence in normalizeSettings. Retire aliases only when
// the bridge has supplied their native destination; preserve NSH-only options.
fn retire_flat_aliases(previous: &mut Value, updated: &Value) {
    let Some(old) = previous.as_object_mut() else {
        return;
    };
    for (name, target) in [
        ("language", "/appearance/locale"),
        ("theme", "/appearance/theme"),
        ("speed", "/appearance/transitionSpeed"),
        ("backdrop", "/appearance/micaBackground"),
        ("cachePackageLimitGb", "/cache/packageLimitGb"),
        ("cacheNetworkLimitGb", "/cache/networkLimitGb"),
        ("networkMode", "/network/mode"),
    ] {
        if updated.pointer(target).is_some() {
            old.remove(name);
        }
    }
    for category in [
        "appearance",
        "identity",
        "versionControl",
        "shell",
        "updates",
        "exporting",
        "workspace",
        "rendering",
        "network",
    ] {
        if let Some(fields) = updated[category].as_object() {
            for name in fields.keys() {
                if matches!(
                    name.as_str(),
                    "glassIntensity"
                        | "baseFontSize"
                        | "phaseImageSpeed"
                        | "publisherKey"
                        | "committerName"
                        | "committerEmail"
                        | "createInitialCommit"
                        | "titleBarNoticeHistoryLimit"
                        | "tipsEnabled"
                        | "tipsIntervalMinutes"
                        | "dragHints"
                        | "showReleaseNotesAfterUpdate"
                        | "openCdeWorkbookAfterExport"
                        | "customBlockMaxDepth"
                        | "customBlockMaxNodes"
                        | "autoSave"
                        | "autoSaveIntervalSeconds"
                        | "structureTreeSelectionBehavior"
                        | "structureTreeScrollToSelection"
                        | "dataTableFieldMenuMode"
                        | "hideDotFiles"
                        | "showWelcomeBackground"
                        | "showSelectionPositionOnMove"
                        | "showSelectionSizeOnResize"
                        | "alignmentSnappingEnabledByDefault"
                        | "historyEntryLimit"
                        | "cdeDotGridSpacingMm"
                        | "allowedHosts"
                ) {
                    old.remove(name);
                }
            }
        }
    }
    if updated
        .pointer("/appearance/themes")
        .is_some_and(Value::is_object)
    {
        for name in ["overrides", "accentNeighborAngle", "presetId", "fontFamily"] {
            old.remove(name);
        }
    }
}

fn merge_value(mut original: Value, updated: &Value, location: &str) -> Value {
    // A theme palette is an explicit set of overrides: {} removes them all.
    if matches!(
        location,
        "app-settings/appearance/themes/light/colors"
            | "app-settings/appearance/themes/dark/colors"
            | "app-settings/overrides"
    ) {
        return updated.clone();
    }
    if location == "feedback-receipts/records"
        && let Some(records) = updated.as_array()
    {
        let mut by_id = std::collections::HashMap::new();
        if let Value::Array(old) = original {
            for item in old {
                if let Some(id) = item["reportId"].as_str() {
                    by_id.insert(id.to_owned(), item);
                }
            }
        }
        return Value::Array(
            records
                .iter()
                .map(|record| {
                    let old = record["reportId"]
                        .as_str()
                        .and_then(|id| by_id.remove(id))
                        .unwrap_or_default();
                    merge_value(old, record, "record")
                })
                .collect(),
        );
    }
    if let (Some(existing), Some(replacement)) = (original.as_object_mut(), updated.as_object()) {
        for (key, value) in replacement {
            let old = existing.remove(key).unwrap_or_default();
            let merged = merge_value(old, value, &format!("{location}/{key}"));
            existing.insert(key.clone(), merged);
        }
        original
    } else {
        updated.clone()
    }
}

/// A directory's own contents, excluding symlinks followed through directory entries.
pub(crate) fn directory_bytes(path: &Path) -> u64 {
    let Ok(entries) = std::fs::read_dir(path) else {
        return 0;
    };
    let mut total = 0_u64;
    for entry in entries.flatten() {
        let Ok(metadata) = entry.metadata() else {
            continue;
        };
        if metadata.is_symlink() {
            continue;
        }
        if metadata.is_dir() {
            total = total.saturating_add(directory_bytes(&entry.path()));
        } else {
            total = total.saturating_add(metadata.len());
        }
    }
    total
}

pub const CACHE_CATEGORIES: [&str; 3] = ["snapshots", "network", "staged"];

pub fn is_cache_directory(path: &Path) -> bool {
    let Some(parent) = path.parent() else {
        return false;
    };
    parent.file_name().is_some_and(|name| name == "cache")
        && path
            .file_name()
            .and_then(|s| s.to_str())
            .is_some_and(|s| CACHE_CATEGORIES.contains(&s))
        && [parent, path].iter().all(|p| {
            p.symlink_metadata()
                .is_ok_and(|m| m.is_dir() && !m.is_symlink())
        })
}

/// Keep one output per input for the settings usage table. Never traverse user packages.
pub async fn measure_directories_bytes(directories: Vec<String>) -> Result<Vec<u64>, String> {
    tokio::task::spawn_blocking(move || {
        directories
            .iter()
            .map(|directory| {
                let path = PathBuf::from(directory);
                if is_cache_directory(&path) {
                    directory_bytes(&path)
                } else {
                    0
                }
            })
            .collect()
    })
    .await
    .map_err(|error| format!("Cannot measure the app storage: {error}"))
}

#[cfg(test)]
mod tests;
