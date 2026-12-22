use crate::{ExportOptions, ExportPlanEntry, ExportPlanner, Session, TextAddress};
use oc_domain::{
    DocRev, SessionId,
    card_storage::parse_card_document_json,
    ocstate_storage::read_ocstate_json,
    project_json::{
        parse_custom_block_registry_json, parse_export_profile_json, parse_font_registry_json,
        parse_icon_set_manifest_json, parse_locale_registry_json, parse_project_profile_json,
    },
    source::Source,
};
use oc_host::{OcPackMmapVfs, PackageService};
use std::{
    fs,
    path::{Path, PathBuf},
};

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PackageInspection {
    pub fingerprint: String,
    pub entries: usize,
}

pub fn inspect_ocpack(path: &Path) -> Result<PackageInspection, String> {
    let pack = OcPackMmapVfs::new()
        .open(path)
        .map_err(|error| error.to_string())?;
    Ok(PackageInspection {
        fingerprint: pack.fingerprint().into(),
        entries: pack.entry_count(),
    })
}

pub fn read_ocpack_entry(path: &Path, entry: &str) -> Result<Vec<u8>, String> {
    OcPackMmapVfs::new()
        .read_entry(path, entry)
        .map_err(|error| error.to_string())
}

pub fn validate_roundtrip(kind: &str, bytes: &[u8]) -> Result<(), String> {
    let text = std::str::from_utf8(bytes).map_err(|error| error.to_string())?;
    match kind {
        "ocdocument" => {
            parse_card_document_json(text).map_err(|error| format!("invalid card: {error:?}"))?;
        }
        "ocstate" => {
            read_ocstate_json(text).map_err(|error| format!("invalid state: {error:?}"))?;
        }
        _ => return Err("roundtrip type must be ocdocument or ocstate".into()),
    }
    let source = Source::from_bytes(bytes.to_vec()).map_err(|error| error.to_string())?;
    // Exercise the actual reversible CST write path, not just a byte accessor.
    let splice = source
        .replace_value_null(source.root())
        .map_err(|e| e.to_string())?;
    let restored = source
        .apply_splice(&splice)
        .and_then(|s| s.apply_splice(&splice.inverse()))
        .map_err(|e| e.to_string())?;
    if restored.persisted_bytes(
        oc_domain::source::FileKind::from_path(&format!("card.{kind}")),
        true,
    ) != bytes
    {
        return Err("lossless source roundtrip changed bytes".into());
    }
    Ok(())
}

pub fn validate_project(root: &Path) -> Result<usize, String> {
    if !root.is_dir() {
        return Err(format!(
            "project directory does not exist: {}",
            root.display()
        ));
    }
    let metadata = [
        (".opencard/project.json", "project"),
        (".opencard/fonts/fonts.json", "fonts"),
        (".opencard/fonts.json", "fonts"),
        (".opencard/blocks/blocks.json", "blocks"),
        (".opencard/blocks.json", "blocks"),
        (".opencard/locale.json", "locale"),
    ];
    let mut checked = 0usize;
    for (relative, kind) in metadata {
        let path = crate::address::guarded_path(root, relative).map_err(|e| e.to_string())?;
        if !path.is_file() {
            continue;
        }
        let text = fs::read_to_string(&path).map_err(|error| error.to_string())?;
        let valid = match kind {
            "project" => parse_project_profile_json(&text).is_some(),
            "fonts" => parse_font_registry_json(&text).is_some(),
            "blocks" => parse_custom_block_registry_json(&text).is_some(),
            "locale" => parse_locale_registry_json(&text).is_some(),
            _ => false,
        };
        if !valid {
            return Err(format!("invalid {kind} registry: {}", path.display()));
        }
        checked += 1;
    }
    let icon_root =
        crate::address::guarded_path(root, ".opencard/icons").map_err(|e| e.to_string())?;
    if icon_root.is_dir() {
        for entry in fs::read_dir(&icon_root).map_err(|error| error.to_string())? {
            let entry = entry.map_err(|error| error.to_string())?;
            if !entry
                .file_type()
                .map_err(|error| error.to_string())?
                .is_dir()
            {
                continue;
            }
            let path = entry.path().join("icon-set.json");
            if !path.is_file() || path.is_symlink() {
                continue;
            }
            let key = entry.file_name().to_string_lossy().into_owned();
            let text = fs::read_to_string(&path).map_err(|error| error.to_string())?;
            if parse_icon_set_manifest_json(&key, &text).is_none() {
                return Err(format!("invalid icon set: {}", path.display()));
            }
            checked += 1;
        }
    }
    let exports =
        crate::address::guarded_path(root, ".opencard/exports").map_err(|e| e.to_string())?;
    if exports.is_dir() {
        for entry in fs::read_dir(&exports).map_err(|error| error.to_string())? {
            let path = entry.map_err(|error| error.to_string())?.path();
            if path.is_symlink() {
                continue;
            }
            if path
                .extension()
                .is_some_and(|extension| extension == "json")
            {
                let id = path
                    .file_stem()
                    .and_then(|stem| stem.to_str())
                    .unwrap_or_default();
                let text = fs::read_to_string(&path).map_err(|error| error.to_string())?;
                if parse_export_profile_json(id, &text).is_none() {
                    return Err(format!("invalid export profile: {}", path.display()));
                }
                checked += 1;
            }
        }
    }
    let mut pending = vec![root.to_path_buf()];
    let scan = oc_host::project_directory::DirectoryScans::default();
    while let Some(dir) = pending.pop() {
        loop {
            let batch = scan
                .read_project_directory(&dir, "verify", false)
                .map_err(|e| e.to_string())?;
            for item in batch.entries {
                if item.is_symlink
                    || matches!(item.name.as_str(), ".git" | "target" | "node_modules")
                {
                    continue;
                }
                let path = dir.join(&item.name);
                if item.is_directory {
                    pending.push(path);
                    continue;
                }
                if !item.is_file {
                    continue;
                }
                let kind = path
                    .extension()
                    .and_then(|e| e.to_str())
                    .unwrap_or("")
                    .to_ascii_lowercase();
                match kind.as_str() {
                    "ocdocument" | "ocstate" => validate_roundtrip(&kind, &read_file(&path)?)
                        .map_err(|e| format!("{}: {e}", path.display()))?,
                    "ocblock" => {
                        Source::from_bytes(read_file(&path)?)
                            .map_err(|e| format!("{}: {e}", path.display()))?;
                    }
                    "ocpack" => {
                        inspect_ocpack(&path)?;
                    }
                    _ => continue,
                }
                checked += 1;
            }
            if batch.done {
                break;
            }
        }
    }
    Ok(checked)
}

pub fn plan_export_file(path: &Path) -> Result<(DocRev, Vec<ExportPlanEntry>), String> {
    let canonical = path.canonicalize().map_err(|e| e.to_string())?;
    let name = canonical
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or("invalid document name")?;
    let mut opts = ExportOptions::default();
    if let Some(root) = canonical
        .ancestors()
        .skip(1)
        .find(|r| r.join(".opencard").is_dir())
    {
        let locale = crate::address::guarded_path(root, ".opencard/locale.json")
            .map_err(|e| e.to_string())?;
        if locale.is_file() {
            let text = fs::read_to_string(locale).map_err(|e| e.to_string())?;
            let dictionary = parse_locale_registry_json(&text).ok_or("invalid locale registry")?;
            opts.dictionary = oc_domain::project::resolve_project_dictionary(&dictionary, None)
                .values
                .into_iter()
                .collect();
        }
    }
    plan_export_bytes(name, &read_file(path)?, &opts)
}

pub fn plan_export_bytes(
    source_path: &str,
    bytes: &[u8],
    options: &ExportOptions,
) -> Result<(DocRev, Vec<ExportPlanEntry>), String> {
    let source = Source::from_bytes(bytes.to_vec()).map_err(|error| error.to_string())?;
    parse_card_document_json(
        std::str::from_utf8(source.as_bytes()).map_err(|error| error.to_string())?,
    )
    .map_err(|error| format!("invalid card document: {error:?}"))?;
    let target =
        TextAddress::parse(source_path).map_err(|error| format!("invalid source path: {error}"))?;
    let session = Session::new(SessionId("oc-cli-export".into()), 0, target, source);
    let freeze = session.freeze();
    let plan =
        ExportPlanner::plan(&freeze, options).map_err(|error| format!("export plan: {error:?}"))?;
    Ok((freeze.revision, plan))
}

pub fn read_file(path: &Path) -> Result<Vec<u8>, String> {
    fs::read(path).map_err(|error| format!("{}: {error}", PathBuf::from(path).display()))
}
