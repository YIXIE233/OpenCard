use super::{audit_capabilities, verify_tree};
use serde_json::Value;
use std::{env, fs, path::Path, process::Command};

type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;
const EXTENSIONS: [&str; 4] = ["ocdocument", "ocblock", "ocpack", "octemplate"];

fn read_plist(path: &Path) -> Result<Value> {
    // Parse both binary and XML plists, never infer declarations from strings.
    #[cfg(target_os = "macos")]
    let output = Command::new("plutil")
        .args(["-convert", "json", "-o", "-", "--"])
        .arg(path)
        .output()?;
    #[cfg(not(target_os = "macos"))]
    let output = Command::new(if cfg!(windows) { "python" } else { "python3" })
        .args([
            "-I",
            "-c",
            "import json,plistlib,sys;print(json.dumps(plistlib.load(open(sys.argv[1],'rb'))))",
        ])
        .arg(path)
        .output()?;
    if !output.status.success() {
        return Err(format!(
            "Invalid Info.plist: {}",
            String::from_utf8_lossy(&output.stderr)
        )
        .into());
    }
    Ok(serde_json::from_slice(&output.stdout)?)
}

fn contains(value: &Value, item: &str) -> bool {
    value == item
        || value
            .as_array()
            .is_some_and(|items| items.iter().any(|v| v == item))
}

fn filename<'a>(info: &'a Value, field: &str) -> Result<&'a str> {
    let value = info[field]
        .as_str()
        .ok_or_else(|| format!("missing {field}"))?;
    if value.is_empty() || value.contains(['/', '\\', ':']) || matches!(value, "." | "..") {
        return Err(format!("invalid {field}").into());
    }
    Ok(value)
}

fn check_info(info: &Value) -> Result<()> {
    if info
        .get("CFBundleDisplayName")
        .unwrap_or(&info["CFBundleName"])
        != "OpenCard"
        || info["CFBundleIdentifier"] != "per.yiguwang.opencard"
        || info["NSHighResolutionCapable"] != true
    {
        return Err("wrong application name, identifier or NSHighResolutionCapable".into());
    }
    filename(info, "CFBundleExecutable")?;
    filename(info, "CFBundleIconFile")?;
    let exports = info["UTExportedTypeDeclarations"]
        .as_array()
        .ok_or("no UTExportedTypeDeclarations")?;
    let documents = info["CFBundleDocumentTypes"]
        .as_array()
        .ok_or("no CFBundleDocumentTypes")?;
    for ext in EXTENSIONS {
        let declared = exports.iter().any(|export| {
            let Some(id) = export["UTTypeIdentifier"]
                .as_str()
                .filter(|id| !id.is_empty())
            else {
                return false;
            };
            contains(
                &export["UTTypeTagSpecification"]["public.filename-extension"],
                ext,
            ) && documents.iter().any(|doc| {
                doc["LSHandlerRank"] == "Owner" && contains(&doc["LSItemContentTypes"], id)
            })
        });
        if !declared {
            return Err(format!("missing exported Owner document type for .{ext}").into());
        }
    }
    Ok(())
}

fn macho(bytes: &[u8]) -> bool {
    bytes.len() >= 28
        && matches!(
            bytes[..4],
            [0xcf | 0xce, 0xfa, 0xed, 0xfe]
                | [0xfe, 0xed, 0xfa, 0xcf | 0xce]
                | [0xca, 0xfe, 0xba, 0xbe | 0xbf]
                | [0xbe | 0xbf, 0xba, 0xfe, 0xca]
        )
}

fn check_binary(bytes: &[u8]) -> Result<()> {
    for forbidden in [b"WebKit.framework".as_slice(), b"WKWebView"] {
        if bytes
            .windows(forbidden.len())
            .any(|s| s.eq_ignore_ascii_case(forbidden))
        {
            return Err("found WebKit.framework or WKWebView reference".into());
        }
    }
    Ok(())
}

fn audit_binaries(dir: &Path) -> Result<()> {
    for item in fs::read_dir(dir)? {
        let item = item?;
        let ty = item.file_type()?;
        if ty.is_dir() {
            audit_binaries(&item.path())?;
        }
        if !ty.is_file() {
            continue;
        }
        let data = fs::read(item.path())?;
        if !macho(&data) {
            continue;
        }
        check_binary(&data).map_err(|e| format!("{}: {e}", item.path().display()))?;
        #[cfg(target_os = "macos")]
        {
            let links = Command::new("otool")
                .args(["-arch", "all", "-L"])
                .arg(item.path())
                .output()?;
            if !links.status.success() || links.stdout.is_empty() {
                return Err(format!("otool failed for {}", item.path().display()).into());
            }
            check_binary(&links.stdout)?;
        }
    }
    Ok(())
}

pub(super) fn audit_macos_app(root: &Path) -> Result<()> {
    if root.extension().and_then(|v| v.to_str()) != Some("app") {
        return Err("expected .app bundle".into());
    }
    let contents = root.join("Contents");
    let info = read_plist(&contents.join("Info.plist"))?;
    check_info(&info)?;
    let mut icon = contents
        .join("Resources")
        .join(filename(&info, "CFBundleIconFile")?);
    if icon.extension().is_none() {
        icon.set_extension("icns");
    }
    if !fs::read(icon)?.starts_with(b"icns") {
        return Err("invalid app icon".into());
    }
    let exe = contents
        .join("MacOS")
        .join(filename(&info, "CFBundleExecutable")?);
    let data = fs::read(&exe)?;
    if !exe.symlink_metadata()?.is_file() || !macho(&data) {
        return Err("expected Mach-O executable".into());
    }
    check_binary(&data)?;
    audit_binaries(&contents)?;

    let project = env::current_dir()?;
    audit_capabilities(&project)?;
    let manifest = project.join(".nsh/rust/macos-app/Cargo.toml");
    // Both graphs for universal archives. A missing graph or failed command isn't evidence of absence.
    let targets: &[&str] = match data[..8] {
        [0xcf, 0xfa, 0xed, 0xfe, 12, 0, 0, 1] => &["aarch64-apple-darwin"],
        [0xcf, 0xfa, 0xed, 0xfe, 7, 0, 0, 1] => &["x86_64-apple-darwin"],
        _ => &["aarch64-apple-darwin", "x86_64-apple-darwin"],
    };
    for target in targets {
        let tree = Command::new(env::var_os("CARGO").unwrap_or_else(|| "cargo".into()))
            .args([
                "tree",
                "--locked",
                "--target",
                target,
                "-e",
                "normal",
                "--prefix",
                "none",
                "--manifest-path",
            ])
            .arg(&manifest)
            .output()?;
        if !tree.status.success() {
            return Err(format!(
                "cargo tree {target}: {}",
                String::from_utf8_lossy(&tree.stderr)
            )
            .into());
        }
        verify_tree(&String::from_utf8(tree.stdout)?)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn owner_must_reference_each_export_even_when_other_owner_types_exist() {
        let mut info = json!({"CFBundleName":"OpenCard","CFBundleIdentifier":"per.yiguwang.opencard",
            "NSHighResolutionCapable":true,"CFBundleExecutable":"OpenCard","CFBundleIconFile":"app.icns",
            "CFBundleDocumentTypes":[],"UTExportedTypeDeclarations":[]});
        for ext in EXTENSIONS {
            let id = format!("per.yiguwang.{ext}");
            info["CFBundleDocumentTypes"]
                .as_array_mut()
                .unwrap()
                .push(json!({"LSHandlerRank":"Owner","LSItemContentTypes":[id]}));
            info["UTExportedTypeDeclarations"]
                .as_array_mut()
                .unwrap()
                .push(json!({"UTTypeIdentifier":id,
                "UTTypeTagSpecification":{"public.filename-extension":[ext]}}));
        }
        check_info(&info).unwrap();
        for field in [
            "CFBundleName",
            "CFBundleIdentifier",
            "NSHighResolutionCapable",
            "CFBundleIconFile",
            "CFBundleExecutable",
            "CFBundleDocumentTypes",
            "UTExportedTypeDeclarations",
        ] {
            let mut broken = info.clone();
            broken[field] = Value::Null;
            assert!(check_info(&broken).is_err(), "{field}");
        }
        info["CFBundleDocumentTypes"][2]["LSHandlerRank"] = json!("Alternate");
        assert!(check_info(&info).is_err());
    }

    #[test]
    fn nested_macho_and_normal_dependency_graph_are_scanned() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path().join("Frameworks");
        fs::create_dir(&dir).unwrap();
        let mut file = vec![0xcf, 0xfa, 0xed, 0xfe];
        file.resize(32, 0);
        assert!(macho(&file));
        assert!(!macho(b"not an executable"));
        check_binary(&file).unwrap();
        file.extend_from_slice(b"WKWebViewConfiguration");
        fs::write(dir.join("component"), file).unwrap();
        assert!(audit_binaries(tmp.path()).is_err());
        assert!(check_binary(b"/System/Library/Frameworks/WebKit.framework").is_err());
        for name in ["wry", "objc2-web-kit", "webkit6", "webview2-com"] {
            assert!(verify_tree(&format!("app v1\n{name} v2")).is_err());
        }
        assert!(verify_tree("").is_err());
        verify_tree("app v1\nother v2").unwrap();
    }
}
