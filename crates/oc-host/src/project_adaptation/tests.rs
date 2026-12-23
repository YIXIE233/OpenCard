use super::*;
use serde_json::json;
use tempfile::{TempDir, tempdir};

fn project(profile: &str) -> TempDir {
    let dir = tempdir().unwrap();
    fs::create_dir(dir.path().join(".opencard")).unwrap();
    fs::write(dir.path().join(PROJECT_PROFILE_PATH), profile).unwrap();
    dir
}

#[test]
fn beta_one_needs_only_icon_sets_and_returns_the_bridge_contract() {
    let dir = project(r#"{"openCardVersion":" v0.5.0-beta.1+local ","version":"1.2.3"}"#);
    assert_eq!(
        serde_json::to_value(inspect(dir.path()).unwrap()).unwrap(),
        json!({
            "status":"pending", "reason":null, "from":"0.5.0-beta.1+local",
            "to":"0.5.0", "baseline":"0.4.9", "canAdapt":true,
            "scripts":[{"version":"0.5.0-beta.2","title":"Icon sets stored as folders"}]
        })
    );
}

#[test]
fn baseline_plans_both_steps_without_touching_original_files_or_git() {
    let profile = "{\r\n  \"openCardVersion\":\"0.4.9\", \"unknown\":{\"nested\":[1,2]}\r\n}\r\n";
    let dir = project(profile);
    let root = dir.path();
    let originals = [
        (PROJECT_PROFILE_PATH, profile),
        (
            PROJECT_CUSTOM_BLOCK_REGISTRY_PATH,
            r#"{"blocks":[{"key":"tag","source":"tag.ocblock"}]}"#,
        ),
        (
            ".opencard/icons/icons.json",
            r#"{"iconSeries":[{"key":"outline","icons":[]}]}"#,
        ),
        (
            "deck/c.ocdocument",
            r#"{"type":"block:tag","other":"a/b#block:tag"}"#,
        ),
    ];
    for (relative, bytes) in &originals[1..] {
        let path = root.join(relative);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, bytes).unwrap();
    }
    for _ in 0..2 {
        let result = inspect(root).unwrap();
        assert_eq!(result.status, "pending");
        assert!(result.can_adapt);
        assert_eq!(
            result.scripts.iter().map(|s| s.version).collect::<Vec<_>>(),
            ["0.5.0-beta.1", "0.5.0-beta.2"]
        );
    }
    for (relative, bytes) in originals {
        assert_eq!(fs::read(root.join(relative)).unwrap(), bytes.as_bytes());
    }
    assert!(!root.join(".git").exists());
    assert_eq!(fs::read_dir(root).unwrap().count(), 2);
    assert_eq!(fs::read_dir(root.join(".opencard")).unwrap().count(), 3);
    assert!(!root.join(".opencard/icons/outline").exists());
}

#[test]
fn current_depends_on_outstanding_scripts_not_literal_app_version() {
    for v in [
        "0.5.0-beta.2",
        "0.5.0-beta.10",
        "0.5.0-rc.1",
        "V0.5.0+build.42",
    ] {
        let dir = project(&json!({"openCardVersion":v}).to_string());
        let result = inspect(dir.path()).unwrap();
        assert_eq!(result.status, "current", "{v}");
        assert_eq!(result.reason, None);
        assert!(result.scripts.is_empty() && !result.can_adapt);
    }
}

#[test]
fn rejects_downgrade_even_when_version_is_a_prerelease_or_huge() {
    for v in ["0.5.1-alpha", "0.6.0", "V99999999999999999999999999999.0.0"] {
        let profile = json!({"openCardVersion":v, "vendor":{"values":[1,2]}}).to_string();
        let dir = project(&profile);
        let result = inspect(dir.path()).unwrap();
        assert_eq!(result.status, "unknown");
        assert_eq!(result.reason, Some("newer"));
        assert!(result.scripts.is_empty() && !result.can_adapt);
        assert_eq!(
            fs::read_to_string(dir.path().join(PROJECT_PROFILE_PATH)).unwrap(),
            profile
        );
    }
}

#[test]
fn missing_and_prebaseline_require_explicit_confirmation_for_all_steps() {
    for (profile, reason) in [
        (r#"{"name":"Old","version":"1.9.9"}"#, "missing"),
        (r#"{"openCardVersion":"0.4.7"}"#, "older"),
        (r#"{"openCardVersion":"0.4.9-rc.1"}"#, "older"),
    ] {
        let dir = project(profile);
        let result = inspect(dir.path()).unwrap();
        assert_eq!(result.status, "unknown");
        assert_eq!(result.reason, Some(reason));
        assert_eq!(result.scripts.len(), 2);
        assert!(result.can_adapt);
    }
}

#[test]
fn ordinary_folder_and_user_storage_are_not_projects() {
    let dir = tempdir().unwrap();
    let root = dir.path();
    assert_eq!(inspect(root).unwrap().status, "not-a-project");
    assert_eq!(fs::read_dir(root).unwrap().count(), 0);
    fs::create_dir(root.join(".opencard")).unwrap();
    fs::write(
        root.join(".opencard/settings.json"),
        r#"{"app-settings":{}}"#,
    )
    .unwrap();
    let result = inspect(root).unwrap();
    assert_eq!(result.status, "not-a-project");
    assert!(!result.can_adapt && result.scripts.is_empty());
    assert!(!root.join(PROJECT_PROFILE_PATH).exists());
}

#[test]
fn unpacked_resource_package_is_not_a_legacy_project() {
    let dir = tempdir().unwrap();
    let root = dir.path();
    fs::create_dir_all(root.join(".opencard/fonts")).unwrap();
    fs::write(
        root.join(crate::package::MANIFEST_PATH),
        r#"{"name":"icons"}"#,
    )
    .unwrap();
    fs::write(root.join(PROJECT_FONT_REGISTRY_PATH), "{}").unwrap();
    let result = inspect(root).unwrap();
    assert_eq!(result.status, "not-a-project");
    assert!(!result.can_adapt);
}

#[test]
fn registry_without_profile_identifies_legacy_project_but_does_not_create_metadata() {
    for name in [
        PROJECT_CUSTOM_BLOCK_REGISTRY_PATH,
        ".opencard/icons/icons.json",
        PROJECT_DICTIONARY_PATH,
        PROJECT_FONT_REGISTRY_PATH,
    ] {
        let dir = tempdir().unwrap();
        let path = dir.path().join(name);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(&path, "{}").unwrap();
        let result = inspect(dir.path()).unwrap();
        assert_eq!(result.reason, Some("missing"));
        assert_eq!(result.from, None);
        assert!(result.can_adapt);
        assert!(!dir.path().join(PROJECT_PROFILE_PATH).exists());
    }
}

#[test]
fn corrupt_ambiguous_and_oversized_profiles_are_not_treated_as_unversioned() {
    let dir = project("{}");
    let profile = dir.path().join(PROJECT_PROFILE_PATH);
    for bytes in [
        b"{".as_slice(),
        b"[]",
        b"null",
        b"{\xff}",
        br#"{"openCardVersion":42}"#,
        br#"{"openCardVersion":"0.05.0"}"#,
        br#"{"openCardVersion":"9.0.0","openCardVersion":"0.4.9"}"#,
    ] {
        fs::write(&profile, bytes).unwrap();
        assert_eq!(
            inspect(dir.path()).unwrap_err().kind(),
            ErrorKind::InvalidData
        );
        assert_eq!(fs::read(&profile).unwrap(), bytes);
    }
    fs::File::create(&profile)
        .unwrap()
        .set_len(MAX_PROFILE_BYTES + 1)
        .unwrap();
    assert_eq!(
        inspect(dir.path()).unwrap_err().kind(),
        ErrorKind::InvalidData
    );
    assert_eq!(fs::metadata(&profile).unwrap().len(), MAX_PROFILE_BYTES + 1);
    fs::remove_file(&profile).unwrap();
    fs::create_dir(&profile).unwrap();
    assert_eq!(
        inspect(dir.path()).unwrap_err().kind(),
        ErrorKind::InvalidData
    );
}

#[cfg(any(unix, windows))]
#[test]
fn linked_metadata_is_not_followed() {
    #[cfg(unix)]
    use std::os::unix::fs::symlink as link_dir;
    #[cfg(windows)]
    use std::os::windows::fs::symlink_dir as link_dir;
    let other = project(r#"{"openCardVersion":"0.4.9"}"#);
    let dir = tempdir().unwrap();
    let link = dir.path().join(".opencard");
    let creation = link_dir(other.path().join(".opencard"), &link);
    #[cfg(windows)]
    if creation
        .as_ref()
        .is_err_and(|e| e.raw_os_error() == Some(1314))
    {
        eprintln!("Skipping symlink creation: Windows symlink privilege not available");
        return;
    }
    creation.unwrap();
    assert_eq!(
        inspect(dir.path()).unwrap_err().kind(),
        ErrorKind::InvalidData
    );
    assert!(!other.path().join(".git").exists());
}

#[test]
fn semver_orders_numeric_text_and_prefix_prereleases_ignoring_build() {
    let order = [
        "0.5.0-1",
        "0.5.0-alpha",
        "0.5.0-beta",
        "0.5.0-beta.2",
        "0.5.0-beta.10",
        "0.5.0",
        "0.10.0",
    ];
    for pair in order.windows(2) {
        assert!(compare(pair[0], pair[1]).is_lt());
        assert!(compare(pair[1], pair[0]).is_gt());
    }
    assert!(compare("0.5.0-beta.01+1", "0.5.0-beta.1+2").is_eq());
}
