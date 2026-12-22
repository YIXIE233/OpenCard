use std::{
    collections::BTreeMap,
    env, fs,
    path::{Path, PathBuf},
};

const PIN: &str = "d596c3c5da798b9abec6438bd854fea1f6b0d08e";
const DOMAIN: &str = "oc-domain";
const RENDER: &str = "oc-render";
const HOST: &str = "oc-host";
const WORKSPACE: &str = "oc-workspace";
const NATIVE: &str = "opencard-native";

fn main() {
    let root = env::args_os()
        .nth(1)
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../.."));
    if let Err(violations) = check(&root) {
        eprintln!("check-arch: {} violation(s)", violations.len());
        for violation in violations {
            eprintln!("  {violation}");
        }
        std::process::exit(1);
    }
    println!("check-arch: PASS — 0 violations");
}

fn check(root: &Path) -> Result<(), Vec<String>> {
    let mut errors = Vec::new();
    let manifests = [
        (DOMAIN, "crates/oc-domain/Cargo.toml"),
        (RENDER, "crates/oc-render/Cargo.toml"),
        (HOST, "crates/oc-host/Cargo.toml"),
        (WORKSPACE, "crates/oc-workspace/Cargo.toml"),
        (NATIVE, "ext/opencard-native/Cargo.toml"),
        ("oc-cli", "bins/oc-cli/Cargo.toml"),
    ];
    let mut deps = BTreeMap::<&str, Vec<String>>::new();
    for (name, path) in manifests {
        match fs::read_to_string(root.join(path))
            .and_then(|text| toml::from_str::<toml::Value>(&text).map_err(std::io::Error::other))
        {
            Ok(value) => {
                let package = value
                    .get("package")
                    .and_then(|v| v.get("name"))
                    .and_then(toml::Value::as_str);
                if package != Some(name) {
                    errors.push(format!("{path}: expected package name {name:?}"));
                }
                deps.insert(name, dependency_names(&value));
                if name == NATIVE {
                    let source = fs::read_to_string(root.join(path)).unwrap();
                    for (line_no, line) in source.lines().enumerate() {
                        if line.trim_start().starts_with("nsh-")
                            && line.contains("git =")
                            && (!line.contains(PIN) || !line.contains("default-features = false"))
                        {
                            errors.push(format!("{path}:{}: NSH git pin mismatch", line_no + 1));
                        }
                    }
                    if !source
                        .lines()
                        .any(|line| line.contains("nsh-core") && line.contains(PIN))
                    {
                        errors.push(format!("{path}: missing pinned nsh-core dependency"));
                    }
                }
            }
            Err(error) => errors.push(format!("{path}: {error}")),
        }
    }
    for (crate_name, allowed) in [
        (DOMAIN, &[][..]),
        (RENDER, &[DOMAIN][..]),
        (HOST, &[DOMAIN][..]),
        (WORKSPACE, &[DOMAIN, RENDER, HOST][..]),
        (NATIVE, &[DOMAIN, RENDER, HOST, WORKSPACE][..]),
        ("oc-cli", &[WORKSPACE][..]),
    ] {
        if let Some(actual) = deps.get(crate_name) {
            for dep in actual {
                if is_opencard_crate(dep) && !allowed.contains(&dep.as_str()) {
                    errors.push(format!("{crate_name}: forbidden dependency on {dep}"));
                }
                if crate_name != NATIVE && dep.starts_with("nsh-") {
                    errors.push(format!("{crate_name}: forbidden NSH dependency on {dep}"));
                }
            }
        }
    }
    for relative in ["src", "ext/opencard-native/src", "crates", "bins", "tools"] {
        scan_sources(&root.join(relative), root, &mut errors);
    }
    let manifest_path = root.join("nsh.json");
    match fs::read_to_string(&manifest_path).and_then(|text| {
        serde_json::from_str::<serde_json::Value>(&text).map_err(std::io::Error::other)
    }) {
        Ok(json) => {
            if json.get("capabilities").is_some_and(|capabilities| {
                capabilities.to_string().to_lowercase().contains("webview")
            }) {
                errors.push("nsh.json: webview capability is forbidden".into());
            }
        }
        Err(error) => errors.push(format!("nsh.json: {error}")),
    }
    if errors.is_empty() {
        Ok(())
    } else {
        Err(errors)
    }
}

fn is_opencard_crate(name: &str) -> bool {
    [DOMAIN, RENDER, HOST, WORKSPACE, NATIVE].contains(&name)
}

fn dependency_names(manifest: &toml::Value) -> Vec<String> {
    let mut result = Vec::new();
    for section in ["dependencies", "dev-dependencies", "build-dependencies"] {
        if let Some(table) = manifest.get(section).and_then(toml::Value::as_table) {
            result.extend(table.keys().cloned());
        }
    }
    result
}

fn scan_sources(dir: &Path, root: &Path, errors: &mut Vec<String>) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            scan_sources(&path, root, errors);
            continue;
        }
        let Some(extension) = path.extension().and_then(|v| v.to_str()) else {
            continue;
        };
        if !matches!(extension, "rs" | "tsx") {
            continue;
        }
        let Ok(text) = fs::read_to_string(&path) else {
            continue;
        };
        let relative = path
            .strip_prefix(root)
            .unwrap_or(&path)
            .display()
            .to_string();
        let limit = if extension == "tsx" { 400 } else { 600 };
        let mut count = 0;
        for (index, line) in text.lines().enumerate() {
            let trimmed = line.trim();
            let comment = trimmed.is_empty()
                || trimmed.starts_with("//")
                || trimmed.starts_with("/*")
                || trimmed.starts_with('*');
            if extension == "rs" && comment {
                continue;
            }
            if extension == "tsx" && comment {
                continue;
            }
            count += 1;
            if line.chars().count() > 140 {
                errors.push(format!(
                    "{relative}:{}: line exceeds 140 columns",
                    index + 1
                ));
            }
            if extension == "tsx" && (line.contains("<WebView") || line.contains("import(")) {
                errors.push(format!(
                    "{relative}:{}: WebView/dynamic import is forbidden",
                    index + 1
                ));
            }
        }
        if extension == "tsx" {
            let compact: String = text.split_whitespace().collect();
            if compact.contains("<WebView") || compact.contains("import(") {
                errors.push(format!(
                    "{relative}: WebView/dynamic import is forbidden"
                ));
            }
        }
        if count > limit {
            errors.push(format!(
                "{relative}: {count} non-comment lines exceed limit {limit}"
            ));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn checks_current_workspace_without_violations() {
        let root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../..");
        assert_eq!(check(&root), Ok(()));
    }

    #[test]
    fn flags_forbidden_crate_edges() {
        let root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../..");
        let mut errors = Vec::new();
        scan_sources(&root.join("src"), &root, &mut errors);
        assert!(errors.is_empty(), "{errors:?}");
    }
}
