use super::{audit_capabilities, verify_tree};
use std::{env, fs, path::Path, process::Command};

type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;

// One verbose NSH package invocation, not a default-feature host or a concatenated CI log.
fn package_features(log: &str, os: &str) -> Result<String> {
    let mut features = Vec::new();
    let mut omitted = false;
    let mut built = false;
    let runner = format!("built the release runner for {os} ");
    for line in log.lines().map(str::trim) {
        if let Some(keep) = line.strip_prefix("keep `") {
            let (name, _) = keep.split_once("`:").ok_or("invalid NSH feature record")?;
            if name.is_empty()
                || !name.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-')
                || name == "webview"
                || features.contains(&name)
            {
                return Err(format!("unexpected NSH feature: {name}").into());
            }
            features.push(name);
        } else if line.starts_with("leave out `webview`:") {
            if omitted {
                return Err("multiple package builds in one log".into());
            }
            omitted = true;
        } else if line.to_ascii_lowercase().contains(&runner) {
            built = true;
        }
    }
    if !built || !omitted || !features.contains(&"js") {
        return Err("incomplete NSH release log or wrong host platform".into());
    }
    Ok(features.join(","))
}

fn inspect(manifest: &Path, features: Option<&str>) -> Result<()> {
    let mut command = Command::new(env::var_os("CARGO").unwrap_or_else(|| "cargo".into()));
    command
        .args(["tree", "--manifest-path"])
        .arg(manifest)
        .args([
            "-e",
            "normal",
            "--locked",
            "--no-default-features",
            "--prefix",
            "none",
        ]);
    if let Some(list) = features {
        command.args(["--features", list]);
    }
    let output = command.output()?;
    if !output.status.success() {
        return Err(format!(
            "cargo tree failed for {}: {}",
            manifest.display(),
            String::from_utf8_lossy(&output.stderr)
        )
        .into());
    }
    verify_tree(&String::from_utf8(output.stdout)?)?;
    println!(
        "{} features={}",
        manifest.display(),
        features.unwrap_or("(base only)")
    );
    Ok(())
}

pub(super) fn audit_app(root: &Path, log: Option<&Path>) -> Result<usize> {
    audit_capabilities(root)?;
    let mut audited = 0;
    if let Some(log) = log {
        let os = env::consts::OS;
        let features = package_features(&fs::read_to_string(log)?, os)?;
        let manifest = root.join(format!(".nsh/rust-describe/{os}-app/Cargo.toml"));
        inspect(&manifest, Some(&features))?;
        return Ok(1);
    }
    for tree in [".nsh/rust", ".nsh/rust-describe"] {
        let path = root.join(tree);
        if !path.is_dir() {
            continue;
        }
        for entry in fs::read_dir(path)? {
            let entry = entry?;
            let manifest = entry.path().join("Cargo.toml");
            if manifest.is_file() && entry.file_name().to_string_lossy().ends_with("-app") {
                inspect(&manifest, None)?;
                audited += 1;
            }
        }
    }
    if audited == 0 {
        return Err("no generated NSH app manifests to audit".into());
    }
    eprintln!("Base graphs only; supply the verbose NSH package log for a release feature audit.");
    Ok(audited)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn package_graph_uses_only_confirmed_features_on_the_right_host() {
        let log = "keep `js`: app\nkeep `editor`: part\nleave out `webview`: none\n✓ Built the release runner for Linux (2s)";
        assert_eq!(package_features(log, "linux").unwrap(), "js,editor");
        assert!(package_features(log, "windows").is_err());
        assert!(package_features(&log.replace("leave out", "keep"), "linux").is_err());
        assert!(package_features(&log.replace("webview", "media"), "linux").is_err());
        assert!(package_features(&log.repeat(2), "linux").is_err());
    }
}
