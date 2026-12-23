//! Read-only counterpart of projectAdaptation.ts. No Git initialization or script execution.
use oc_domain::project::{
    PROJECT_CUSTOM_BLOCK_REGISTRY_PATH, PROJECT_DICTIONARY_PATH, PROJECT_FONT_REGISTRY_PATH,
    PROJECT_PROFILE_PATH, normalize_package_version,
};
use serde::{Deserialize, Serialize};
use std::{
    cmp::Ordering,
    fs,
    io::{self, ErrorKind, Read},
    path::Path,
};

const BASELINE: &str = "0.4.9";
const TARGET: &str = env!("CARGO_PKG_VERSION");
const MAX_PROFILE_BYTES: u64 = 4 * 1024 * 1024;

#[derive(Debug, Serialize)]
pub struct Script {
    pub version: &'static str,
    pub title: &'static str,
}

const SCRIPTS: &[Script] = &[
    Script {
        version: "0.5.0-beta.1",
        title: "Custom blocks grouped into collections",
    },
    Script {
        version: "0.5.0-beta.2",
        title: "Icon sets stored as folders",
    },
];

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Plan {
    pub status: &'static str,
    pub reason: Option<&'static str>,
    pub from: Option<String>,
    pub to: &'static str,
    pub baseline: &'static str,
    pub scripts: &'static [Script],
    /// Eligibility to offer confirmation, never authorization to write.
    pub can_adapt: bool,
}

// The domain validator has already checked the syntax. Compare numeric identifiers
// by digit count then bytes, including versions too large for a machine integer.
#[derive(PartialEq, Eq, PartialOrd, Ord)]
enum Identifier<'a> {
    Numeric(usize, &'a str),
    Text(&'a str),
}

fn identifiers(value: &str) -> impl Iterator<Item = Identifier<'_>> {
    value.split('.').map(|part| {
        if part.bytes().all(|c| c.is_ascii_digit()) {
            let digits = part.trim_start_matches('0');
            Identifier::Numeric(digits.len(), digits)
        } else {
            Identifier::Text(part)
        }
    })
}

fn compare(left: &str, right: &str) -> Ordering {
    fn parts(value: &str) -> (&str, Option<&str>) {
        let version = value.split('+').next().unwrap_or(value);
        version
            .split_once('-')
            .map_or((version, None), |(core, pre)| (core, Some(pre)))
    }
    let (a, a_pre) = parts(left);
    let (b, b_pre) = parts(right);
    identifiers(a)
        .cmp(identifiers(b))
        .then_with(|| match (a_pre, b_pre) {
            (Some(a), Some(b)) => identifiers(a).cmp(identifiers(b)),
            (None, Some(_)) => Ordering::Greater,
            (Some(_), None) => Ordering::Less,
            (None, None) => Ordering::Equal,
        })
}

fn plan(is_project: bool, from: Option<String>) -> Plan {
    let (status, reason, scripts) = match from.as_deref() {
        _ if !is_project => ("not-a-project", None, &SCRIPTS[..0]),
        None => ("unknown", Some("missing"), SCRIPTS),
        // Never offer a downgrade, including when requesting a forced adaptation.
        Some(v) if compare(v, TARGET).is_gt() => ("unknown", Some("newer"), &SCRIPTS[..0]),
        Some(v) if compare(v, BASELINE).is_lt() => ("unknown", Some("older"), SCRIPTS),
        Some(v) => {
            let first = SCRIPTS.partition_point(|script| !compare(script.version, v).is_gt());
            let pending = &SCRIPTS[first..];
            (
                if pending.is_empty() {
                    "current"
                } else {
                    "pending"
                },
                None,
                pending,
            )
        }
    };
    Plan {
        status,
        reason,
        from,
        to: TARGET,
        baseline: BASELINE,
        scripts,
        can_adapt: !scripts.is_empty(),
    }
}

fn invalid(path: &Path, detail: &str) -> io::Error {
    io::Error::new(
        ErrorKind::InvalidData,
        format!("{}: {detail}", path.display()),
    )
}

fn metadata(path: &Path) -> io::Result<Option<fs::Metadata>> {
    let meta = match fs::symlink_metadata(path) {
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(None),
        other => other?,
    };
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        use windows_sys::Win32::Storage::FileSystem::FILE_ATTRIBUTE_REPARSE_POINT;
        if meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0 {
            return Err(invalid(path, "linked project metadata"));
        }
    }
    if meta.is_symlink() {
        return Err(invalid(path, "linked project metadata"));
    }
    Ok(Some(meta))
}

// A user's home directory also contains .opencard. Without a profile, look for
// actual project registries rather than treating settings or caches as a project.
fn has_legacy_registry(root: &Path) -> io::Result<bool> {
    // Unpacked resource packages also ship registries, not project metadata.
    if metadata(&root.join(crate::package::MANIFEST_PATH))?.is_some() {
        return Ok(false);
    }
    for relative in [
        PROJECT_CUSTOM_BLOCK_REGISTRY_PATH,
        ".opencard/icons/icons.json",
        PROJECT_FONT_REGISTRY_PATH,
        PROJECT_DICTIONARY_PATH,
    ] {
        let path = root.join(relative);
        if let Some(parent) = path.parent()
            && metadata(parent)?.is_some_and(|m| m.is_dir())
            && metadata(&path)?.is_some_and(|m| m.is_file())
        {
            return Ok(true);
        }
    }
    Ok(false)
}

#[derive(Deserialize)]
struct Profile {
    #[serde(rename = "openCardVersion")]
    version: Option<String>,
}

/// Inspect only the selected root and its own metadata. Errors are not interpreted
/// as an unversioned project: malformed JSON must never invite a forced migration.
pub fn inspect(root: &Path) -> io::Result<Plan> {
    if !metadata(root)?.is_some_and(|m| m.is_dir())
        || !metadata(&root.join(".opencard"))?.is_some_and(|m| m.is_dir())
    {
        return Ok(plan(false, None));
    }
    let path = root.join(PROJECT_PROFILE_PATH);
    let Some(meta) = metadata(&path)? else {
        return Ok(plan(has_legacy_registry(root)?, None));
    };
    if !meta.is_file() || meta.len() > MAX_PROFILE_BYTES {
        return Err(invalid(
            &path,
            "expected a regular project profile of at most 4 MiB",
        ));
    }
    let mut bytes = Vec::new();
    fs::File::open(&path)?
        .take(MAX_PROFILE_BYTES + 1)
        .read_to_end(&mut bytes)?;
    if bytes.len() as u64 > MAX_PROFILE_BYTES || !bytes.trim_ascii_start().starts_with(b"{") {
        return Err(invalid(
            &path,
            "expected a project profile object of at most 4 MiB",
        ));
    }
    // Deserialize only the recorded field; unlike Value, this rejects duplicate
    // openCardVersion keys, even when the later one would conceal a newer version.
    let profile: Profile =
        serde_json::from_slice(&bytes).map_err(|e| invalid(&path, &e.to_string()))?;
    let from = profile
        .version
        .map(|v| {
            normalize_package_version(&v).ok_or_else(|| invalid(&path, "invalid openCardVersion"))
        })
        .transpose()?;
    Ok(plan(true, from))
}

#[cfg(test)]
mod tests;
