use super::*;
use serde_json::json;

#[test]
fn original_keyed_settings_round_trip_preserves_nested_and_top_level_keys() {
    let root = tempfile::tempdir().unwrap();
    let path = root.path().join("settings.json");
    let fixture = br##"{
        "app-settings":{"version":1,"identity":{"publisherKey":"demo"},"tutorials":{"seen":["intro"]},
            "appearance":{"locale":"zh-CN","futureTheme":{"tone":"blue"},
                "themes":{"dark":{"colors":{"accent":"#ffeecc"}},"light":{"colors":{}}}},
            "futureSetting":{"kept":true}},
        "plugin-owned":{"x":7}
    }"##;
    std::fs::write(&path, fixture).unwrap();
    assert_eq!(
        load_json_store(&path, "app-settings").unwrap().unwrap()["appearance"]["locale"],
        "zh-CN"
    );

    save_json_store(
        &path,
        "app-settings",
        &json!({"version":1,"appearance":{"locale":"en-US"}}),
    )
    .unwrap();
    let written: Value = serde_json::from_slice(&std::fs::read(path).unwrap()).unwrap();
    assert_eq!(
        written["app-settings"]["appearance"]["futureTheme"]["tone"],
        "blue"
    );
    assert_eq!(written["app-settings"]["futureSetting"]["kept"], true);
    assert_eq!(written["plugin-owned"]["x"], 7);
    assert_eq!(written["app-settings"]["appearance"]["locale"], "en-US");
}

#[test]
fn original_app_state_and_feedback_envelopes_are_readable() {
    let root = tempfile::tempdir().unwrap();
    let state = root.path().join("app-state.json");
    std::fs::write(
        &state,
        br#"{"app-state":{"layout":{"sidebarWidth":292},"projects":{"recent":[]}}}"#,
    )
    .unwrap();
    assert_eq!(
        load_json_store(&state, "app-state").unwrap().unwrap()["layout"]["sidebarWidth"],
        292
    );

    let receipts = root.path().join("feedback-receipts.json");
    std::fs::write(&receipts, br#"{"feedback-receipts":{"schemaVersion":1,"records":[
        {"reportId":"report-1","receiptToken":"token","kind":"bug","summary":"oops","submittedAt":"2026-08-01T00:00:00Z",
         "status":"received","updatedAt":"2026-08-01T00:00:00Z","future":"kept"},{"reportId":"deleted"}
    ]}}"#).unwrap();
    assert_eq!(
        load_json_store(&receipts, "feedback-receipts")
            .unwrap()
            .unwrap()["records"][0]["reportId"],
        "report-1"
    );
    save_json_store(
        &receipts,
        "feedback-receipts",
        &json!({"records":[{"reportId":"report-1","status":"done"}]}),
    )
    .unwrap();
    let value = load_json_store(&receipts, "feedback-receipts")
        .unwrap()
        .unwrap();
    assert_eq!(value["records"].as_array().unwrap().len(), 1);
    assert_eq!(value["records"][0]["future"], "kept");
    assert_eq!(value["records"][0]["status"], "done");
}

#[test]
fn flat_legacy_is_backed_up_once_before_keyed_migration() {
    let root = tempfile::tempdir().unwrap();
    let path = root.path().join("app-state.json");
    let old = br#"{"layout":{"sidebarWidth":292,"futureLayout":true},"projects":{"recent":[]},"futureRoot":9}"#;
    std::fs::write(&path, old).unwrap();
    save_json_store(&path, "app-state", &json!({"layout":{"sidebarWidth":300}})).unwrap();
    save_json_store(&path, "app-state", &json!({"layout":{"sidebarWidth":310}})).unwrap();
    assert_eq!(std::fs::read(legacy_backup_path(&path)).unwrap(), old);
    let written: Value = serde_json::from_slice(&std::fs::read(path).unwrap()).unwrap();
    assert_eq!(written["app-state"]["layout"]["futureLayout"], true);
    assert_eq!(written["app-state"]["futureRoot"], 9);
    assert_eq!(written["app-state"]["layout"]["sidebarWidth"], 310);
}

#[test]
fn corrupt_or_unrecognized_files_are_left_byte_for_byte_untouched() {
    let root = tempfile::tempdir().unwrap();
    for bytes in [
        b"{broken".as_slice(),
        b"{\"future\":true}".as_slice(),
        b"",
        b"[]",
        br#"{"app-state":{}}"#,
        br#"{"app-settings":null}"#,
        br#"{"app-settings":[]}"#,
    ] {
        let path = root.path().join("settings.json");
        std::fs::write(&path, bytes).unwrap();
        assert!(load_json_store(&path, "app-settings").is_err());
        assert!(save_json_store(&path, "app-settings", &json!({"version":1})).is_err());
        assert_eq!(std::fs::read(&path).unwrap(), bytes);
    }
}

#[test]
fn old_nsh_flat_aliases_do_not_shadow_new_nested_theme_or_cleared_colors() {
    let tmp = tempfile::tempdir().unwrap();
    let path = tmp.path().join("settings.json");
    let bytes=br##"{"theme":"dark","language":"zh-CN","publisherKey":"a","overrides":{"accent":"#abcdef"},
                     "launchOnStartup":true,"unknown":{"x":3}}"##;
    std::fs::write(&path, bytes).unwrap();
    assert_eq!(
        load_json_store(&path, "app-settings").unwrap().unwrap()["language"],
        "zh-CN"
    );
    let native = json!({"version":1,"identity":{"publisherKey":"b"},"appearance":{
        "theme":"light","locale":"en-US","themes":{"dark":{"colors":{"accent":"#000"}},"light":{"colors":{"accent":"#fff"}}}
    }});
    save_json_store(&path, "app-settings", &native).unwrap();
    save_json_store(
        &path,
        "app-settings",
        &json!({"appearance":{"themes":{"light":{"colors":{}}}}}),
    )
    .unwrap();
    let settings = load_json_store(&path, "app-settings").unwrap().unwrap();
    for key in ["theme", "language", "publisherKey", "overrides"] {
        assert!(settings.get(key).is_none());
    }
    assert_eq!(settings["launchOnStartup"], true);
    assert_eq!(settings["unknown"]["x"], 3);
    assert_eq!(
        settings["appearance"]["themes"]["light"]["colors"],
        json!({})
    );
    assert_eq!(
        settings["appearance"]["themes"]["dark"]["colors"]["accent"],
        "#000"
    );
    assert_eq!(std::fs::read(legacy_backup_path(&path)).unwrap(), bytes);
}

#[test]
fn filename_and_version_guards_cover_all_stores_but_not_nested_semver() {
    let tmp = tempfile::tempdir().unwrap();
    for (name, key) in STORES {
        let path = tmp.path().join(name);
        let bytes = serde_json::to_vec(&json!({(*key):{"schemaVersion":2}})).unwrap();
        std::fs::write(&path, &bytes).unwrap();
        assert!(save_json_store(&path, key, &json!({})).is_err());
        assert_eq!(std::fs::read(&path).unwrap(), bytes);
    }
    let path = tmp.path().join("update-state.json");
    std::fs::write(
        &path,
        br#"{"update-state":{"current":{"version":"0.5.0","future":3},"pending":null}}"#,
    )
    .unwrap();
    assert!(save_json_store(&path, "app-state", &json!({})).is_err());
    save_json_store(
        &path,
        "update-state",
        &json!({"pending":{"version":"0.6.0"}}),
    )
    .unwrap();
    assert_eq!(
        load_json_store(&path, "update-state").unwrap().unwrap()["current"]["future"],
        3
    );
}

#[tokio::test]
async fn cache_is_limited_to_known_categories_and_locales_are_a_fresh_snapshot() {
    let root = tempfile::tempdir().unwrap();
    let mut dirs = Vec::new();
    for name in [
        "cache/snapshots",
        "cache/network",
        "cache/staged",
        "packages",
        "cache/packages",
        "cache/plugin",
    ] {
        let dir = root.path().join(name);
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("data"), b"123").unwrap();
        dirs.push(dir.to_string_lossy().to_string());
    }
    assert_eq!(
        measure_directories_bytes(dirs).await.unwrap(),
        [3, 3, 3, 0, 0, 0]
    );
    let dir = root.path().join("locales");
    assert!(scan_user_locales(&dir).problems.is_empty());
    let path = dir.join("a.json");
    std::fs::write(&path, br#"{"base":"keys"}"#).unwrap();
    assert_eq!(scan_user_locales(&dir).locales.len(), 1);
    std::fs::File::create(&path)
        .unwrap()
        .set_len(MAX_USER_LOCALE_FILE_BYTES + 1)
        .unwrap();
    let scan = scan_user_locales(&dir);
    assert!(scan.locales.is_empty());
    assert_eq!(scan.problems.len(), 1);
}

#[test]
fn unknown_settings_version_is_not_normalized_or_overwritten() {
    let root = tempfile::tempdir().unwrap();
    let path = root.path().join("settings.json");
    let bytes = br#"{"app-settings":{"version":99,"appearance":{}}}"#;
    std::fs::write(&path, bytes).unwrap();
    assert_eq!(
        load_json_store(&path, "app-settings").unwrap_err().code,
        "unsupported-version"
    );
    assert!(save_json_store(&path, "app-settings", &json!({"version":1})).is_err());
    assert_eq!(std::fs::read(path).unwrap(), bytes);
}

#[test]
fn locale_scan_is_bounded_and_reports_bad_files_without_aborting() {
    let root = tempfile::tempdir().unwrap();
    std::fs::write(
        root.path().join("zh.json"),
        r#"{"base":"zh-CN","messages":{"ok":"好"}}"#.as_bytes(),
    )
    .unwrap();
    std::fs::write(root.path().join("broken.json"), b"{").unwrap();
    // `?` cannot exist in a Windows filename; cover that filter purely and
    // use a creatable non-JSON name for the filesystem-level assertions.
    assert!(!valid_locale_filename("bad_name?.json"));
    assert!(!valid_locale_filename("bad:name.json"));
    std::fs::write(root.path().join("bad_name.txt"), br#"{"base":"keys"}"#).unwrap();
    let scan = scan_user_locales(root.path());
    assert_eq!(scan.locales.len(), 1);
    assert_eq!(scan.locales[0].id, "zh.json");
    assert_eq!(scan.problems.len(), 1);
    assert_eq!(scan.problems[0].file, "broken.json");
}
